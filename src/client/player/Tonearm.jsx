import React from 'react';
import { useStore } from 'zustand';
export function Tonearm({ clock, duration }) {
  const step = useStore(clock, (s) =>
    Math.floor(
      100 * Math.min(1, (s.position || 0) / Math.max(1, duration || 0)),
    ),
  );
  return (
    <svg
      viewBox="0 0 110 290"
      className="kmArm"
      aria-hidden="true"
      style={{ '--needle': -12 + step * 0.1 + 'deg' }}
    >
      <defs>
        <linearGradient id="kmSteel" x1="0" y1=".5" x2="1" y2=".5">
          <stop stopColor="#455365" />
          <stop offset=".45" stopColor="#f4fbfb" />
          <stop offset=".7" stopColor="#b7c7d6" />
          <stop offset="1" stopColor="#596577" />
        </linearGradient>
      </defs>
      <circle
        cx="62"
        cy="42"
        r="34"
        fill="#15212a"
        stroke="#8294a0"
        strokeWidth="3"
      />
      <path
        d="M62 24V189 Q62 205 48 222L28 246"
        fill="none"
        stroke="#071017"
        strokeWidth="15"
      />
      <path
        d="M62 24V189 Q62 205 48 222L28 246"
        fill="none"
        stroke="url(#kmSteel)"
        strokeWidth="10"
      />
      <circle cx="62" cy="42" r="21" fill="url(#kmSteel)" />
      <circle cx="62" cy="42" r="12" fill="#101820" />
      <g transform="rotate(38 28 246)">
        <rect
          x="15"
          y="225"
          width="26"
          height="48"
          rx="5"
          fill="#192a33"
          stroke="#a5b7bd"
        />
        <rect x="19" y="257" width="18" height="10" rx="2" fill="var(--mint)" />
      </g>
    </svg>
  );
}
