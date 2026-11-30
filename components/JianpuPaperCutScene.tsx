import React, {useEffect, useId, useMemo, useState} from 'react';
import {AbsoluteFill, Audio, staticFile, useCurrentFrame, useDelayRender, useVideoConfig} from 'remotion';
import {ScoreNoteLeap, type ScoreAttack} from './ScoreNoteLeap';

type Hand = 'right' | 'left';
export type JianpuPaperEvent = {
  frame: number;
  hand: Hand;
  notes: {id: string; midi: number; endFrame: number; velocity: number; accent?: boolean}[];
};

type Palette = {face: string; edge: string; shadow: string};
export type JianpuPaperCutSceneProps = {
  scoreSrc?: string;
  scoreMarkup?: string;
  timeOffset?: number;
  audioSrc?: string;
  title?: string;
  titleByline?: string;
  subtitle?: string;
  scoreMark?: string;
  events?: JianpuPaperEvent[];
  sourceFps?: number;
  scoreViewBox?: string;
  middleEffect?: 'ribbon' | 'leap';
  brandText?: string;
  legendShift?: number;
  motionScale?: number;
  right?: Palette;
  left?: Palette;
};

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const smooth = (value: number) => {
  const t = clamp01(value);
  return t * t * (3 - 2 * t);
};

