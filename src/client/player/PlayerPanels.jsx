import { EngineControls } from './EngineControls.jsx';
import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  SkipForward,
  SkipBack,
  Play,
  Pause,
  X,
  PictureInPicture2,
  Timer,
  AudioLines,
  Keyboard,
  RotateCcw,
} from 'lucide-react';
import { presets, bands } from '../../shared/playback/playback.mjs';
import { defaults, shortcuts, pretty, combo } from './useDeck.jsx';
import { useStore } from 'zustand';
function KeyEditor({ p }) {
  const [capture, listen] = useState(null),
    [message, note] = useState('');
  useEffect(() => {
    if (!capture) return;
    const record = (e) => {
      e.stopPropagation();
      e.preventDefault();
      if (e.key === 'Escape') {
        listen(null);
        note('');
        return;
      }
      if (e.repeat || /^(Control|Alt|Shift|Meta)/.test(e.code)) return;
      if (
        e.metaKey ||
        !/^(Key[A-Z]|Digit\d|Arrow(?:Left|Right|Up|Down)|Space|F[1-9]|F10|F11|F12|BracketLeft|BracketRight|Comma|Period|Minus|Equal)$/.test(
          e.code,
        )
      ) {
        note('请选择字母、数字、方向键或功能键');
        return;
      }
      const next = combo(e);
      const dupe = Object.entries(p.keys).find(
        ([k, v]) => k !== capture && v === next,
      );
      if (dupe) {
        note('已分配给「' + shortcuts[dupe[0]] + '」，请换一个按键');
        return;
      }
      p.setKeys({ ...p.keys, [capture]: next });
      listen(null);
      note('');
    };
    window.addEventListener('keydown', record, true);
    return () => window.removeEventListener('keydown', record, true);
  }, [capture, p.keys]);
  return (
    <>
      <p>
        点击右侧按键后输入新组合，Esc
        取消。仅网页获得焦点时生效，浏览器保留的快捷键可能无法使用。
      </p>
      <div className="keyList">
        {Object.entries(shortcuts).map(([id, label]) => (
          <div key={id}>
            <span>{label}</span>
            <button
              aria-label={'修改快捷键 ' + label}
              className={capture === id ? 'recording' : ''}
              onClick={() => {
                listen(id);
                note('');
              }}
            >
              {capture === id ? '请按键…' : pretty(p.keys[id])}
            </button>
          </div>
        ))}
      </div>
      {message && <p role="alert">{message}</p>}
      <button
        className="flatControl"
        onClick={() => {
          p.setKeys(defaults);
          listen(null);
          note('');
        }}
      >
        <RotateCcw size={14} />
        恢复默认快捷键
      </button>
    </>
  );
}
export function remaining(t) {
  if (t === -1) return '播完本首';
  const sec = Math.max(0, Math.ceil((t - Date.now()) / 1000));
  return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
}
function Sleep({ p }) {
  const [mins, set] = useState('30'),
    [, update] = useState(0);
  useEffect(() => {
    if (p.sleep > 0) {
      const id = setInterval(() => update((n) => n + 1), 1000);
      return () => clearInterval(id);
    }
  }, [p.sleep]);
  const start = (n) => p.setSleep(n > 0 ? Date.now() + n * 60000 : n);
  return (
    <div className="sleepPanel">
      <div className="sleepReadout">
        <Timer size={29} />
        <strong>{p.sleep ? remaining(p.sleep) : '未开启'}</strong>
      </div>
      <p>到时暂停播放并保留进度。计时期间请保持网页打开。</p>
      <div className="presetLine">
        {[15, 30, 45, 60, 90].map((n) => (
          <button key={n} onClick={() => start(n)}>
            {n} 分钟
          </button>
        ))}
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          start(Number(mins));
        }}
      >
        <input
          type="number"
          aria-label="定时分钟"
          value={mins}
          min="1"
          max="720"
          required
          onChange={(e) => set(e.target.value)}
        />
        <span>分钟</span>
        <button className="soft">开始计时</button>
      </form>
      <div className="sleepActions">
        <button
          className={p.sleep === -1 ? 'accent' : ''}
          onClick={() => start(-1)}
        >
          播完本首暂停
        </button>
        <button disabled={!p.sleep} onClick={() => start(0)}>
          取消定时
        </button>
      </div>
    </div>
  );
}
function Tone({ p }) {
  const name = Object.keys(presets).find((n) =>
    presets[n].every((v, i) => v === p.eq[i]),
  );
  return (
    <>
      <div className="effectTitle">
        均衡器 <small>{name || '自定义'}</small>
      </div>
      <div className="presetLine">
        {Object.entries(presets).map(([n, values]) => (
          <button
            key={n}
            aria-pressed={name === n}
            onClick={() => p.setEQ(values)}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="eqBands">
        {bands.map((hz, i) => (
          <label key={hz}>
            <span>
              {p.eq[i] > 0 ? '+' : ''}
              {p.eq[i]}
            </span>
            <input
              type="range"
              min="-10"
              max="10"
              step="1"
              aria-label={hz + ' Hz'}
              value={p.eq[i]}
              onChange={(e) =>
                p.setEQ(
                  p.eq.map((v, j) => (j === i ? Number(e.target.value) : v)),
                )
              }
            />
            <small>{hz < 1000 ? hz : hz / 1000 + 'k'}</small>
          </label>
        ))}
      </div>
      <EngineControls p={p} />
      <div className="effectTitle">
        自动切歌{' '}
        <small>{p.fade ? '交叉淡化 ' + p.fade + ' 秒' : '无缝衔接'}</small>
      </div>
      <div className="presetLine">
        {[0, 1, 2, 3, 5, 8].map((n) => (
          <button
            key={n}
            aria-pressed={n === p.fade}
            onClick={() => p.setFade(n)}
          >
            {n ? n + ' 秒' : '无缝'}
          </button>
        ))}
      </div>
      <p>
        预先加载下一首。长音频和部分格式使用流式播放，切歌时可能有短暂停顿。
      </p>
    </>
  );
}
export function PlayerPanel({ p, initial }) {
  const [tab, select] = useState(initial || '音效');
  return (
    <div className="playerPanel">
      <div className="playerTabs">
        {[
          ['音效', AudioLines],
          ['定时', Timer],
          ['快捷键', Keyboard],
        ].map(([k, I]) => (
          <button key={k} aria-pressed={tab === k} onClick={() => select(k)}>
            <I size={16} />
            {k}
            {k === '定时' && !!p.sleep && <i />}
          </button>
        ))}
      </div>
      {tab === '音效' ? (
        <Tone p={p} />
      ) : tab === '定时' ? (
        <Sleep p={p} />
      ) : (
        <KeyEditor p={p} />
      )}
      <div className="popToggle">
        <PictureInPicture2 size={19} />
        悬浮歌词
        {p.pip ? (
          <button
            onClick={() => {
              p.floating();
            }}
          >
            关闭{p.pip === true ? '页内浮窗' : '桌面歌词'}
          </button>
        ) : (
          <>
            <button
              onClick={() => {
                p.floating(true);
              }}
            >
              页内浮窗
            </button>
            {window.documentPictureInPicture && (
              <button
                onClick={() => {
                  p.floating();
                }}
              >
                桌面歌词
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
export function Floating({ p, offset, lyrics, Icon }) {
  const i = useStore(p.playClock, ({ position }) =>
    lyrics.findLastIndex((line) => line.time <= position + offset),
  );
  const [view, update] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('km.floatStyle')) || {};
    } catch {
      return {};
    }
  });
  const change = (patch) => {
    const next = { ...view, ...patch };
    update(next);
    try {
      localStorage.setItem('km.floatStyle', JSON.stringify(next));
    } catch {}
  };
  const drag = React.useRef();
  const inside = p.pip === true;
  const position =
    inside && Number.isFinite(view.x) && Number.isFinite(view.y)
      ? {
          left: 'clamp(0px,' + view.x + 'vw,100vw - min(560px,94vw))',
          top: 'clamp(0px,' + view.y + 'vh,100dvh - var(--bar) - 165px)',
          bottom: 'auto',
          transform: 'none',
        }
      : {};
  const text = lyrics[i]?.text || p.current.title;
  const sub =
    (localStorage.dual !== 'off' && lyrics[i]?.translation) ||
    lyrics[i]?.roman ||
    lyrics[i + 1]?.text ||
    p.current.artist;
  const pane = (
    <div
      style={{ ...position, ...(view.dark ? { background: '#090b10f5' } : {}) }}
      className={'popLyrics ' + (p.pip === true ? 'inPage' : 'independent')}
    >
      <div className="popBar">
        <img src={new URL('/icon.svg', location.href).href} width="18" alt="" />
        <span
          style={{ cursor: inside ? 'move' : 'default', touchAction: 'none' }}
          title={inside ? '拖动调整位置，双击复位' : ''}
          onDoubleClick={() => change({ x: null, y: null })}
          onPointerDown={(e) => {
            if (!inside) return;
            const r = e.currentTarget
              .closest('.popLyrics')
              .getBoundingClientRect();
            drag.current = [e.clientX - r.left, e.clientY - r.top];
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!drag.current) return;
            change({
              x: (100 * (e.clientX - drag.current[0])) / innerWidth,
              y: (100 * (e.clientY - drag.current[1])) / innerHeight,
            });
          }}
          onLostPointerCapture={() => (drag.current = null)}
        >
          {p.current.title} · {p.current.artist}
        </span>
        <Icon
          label="上一首"
          icon={SkipBack}
          onClick={() => p.skip(-1)}
          size={15}
        />
        <Icon
          label={p.playing ? '暂停' : '播放'}
          icon={p.playing ? Pause : Play}
          onClick={p.toggle}
          size={15}
        />
        <Icon
          label="下一首"
          icon={SkipForward}
          onClick={() => p.skip(1)}
          size={15}
        />
        <button
          title="切换歌词字号"
          onClick={() =>
            change({ size: view.size === 32 ? 20 : view.size === 20 ? 26 : 32 })
          }
        >
          Aa
        </button>
        <button
          title="切换歌词颜色"
          onClick={() => change({ ink: ((view.ink || 0) + 1) % 4 })}
        >
          色
        </button>
        <button
          title="切换歌词背景"
          onClick={() => change({ dark: !view.dark })}
        >
          底
        </button>
        <button
          title="切换次行"
          onClick={() => change({ line: ((view.line || 0) + 1) % 3 })}
        >
          {['译', '下', '单'][view.line || 0]}
        </button>
        <Icon label="关闭悬浮歌词" icon={X} onClick={p.floating} size={15} />
      </div>
      <strong
        style={{
          fontSize: (view.size || 26) + 'px',
          color: ['var(--mint)', '#ffe9ad', '#bfd6ff', '#fff'][view.ink || 0],
        }}
        title={text}
      >
        {text}
      </strong>
      {view.line !== 2 && (
        <small title={sub}>
          {view.line === 1 ? lyrics[i + 1]?.text || '' : sub}
        </small>
      )}
    </div>
  );
  return p.pip === true ? pane : createPortal(pane, p.pip.document.body);
}
