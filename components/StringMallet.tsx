import React from 'react';

/** SVG artwork in strike-local coordinates. The head touches (0, 0) at zero rotation. */
export const StringMallet: React.FC<{
  angle?: number; compression?: number; color?: string; bass?: boolean;
}> = ({angle = 0, compression = 0, color = '#b895ff', bass = false}) => (
  <g transform={`translate(0 ${compression}) scale(${bass ? 1.05 : 0.94}) rotate(${angle} 44 -24)`}>
    <path d="M6 -12 L44 -24" stroke="#c5b5bd" strokeWidth="3" strokeLinecap="round" opacity=".77"/>
    <circle cy="-10.5" r="10.5" fill={color}/>
  </g>
);
