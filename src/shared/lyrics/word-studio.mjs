import { toTTML, toEnhancedLRC, toSRT } from 'lyric-kit';
import { lyricTimeline } from '../playback/player-state.mjs';
import { checkLines, toText } from './lyric-edit.mjs';
export function validDraft(lines, duration) {
  if (!Array.isArray(lines)) throw Error('没有歌词');
  return checkLines(lines, duration).map((l, i) => {
    let last = -1;
    if (
      [l.roman, l.translation].some((v) => v != null && typeof v !== 'string')
    )
      throw Error('译文或注音格式错误');
    if (
      l.words &&
      (l.time == null ||
        !Array.isArray(l.words) ||
        !l.words.length ||
        l.words.length > 500 ||
        l.words.some((w) => {
          if (
            typeof w.word !== 'string' ||
            !Number.isInteger(w.startTime) ||
            !Number.isInteger(w.endTime) ||
            w.startTime < 0 ||
            w.startTime < last ||
            w.endTime <= w.startTime ||
            w.endTime > ((duration || 86400) + 2) * 1000
          )
            return true;
          last = w.startTime;
          return false;
        }) ||
        l.words
          .map((w) => w.word)
          .join('')
          .trim() !== l.text.trim() ||
        Math.abs(l.words[0].startTime - l.time * 1000) > 2)
    )
      throw Error('第 ' + (i + 1) + ' 行逐字时间或原文有误');
    return l;
  });
}
export function splitWords(l, end) {
  if (l.time == null) throw Error('请先设置行时间');
  const chars = Array.from(
    new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(l.text),
    (o) => o.segment,
  );
  const start = Math.round(l.time * 1000),
    duration = Math.round((end - l.time) * 1000);
  if (duration < chars.length || chars.length > 500)
    throw Error('该行可用时间太短或过长');
  const at = (i) => start + Math.round((i * duration) / chars.length);
  return chars.map((word, i) => ({
    word,
    startTime: at(i),
    endTime: at(i + 1),
  }));
}
export function changeWord(words, i, op, value) {
  const a = words.map((w) => ({ ...w })),
    w = a[i],
    next = a[i + 1],
    prev = a[i - 1];
  if (op === 'join' && next) {
    w.word += next.word;
    w.endTime = next.endTime;
    a.splice(i + 1, 1);
  } else if (op === 'split')
    a.splice(
      i,
      1,
      ...splitWords(
        { time: w.startTime / 1000, text: w.word },
        w.endTime / 1000,
      ),
    );
  else if (op === 'start') {
    if (
      !Number.isInteger(value) ||
      value < 0 ||
      value >= (next?.startTime ?? Infinity) ||
      value <= (prev?.startTime ?? -1)
    )
      throw Error('起点必须位于前后两个字之间');
    if (prev) prev.endTime = value;
    w.startTime = value;
    w.endTime = Math.max(value + 1, w.endTime);
  } else if (op === 'end') {
    if (
      !Number.isInteger(value) ||
      value <= w.startTime ||
      value > (next?.startTime ?? Infinity)
    )
      throw Error('结束时间需要在起点和下一字之间');
    w.endTime = value;
  }
  return a;
}
export function convertLyrics(lines, format, duration) {
  const rows = validDraft(lines, duration);
  if (format === 'lrc') return toText(rows);
  if (rows.some((l) => l.time == null)) throw Error('请先打点');
  const timeline = lyricTimeline(rows, duration, true, 'auto');
  return { ttml: toTTML, elrc: toEnhancedLRC, srt: toSRT }[format](timeline);
}
