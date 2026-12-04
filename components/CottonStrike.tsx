import React from 'react';

export const cottonStrikeFrames = 17;

const tufts = [
  {side: -1, drift: 76, rise: 33, size: 1, tilt: -19},
  {side: 1, drift: 39, rise: 51, size: 0.54, tilt: 27},
  {side: -1, drift: 117, rise: 14, size: 0.38, tilt: 18},
];

/** Cotton fibers released by a strike, drawn relative to the contact point. */
export const CottonStrike: React.FC<{age?: number; strength?: number}> = ({
  age = 0,
  strength = 1,
}) => {
  if (age < 0 || age >= cottonStrikeFrames) return null;
  const time = age / cottonStrikeFrames;
  const spread = 1 - (1 - time) ** 2;
  const fade = Math.min(1, age / 3) * (1 - time) ** 1.45;

  return <g opacity={fade}>
    {tufts.map(({side, drift, rise, size, tilt}) => {
      const x = side * drift * spread;
      const y = -rise * spread;
      const scale = size * strength * (0.54 + 0.72 * spread);
      return <g key={drift} transform={`translate(${x} ${y}) rotate(${tilt * spread}) scale(${scale})`}>
        <path
          d="M-19 3C-24 1-23-5-17-6C-18-12-10-15-6-11C-4-18 6-17 9-11C14-14 21-8 19-4C25-3 26 4 20 7C17 12 11 13 6 10C1 14-5 13-9 10C-14 12-20 8-19 3Z"
          fill="#e7dffb"
        />
        <path
          d="M-17 0C-19-3-15-7-11-5C-13-9-7-11-3-7C-2-13 6-14 8-8C11-11 17-7 16-3C23-1 20 5 15 5C11 9 7 7 5 6C1 10-4 8-7 6C-11 9-17 5-17 0Z"
          fill="#fffaf2"
        />
        <path
          d="M-26 5Q-21 9-14 7M-23-1Q-20-4-15-4M-6 13Q-1 15 5 12M15 8Q22 9 27 4M16-7Q20-9 24-5"
          fill="none" stroke="#f3ecff" strokeWidth="0.8" strokeLinecap="round" opacity="0.67"
        />
      </g>;
    })}
  </g>;
};
