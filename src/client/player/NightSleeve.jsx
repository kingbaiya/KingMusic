// A scalable sleeve for songs without artwork. Paths remain sharp at any zoom.
import React from 'react';
export const NightSleeve = React.memo(function NightSleeve({ id }) {
  const uid = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const seed = Array.from(String(id)).reduce(
    (v, c) => (31 * v + c.charCodeAt(0)) >>> 0,
    0,
  );
  const phase = seed % 9;
  return (
    <svg
      viewBox="0 0 480 480"
      className="cover kmNight"
      aria-hidden="true"
      style={{ filter: 'hue-rotate(' + ((seed % 62) - 24) + 'deg)' }}
    >
      <defs>
        <linearGradient id={uid + 'Sky'} x2="0%" y2="100%">
          <stop stopColor="#081624" />
          <stop offset=".38" stopColor="#1a5665" />
          <stop offset=".64" stopColor="#87d4b8" />
          <stop offset="1" stopColor="#132234" />
        </linearGradient>
        <radialGradient id={uid + 'Halo'}>
          <stop stopColor="#bcffe9" stopOpacity=".48" />
          <stop offset="1" stopColor="#65efcd" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={uid + 'Moon'} x2="0%" y2="100%">
          <stop stopColor="#fff9de" />
          <stop offset="1" stopColor="#ffedbf" stopOpacity=".65" />
        </linearGradient>
        <linearGradient id={uid + 'Lake'} x2="0%" y2="100%">
          <stop stopColor="#204758" />
          <stop offset="1" stopColor="#0c1727" />
        </linearGradient>
      </defs>
      <rect width="480" height="480" fill={'url(#' + uid + 'Sky)'} />
      <circle cx="289" cy="205" r="200" fill={'url(#' + uid + 'Halo)'} />
      {Array.from({ length: 84 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 181 + seed) % 480}
          cy={(i * i * 23 + i * 31 + phase) % 189}
          r={i % 7 === 0 ? 1.1 : 0.55}
          fill="#fff"
          opacity={0.25 + (i % 6) * 0.09}
        />
      ))}
      <circle cx="289" cy="205" r="69" fill={'url(#' + uid + 'Moon)'} />
      {['#498884', '#306d73', '#225363', '#163949', '#0c2637'].map(
        (color, i) => {
          const y = 229 + 14 * i;
          return (
            <path
              key={i}
              fill={color}
              d={
                'M0 ' +
                (y - 28) +
                ' Q 50 ' +
                (y - 61 + i * 7) +
                ' 156 ' +
                (y + 7) +
                ' T 298 ' +
                (y + 10) +
                ' Q 378 ' +
                (y - 63 + i * 9) +
                ' 480 ' +
                (y - 45 + phase * i) +
                ' V325 H0Z'
              }
            />
          );
        },
      )}
      <path d="M0 299H480V480H0Z" fill={'url(#' + uid + 'Lake)'} />
      {Array.from({ length: 110 }, (_, i) => (
        <path
          key={i}
          stroke={i % 3 ? '#74b7b7' : '#ffd0a1'}
          opacity={0.5 - i * 0.004}
          strokeWidth={1 + i * 0.013}
          d={
            'M' +
            (290 + Math.sin(i * 8) * (15 + i * 0.6) - i * 0.23) +
            ' ' +
            (300 + i * 1.58) +
            'h' +
            (5 + ((i * 19) % 41))
          }
        />
      ))}
      <path
        d="M0 278Q25 282 108 320L185 333L44 345L0 352ZM480 325L369 350L417 358L317 395L480 392Z"
        fill="#0c2434"
      />
      <path d="M0 383Q85 422 181 437L360 480H0Z" fill="#091a28" />
      <image href="/icon.svg" x="31" y="29" width="33" height="33" />
    </svg>
  );
});
