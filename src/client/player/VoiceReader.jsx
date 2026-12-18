import React, { useEffect, useMemo, useRef } from 'react';
import { useStore } from 'zustand';
import { useReducedMotion } from 'motion/react';
import { voiceGroups, progressAt } from '../../shared/lyrics/voices.mjs';
import { lyricTimeline } from '../../shared/playback/player-state.mjs';

function Verse({
  data,
  line,
  clock,
  audio,
  offset,
  seek,
  live,
  reduced,
  playing,
  mode,
}) {
  const root = useRef(null);
  useEffect(() => {
    if (!live || reduced || mode === 'line') return;
    let frame;
    const words = Array.from(root.current.querySelectorAll('[data-syllable]'));
    const translation = root.current.querySelector('[data-translation]');
    const write = (el, fraction) => {
      const value = (fraction * 100).toFixed(2) + '%';
      if (el && el.style.getPropertyValue('--lit') !== value)
        el.style.setProperty('--lit', value);
    };
    function paint() {
      const pos =
        ((playing && audio.running ? audio.time : clock.getState().position) +
          offset) *
        1000;
      words.forEach((w, i) => write(w, progressAt(data.words[i], pos)));
      if (translation) write(translation, progressAt(data, pos));
      if (playing) frame = requestAnimationFrame(paint);
    }
    paint();
    const stop = playing ? null : clock.subscribe(paint);
    return () => {
      cancelAnimationFrame(frame);
      stop?.();
    };
  }, [data, clock, audio, offset, live, reduced, playing, mode]);
  return (
    <button
      ref={root}
      data-role={line.bg ? 'harmony' : line.duet ? 'right' : 'left'}
      data-right={!!line.duet}
      data-lit={live && !reduced && mode !== 'line'}
      aria-current={live ? 'true' : undefined}
      onClick={() => seek(Math.max(0, line.time - offset))}
    >
      {data.romanLyric && <small>{data.romanLyric}</small>}
      <strong>
        {data.words.map((w, i) => (
          <span data-syllable="" key={i}>
            {w.word}
          </span>
        ))}
      </strong>
      {data.translatedLyric && (
        <small data-translation="">{data.translatedLyric}</small>
      )}
    </button>
  );
}
export function VoiceReader({
  lines,
  playClock,
  offset,
  seek,
  dual,
  sweep,
  duration,
  audio,
  playing,
  split,
}) {
  const groups = useMemo(() => voiceGroups(lines), [lines]);
  const timeline = useMemo(
    () => lyricTimeline(lines, duration, dual, sweep),
    [lines, duration, dual, sweep],
  );
  const current = useStore(playClock, (state) =>
    groups.findLastIndex((g) => g.time <= state.position + offset),
  );
  const reduced = useReducedMotion();
  const active = groups[current];
  return (
    <div
      className="auReader"
      data-split={!!split}
      aria-label={split ? '对唱歌词' : '聚焦歌词'}
    >
      {[-1, 0, 1].map((delta) => {
        const g = groups[current + delta];
        return (
          <div
            className="auPhrase"
            data-center={delta === 0}
            key={current + delta}
          >
            {g
              ? g.indices.map((i) => (
                  <Verse
                    key={i}
                    data={timeline[i]}
                    line={lines[i]}
                    clock={playClock}
                    {...{ audio, offset, seek, reduced, playing }}
                    mode={
                      sweep === 'auto' && !lines[i].words?.length
                        ? 'line'
                        : sweep
                    }
                    live={active === g}
                  />
                ))
              : delta === 0
                ? '···'
                : null}
          </div>
        );
      })}
    </div>
  );
}