type RibbonPoint = {x: number; y: number; frame: number; endFrame: number};
const trackStart = 179;
const trackWidth = 1562;
const glyphWithMarks = /(<g id="[^"]+" data-note-id="([^"]+)">)\s*<text([^>]*)>([1-7])<\/text>(<\/g>)((?:\s*(?:<circle\b[^>]*\/>|<text\b[^>]*>[♭♯♮]<\/text>))*)/g;
const articulationAt = (x: number, y: number) => `${x.toFixed(3)}:${y.toFixed(3)}`;

const ribbonPath = (points: RibbonPoint[], sourceFps: number) => points.map((point, index) => {
  const previous = points[index - 1];
  if (!previous || point.frame - previous.endFrame > sourceFps * 0.05) {
    return `M ${point.x} ${point.y}`;
  }
  const bend = (point.x - previous.x) * 0.42;
  return `C ${previous.x + bend} ${previous.y} ${point.x - bend} ${point.y} ${point.x} ${point.y}`;
}).join(' ');

const PaperRibbon: React.FC<{
  points: RibbonPoint[];
  palette: Palette;
  time: number;
  sourceFps: number;
}> = ({points, palette, time, sourceFps}) => {
  const id = useId();
  const next = points.findIndex((point) => point.frame > time);
  const last = next < 0 ? points.length - 1 : next - 1;
  if (last < 0) return null;
  const current = points[last];
  const previous = points[last - 1];
  const startsPhrase = !previous || current.frame - previous.endFrame > sourceFps * 0.05;
  const reach = startsPhrase
    ? current.x
    : previous.x + (current.x - previous.x) * smooth((time - current.frame + 0.3) / (sourceFps * 0.08));
  const fade = 1 - smooth((time - current.endFrame) / (sourceFps * 0.3));
  const shape = ribbonPath(points.slice(0, last + 1), sourceFps);
  return <g opacity={fade}>
    <defs>
      <linearGradient id={`${id}-trail`} gradientUnits="userSpaceOnUse" x1={reach - 820} x2={reach - 130} y1="0" y2="0">
        <stop offset="0" stopColor="white" stopOpacity="0"/>
        <stop offset="1" stopColor="white"/>
      </linearGradient>
      <mask id={`${id}-reveal`} maskUnits="userSpaceOnUse" x="0" y="0" width="1920" height="1080">
        <rect x={trackStart - 5} y="0" width={reach - trackStart + 9} height="1080" fill={`url(#${id}-trail)`}/>
      </mask>
    </defs>
    <g mask={`url(#${id}-reveal)`} fill="none" strokeLinecap="round" strokeLinejoin="round">
      <path d={shape} stroke={palette.edge} strokeWidth="4.8" transform="translate(0 1.5)" opacity=".46"/>
      <path d={shape} stroke={palette.face} strokeWidth="3.1" opacity=".9"/>
    </g>
    {(startsPhrase || reach > current.x - 4) && <circle cx={current.x} cy={current.y} r="3" fill={palette.face}/>}
  </g>;
};

export const JianpuPaperCutScene: React.FC<JianpuPaperCutSceneProps> = ({
  scoreSrc = '',
  scoreMarkup,
  timeOffset = 0,
  audioSrc,
  title = '',
  titleByline = '',
  subtitle = '',
  scoreMark = '',
  events = [],
  sourceFps = 30,
  scoreViewBox = '50 100 1320 500',
  middleEffect = 'ribbon',
  brandText = 'AI有谱',
  legendShift = 0,
  motionScale = 1,
  right = {face: '#70509d', edge: '#4e326f', shadow: '#362445'},
  left = {face: '#e95514', edge: '#943a16', shadow: '#5b3020'},
}) => {
  const frame = useCurrentFrame();
  const {fps, durationInFrames} = useVideoConfig();
  const time = (frame + timeOffset) * sourceFps / fps;
  const duration = durationInFrames * sourceFps / fps;
  const extraMotion = Math.max(0, motionScale - 1);
  const {delayRender, continueRender, cancelRender} = useDelayRender();
  const [loadedScore, setScore] = useState('');
  const score = scoreMarkup ?? loadedScore;

  useEffect(() => {
    if (!scoreSrc || scoreMarkup !== undefined) return;
    const loadHandle = delayRender('Load original Jianpu score');
    let cancelled = false;
    fetch(staticFile(scoreSrc)).then(async (response) => {
      if (!response.ok) throw new Error(`Cannot load Jianpu score: ${scoreSrc} (${response.status})`);
      const source = await response.text();
      if (!cancelled) setScore(source.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, ''));
      if (!cancelled) continueRender(loadHandle);
    }).catch((error) => {if (!cancelled) cancelRender(error);});
    return () => {cancelled = true; continueRender(loadHandle);};
  }, [scoreSrc, scoreMarkup, continueRender, cancelRender, delayRender]);

  const glyphPositions = useMemo(() => new Map(Array.from(score.matchAll(glyphWithMarks), (match) => [
    match[2], Number(match[3].match(/\bx="([^"]+)"/)?.[1]),
  ])), [score]);
  const tracks = useMemo(() => (['right', 'left'] as const).map((hand) => {
    const selected = events.filter((event) => event.hand === hand && event.notes.length).map((event) => ({
      frame: event.frame,
      note: event.notes.reduce((outer, note) => (hand === 'right' ? note.midi > outer.midi : note.midi < outer.midi) ? note : outer),
    }));
    const pitches = selected.map(({note}) => note.midi);
    const min = Math.min(...pitches);
    const range = Math.max(7, Math.max(...pitches) - min);
    const base = hand === 'right' ? 599 : 628;
    const [viewLeft, , viewWidth] = scoreViewBox.trim().split(/[\s,]+/).map(Number);
    const leaps: ScoreAttack[] = [];
    let phrase = 0;
    for (let index = 0; index < selected.length; index++) {
      const {frame: start, note} = selected[index];
      if (index > 0 && start - selected[index - 1].note.endFrame > sourceFps * 0.09) phrase++;
      const scoreX = glyphPositions.get(note.id);
      const x = scoreX !== undefined && Number.isFinite(scoreX)
        ? 146 + 1628 * (scoreX - viewLeft) / viewWidth
        : trackStart + trackWidth * clamp01(start / duration);
      const laneY = hand === 'right' ? 602 : 633 - 11 * extraMotion;
      leaps.push({x, y: laneY - 10 * (note.midi - min) / range,
        frame: start * fps / sourceFps - timeOffset, systemId: phrase});
    }
    return {
      hand,
      leaps,
      end: selected[selected.length - 1]?.note.endFrame ?? 0,
      points: selected.map(({frame: start, note}) => ({
        frame: start,
        endFrame: note.endFrame,
        x: trackStart + trackWidth * clamp01(start / duration),
        y: base - 19 * (note.midi - min) / range,
      })),
    };
  }), [events, duration, scoreViewBox, glyphPositions, fps, sourceFps, extraMotion, timeOffset]);

  const active = new Map<string, {lift: number; tilt: number; palette: Palette}>();
  for (const event of events) {
    if (event.frame > time) continue;
    for (const note of event.notes) {
      const elapsed = time - event.frame;
      const soundingTime = note.endFrame - event.frame;
      const attack = Math.max(1, Math.min(sourceFps * 0.11, soundingTime * 0.45));
      const release = sourceFps * 0.19;
      const amount = elapsed <= soundingTime
        ? Math.max(0.09, smooth((elapsed + 0.35) / attack))
        : 1 - smooth((elapsed - soundingTime) / release);
      if (amount < 0.07) continue;
      const popDuration = Math.min(soundingTime, sourceFps * 0.25);
      const pop = popDuration > 0 ? Math.sin(Math.PI * clamp01(elapsed / popDuration)) * amount : 0;
      const liftScale = event.hand === 'right' ? motionScale : 1 + extraMotion * 0.77;
      active.set(note.id, {
        lift: liftScale * amount * (6 + 8 * clamp01((note.velocity - 45) / 65) + (note.accent ? 2 : 0)) + 8 * extraMotion * pop,
        tilt: amount * (note.accent ? -3 : -1.5) * motionScale - 3 * extraMotion * pop,
        palette: event.hand === 'right' ? right : left,
      });
    }
  }

  const articulationTransforms = new Map<string, string>();
  const movingScore = active.size ? score.replace(
    glyphWithMarks,
    (original, group, id: string, attributes: string, digit: string, closeGroup, marks: string) => {
      const current = active.get(id);
      if (!current) return original;
      const x = Number(attributes.match(/\bx="([^"]+)"/)?.[1]);
      const y = Number(attributes.match(/\by="([^"]+)"/)?.[1]);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return original;
      const {lift, palette, tilt} = current;
      const geometry = attributes.replace(/\sfill="[^"]*"/, '');
      const paperScale = 1 + lift * (0.003 + 0.004 * extraMotion);
      const transform = `translate(${x} ${y - 10 - lift}) rotate(${tilt}) scale(${paperScale}) translate(${-x} ${10 - y})`;
      articulationTransforms.set(articulationAt(x, y - 43), transform);
      const shadow = `drop-shadow(1px ${(1 + lift * 0.32).toFixed(2)}px ${2.3 + 1.8 * extraMotion}px ${palette.shadow}46)`;
      const edgeOffset = `translate(${1.15 + extraMotion * 0.5} ${2.1 + extraMotion})`;
      return `${group}<g transform="${transform}"><g style="filter:${shadow}"><text${geometry} fill="${palette.edge}" transform="${edgeOffset}">${digit}</text><text${geometry} fill="${palette.face}">${digit}</text></g>${marks}</g>${closeGroup}`;
    },
  ).replace(
    /<path\b[^>]* d="M([\d.]+) ([\d.]+)h8l-4 7Z"[^>]*\/>/g,
    (original, x: string, y: string) => {
      const transform = articulationTransforms.get(articulationAt(Number(x) + 4, Number(y)));
      return transform ? `<g transform="${transform}">${original}</g>` : original;
    },
  ) : score;

  return <AbsoluteFill style={{background: '#ebe4d8'}}>
    {audioSrc && <Audio src={staticFile(audioSrc)}/>}
    <svg width="100%" height="100%" viewBox="0 0 1920 1080" preserveAspectRatio="xMidYMid meet">
      <defs>
        <filter id="jianpu-paper-fiber" x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency=".73" numOctaves="3" seed="4" stitchTiles="stitch"/>
          <feColorMatrix type="saturate" values="0"/>
        </filter>
      </defs>
      <rect x="0" y="0" width="1920" height="1080" fill="#ebe4d8"/>
      <rect x="62" y="55" width="1800" height="981" rx="1" fill="#544331" opacity=".11" style={{filter: 'blur(8px)'}}/>
      <rect x="56" y="46" width="1808" height="982" rx="1" fill="#f4f0e8"/>
      <rect x="56" y="46" width="1808" height="982" rx="1" filter="url(#jianpu-paper-fiber)" opacity=".035"/>
      <path d="M150 235H1770 M150 877H1770" fill="none" stroke="#cec3b4" strokeWidth="1"/>

      <g fill="#282521">
        <text x="147" y="179" fontFamily="Bodoni MT, Georgia, serif" fontStyle="italic" fontSize="82">{title}</text>
        {titleByline && <text x="150" y="216" fontFamily="Bodoni MT, Georgia, serif" fontStyle="italic" fontSize="25" fill="#625750">{titleByline}</text>}
        <text x="1770" y="126" textAnchor="end" fontFamily="Microsoft YaHei, Arial, sans-serif" fontSize="21" letterSpacing="2" fill="#504941">{subtitle}</text>
        <text x="1770" y="172" textAnchor="end" fontFamily="Georgia, serif" fontSize="21" letterSpacing="2" fill="#504941">{scoreMark}</text>
      </g>

      {tracks.map(({hand, points, leaps, end}) => {
        const treble = hand === 'right';
        const palette = treble ? right : left;
        if (middleEffect === 'ribbon') {
          return <PaperRibbon key={hand} points={points} palette={palette} time={time} sourceFps={sourceFps}/>;
        }
        const glow = treble ? '#9a6de2' : '#e95514';
        return <g key={hand} opacity={1 - smooth((time - end) / (sourceFps * 0.23))}>
          <ScoreNoteLeap events={leaps} width={1920} height={1080} arcHeight={(treble ? 31 : 24) * motionScale}
            color={glow} glowColor={glow} coreColor="#ffffff" glowStrength={0.9 + extraMotion * 0.63}
            trailFrames={Math.max(1, Math.round(fps * 14 / 30))} trailWidth={2.5 + extraMotion * 1.15} inactiveNoteOpacity={0}
            hitNoteRx={5} hitNoteRy={3} highlightFrames={Math.max(1, Math.round(fps * 0.14))} followChordNotes/>
        </g>;
      })}
      <svg x="146" y="166" width="1628" height="688" viewBox={scoreViewBox} preserveAspectRatio="none"
        fontFamily="Arial, Microsoft YaHei, sans-serif" dangerouslySetInnerHTML={{__html: movingScore}}/>

      <g fontFamily="Microsoft YaHei, Arial, sans-serif" fontSize="16" letterSpacing="1.2" fill="#544c43">
        <text x="150" y="936">{brandText}</text>
        <g transform={`translate(${-legendShift} 0)`}>
          <circle cx="1564" cy="930" r="4.8" fill={right.face}/>
          <text x="1578" y="936">右手</text>
          <circle cx="1663" cy="930" r="4.8" fill={left.face}/>
          <text x="1677" y="936">左手</text>
        </g>
      </g>
    </svg>
  </AbsoluteFill>;
};
