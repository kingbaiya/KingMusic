import React from 'react';
import { Disc3 } from 'lucide-react';
import { useStore } from 'zustand';
const clock = (n) =>
  Math.floor((n || 0) / 60) +
  ':' +
  String(Math.floor((n || 0) % 60)).padStart(2, '0');
function Icon({
  label,
  icon: Glyph,
  onClick,
  className = '',
  size = 19,
  fill = false,
  ...props
}) {
  return (
    <button
      title={label}
      aria-label={label}
      onClick={onClick}
      className={'icon ' + className}
      {...props}
    >
      <Glyph size={size} fill={fill ? 'currentColor' : 'none'} />
    </button>
  );
}
function Cover({ song }) {
  if (song.empty)
    return (
      <div className="cover generic" style={{ '--tone': 165 }}>
        ♫
      </div>
    );
  if (song.cover) return <img className="cover" alt="" src={song.cover} />;
  return (
    <div
      className="cover generic"
      style={{
        '--tone':
          parseInt(song.online ? song.id.slice(-4) : song.id.slice(0, 4), 16) %
          360,
      }}
    >
      <Disc3 size="54%" />
    </div>
  );
}
function Range({ name, value, max, change, step = 0.1 }) {
  return (
    <input
      type="range"
      aria-label={name}
      min="0"
      max={max || 1}
      step={step}
      value={Math.min(value, max || 1)}
      onChange={(e) => change(+e.target.value)}
      style={{ '--pct': Math.min((value / (max || 1)) * 100, 100) + '%' }}
    />
  );
}
function Progress({ playClock, duration, seek }) {
  const buffered = useStore(playClock, (s) => s.buffered || 0);
  const pos = useStore(playClock, (s) => s.position);
  return (
    <div
      className="progress"
      style={{
        '--buffer':
          (duration ? Math.min(100, (buffered / duration) * 100) : 0) + '%',
      }}
    >
      <span>{clock(pos)}</span>
      <Range name="播放进度" value={pos} max={duration} change={seek} />
      <span>{duration ? clock(duration) : '—'}</span>
    </div>
  );
}

export { Icon, clock, Cover, Range, Progress };
