import { dateKey, summary } from '../state/journal.mjs';
import { performers, normalizeName } from '../discovery/artist-data.mjs';
import { recordingKey } from '../discovery/curation.mjs';
export function listeningWindow(
  rows,
  period,
  offset = 0,
  now = new Date(),
  tags = {},
) {
  const end = new Date(now);
  const move = (d, n) => {
    if (period === '年') {
      d.setMonth(0, 1);
      d.setFullYear(d.getFullYear() + n);
    }
    if (period === '月') {
      d.setDate(1);
      d.setMonth(d.getMonth() + n);
    }
    if (period === '周')
      d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + 7 * n);
    if (period === '日') d.setDate(d.getDate() + n);
    return d;
  };
  const start = move(new Date(now), offset);
  start.setHours(0, 0, 0, 0);
  const prev = move(new Date(start), -1);
  if (offset < 0) end.setTime(+move(new Date(start), 1) - 1);
  if (period === '全部') {
    start.setTime(0);
    end.setTime(+now);
  }
  const data = summary(rows, period, end, tags);
  let prior = 0;
  const days = new Map(),
    artists = new Set(),
    tracks = new Set();
  for (const r of rows) {
    if (r.at >= +prev && r.at < +start) prior += r.seconds;
    if (r.at < +start || r.at > +end || !r.seconds) continue;
    const k = dateKey(r.at);
    days.set(k, (days.get(k) || 0) + r.seconds);
    tracks.add(recordingKey(r));
    for (const name of performers(r)) artists.add(normalizeName(name));
  }
  return {
    ...data,
    activeDays: days.size,
    tracks: tracks.size,
    artists: artists.size,
    start: dateKey(start),
    end: dateKey(end),
    prior,
    peak: [...days].sort((a, b) => b[1] - a[1])[0],
  };
}
export function tasteProfile(events, likes, history, now = Date.now()) {
  const favorites = new Set(likes.map(recordingKey));
  const followed = new Set(likes.flatMap(performers).map(normalizeName));
  const recent = new Set(
    history.slice(0, 50).flatMap(performers).map(normalizeName),
  );
  const minutes = new Map();
  for (const t of events) {
    if (!(t.seconds > 0) || t.at < now - 90 * 86400000 || t.at > now) continue;
    for (const name of performers(t))
      minutes.set(name, (minutes.get(name) || 0) + t.seconds);
  }
  const top = [...minutes].sort((a, b) => b[1] - a[1]).slice(0, 6);
  return {
    top,
    reason(t) {
      const artists = performers(t);
      if (favorites.has(recordingKey(t))) return '你喜欢的歌曲';
      const common = artists.find((a) => followed.has(normalizeName(a)));
      if (common) return '你收藏过 ' + common + ' 的作品';
      const frequent = top.find(([name]) => artists.includes(name));
      if (frequent) return '最近常听 ' + frequent[0];
      if (artists.some((a) => recent.has(normalizeName(a))))
        return '最近听过这位歌手';
      return '探索不常听的歌手';
    },
  };
}
export function runtimeProfile(rows) {
  const times = rows
    .map((r) => r.elapsed)
    .filter(Number.isFinite)
    .sort((a, b) => a - b);
  return {
    count: rows.length,
    errors: rows.filter((r) => typeof r.status !== 'number' || r.status >= 400)
      .length,
    p95: times[Math.ceil(times.length * 0.95) - 1] || 0,
  };
}
