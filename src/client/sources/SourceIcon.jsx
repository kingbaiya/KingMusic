import React from 'react';
import { Music2, Blocks } from 'lucide-react';

// Small local marks keep the player independent of remote icon services.
const marks = {
  netease: (
    <>
      <circle cx="12" cy="12" r="11" fill="#ef353d" />
      <path
        d="M15.7 6.2C13.6 4.6 10.5 6 10.9 9l1.5 5.1c.6 2.1 3.6 1.9 4.3-.2.9-2.8-1.7-5.7-5.1-5.2a5.4 5.4 0 1 0 6 7.8M12.5 14c.3-1.7-1.3-2.2-2.2-1.2-1.2 1.6.4 3.8 2.3 3.5"
        fill="none"
        stroke="white"
        strokeWidth="1.65"
        strokeLinecap="round"
      />
    </>
  ),
  qq: (
    <>
      <circle cx="12" cy="12" r="11" fill="#ffdb40" />
      <path
        d="M11 13V5c4.8.4 8.7 4.1 7.4 9.2L15 10.8v4.5c0 4.5-8.7 6.6-9.2 2.1C5.5 14.8 8.4 13 11 13"
        fill="#04b979"
      />
      <path d="M15 10.8l3.4 3.4L15 16.3z" fill="#079b68" />
    </>
  ),
  kugou: (
    <>
      <circle cx="12" cy="12" r="11" fill="#1688f8" />
      <path
        d="M8.5 6.5 6.4 17.7M17.6 6.5l-7.5 5.4 5.5 5.8"
        stroke="white"
        strokeWidth="2.8"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </>
  ),
  kuwo: (
    <>
      <circle cx="12" cy="12" r="11" fill="#ffd347" />
      <path
        d="M5.4 14v-2.5a6.6 6.6 0 1 1 13.2 0V14M6.2 12v3m11.6-3v3"
        fill="none"
        stroke="#231e23"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <path
        d="M12 14v-5l3.7 1.7v2L14 12v4.2c0 3.2-5.8 3.5-5.5.5.2-1.8 1.9-2.4 3.5-2.7"
        fill="#231e23"
      />
    </>
  ),
  migu: (
    <>
      <circle cx="12" cy="12" r="11" fill="#ed4289" />
      <path
        d="M5.4 15.8 8 8.2l4 5.5 4-5.5 2.6 7.6"
        fill="none"
        stroke="white"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
  sy: (
    <>
      <circle cx="12" cy="12" r="11" fill="#157eaf" />
      <path
        d="M5 13q2-9 5 0t5 0 4-3M7 7l8-2"
        stroke="white"
        fill="none"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </>
  ),
  ql: (
    <>
      <circle cx="12" cy="12" r="11" fill="#438587" />
      <path
        d="M17 6C7 6 5 11 8 16S18 17 17 6ZM6 19l7-8"
        stroke="white"
        strokeWidth="1.7"
        strokeLinecap="round"
        fill="none"
      />
    </>
  ),
  gd: (
    <>
      <circle cx="12" cy="12" r="11" fill="#7863dc" />
      <path
        d="M10.4 9A3.5 4.2 0 1 0 10.4 15V12H8.6M13.5 8h1a4 4 0 0 1 0 8h-1z"
        fill="none"
        stroke="white"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </>
  ),
};

export function SourceIcon({ source, size = 23 }) {
  if (source === 'community' || source?.startsWith('lx'))
    return <Blocks aria-hidden="true" size={size} color="#82dbcd" />;
  if (!Object.hasOwn(marks, source))
    return <Music2 aria-hidden="true" size={size} />;
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
    >
      {marks[source]}
    </svg>
  );
}
