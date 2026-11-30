import assert from 'node:assert/strict';
import test from 'node:test';
import {fileURLToPath} from 'node:url';
import {hashObject} from './audio.mjs';
import {jianpuSymbolic} from './jianpu-symbolic.mjs';
import {layoutJianpu} from './jianpu-layout.mjs';
import {timelineFromMap} from './performance-map.mjs';
import {compilePerformance} from './music.mjs';
import {buildJianpuPresentation} from './jianpu-presentation.mjs';
import {deriveSceneProps, extractPresets, presetsForTimeline} from './workbench-core.mjs';

test('new Jianpu presets share checked notation, preserve rests and do not retrigger a tie across pages', () => {
  const beat = (n) => ({n, d: 1});
  const measures = [1, 2, 3, 4].map((number) => ({number, system: 1, voices: ['upper']}));
  const notes = measures.map(({number}, i) => ({
    id: 'u' + number, voice: 'upper', measure: number, beat: beat(0), duration: beat(4),
    degree: [1, 2, 2, 0][i], octave: 0, accidental: 0, extensionDashes: 3, durationLines: 0, dots: 0,
  }));
  const score = {
    schema: 'aiyoupu-jianpu/v1', title: 'Four bars', tonic: {step: 'C', accidental: 0, octave: 4},
    meter: {beats: 4, beatUnit: 4}, tempo: [{at: {measure: 1, beat: beat(0)}, bpm: 120, transition: 'step'}],
    voices: [{id: 'upper', row: 'upper'}], measures, notes, tuplets: [], issues: [],
    annotations: [{id: 'tie1', type: 'tie', placement: 'above', start: {noteId: 'u2', edge: 'start'}, end: {noteId: 'u3', edge: 'start'}}],
  };
  const original = hashObject(score);
  const symbolic = jianpuSymbolic({schema: 'aiyoupu-jianpu-check/v1', structuralPassed: true, sourceSha256: original, scoreObjectSha256: original, score});
  const layout = layoutJianpu(score);
  const placement = {notes: [...layout.positions.values()].filter((note) => note.id !== 'u4'), handMap: {'Jianpu:1:upper': 'right'},
    scoreWidth: layout.width, scoreHeight: layout.height};
  const map = {schema: 'aiyoupu-time-map/v2', scoreSha256: symbolic.scoreSha256, audioSha256: null,
    anchors: [0, 4, 8, 12, 16].map((beat) => ({beat, seconds: beat * .5, method: 'manual', evidenceRef: 'test'}))};
  const timeline = compilePerformance(timelineFromMap({symbolic, map, placement}), {strict: true});
  timeline.jianpuPresentation = buildJianpuPresentation(score, timeline);
  const {pages} = timeline.jianpuPresentation;
  assert.equal(hashObject(score), original);
  assert.deepEqual(pages.map((page) => page.start), [0, 120]);
  assert.match(pages[1].markup, /data-note-id="u4"/);
  assert.deepEqual(pages.flatMap((page) => page.events.flatMap((event) => event.notes.map((note) => note.id))), ['u1', 'u2']);
  assert.equal(pages[0].events[1].notes[0].endFrame, 180);
  const {presets} = extractPresets(fileURLToPath(new URL('..', import.meta.url)));
  const newPresets = (data) => presetsForTimeline(presets, data).filter((preset) => preset.id.startsWith('Jianpu'));
  assert.equal(newPresets({}).length, 0);
  assert.deepEqual(newPresets({...timeline, jianpuPresentation: undefined}).map(({id}) => id), ['JianpuClassic']);
  for (const {id} of newPresets(timeline)) {
    const props = deriveSceneProps({timeline, scoreSrc: 'score.svg'}, {presetId: id}, presets);
    assert.equal(props.visualPreset, id);
    assert.equal(props.aspectRatio, '16:9');
  }
});
