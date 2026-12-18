import React, { useState } from 'react';
import { PlaybackProfiles } from './PlaybackProfiles.jsx';
import { standard, migrateEQ } from '../../shared/playback/engine-options.mjs';
import { remember, readPref } from '../../shared/playback/playback.mjs';
export function EngineControls({ p }) {
  const d = p.audio,
    [msg, set] = useState(''),
    [loop, mark] = useState(d.loop),
    [devices, outputs] = useState([]),
    [saved, save] = useState(() => readPref('savedEQ', null));
  const update = (key, value) => p.tune({ ...p.fx, [key]: value });
  const change = (v) => {
    d.setLoop(v);
    mark(v);
  };
  const a = loop?.id === p.current.id ? loop.a : null;
  const label = (n) => (n == null ? '—' : n.toFixed(1) + 's');
  return (
    <div className="kmStudio">
      <PlaybackProfiles {...{ p, a, loop, change }} />
      <p>
        {p.route?.title || p.current.title} ·{' '}
        {p.route?.quality && typeof p.route.quality === 'string'
          ? p.route.quality
          : p.current.quality?.bitrate
            ? p.current.quality.bitrate + ' kbps'
            : typeof p.current.quality === 'string'
              ? p.current.quality
              : p.current.format}
        {d.ctx?.sampleRate && !d.current?.direct
          ? ' · 输出 ' + d.ctx.sampleRate / 1000 + ' kHz'
          : ''}
      </p>
      <div className="kmTools">
        <button
          className="soft"
          onClick={() => {
            remember('savedEQ', p.eq);
            save(p.eq);
          }}
        >
          保存我的均衡器
        </button>
        {saved && (
          <button className="soft" onClick={() => p.setEQ(migrateEQ(saved))}>
            套用我的预设
          </button>
        )}
      </div>
      <div className="effectTitle">
        播放控制 <small>{p.fx.rate} ×</small>
      </div>
      <div className="presetLine">
        {[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => (
          <button
            key={v}
            aria-pressed={v === p.fx.rate}
            onClick={() => update('rate', v)}
          >
            {v}×
          </button>
        ))}
      </div>
      <div className="kmTools">
        <button
          className="soft"
          onClick={() => change({ id: p.current.id, a: d.time })}
        >
          A 起点 {label(a)}
        </button>
        <button
          className="soft"
          disabled={a == null}
          onClick={() =>
            d.time > a + 0.5
              ? change({ ...loop, b: d.time })
              : set('终点需晚于起点至少半秒')
          }
        >
          B 终点 {label(a == null ? null : loop.b)}
        </button>
        <button onClick={() => change(null)}>清除循环</button>
      </div>
      {[
        ['balance', '左右平衡', -1, 1, 0.05],
        ['width', '立体声宽度', 0, 150, 5],
        ['intro', '跳过片头', 0, 90, 1],
        ['outro', '跳过片尾', 0, 90, 1],
      ].map(([key, name, min, max, step]) => (
        <label className="kmSlider" key={key}>
          {name}
          <input
            type="range"
            min={min}
            max={max}
            step={step}
            value={p.fx[key]}
            onChange={(e) => update(key, e.target.valueAsNumber)}
          />
          <output>
            {p.fx[key]}
            {key === 'width' ? '%' : key === 'balance' ? '' : ' 秒'}
          </output>
        </label>
      ))}
      <label className="switch">
        <input
          type="checkbox"
          checked={p.fx.gain}
          onChange={(e) => update('gain', e.target.checked)}
        />
        ReplayGain · 读取本地歌曲响度标签
      </label>
      <div className="kmTools">
        <button className="soft" onClick={() => p.tune(standard)}>
          重置播放控制
        </button>
        {globalThis.AudioContext && 'setSinkId' in AudioContext.prototype && (
          <button
            className="soft"
            onClick={async () => {
              try {
                const list = await navigator.mediaDevices.enumerateDevices();
                outputs(
                  list.filter((v) => v.kind === 'audiooutput' && v.deviceId),
                );
                set(
                  list.some((v) => v.kind === 'audiooutput' && v.deviceId)
                    ? '可选择浏览器已授权的设备'
                    : '未发现浏览器已授权的输出设备，当前沿用系统默认',
                );
              } catch {
                set('浏览器未授权输出设备');
              }
            }}
          >
            选择输出设备
          </button>
        )}
      </div>
      {devices.length > 0 && (
        <select
          aria-label="输出设备"
          onChange={async (e) => {
            try {
              await d.outputTo(e.target.value);
              p.applySink();
              set('已切换音频输出');
            } catch {
              set('无法切换此设备');
            }
          }}
        >
          <option value="">系统默认</option>
          {devices.map((v, i) => (
            <option value={v.deviceId} key={v.deviceId}>
              {v.label || '设备 ' + (i + 1)}
            </option>
          ))}
        </select>
      )}
      <p role="status">{msg}</p>
      <p>
        片头从下次播放起生效。变速使用浏览器保调播放。直连音源不支持声场与均衡器，外部播放器独立控制。
      </p>
    </div>
  );
}
