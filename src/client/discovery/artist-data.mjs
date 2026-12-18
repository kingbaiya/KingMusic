import { artistParts } from '../../shared/library/discovery.mjs';
export const normalizeName = (s) =>
  String(s || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();
export const performers = (t) =>
  artistParts(t?.artist || '')
    .map((x) => x.name)
    .filter(Boolean);
export const creditedTo = (t, name) =>
  performers(t).some((a) => normalizeName(a) === normalizeName(name));
export function partners(songs, name) {
  const people = new Map();
  for (const t of songs) {
    if (!creditedTo(t, name)) continue;
    for (const a of new Set(performers(t))) {
      const k = normalizeName(a);
      if (!k || k === normalizeName(name)) continue;
      const entry = people.get(k) || { name: a, songs: [] };
      if (!entry.songs.some((s) => s.id === t.id)) entry.songs.push(t);
      people.set(k, entry);
    }
  }
  return [...people.values()].sort((a, b) => b.songs.length - a.songs.length);
}
export function timeline(items) {
  const groups = new Map();
  const seen = new Set();
  for (const item of items) {
    const id = item.key + ':' + item.id;
    if (seen.has(id)) continue;
    seen.add(id);
    const year = /^(?:19|20)\d\d/.exec(item.date)?.[0] || '日期未知';
    if (!groups.has(year)) groups.set(year, []);
    groups.get(year).push(item);
  }
  return [...groups]
    .sort(([a], [b]) => (Number(b) || 0) - (Number(a) || 0))
    .map(([year, rows]) => [
      year,
      rows.sort((a, b) => String(b.date || '').localeCompare(a.date || '')),
    ]);
}
export function parseCredits(text) {
  const lines = String(text || '')
    .replace(/<\d+:\d+[^>]*>/g, '')
    .split(/\r?\n/)
    .slice(0, 160);
  const out = new Map();
  for (const line of lines) {
    const pair = line
      .replace(/^(?:\s*\[[^\]]+\])+\s*/, '')
      .trim()
      .match(
        /^(作词|作曲|作詞|編曲|编曲|演唱|原唱|词曲|词|曲|制作人|混音|录音|和声|吉他|贝斯|钢琴|监制|母带|编写|Lyrics by|Composed by|Arranged by|Producer|Vocals?)\s*[:：]\s*(.{1,110})$/i,
      );
    if (pair && !out.has(pair[1])) out.set(pair[1], pair[2]);
  }
  return [...out];
}
export function releaseDelta(star, items, last) {
  const ids = items.map((t) => t.id);
  if (!ids.length) return null;
  const before = last?.[star.key + ':' + star.id];
  return {
    ids,
    fresh: Array.isArray(before)
      ? items.filter((i) => !before.includes(i.id))
      : [],
    baseline: !Array.isArray(before),
  };
}
