import React, { useContext } from 'react';
import { SongActions } from '../library/SongMenu.jsx';
import { Pause, AudioLines, RefreshCw, ExternalLink } from 'lucide-react';
export const useNowPlaying = () => useContext(SongActions).now;
const labels = {
  playing: '播放中',
  paused: '已暂停',
  ready: '当前歌曲',
  switching: '换源中',
  external: 'QQ 播放器',
};
const icons = {
  paused: Pause,
  ready: AudioLines,
  switching: RefreshCw,
  external: ExternalLink,
};
export function PlaybackMark({ compact = false }) {
  const { state } = useNowPlaying();
  const Glyph = icons[state],
    label = labels[state];
  return (
    <span
      className={'kmPlayingMark' + (compact ? ' kmMiniMark' : '')}
      role="img"
      aria-label={label}
      title={label}
    >
      {Glyph ? (
        <Glyph
          size={13}
          fill={state === 'paused' ? 'currentColor' : 'none'}
          aria-hidden="true"
        />
      ) : (
        <span className="vBars" aria-hidden="true">
          <i />
          <i />
          <i />
          <i />
        </span>
      )}
      {!compact && <span className="kmPlayingText">{label}</span>}
    </span>
  );
}
export function TrackTitle({ active, children, compact = false }) {
  if (!active) return children;
  return (
    <span className="kmMarkedTitle">
      {children}
      <PlaybackMark compact={compact} />
    </span>
  );
}
