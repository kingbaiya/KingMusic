import React from 'react';

// A fixed seed keeps the skyline still when the feed refreshes.
let seed = 391;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function ridge(points, roughness, trees = false) {
  let path = 'M0 232';
  for (let i = 1; i < points.length; i++) {
    const [a, b] = points[i - 1],
      [x, y] = points[i];
    for (let j = a; j < x; j += 3) {
      const h = Math.round(
        b + ((y - b) * (j - a)) / (x - a) + (random() - 0.5) * roughness,
      );
      path += 'L' + j + ' ' + h;
      if (trees && random() > 0.24) {
        const n = Math.round(2 + random() * (158 - h) * 0.43);
        path += 'l1 -' + n + ' 2 ' + n;
      }
    }
  }
  return path + 'L1200 ' + points.at(-1)[1] + 'V232Z';
}
const peaks = [
  ridge(
    [
      [0, 80],
      [350, 70],
      [465, 114],
      [566, 74],
      [615, 100],
      [693, 68],
      [772, 114],
      [826, 102],
      [895, 123],
      [963, 91],
      [1001, 108],
      [1088, 54],
      [1200, 116],
    ],
    5,
  ),
  ridge(
    [
      [0, 90],
      [385, 88],
      [467, 66],
      [577, 115],
      [630, 94],
      [690, 131],
      [745, 108],
      [849, 148],
      [959, 116],
      [1004, 129],
      [1140, 74],
      [1200, 64],
    ],
    4,
  ),
  ridge(
    [
      [0, 130],
      [400, 80],
      [481, 112],
      [567, 109],
      [638, 137],
      [717, 132],
      [803, 151],
      [928, 151],
      [1007, 135],
      [1051, 138],
      [1107, 113],
      [1200, 74],
    ],
    3,
    true,
  ),
  ridge(
    [
      [0, 43],
      [350, 104],
      [506, 129],
      [571, 151],
      [658, 154],
      [717, 163],
      [757, 167],
      [779, 170],
      [788, 195],
      [816, 230],
      [944, 230],
      [959, 208],
      [975, 190],
      [981, 177],
      [989, 168],
      [1058, 159],
      [1115, 152],
      [1200, 128],
    ],
    2,
    false,
  ),
];
const sky = Array.from({ length: 134 }, (_, i) => (
  <circle
    key={i}
    cx={random() * 1200}
    cy={random() * 126}
    r={0.24 + random() * 0.85}
    opacity={random() * 0.7 + 0.25}
  />
));
const glints = Array.from({ length: 110 }, (_, i) => {
  const y = random() * 71;
  const x = 862 + (random() - 0.5) * (y * 3 + 38);
  return (
    <rect
      key={i}
      x={x}
      y={149 + y}
      width={random() * 24 + 2}
      height={0.45 + random() * 0.94}
      rx="1"
      opacity={0.08 + random() * 0.54}
    />
  );
});
export default React.memo(function Nightscape() {
  return (
    <div className="vNight" aria-hidden="true">
      <svg viewBox="0 0 1200 220" preserveAspectRatio="none" fill="white">
        {sky}
        <path d="M657 54l82 -36 -80 37M1028 31l46 -20 -45 21" opacity=".76" />
      </svg>
      <div className="vMoon" />
      <svg viewBox="0 0 1200 220" preserveAspectRatio="none">
        <defs>
          <linearGradient id="vLake" x2="0%" y2="100%">
            <stop stopColor="var(--mint)" stopOpacity=".68" />
            <stop offset=".23" stopColor="var(--mint)" stopOpacity=".34" />
            <stop offset="1" stopColor="#081624" />
          </linearGradient>
          <linearGradient id="vFar" x2="0%" y2="100%">
            <stop stopColor="#112a45" />
            <stop offset=".52" stopColor="#122539" stopOpacity=".15" />
          </linearGradient>
        </defs>
        <path d={peaks[0]} fill="url(#vFar)" />
        <path d={peaks[1]} fill="#103046" opacity=".64" />
        <path d={peaks[2]} fill="#0c2334" />
        <path d="M0 148H1200V220H0Z" fill="url(#vLake)" />
        <g fill="#defff9">{glints}</g>
        <path fill="#071523" d={peaks[3]} />
        <path
          d="M784 178h29l-6 4h-18z M796 148v28h-11z M798 144q11 17 13 31h-13z"
          fill="#081a27"
        />
        <path d="M787 185h23m-18 3h12m-10 3h13" stroke="#082533" opacity=".7" />
      </svg>
    </div>
  );
});
