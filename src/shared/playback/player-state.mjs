import { voiceEnds } from '../lyrics/voices.mjs';
import { estimatedWords } from '../lyrics/stage-lyrics.mjs';
import { createStore } from 'zustand/vanilla';

export function createClock(position = 0) {
  return createStore((set) => ({
    position,
    setPos: (next) =>
      set((state) => (next === state.position ? state : { position: next })),
  }));
}

// The LRC file offset is already included by parseVerses. Keep the UI offset
// on the playback clock so changing it never rebuilds the entire lyrics view.
export function lyricTimeline(lines, duration, dual, sweep = 'auto') {
  const ends = voiceEnds(lines, duration);
  return lines.map(
    ({ text, time, translation, words: original, roman, bg, duet }, index) => {
      const startTime = Math.max(0, Math.round(time * 1000));
      const endTime = Math.max(startTime + 1, Math.round(ends[index] * 1000));
      const words = (sweep !== 'line' && original) ||
        (sweep === 'sweep' && estimatedWords(text, startTime, endTime)) || [
          { word: text, startTime, endTime },
        ];
      return {
        words,
        startTime,
        endTime: original && sweep !== 'line' ? words.at(-1).endTime : endTime,
        translatedLyric: dual ? translation || '' : '',
        romanLyric: roman || '',
        isBG: !!bg,
        isDuet: !!duet,
      };
    },
  );
}
