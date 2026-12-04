import {CottonStrike, cottonStrikeFrames} from './CottonStrike';
import {StringMallet} from './StringMallet';
import React, {useEffect, useMemo, useState} from 'react';
import {Audio, Loop, OffthreadVideo, cancelRender, continueRender, delayRender, interpolate, staticFile, useCurrentFrame, useVideoConfig} from 'remotion';

export type FlipNote = {
  id: string;
  frame: number;
  durationFrames: number;
  x: number;
  y: number;
  degree: number;
  octave: number;
  accidental?: number;
  hand: 'right' | 'left';
  measure: number;
};

export type JianpuFlipDashboardProps = {
  strikeStyle?: 'keys' | 'mallet';
  notes?: FlipNote[];
  scoreSrc?: string;
  scoreSegments?: {src?: string; markup?: string; originX: number}[];
  audioSrc?: string;
  title?: string;
  subtitle?: string;
  titleByline?: string;
  subtitleOnRight?: boolean;
  durationInFrames?: number;
  totalMeasures?: number;
  scoreWidth?: number;
  systemTop?: number;
  systemHeight?: number;
  scoreAnchorY?: number;
  scoreScreenY?: number;
  scale?: number;
  horizontalStretch?: number;
  focusX?: number;
  accentColor?: string;
  rightColor?: string;
  leftColor?: string;
  avatarSrc?: string;
};

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const hillLift = (x: number, center: number, height: number) => {
  const distance = Math.abs(x - center) / 235;
  return distance >= 1 ? 0 : -height * (1 + Math.cos(Math.PI * distance)) / 2;
};

const stringStart = -120;
const stringEnd = 1920 + 120;

const hillPath = (baseY: number, height: number, center: number, sx: number, sy: number, vibration?: (distance: number) => number) => {
  const points: string[] = [];
  const start = vibration ? stringStart : 60;
  const end = vibration ? stringEnd : 1860;
  for (let x = start; x <= end; x += vibration ? 4 : 12) {
    const y = baseY + hillLift(x, center, height) + (vibration?.(x-center) ?? 0);
    points.push(`${points.length ? 'L' : 'M'} ${x * sx} ${y * sy}`);
  }
  return points.join(' ');
};

