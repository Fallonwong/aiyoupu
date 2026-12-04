import React, {useMemo} from 'react';
import {AbsoluteFill, Audio, staticFile, useCurrentFrame} from 'remotion';
import type {AiyoupuScoreSceneProps} from './AiyoupuScoreScene';
import {JianpuFlipDashboard} from './JianpuFlipDashboard';
import {JianpuPaperCutScene} from './JianpuPaperCutScene';

export type JianpuPreset = 'JianpuClassic' | 'JianpuDualHill' | 'JianpuMarimba' | 'JianpuPaperCut';
type Note = {
  id: string; x: number; y: number; staff: number; midi: number; degree: number; octave: number;
  accidental?: number; measure: number; velocity: number; accent?: boolean; endFrame: number;
};
type Event = {hand: 'right' | 'left'; frame: number; notes: Note[]};
export type JianpuPresentation = {
  schema: 'aiyoupu-jianpu-presentation/v1';
  width: number;
  scoreMark: string;
  totalMeasures: number;
  pages: {start: number; top: number; bottom: number; upperBase: number; lowerBase: number; staffDivider: number; markup: string; events: Event[]}[];
};

type Props = AiyoupuScoreSceneProps & {
  visualPreset: Exclude<JianpuPreset, 'JianpuClassic'>;
  timeline: AiyoupuScoreSceneProps['timeline'] & {jianpuPresentation?: JianpuPresentation};
};

function makeStrip(layout: JianpuPresentation) {
  const systemTop = 100;
  const systemHeight = 520;
  const origins = layout.pages.map((_, index) => index * (layout.width - 100));
  const offsets = layout.pages.map((page) => ({upper: page.upperBase - 337, lower: page.lowerBase - 543}));
  const scoreSegments = layout.pages.map((page, index) => {
    const source = index === 0 ? page.markup : page.markup.replace(/^<path d="M57 [\d.]+Q51 [^"]+"[^>]*\/>/, '');
    const inner = source.replace(/<text\b[^>]*>[^<]*<\/text>|<(?:path|circle)\b[^>]*\/>/g, (element) => {
      const y = Number(element.match(/\b(?:y|cy)="([\d.]+)"/)?.[1] ?? element.match(/\bd="M[\d.]+ ([\d.]+)/)?.[1]);
      const offset = y < page.staffDivider ? offsets[index].upper : offsets[index].lower;
      const adjusted = element.replace(/(\/?>)/, ` data-row-offset="${offset}"$1`);
      return `<g transform="translate(0 ${-offset})">${adjusted}</g>`;
    });
    return {markup: inner, originX: origins[index]};
  });
  const notes = layout.pages.flatMap((page, index) => page.events.flatMap((event) => event.notes.map((note) => ({
    ...note, hand: event.hand, frame: event.frame, durationFrames: note.endFrame - event.frame,
    x: note.x + origins[index], y: note.y - (note.staff === 2 ? offsets[index].lower : offsets[index].upper),
  })))).sort((a, b) => a.frame - b.frame || a.x - b.x);
  return {notes, scoreSegments, systemTop, systemHeight};
}

export const JianpuPresetScene: React.FC<Props> = ({timeline, visualPreset, title, subtitle, audioSrc, disableAudio}) => {
  const frame = useCurrentFrame();
  const layout = timeline.jianpuPresentation;
  const strip = useMemo(() => visualPreset !== 'JianpuPaperCut' && layout?.pages.length ? makeStrip(layout) : null, [layout, visualPreset]);
  if (layout?.schema !== 'aiyoupu-jianpu-presentation/v1' || !layout.pages.length) {
    throw new Error('JIANPU_PRESENTATION_REQUIRED: prepare the approved Jianpu proof again');
  }
  const page = layout.pages.reduce((active, candidate) => candidate.start <= frame ? candidate : active, layout.pages[0]);
  return <AbsoluteFill>
    {audioSrc && !disableAudio && <Audio src={staticFile(audioSrc)}/>}
    {strip ? <JianpuFlipDashboard
      {...strip}
      strikeStyle={visualPreset === 'JianpuMarimba' ? 'mallet' : 'keys'}
      title={title}
      subtitle={subtitle}
      subtitleOnRight
      titleByline="Piano Visual by Fallon"
      durationInFrames={timeline.durationInFrames}
      totalMeasures={layout.totalMeasures}
      scoreWidth={layout.width}
      scoreAnchorY={strip.systemTop}
      scoreScreenY={108}
      scale={1.45}
      horizontalStretch={1.83}
    /> : <JianpuPaperCutScene
      title={title}
      subtitle={subtitle}
      brandText="AI有谱/AIyoupu"
      titleByline="Piano Visual by Fallon"
      scoreMark={layout.scoreMark}
      scoreMarkup={page.markup}
      scoreViewBox={`48 ${page.top} ${layout.width - 96} ${page.bottom - page.top}`}
      events={page.events}
      sourceFps={timeline.fps}
      middleEffect="leap"
      motionScale={1.85}
    />}
  </AbsoluteFill>;
};
