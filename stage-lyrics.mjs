import { parseLRC, hasWordTiming } from 'lyric-kit';
import { displayLines } from './verses.mjs';

// Keep our sidecar grouping, offset and translation rules. Let lyric-kit
// decode enhanced LRC; attach timings only when the words match the line.
export function stageLines(raw = '') {
  const lines = displayLines(raw);
  if (!/<\d+:\d/.test(raw) || !lines.length || lines[0].time == null)
    return lines;
  const offset = Number(raw.match(/\[offset:\s*([+-]?\d+)\s*\]/i)?.[1] || 0);
  const normalized = raw
    .replace(/\[offset:[^\]]+\]/gi, '')
    .replace(
      /^(\[(\d+:\d+(?:[.:]\d+)?)\])([^\[<\r\n]+)(?=<\d+:)/gm,
      '$1<$2>$3',
    );
  try {
    const parsed = parseLRC(normalized).lines;
    const byTime = new Map(
      parsed
        .filter((line) => hasWordTiming([line]))
        .map((line) => [line.startTime - offset, line]),
    );
    return lines.map((line) => {
      const timed = byTime.get(Math.round(line.time * 1000));
      if (
        !timed ||
        timed.words
          .map((w) => w.word)
          .join('')
          .trim() !== line.text.trim()
      )
        return line;
      const words = timed.words.map((w) => ({
        ...w,
        startTime: Math.max(0, w.startTime - offset),
        endTime: Math.max(0, w.endTime - offset),
      }));
      if (
        words.some(
          (w, i) =>
            !Number.isFinite(w.endTime) ||
            !Number.isFinite(w.startTime) ||
            w.endTime <= w.startTime ||
            (i && w.startTime < words[i - 1].startTime),
        )
      )
        return line;
      return { ...line, words };
    });
  } catch {
    return lines;
  }
}

const tokens =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]|[\p{Script=Latin}\p{M}\d]+(?:['’][\p{Script=Latin}\p{M}]+)*|[^\s]/gu;
export function estimatedWords(text, start, end) {
  if (text.length > 600) return null;
  const matches = Array.from(text.matchAll(tokens));
  if (
    matches.length < 2 ||
    matches.length > 100 ||
    end - start < matches.length * 45
  )
    return null;
  const span = Math.min(end - start, Math.max(2200, matches.length * 460));
  const at = (i) => start + Math.round((i * span) / matches.length);
  return matches.map((m, i) => ({
    word: text.slice(
      i === 0 ? 0 : m.index,
      matches[i + 1]?.index ?? text.length,
    ),
    startTime: at(i),
    endTime: at(i + 1),
  }));
}
