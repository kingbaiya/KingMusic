import React, { useRef, useState, useLayoutEffect } from 'react';
import { posterRows } from '../../shared/lyrics/voices.mjs';
import { colors } from '../ui/palette.mjs';
import { Download } from 'lucide-react';
function draw(
  canvas,
  track,
  lines,
  { palette = 0, height = 1200, translation = true, roman = false } = {},
) {
  const ctx = canvas.getContext('2d');
  canvas.width = 1200;
  canvas.height = height;
  const [top, sky, sun, ridge, base] = colors[palette];
  const wash = ctx.createRadialGradient(993, 151, 22, 980, 195, 1050);
  wash.addColorStop(0, sky);
  wash.addColorStop(0.46, top);
  wash.addColorStop(1, '#0a111e');
  ctx.fillStyle = wash;
  ctx.fillRect(0, 0, 1200, height);
  ctx.fillStyle = sun;
  ctx.beginPath();
  ctx.arc(989, 148, 80, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#ffffff89';
  for (let i = 0; i < 110; i++)
    ctx.fillRect((i * 237.6) % 1200, (i * i * 93.2) % height, i % 4, i % 4);
  for (let i = 0; i < 5; i++) {
    ctx.beginPath();
    for (let x = 0; x <= 1200; x += 3)
      ctx.lineTo(
        x,
        height -
          122 +
          25 * i +
          40 * Math.sin(x / 197 + i * 0.8) -
          80 * Math.pow(x / 1200, 3),
      );
    ctx.lineTo(1200, height);
    ctx.lineTo(0, height);
    ctx.closePath();
    ctx.fillStyle = (i < 2 ? ridge : base) + (i === 4 ? 'ff' : '75');
    ctx.fill();
  }
  ctx.fillStyle = sky;
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText('KingMusic', 88, 114);
  ctx.fillRect(88, height - 148, 62, 5);
  ctx.font = '36px sans-serif';
  ctx.fillStyle = 'white';
  ctx.fillText(track.title + '   /   ' + track.artist, 88, height - 73, 1020);
  for (let size = 72; size >= 24; size -= 2) {
    const rows = [];
    let used = 0;
    function wrap(s, bold) {
      if (!s) return;
      const px = bold ? size : Math.max(20, Math.floor(size * 0.54));
      ctx.font = (bold ? 'bold ' : '') + px + 'px sans-serif';
      function row(text) {
        rows.push({
          text,
          font: ctx.font,
          color: bold ? 'white' : '#c4d8de',
          y: used + px,
        });
        used += px * 1.45;
      }
      let buffer = '';
      for (const ch of s) {
        if (ch === '\n' || ctx.measureText(buffer + ch).width > 1010) {
          row(buffer);
          buffer = '';
        }
        if (ch !== '\n') buffer += ch;
      }
      row(buffer);
    }
    for (const line of lines) {
      if (roman) wrap(line.roman, false);
      wrap(line.text, true);
      if (translation) wrap(line.translation, false);
      used += size * 0.32;
    }
    if (used > height - 412) continue;
    for (const row of rows) {
      ctx.fillStyle = row.color;
      ctx.font = row.font;
      ctx.fillText(row.text, 88, (height - used) / 2 + 14 + row.y);
    }
    return;
  }
  throw Error('文字太多，试试竖版或减少行数');
}
function exportImage(canvas, track, download) {
  return new Promise((resolve, reject) =>
    canvas.toBlob((blob) => {
      if (!blob) return reject(Error('图片导出失败'));
      download(blob, track.title + ' - 歌词.png');
      resolve();
    }, 'image/png'),
  );
}
export function quoteCard(track, line, download) {
  const canvas = document.createElement('canvas');
  draw(canvas, track, [line]);
  return exportImage(canvas, track, download);
}
export function Poster({ draft, index, select, track, download, run }) {
  const [palette, choose] = useState(0),
    [height, resize] = useState(1200),
    [count, setCount] = useState(3);
  const [translation, translate] = useState(true),
    [roman, read] = useState(false);
  const canvas = useRef(null),
    [error, report] = useState('');
  useLayoutEffect(() => {
    try {
      draw(canvas.current, track, posterRows(draft, index, count), {
        palette,
        height,
        translation,
        roman,
      });
      report('');
    } catch (e) {
      report(e.message);
    }
  }, [draft, index, count, track, palette, height, translation, roman]);
  const max = Math.min(draft.length - index, 6);
  return (
    <div className="auPoster">
      <canvas hidden={!!error} ref={canvas} aria-label="歌词海报预览" />
      {error && <p role="alert">{error}</p>}
      <div className="auSettings">
        <label>
          起始行
          <select value={index} onChange={(e) => select(+e.target.value)}>
            {draft.map((l, i) => (
              <option key={i} value={i}>
                {i + 1} · {l.text.slice(0, 42)}
              </option>
            ))}
          </select>
        </label>
        <div className="kmTools">
          <label>
            行数{' '}
            <select
              value={Math.min(count, max)}
              onChange={(e) => setCount(+e.target.value)}
            >
              {Array.from({ length: max }, (_, i) => (
                <option key={i}>{i + 1}</option>
              ))}
            </select>
          </label>
          <select
            aria-label="海报比例"
            value={height}
            onChange={(e) => resize(+e.target.value)}
          >
            <option value="1200">方形 1∶1</option>
            <option value="1600">竖版 3∶4</option>
            <option value="900">横版 4∶3</option>
          </select>
        </div>
        <div className="kmTools">
          {['潮汐', '晚霞', '暮蓝'].map((title, i) => (
            <button
              key={title}
              aria-pressed={palette === i}
              onClick={() => choose(i)}
            >
              <i style={{ background: colors[i][1] }} />
              {title}
            </button>
          ))}
        </div>
        <div className="kmTools">
          {[
            ['译文', translation, translate],
            ['注音', roman, read],
          ].map(([title, val, set]) => (
            <label key={title}>
              <input type="checkbox" checked={val} onChange={() => set(!val)} />
              {title}
            </label>
          ))}
        </div>
        <small>译文和注音取自所选歌词版本，缺失时留空。</small>
        <button
          disabled={!!error}
          className="primary"
          onClick={() =>
            run(() => exportImage(canvas.current, track, download))
          }
        >
          <Download size={15} />
          下载海报
        </button>
      </div>
    </div>
  );
}
