import React, { useState } from 'react';
import { hz, neutral, tone } from '../../shared/playback/pro-tone.mjs';
import { readPref, remember } from '../../shared/playback/playback.mjs';
import { qualityText } from '../sources/quality-text.mjs';
import { request } from '../state/client.mjs';
import { EngineControls } from './EngineControls.jsx';
const styles = {
  '深夜 · 温和': [-3, -2, -1, 0, 1, 1, 0, -1, -2, -3],
  '器乐 · 空间': [1, 1, 0, -1, -2, -1, 0, 1, 2, 1],
  '播客 · 对白': [-5, -4, -2, -1, 0, 1, 2, 1, 0, -1],
  原声: hz.map(() => 0),
  '入耳式 · 柔和高频': [0, 0, 0, 0, 1, 1, 0, -2, -3, -2],
  '头戴式 · 清晰人声': [-2, -1, -1, -1, 0, 1, 2, 1, 0, 0],
  '开放式 · 低频补偿': [4, 3, 2, 1, 0, 0, 0, 0, 0, 0],
};
export function AudioLab({ p, say, own }) {
  const d = p.audio,
    t = p.route || p.current,
    [busy, spin] = useState(false),
    [counter, mark] = useState(''),
    [changed, show] = useState(0),
    [name, type] = useState(''),
    [custom, save] = useState(() => readPref('myTone', {}));
  const [target, setTarget] = useState(() => readPref('loudTarget', -16));
  const opts = d.proTone || neutral,
    result = readPref('meter:' + t.id, null);
  const set = (patch) => {
    d.setPro({ ...opts, ...patch });
    show((x) => x + 1);
  };
  function band(k, i, x) {
    const copy = [...(k === 'gain' ? p.eq : opts[k])];
    copy[i] = x;
    k === 'gain' ? p.setEQ(copy) : set({ [k]: copy });
  }
  const profile = () => ({
    eq: p.eq,
    pro: opts,
    width: p.fx.width,
    balance: p.fx.balance,
  });
  async function measure(items) {
    spin(true);
    let n = 0,
      fail = 0;
    for (const track of items) {
      mark(n + fail + 1 + ' / ' + items.length + '　' + track.title);
      try {
        const value = await request('/measure/' + track.id, {});
        remember('meter:' + track.id, value);
        n++;
        if (d.current?.track.id === track.id) d.updateLevel();
      } catch {
        fail++;
      }
    }
    mark('完成 ' + n + ' 首 · 失败 ' + fail + ' 首');
    spin(false);
    show((x) => x + 1);
  }
  const [devices, list] = useState([]);
  return (
    <>
      <section>
        <h2>输出与声场</h2>
        <div className="plusRow">
          <b className="plusGrow">
            {t.title} · {t.artist}
          </b>
          <small>
            {t.online
              ? [t.format, typeof t.quality === 'string' ? t.quality : ''].join(
                  ' ',
                )
              : qualityText(t, true)}
            　
            {d.current?.direct
              ? '直连通道，音效不可用'
              : d.ctx
                ? '输出 ' + d.ctx.sampleRate / 1000 + ' kHz'
                : ''}
          </small>
        </div>
        <p>
          以下均衡器和声场应用于 Web Audio
          通道。耳机预设按听感调节，可自行修改。
        </p>
        <div className="kmTools">
          {Object.keys(styles).map((k) => (
            <button
              key={k}
              onClick={() => {
                p.setEQ(styles[k]);
                set(neutral);
              }}
            >
              {k}
            </button>
          ))}
        </div>
        <div className="toneGrid">
          {[
            ['bass', '低音增强', 0, 8, 0.5],
            ['voice', '人声增强', 0, 8, 0.5],
            ['width', '立体声宽度', 0, 150, 1],
            ['balance', '左右平衡', -1, 1, 0.05],
          ].map(([k, label, min, max, step]) => (
            <label key={k}>
              {label}　{opts[k] ?? p.fx[k]}
              <input
                type="range"
                min={min}
                max={max}
                step={step}
                value={opts[k] ?? p.fx[k]}
                onChange={(e) =>
                  opts[k] != null
                    ? set({ [k]: +e.target.value })
                    : p.tune({ ...p.fx, [k]: +e.target.value })
                }
              />
            </label>
          ))}
        </div>
        <div className="kmTools">
          <label>
            本地响度目标{' '}
            <select
              value={target}
              onChange={(e) => {
                const n = Number(e.target.value);
                setTarget(n);
                remember('loudTarget', n);
                d.updateLevel();
              }}
            >
              {[-20, -18, -16, -14].map((n) => (
                <option value={n} key={n}>
                  {n} LUFS
                </option>
              ))}
            </select>
          </label>
          <button
            className="soft"
            aria-pressed={p.fx.gain}
            onClick={() => p.tune({ ...p.fx, gain: !p.fx.gain })}
          >
            响度校正 {p.fx.gain ? '开' : '关'}
          </button>
        </div>
        <p>目标应用于已在本机测量且没有嵌入增益标签的歌曲，保留峰值保护。</p>
        <h3>参数均衡器</h3>
        <div className="toneBands">
          {hz.map((n, i) => (
            <div key={n}>
              <small>
                {i === 0 ? '低架' : i === 9 ? '高架' : '峰值 ' + (i + 1)}
              </small>
              <input
                aria-label={'频率 ' + i}
                title="频率 Hz"
                type="number"
                min="20"
                max="20000"
                key={opts.frequency[i]}
                defaultValue={opts.frequency[i]}
                onBlur={(e) => band('frequency', i, +e.target.value)}
              />
              <input
                aria-label={'增益 ' + i}
                type="range"
                min="-10"
                max="10"
                step=".5"
                value={p.eq[i]}
                onChange={(e) => band('gain', i, +e.target.value)}
              />
              <small>{p.eq[i]} dB</small>
              {i > 0 && i < 9 && (
                <label>
                  Q
                  <input
                    type="number"
                    title="带宽 Q"
                    min=".1"
                    step=".05"
                    max="12"
                    key={'q' + opts.q[i]}
                    defaultValue={opts.q[i]}
                    onBlur={(e) => band('q', i, +e.target.value)}
                  />
                </label>
              )}
            </div>
          ))}
        </div>
        <div className="kmTools">
          <input
            value={name}
            onChange={(e) => type(e.target.value)}
            maxLength={32}
            placeholder="耳机或预设名称"
          />
          <button
            disabled={!name.trim()}
            onClick={() => {
              const next = { ...custom, [name.trim()]: profile() };
              save(next);
              remember('myTone', next);
            }}
          >
            保存预设
          </button>
          {Object.entries(custom).map(([k, x]) => (
            <button
              key={k}
              onClick={() => {
                p.setEQ(x.eq);
                set(tone(x.pro));
                p.tune({ ...p.fx, width: x.width, balance: x.balance });
              }}
            >
              {k}
            </button>
          ))}
        </div>
        <div className="kmTools">
          <button
            onClick={async () => {
              try {
                list(
                  (await navigator.mediaDevices.enumerateDevices()).filter(
                    (x) => x.kind === 'audiooutput' && x.deviceId,
                  ),
                );
              } catch {
                say('浏览器未能获取音频设备');
              }
            }}
          >
            读取输出设备
          </button>
          <select
            aria-label="音效输出设备"
            value={d.sink || ''}
            onChange={async (e) => {
              try {
                await d.outputTo(e.target.value);
                p.applySink();
                show((x) => x + 1);
              } catch {
                say('浏览器不支持或未授权此设备');
              }
            }}
          >
            <option value="">默认设备</option>
            {devices.map((x, i) => (
              <option value={x.deviceId} key={x.deviceId}>
                {x.label || '设备 ' + (i + 1)}
              </option>
            ))}
          </select>
          <button
            onClick={() => {
              remember('sinkProfile:' + (d.sink || ''), profile());
              say('已绑定当前设备');
            }}
          >
            绑定当前音效
          </button>
        </div>
      </section>
      <section>
        <h2>响度与波形</h2>
        <p>
          在本机用 FFmpeg 测量所选音频，缺少 ReplayGain
          时用测量值进行响度校正，目标 {target}
          LUFS。分析结果保存在本机，不修改音乐文件。
        </p>
        <div className="kmTools">
          <button
            disabled={busy || t.online || t.demo != null}
            onClick={() => measure([t])}
          >
            分析当前歌曲
          </button>
          <button
            disabled={busy}
            onClick={() =>
              measure(
                p.queueSongs
                  .filter((t) => !t.online && t.demo == null)
                  .slice(0, 50),
              )
            }
          >
            分析队列前 50 首本地歌曲
          </button>
          <button
            aria-pressed={p.fx.gain}
            onClick={() => p.tune({ ...p.fx, gain: !p.fx.gain })}
          >
            响度校正 {p.fx.gain ? '开' : '关'}
          </button>
          <small>{counter}</small>
        </div>
        {result?.wave && result.version === t.date && (
          <>
            <p>
              {result.lufs} LUFS　补偿{' '}
              {Math.max(-18, Math.min(9, target - result.lufs)).toFixed(1)} dB
            </p>
            <Wave p={p} wave={result.wave} />
          </>
        )}
        <details>
          <summary>播放与片段设置</summary>
          <EngineControls p={p} />
        </details>
      </section>
    </>
  );
}
import { useStore } from 'zustand';
function Wave({ p, wave }) {
  const pos = useStore(p.playClock, (s) => s.position);
  return (
    <button
      className="plusWave"
      aria-label="波形进度"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        p.seek((p.duration * (e.clientX - r.left)) / r.width);
      }}
    >
      {wave.map((n, i) => (
        <i
          key={i}
          style={{
            height: Math.max(2, n) + '%',
            background:
              i / wave.length < pos / p.duration ? 'var(--mint)' : '#768998',
          }}
        />
      ))}
    </button>
  );
}
