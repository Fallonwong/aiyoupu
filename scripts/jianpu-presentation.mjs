import {escapeXml, jianpuPositions, layoutJianpu} from './jianpu-layout.mjs';
import {secondsAt} from './performance-map.mjs';

export const JIANPU_PRESET_IDS = Object.freeze(['JianpuClassic', 'JianpuDualHill', 'JianpuMarimba', 'JianpuPaperCut']);
export const isJianpuPreset = (id) => JIANPU_PRESET_IDS.includes(id);
export const isJianpu = (timeline) => timeline?.symbolic?.playback?.kind === 'jianpu/v1';

// Split the complete engraving after reflow so cross-page ties, slurs and
// pedal lines are handled by the engraver. The reviewed proof stays intact.
export function buildJianpuPresentation(score, timeline) {
  const source = jianpuPositions(score);
  const pages = [];
  const systemByMeasure = new Map();
  for (const measure of source.measures.values()) {
    if (!pages.length || pages[pages.length - 1].length === 3) pages.push([]);
    pages[pages.length - 1].push(measure);
  }
  if (pages.length > 1 && pages[pages.length - 1].length === 1) {
    pages[pages.length - 1].unshift(pages[pages.length - 2].pop());
  }
  pages.forEach((measures, index) => measures.forEach(({number}) => systemByMeasure.set(number, index + 1)));
  const engraving = layoutJianpu({
    ...score,
    measures: score.measures.map((measure) => ({...measure, system: systemByMeasure.get(measure.number)})),
  }, {width: 1090});
  const rows = engraving.systemBounds.map(() => []);
  const els = /<g\b[^>]*><text\b[^>]*>[^<]*<\/text><\/g>|<text\b[^>]*>[^<]*<\/text>|<(?:path|circle)\b[^>]*\/>/g;
  for (const [element] of engraving.svg.matchAll(els)) {
    const y = Number(element.match(/\b(?:y|cy)="([\d.]+)"/)?.[1] ?? element.match(/\bd="M[\d.]+ ([\d.]+)/)?.[1]);
    if (!Number.isFinite(y)) throw new Error('JIANPU_PRESENTATION_GEOMETRY_INVALID');
    if (y < 100) continue;
    const row = engraving.systemBounds.findLastIndex(({top}) => y >= top - 26);
    if (row < 0) throw new Error('JIANPU_PRESENTATION_ROW_MISSING');
    rows[row].push(element);
  }
  const visualNotes = new Map(score.notes.map((note) => [note.id, note]));
  const pitches = new Map(timeline.symbolic.events.map((event) => [event.id, event.midi]));
  return {
    schema: 'aiyoupu-jianpu-presentation/v1',
    width: engraving.width,
    totalMeasures: score.measures.length,
    scoreMark: `1 = ${score.tonic.step}${['♭♭', '♭', '', '♯', '♯♯'][score.tonic.accidental + 2]}     ${score.meter.beats}/${score.meter.beatUnit}`,
    pages: pages.map((measures, index) => {
      const objects = rows[index];
      const markup = objects.join('');
      const {top, bottom} = engraving.systemBounds[index];
      const written = new Set([...markup.matchAll(/data-note-id="([^"]+)"/g)].map((match) => match[1]));
      const assigned = measures.flatMap((measure) => measure.notes);
      if (written.size !== assigned.length || assigned.some((note) => !written.has(escapeXml(note.id)))) {
        throw new Error('JIANPU_PRESENTATION_NOTE_MISSING');
      }
      const upper = assigned.filter((note) => note.row === 'upper').map((note) => engraving.positions.get(note.id).y);
      const lower = assigned.filter((note) => note.row === 'lower').map((note) => engraving.positions.get(note.id).y);
      const upperBase = upper.length ? Math.max(...upper) : top + 97;
      const lowerBase = lower.length ? Math.max(...lower) : upperBase + 206;
      const staffDivider = lower.length ? (upperBase + Math.min(...lower)) / 2 : bottom + 12;
      const measureNumbers = new Set(measures.map(({number}) => number));
      const start = index === 0 ? 0 : Math.max(0, Math.min(timeline.durationInFrames - 1,
        Math.ceil(secondsAt(timeline.map, measures[0].position) * timeline.fps - 1e-7)));
      const events = timeline.events.flatMap((event) => {
        const notes = event.notes.filter((note) => note.attack !== false && measureNumbers.has(Number(note.measureId))).map((note) => {
          const id = note.writtenId ?? note.id;
          const placed = engraving.positions.get(id);
          const glyph = visualNotes.get(id);
          if (!placed || !glyph || !Number.isFinite(pitches.get(note.id))) throw new Error('JIANPU_PRESENTATION_ATTACK_MISSING');
          return {id, x: placed.x, y: placed.y, staff: note.staff, midi: pitches.get(note.id), degree: glyph.degree, octave: glyph.octave,
            accidental: glyph.accidental, measure: Number(note.measureId), velocity: note.velocity ?? 76,
            accent: note.articulation?.some((item) => item === 'accent' || item === 'staccatissimo') ?? false,
            endFrame: note.soundingEndFrame ?? event.frame + note.durationFrames};
        });
        return notes.length ? [{frame: event.frame, hand: event.hand, notes}] : [];
      });
      return {start, top: top - 36, bottom: bottom + 12, upperBase, lowerBase, staffDivider, markup, events};
    }),
  };
}