/** A horizontal, reference-inspired stage around an unchanged Jianpu SVG. */
export const JianpuFlipDashboard: React.FC<JianpuFlipDashboardProps> = ({
  strikeStyle = 'keys',
  notes = [],
  scoreSrc = '',
  scoreSegments,
  audioSrc,
  title = '',
  subtitle = '',
  titleByline = '',
  subtitleOnRight = false,
  durationInFrames = 1,
  totalMeasures = 4,
  scoreWidth = 1420,
  systemTop = 230,
  systemHeight = 400,
  scoreAnchorY = 230,
  scoreScreenY = 296,
  scale = 1.45,
  horizontalStretch = 1,
  focusX = 520,
  accentColor = '#E95514',
  rightColor = '#b895ff',
  leftColor = '#E95514',
  avatarSrc,
}) => {
  const frame = useCurrentFrame();
  const {width, height, fps} = useVideoConfig();
  const sx = width / 1920;
  const sy = height / 1080;
  const scoreScaleX = scale * horizontalStretch;
  const viewportTop = scoreScreenY - (scoreAnchorY - systemTop) * scale;
  const past = notes.filter((n) => n.frame <= frame);
  const latest = past[past.length - 1] ?? notes[0];
  const next = notes.find((n) => n.frame > frame);
  const change = next && latest && next.frame > latest.frame
    ? clamp((frame - latest.frame) / (next.frame - latest.frame), 0, 1)
    : 0;
  const focusScoreX = latest ? latest.x + (next ? (next.x - latest.x) * change : 0) : 76;
  const left = focusX - focusScoreX * scoreScaleX;
  const progress = clamp(frame / Math.max(1, durationInFrames - 1), 0, 1);
  const active = notes.filter((n) => frame >= n.frame && frame - n.frame < (n.hand === 'right' ? n.durationFrames : 16));
  const currentMeasure = latest?.measure ?? 1;
  const upperHeight = 72;
  const lowerHeight = 62;
  const scoreSources = useMemo<NonNullable<JianpuFlipDashboardProps['scoreSegments']>>(() =>
    scoreSegments?.length ? scoreSegments : scoreSrc ? [{src: scoreSrc, originX: 0}] : [], [scoreSegments, scoreSrc]);
  const [scoreInners, setScoreInners] = useState<string[]>([]);
  useEffect(() => {
    if (!scoreSources.some((source) => source.src)) return;
    const loadHandle = delayRender('Loading Jianpu score');
    let cancelled = false;
    Promise.all(scoreSources.map(async ({src, markup}) => {
      if (!src) return markup ?? '';
      const response = await fetch(staticFile(src));
      if (!response.ok) throw new Error(`Cannot load score SVG: ${src} (${response.status})`);
      const svg = await response.text();
      return svg.replace(/^<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
    })).then((inners) => {
      if (!cancelled) setScoreInners(inners);
      if (!cancelled) continueRender(loadHandle);
    }).catch((error) => {if (!cancelled) cancelRender(error);});
    return () => {cancelled = true; continueRender(loadHandle);};
  }, [scoreSources]);
  const visibleScores = useMemo(() => scoreSources.flatMap((source, i) => {
    const inner = source.markup ?? scoreInners[i] ?? '';
    const originX = scoreSources[i]?.originX ?? 0;
    const segmentLeft = (left + originX * scoreScaleX) * sx;
    const segmentWidth = scoreWidth * scoreScaleX * sx;
    if (segmentLeft > width + 100 * sx || segmentLeft + segmentWidth < -100 * sx) return [];
    const moved = inner.replace(/<(text|circle|path)\b([^>]*)>/g, (element, tag: string, attributes: string) => {
      const start = tag === 'path' ? attributes.match(/\bd="M\s*(-?[\d.]+)[ ,]+(-?[\d.]+)/) : null;
      const x = Number(start?.[1] ?? attributes.match(/\b(?:x|cx)="(-?[\d.]+)"/)?.[1]);
      const y = Number(start?.[2] ?? attributes.match(/\b(?:y|cy)="(-?[\d.]+)"/)?.[1]);
      const localY = y - Number(attributes.match(/\bdata-row-offset="(-?[\d.]+)"/)?.[1] ?? 0);
      if (!Number.isFinite(x) || !Number.isFinite(localY) || localY < systemTop || localY > systemTop + systemHeight) return element;
      const lift = hillLift(left + (originX + x) * scoreScaleX, focusX, localY < systemTop + systemHeight / 2 ? upperHeight : lowerHeight) / scale;
      const selfClosing = attributes.trimEnd().endsWith('/');
      const cleanAttributes = selfClosing ? attributes.replace(/\/\s*$/, '') : attributes;
      const stretchCorrection = tag === 'path' ? `translate(0 ${lift.toFixed(3)})`
        : `translate(${(x * (1 - 1 / horizontalStretch)).toFixed(3)} ${lift.toFixed(3)}) scale(${(1 / horizontalStretch).toFixed(6)} 1)`;
      return `<${tag}${cleanAttributes} transform="${stretchCorrection}"${selfClosing ? '/>' : '>'}`;
    });
    return [{left: segmentLeft, inner: moved, index: i}];
  }), [scoreInners, scoreSources, left, scale, scoreScaleX, horizontalStretch, focusX, systemTop, systemHeight, sx, scoreWidth, width]);

  const isMallet = strikeStyle === 'mallet';

  return <div style={{position: 'absolute', inset: 0, overflow: 'hidden', background: isMallet ? '#0d0a29' : '#0c0908', color: '#f3f6f2'}}>
    {audioSrc && <Audio src={staticFile(audioSrc)} />}
    <div style={{position: 'absolute', inset: 0, background: isMallet
      ? 'linear-gradient(180deg,#0c0a2b 0%,#19103e 35%,#392071 67%,#211749 85%,#10122e 100%)'
      : 'radial-gradient(ellipse at 100% 8%, #7b2c102f 0%, transparent 39%), radial-gradient(ellipse at 93% 82%, #ad4a1b20 0%, transparent 35%), linear-gradient(110deg,#0b0908 0%,#120c09 57%,#1b100b 100%)'}} />
    <div style={{position:'absolute',right:-180*sx,top:70*sy,width:1000*sx,height:830*sy,
      background:isMallet
        ? 'radial-gradient(ellipse at center,#8855ed66 0%,#6734bb38 39%,transparent 74%)'
        : 'radial-gradient(ellipse at center,#ffad6868 0%,#e955143b 34%,#7a2b151c 57%,transparent 75%)',
      filter:`blur(${75*sx}px)`,mixBlendMode:'screen',opacity:0.82+0.11*Math.sin(frame/42)}} />
    <div style={{position:'absolute',right:-210*sx,top:-180*sy,width:760*sx,height:620*sy,
      background:isMallet
        ? 'radial-gradient(ellipse at center,#7059c447 0%,#4c36a52a 37%,transparent 73%)'
        : 'radial-gradient(ellipse at center,#ffd19a61 0%,#ee722832 37%,transparent 73%)',
      filter:`blur(${82*sx}px)`,mixBlendMode:'screen',opacity:0.72+0.08*Math.sin(frame/57+1.2)}} />
    <div style={{position: 'absolute', right: 0, top: 0, width: 600*sx, height: 1080*sy, opacity: isMallet ? 0.15 : 0.29,
      backgroundImage: isMallet ? 'radial-gradient(circle,#c6acff .9px,transparent 1.4px)' : 'radial-gradient(circle,#ffb166 1.4px,transparent 1.6px)',
      backgroundSize: `${18*sx}px ${18*sy}px`,
      maskImage: 'linear-gradient(to left,black,transparent 95%)'}} />
    <div style={{position: 'absolute', left: 0, top: 0, width: 1920*sx, height: 1080*sy,
      background: isMallet ? 'linear-gradient(90deg,#09081f44 0%,transparent 55%,#6d42bc24 100%)'
        : 'linear-gradient(90deg,transparent 0%,#f06a2422 79%,#f7a34d2b 100%)', opacity: 0.38 + 0.08*Math.sin(frame/38)}} />

    <div style={{position: 'absolute', left: 90*sx, top: 72*sy, zIndex: 300}}>
      <div style={{fontFamily: 'Bodoni MT, Didot, Georgia, serif', fontSize: 68*sx, fontStyle: 'italic', letterSpacing: 2*sx, lineHeight: 1}}>{title}</div>
      {subtitleOnRight ? <div style={{fontFamily:'Bodoni MT, Georgia, serif',fontStyle:'italic',marginTop:18*sy,fontSize:30*sx,color:'#d6b8a2'}}>{titleByline}</div>
        : <div style={{fontFamily: 'Arial, sans-serif', marginTop: 18*sy, fontSize: 21*sx, letterSpacing: 3*sx, color: '#b2bbb3'}}>{subtitle}</div>}
    </div>
    <div style={{position: 'absolute', right: 100*sx, top: 94*sy, zIndex: 300, font: `${19*sx}px Arial`, letterSpacing: 3*sx, color: '#e4be9e'}}>
      BAR {String(currentMeasure).padStart(2, '0')} <span style={{color: accentColor, padding: `0 ${18*sx}px`}}>／</span> {String(totalMeasures).padStart(2, '0')}
    </div>
    {subtitleOnRight && <div style={{position:'absolute',right:100*sx,top:148*sy,zIndex:300,font:`${21*sx}px Arial`,letterSpacing:2*sx,color:'#d0b6a2',textAlign:'right'}}>{subtitle}</div>}

    <svg width={width} height={height} style={{position:'absolute',inset:0,zIndex:15,pointerEvents:'none'}}>
      {[337,365,393,421,449].map((y,i) => <path key={`upper-${i}`} d={hillPath(y,upperHeight,focusX,sx,sy)} fill="none" stroke={rightColor} strokeOpacity={i===2?0.13:0.075} strokeWidth={1.2*sx} />)}
      {[650,678,706,734,762].map((y,i) => <path key={`lower-${i}`} d={hillPath(y,lowerHeight,focusX,sx,sy)} fill="none" stroke="#f2a574" strokeOpacity={i===2?0.13:0.075} strokeWidth={1.2*sx} />)}
    </svg>
    <div style={{position:'absolute',left:76*sx,top:312*sy,font:`${16*sx}px Arial`,letterSpacing:3*sx,color:'#b895ff'}}>TREBLE</div>
    <div style={{position:'absolute',left:76*sx,top:790*sy,font:`${16*sx}px Arial`,letterSpacing:3*sx,color:'#ff9a46'}}>BASS</div>

    {visibleScores.map((segment) => <div key={segment.index} style={{position:'absolute',left:segment.left,top:viewportTop*sy,width:scoreWidth*scoreScaleX*sx,height:systemHeight*scale*sy,zIndex:50}}>
      <svg xmlns="http://www.w3.org/2000/svg" width="100%" height="100%" viewBox={`0 ${systemTop} ${scoreWidth} ${systemHeight}`} preserveAspectRatio="none"
        style={{display:'block',filter:'invert(1) brightness(1.2)',opacity:0.91,overflow:'hidden'}} dangerouslySetInnerHTML={{__html:segment.inner}} />
    </div>)}
    {active.map((note) => {
      const elapsed = frame-note.frame;
      const opacity = note.hand === 'right' ? 1 : 1-clamp(elapsed/16,0,1);
      const color = note.hand==='right'?rightColor:leftColor;
      const x=(left+note.x*scoreScaleX)*sx;
      const y=(viewportTop+(note.y-systemTop)*scale+hillLift(left+note.x*scoreScaleX,focusX,note.hand==='right'?upperHeight:lowerHeight))*sy;
      const impactLift = note.hand === 'right' ? 0 : Math.sin(Math.PI * clamp(elapsed / 8, 0, 1)) * 12 * sy;
      const digit = `${note.accidental===-1?'♭':note.accidental===1?'♯':''}${note.degree}`;
      const flip = note.hand === 'right' ? 0 : interpolate(elapsed,[0,4,10,15],[-85,-12,0,0],{extrapolateLeft:'clamp',extrapolateRight:'clamp'});
      if (note.hand === 'right') return <div key={note.id} style={{position:'absolute',left:x-27*sx,top:y-31*sy,zIndex:180,
        width:54*sx,height:59*sy,borderRadius:8*sx,border:`2px solid ${color}`,background:`${color}10`,
        boxShadow:`0 0 ${18*sx}px ${color}88, inset 0 0 ${11*sx}px ${color}22`,pointerEvents:'none'}} />;
      return <div key={note.id} style={{position:'absolute',left:x-(note.accidental?42:28)*sx,top:y-28*sy-impactLift,zIndex:180,perspective:400*sx,opacity}}>
        <div style={{minWidth:(note.accidental?76:56)*sx,height:58*sy,display:'flex',alignItems:'center',justifyContent:'center',
          borderRadius:8*sx,background:'#180e0bea',border:`1px solid ${color}`,boxShadow:`0 0 ${32*sx}px ${color}aa, inset 0 0 ${15*sx}px ${color}33`,
          color:'#fff',font:`700 ${39*sx}px Arial`,transform:`rotateX(${flip}deg)`,backfaceVisibility:'hidden'}}>{digit}</div>
        {note.octave!==0 && <div style={{position:'absolute',left:22*sx,top:(note.octave>0?-12:59)*sy,width:5*sx,height:5*sy,borderRadius:'50%',background:color}} />}
      </div>;
    })}

    <svg width={width} height={height} style={{position:'absolute',left:0,top:0,pointerEvents:'none',zIndex:80}}>
      <defs>
        <linearGradient id="flip-line-upper" x1="0" x2="1"><stop stopColor={rightColor} stopOpacity="0"/><stop offset="0.25" stopColor={rightColor}/><stop offset="0.7" stopColor={rightColor}/><stop offset="1" stopColor={rightColor} stopOpacity="0"/></linearGradient>
        <linearGradient id="flip-line-lower" x1="0" x2="1"><stop stopColor="#8b3d1c" stopOpacity="0"/><stop offset="0.25" stopColor={accentColor}/><stop offset="0.7" stopColor={accentColor}/><stop offset="1" stopColor="#a84b22" stopOpacity="0"/></linearGradient>
      </defs>
      {[{base:590,height:upperHeight,hand:'right'},{base:900,height:lowerHeight,hand:'left'}].map((lane,i) => {
        const cy=(lane.base-lane.height)*sy;
        const lastAttack=Math.max(-1000,...past.filter((note)=>note.hand===lane.hand).map((note)=>note.frame));
        const hit=clamp(1-(frame-lastAttack)/11,0,1);
        const breathe=(1+Math.sin(frame*0.13+i*0.8))/2;
        const keyScale=82/160*(1+0.025*breathe+0.055*hit);
        const isTreble=lane.hand==='right';
        const buttonColor=isTreble?rightColor:accentColor;
        if (isMallet) {
          const age = frame - Math.ceil(lastAttack);
          const nextStrike = notes.find(note => note.hand === lane.hand && note.frame > frame);
          const remaining = nextStrike ? Math.ceil(nextStrike.frame) - frame : Infinity;
          const gap = age + remaining;
          // Short intervals shorten the swing. Both ends meet the string on the attack frame.
          const rebound = Math.sin(Math.min(1, age / (isTreble ? 4 : 6)) * Math.PI / 2);
          const descent = Math.sin(Math.min(1, remaining / Math.min(5, gap / 2)) * Math.PI / 2);
          const angle = (isTreble ? 17 : 14) * rebound * descent;
          const press = isTreble ? 15 : 21;
          const speed = isTreble ? 108 : 96;
          const period = isTreble ? 4.3 : 5.4;
          const decay = isTreble ? 6 : 8;
          const span = Math.max(Math.abs(stringStart - focusX), Math.abs(stringEnd - focusX));
          const ringTime = span / speed + 5 * decay;
          // A chord excites the string once. The preceding strike can still be travelling outwards.
          const ages = [...new Set(past.filter(note => note.hand === lane.hand && frame - note.frame < ringTime)
            .map(note => frame - Math.ceil(note.frame)))];
          const vibration = (distance: number) => {
            const d = Math.abs(distance);
            const falloff = Math.pow(0.5, d / 380);
            let displacement = 0;
            for (const strikeAge of ages) {
              const dent = Math.exp(-((d / 28) ** 2) - strikeAge / 1.25);
              const localAge = strikeAge - d / speed;
              let oscillation = 0;
              if (localAge > 0) {
                oscillation = -Math.sin(2 * Math.PI * localAge / period)
                  * Math.exp(-localAge / decay) * falloff;
              }
              displacement += press * (dent + oscillation);
            }
            // Compress overlapping strikes gently on fast notes.
            return 32 * Math.tanh(displacement / 32);
          };
          const stringAtStrike = vibration(0);
          const malletOffset = age === 0 ? stringAtStrike : age < 3 ? Math.min(0, stringAtStrike) : 0;
          return <g key={lane.hand}>
            <path d={hillPath(lane.base,lane.height,focusX,sx,sy,vibration)} fill="none"
              stroke="#fff" strokeOpacity={0.88} strokeWidth={2.3*sx}
              style={{filter:`drop-shadow(0 0 ${6*sx}px #e5d9ff70)`}}/>
            <g transform={`translate(${focusX*sx} ${cy}) scale(${sx} ${sy})`}>
              <g transform={`translate(0 ${32 * Math.tanh(press / 32)})`}>
                {ages.filter(strikeAge => strikeAge < cottonStrikeFrames).map(strikeAge =>
                  <CottonStrike key={frame - strikeAge} age={strikeAge} strength={isTreble ? 0.92 : 1.12} />)}
              </g>
              <StringMallet angle={angle} compression={malletOffset} color={buttonColor} bass={!isTreble}/>
            </g>
          </g>;
        }
        return <g key={i}>
          <defs>
            <radialGradient id={`button-face-${i}`}><stop offset="0" stopColor={isTreble?'#d2baff':'#ffb679'} stopOpacity={0.22+0.17*breathe+0.13*hit}/><stop offset="0.52" stopColor={isTreble?'#30213e':'#5c2a19'} stopOpacity="0.92"/><stop offset="1" stopColor={isTreble?'#110d18':'#160d0b'}/></radialGradient>
            <linearGradient id={`button-keys-${i}`} x1="0" y1="1" x2="1" y2="0"><stop stopColor={buttonColor}/><stop offset="0.55" stopColor={isTreble?'#cfb3ff':'#ff9a46'}/><stop offset="1" stopColor={isTreble?'#f0e4ff':'#ffe0a8'}/></linearGradient>
          </defs>
          <path d={hillPath(lane.base,lane.height,focusX,sx,sy)} fill="none" stroke={`url(#flip-line-${lane.hand==='right'?'upper':'lower'})`} strokeWidth={2.3*sx}
            style={{filter:`drop-shadow(0 0 ${10*sx}px ${lane.hand==='right'?rightColor:accentColor})`}} />
          <circle cx={focusX*sx} cy={cy} r={(41+2*hit)*sx} fill={`url(#button-face-${i})`}
            stroke={buttonColor} strokeOpacity={0.48+0.22*hit} strokeWidth={1.1*sx}/>
          <g transform={`translate(${focusX*sx} ${cy}) scale(${keyScale*sx} ${keyScale*sy}) translate(-80 -80)`}
            style={{filter:`drop-shadow(0 0 ${3+5*hit}px ${buttonColor})`}}>
            {[0,1,2].map((key) => <rect key={key} x={33+32*key} y={48} width={30} height={72}
              fill={buttonColor} fillOpacity={0.025+0.09*(1+Math.sin(frame/8-key*1.2-i))/2+0.11*hit} />)}
            <rect x="32" y="47" width="96" height="74" rx="7" fill="none" stroke={`url(#button-keys-${i})`} strokeWidth="2.6"/>
            <path d="M64 48v72M96 48v72" stroke={`url(#button-keys-${i})`} strokeWidth="2" opacity="0.84"/>
            <rect x="57" y={47+2*hit} width="14" height="39" rx="2" fill={isTreble?'#1a1225':'#23120e'} stroke={isTreble?'#dcc5ff':'#ffac6f'} strokeWidth="1.4"/>
            <rect x="89" y={47+2*hit} width="14" height="39" rx="2" fill={isTreble?'#1a1225':'#23120e'} stroke={isTreble?'#dcc5ff':'#ffac6f'} strokeWidth="1.4"/>
          </g>
        </g>;
      })}
    </svg>
    <div style={{position:'absolute',left:90*sx,right:90*sx,bottom:45*sy,height:3*sy,
      background:`linear-gradient(90deg,${rightColor}44,${leftColor}44)`}}>
      <div style={{position:'relative',height:'100%',width:`${progress*100}%`,background:`linear-gradient(90deg,${rightColor},${leftColor})`,
        boxShadow:`0 0 ${12*sx}px ${rightColor}99,0 0 ${12*sx}px ${leftColor}99`}}>
        <div style={{position:'absolute',right:-3*sx,top:-2*sy,width:7*sx,height:7*sy,borderRadius:'50%',
          background:leftColor,boxShadow:`0 0 ${9*sx}px ${leftColor}`}} />
      </div>
    </div>
    <div style={{position:'absolute',left:90*sx,bottom:66*sy,font:`${16*sx}px Arial`,letterSpacing:3*sx,
      background:`linear-gradient(90deg,${rightColor},${leftColor})`,backgroundClip:'text',WebkitBackgroundClip:'text',color:'transparent'}}>AI有谱 / JIANPU MOTION</div>
    <div style={{position:'absolute',right:(avatarSrc?330:90)*sx,bottom:66*sy,font:`${16*sx}px Arial`,letterSpacing:2*sx,color:'#c3a18e'}}>01—{String(totalMeasures).padStart(2, '0')}</div>
    {avatarSrc && <div style={{position:'absolute',right:65*sx,bottom:46*sy,width:220*sx,height:(220*832/928)*sy,zIndex:400,pointerEvents:'none'}}>
      <Loop durationInFrames={Math.round(fps*10)}>
        <OffthreadVideo src={staticFile(avatarSrc)} transparent muted style={{width:'100%',height:'100%',objectFit:'contain'}} />
      </Loop>
    </div>}
  </div>;
};
