import React, { useState } from 'react';
import { Poster } from './LyricPoster.jsx';
import { assignVoices } from '../../shared/lyrics/voices.mjs';
import { activeLine } from '../../shared/lyrics/lyric-edit.mjs';
import { clock } from '../ui/Controls.jsx';

function Timeline({
  draft,
  index,
  select,
  replace,
  duration,
  offset,
  seek,
  patch,
}) {
  const [end, extend] = useState(null),
    [undo, remember] = useState(null),
    [note, say] = useState('');
  const last = Math.max(index, Math.min(end ?? index, draft.length - 1));
  const time = draft[index].time;
  const length = Math.max(1, duration || 0, ...draft.map((l) => l.time || 0));
  const synced = draft.every((l) => Number.isFinite(l.time));
  function jump(i) {
    select(i);
    extend(null);
    say('');
    if (draft[i].time != null) seek(Math.max(0, draft[i].time - offset));
  }
  function apply(role) {
    const next = assignVoices(draft, index, last, role);
    const changed = next.filter(
      (l, i) => !!l.bg !== !!draft[i].bg || !!l.duet !== !!draft[i].duet,
    ).length;
    if (!changed) {
      say('没有需要更新的声部');
      return;
    }
    remember({ draft, next });
    replace(next);
    say('已调整 ' + changed + ' 行，保存并应用后生效');
  }
  const start = Math.max(0, Math.min(index - 2, draft.length - 5));
  return (
    <>
      {synced && (
        <div className="auRail">
          <svg
            viewBox="0 0 1000 44"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            {draft.map((l, i) => (
              <rect
                key={i}
                x={(l.time / length) * 997}
                y={l.bg ? 30 : l.duet ? 17 : 2}
                width="3"
                height="12"
                fill={
                  i >= index && i <= last
                    ? 'white'
                    : l.bg
                      ? '#a3afff'
                      : l.duet
                        ? '#ffbb85'
                        : '#52dbbe'
                }
              />
            ))}
          </svg>
          <input
            aria-label="按时间选行"
            type="range"
            min={0}
            max={length}
            step={0.01}
            value={time}
            onChange={(e) => jump(activeLine(draft, +e.target.value))}
            onKeyDown={(e) => {
              if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
                e.preventDefault();
                jump(
                  Math.max(
                    0,
                    Math.min(
                      index + (e.key === 'ArrowLeft' ? -1 : 1),
                      draft.length - 1,
                    ),
                  ),
                );
              }
            }}
          />
        </div>
      )}
      <div className="auWindow">
        {draft.slice(start, start + 5).map((l, j) => (
          <button
            key={start + j}
            aria-pressed={start + j === index}
            onClick={() => jump(start + j)}
          >
            <small>{start + j + 1}</small>
            <span>{l.time == null ? '—' : clock(l.time)}</span>
            <b>{l.bg ? '和声' : l.duet ? 'B' : 'A'}</b>
            <span>{l.text}</span>
          </button>
        ))}
      </div>
      <div className="kmTools">
        {time != null && (
          <>
            当前行 {time.toFixed(2)} s{' '}
            {[-0.1, 0.1].map((d) => (
              <button
                key={d}
                disabled={
                  time + d < (draft[index - 1]?.time ?? 0) ||
                  time + d > (draft[index + 1]?.time ?? length)
                }
                onClick={() => patch({ time: +(time + d).toFixed(3) })}
              >
                {d < 0 ? '提前' : '延后'} 0.1 s
              </button>
            ))}
          </>
        )}
        <button
          disabled={!undo || undo.next !== draft}
          onClick={() => {
            replace(undo.draft);
            remember(null);
            say('已撤销声部调整');
          }}
        >
          撤销声部调整
        </button>
      </div>
      <div className="kmTools">
        第 {index + 1} 行至
        <select
          aria-label="结束行"
          value={last}
          onChange={(e) => extend(+e.target.value)}
        >
          {draft.slice(index).map((l, j) => (
            <option key={j} value={j + index}>
              第 {j + index + 1} 行
            </option>
          ))}
        </select>
        <button
          onClick={() => {
            select(0);
            extend(draft.length - 1);
          }}
        >
          选择全部
        </button>
        {Object.entries({
          left: '左声部 A',
          right: '右声部 B',
          harmony: '设为和声',
          alternate: '交替对唱',
          mark: '按标记识别',
        }).map(([k, label]) => (
          <button
            key={k}
            disabled={k === 'alternate' && last === index}
            onClick={() => apply(k)}
          >
            {label}
          </button>
        ))}
      </div>
      <small role="status">
        {note ||
          '选择歌词行可试听。支持识别行首的男、女、A、B、和声等标记，保留原文。'}
      </small>
    </>
  );
}
export function LyricExtras(props) {
  return [
    [Timeline, '时间轴与声部'],
    [Poster, '歌词海报'],
  ].map(([Content, title]) => (
    <Section key={title} title={title}>
      <Content {...props} />
    </Section>
  ));
}
function Section({ title, children }) {
  const [open, set] = useState(false);
  return (
    <details className="auSection" onToggle={(e) => set(e.currentTarget.open)}>
      <summary>{title}</summary>
      {open && children}
    </details>
  );
}
