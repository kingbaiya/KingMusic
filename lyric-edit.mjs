import { formatLrcTime } from 'lyric-kit';
import { alignTranslation, displayLines } from './verses.mjs';
export function changeLine(line, patch) {
  const next = { ...line, ...patch };
  if (patch.text != null && next.text !== line.text) delete next.words;
  if (
    line.words &&
    next.words &&
    patch.time != null &&
    patch.time !== line.time
  ) {
    const delta = Math.round((patch.time - line.time) * 1000);
    next.words = line.words.map((w) => ({
      ...w,
      startTime: Math.max(0, w.startTime + delta),
      endTime: Math.max(0, w.endTime + delta),
    }));
  }
  return next;
}
export function checkLines(lines, duration) {
  if (
    !lines.length ||
    lines.length > 3000 ||
    JSON.stringify(lines).length > 1600000
  )
    throw Error('歌词为空或过长');
  const plain = lines.every((l) => l.time == null);
  return lines.map((l, i) => {
    if (!l.text.trim()) throw Error('第 ' + (i + 1) + ' 行缺少原文');
    if (
      !plain &&
      (!Number.isFinite(l.time) ||
        l.time < 0 ||
        l.time > (duration || 86400) + 2 ||
        (i && l.time < lines[i - 1].time))
    )
      throw Error('请核对第 ' + (i + 1) + ' 行时间，时间须按顺序且不超过曲长');
    return { ...l, text: l.text.trim() };
  });
}
export function toText(lines, translated = true) {
  return lines
    .map((l) => {
      const time =
        l.time == null
          ? ''
          : '[' + formatLrcTime(Math.max(0, Math.round(l.time * 1000))) + ']';
      const sub =
        translated && l.translation
          ? (time ? '\n' + time : ' // ') + l.translation.replaceAll('\n', ' ')
          : '';
      return time + l.text + sub;
    })
    .join('\n');
}
export function withTranslations(lines, text) {
  const combined = alignTranslation(toText(lines, false), text);
  if (!combined) throw Error('译文时间或行数与原文不匹配');
  const translated = displayLines(combined);
  if (translated.length !== lines.length)
    throw Error('有重复时间戳，请在对应行填写译文');
  return lines.map((l, i) => ({
    ...l,
    translation: translated[i].translation || l.translation || '',
  }));
}
export function activeLine(lines, seconds) {
  return Math.max(
    0,
    lines.findLastIndex((l) => l.time != null && l.time <= seconds),
  );
}
export function countdown(lines, seconds) {
  const first = lines.find((l) => !l.bg && Number.isFinite(l.time));
  if (!first || first.time < 3 || seconds >= first.time) return 0;
  return Math.ceil(first.time - seconds);
}
