import React, { useState } from 'react';
import { readPref, remember } from '../../shared/playback/playback.mjs';
import { settings, standard } from '../../shared/playback/engine-options.mjs';
const profiles = [
  ['专辑连播', 0, 1, 100, false],
  ['夜间轻听', 5, 1, 85, true],
  ['跟唱练习', 0, 0.85, 100, false],
  ['电台漫游', 3, 1, 110, true],
];
export function PlaybackProfiles({ p, a, loop, change }) {
  const id = p.current.id;
  const [saved, keep] = useState(() => readPref('practice', []));
  const [custom, save] = useState(() => readPref('playerPreset', null));
  function apply(fx, fade, level) {
    change(null);
    p.tune(settings(fx));
    p.setFade(fade);
    p.level(level);
    p.preloadNext(true);
  }
  function store(next) {
    keep(next);
    remember('practice', next);
  }
  return (
    <div className="kmProfiles">
      <div className="effectTitle">
        播放场景{' '}
        <small>
          {p.fx.rate}× · {p.fade ? p.fade + ' 秒交叉淡化' : '无缝优先'} ·{' '}
          {p.fx.gain ? '开启响度校正' : '原始响度'}
        </small>
      </div>
      <div className="presetLine">
        {profiles.map(([name, fade, rate, width, gain]) => (
          <button
            key={name}
            onClick={() =>
              apply({ ...standard, rate, width, gain }, fade, gain)
            }
          >
            {name}
          </button>
        ))}
        <button
          onClick={() => {
            const v = { fx: p.fx, fade: p.fade, level: p.leveling, eq: p.eq };
            remember('playerPreset', v);
            save(v);
          }}
        >
          保存当前场景
        </button>
        {custom && (
          <button
            onClick={() => {
              apply(custom.fx, custom.fade, custom.level);
              p.setEQ(custom.eq);
            }}
          >
            应用我的场景
          </button>
        )}
      </div>
      <details className="kmPractice">
        <summary>
          本曲练习片段 · {saved.filter((t) => t.id === id).length}
        </summary>
        <div className="kmTools">
          <button
            className="soft"
            disabled={a == null || !(loop?.b > a)}
            onClick={() =>
              store(
                [
                  { id, a, b: loop.b },
                  ...saved.filter((t) => t.id !== id || t.a !== a),
                ].slice(0, 120),
              )
            }
          >
            保存当前 AB 循环
          </button>
          <button
            className="soft"
            disabled={!(p.duration > 1)}
            onClick={() => {
              const start = Math.max(0, Math.min(p.audio.time, p.duration - 1));
              change({ id, a: start, b: Math.min(p.duration, start + 10) });
              p.seek(start);
            }}
          >
            循环接下来 10 秒
          </button>
        </div>
        {saved
          .filter((t) => t.id === id)
          .map((t) => (
            <div className="kmTools" key={t.a}>
              <button
                className="soft"
                onClick={() => {
                  change(t);
                  p.seek(t.a);
                }}
              >
                {t.a.toFixed(1)} — {t.b.toFixed(1)} 秒 · 启用循环
              </button>
              <button onClick={() => store(saved.filter((x) => x !== t))}>
                移除片段
              </button>
            </div>
          ))}
      </details>
    </div>
  );
}
