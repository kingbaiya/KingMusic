import React, { useCallback, useMemo, useEffect } from 'react';
import { useReducedMotion } from 'motion/react';
import { LyricPlayer } from '@applemusic-like-lyrics/react';
import sheet from '@applemusic-like-lyrics/core/style.css';
import { lyricTimeline } from '../../shared/playback/player-state.mjs';

export function SyncedLyrics({
  player,
  playClock,
  audio,
  offset,
  playing,
  seek,
  lines,
  duration,
  dual,
  sweep,
  blur,
  layout,
  zoom,
  transition,
}) {
  const reduced = useReducedMotion();
  const timeline = useMemo(
    () => lyricTimeline(lines, duration, dual, sweep),
    [lines, duration, dual, sweep],
  );
  const jump = useCallback(
    ({ line }) => {
      player.current?.lyricPlayer?.resetScroll();
      seek(Math.max(0, line.getLine().startTime / 1000 - offset));
    },
    [seek, offset, player],
  );
  // Use the audio clock on animation frames without re-rendering React or the library.
  useEffect(() => {
    let frame;
    const update = () => {
      const seconds =
        playing && audio.running ? audio.time : playClock.getState().position;
      player.current?.lyricPlayer?.setCurrentTime(
        Math.max(0, Math.round((seconds + offset) * 1000)),
      );
      if (playing) frame = requestAnimationFrame(update);
    };
    frame = requestAnimationFrame(update);
    const stop = playing ? null : playClock.subscribe(update);
    return () => {
      cancelAnimationFrame(frame);
      stop?.();
    };
  }, [audio, player, playClock, playing, offset, timeline, layout, zoom]);
  return (
    <>
      <style>{sheet}</style>
      <LyricPlayer
        className="kmLyrics"
        ref={player}
        lyricLines={timeline}
        playing={playing}
        alignAnchor="center"
        alignPosition={
          transition === 'crisp' ? 0.36 : layout === 'lyrics' ? 0.47 : 0.44
        }
        enableBlur={
          (blur || transition === 'flowing') &&
          transition !== 'crisp' &&
          !reduced
        }
        enableSpring={!reduced && ['spring', 'flowing'].includes(transition)}
        enableScale={!reduced && !['still', 'crisp'].includes(transition)}
        wordFadeWidth={
          transition === 'flowing' ? 0.95 : transition === 'crisp' ? 0.14 : 0.55
        }
        onLyricLineClick={jump}
      />
    </>
  );
}
