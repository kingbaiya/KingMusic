import React from 'react';
import { useStore } from 'zustand';
import { countdown } from '../../shared/lyrics/lyric-edit.mjs';
export function IntroTimer({ clock, offset, lines }) {
  const seconds = useStore(clock, (state) =>
    countdown(lines, state.position + offset),
  );
  return seconds ? (
    <span className="kmIntro" role="timer">
      前奏 <b>{seconds}</b> 秒
    </span>
  ) : null;
}
