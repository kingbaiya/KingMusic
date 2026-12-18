import { artistParts } from '../../shared/library/discovery.mjs';
const norm = (s) =>
  String(s ?? '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();
const artists = (t) =>
  artistParts(t.artist)
    .map((x) => norm(x.name))
    .filter(Boolean);
export function recordingKey(t) {
  return JSON.stringify([norm(t.artist), norm(t.title)]);
}
function noise(text) {
  let seed = 2166136261;
  for (const char of text)
    seed = Math.imul(seed ^ char.codePointAt(0), 16777619);
  seed = Math.imul(seed ^ (seed >>> 16), 0x45d9f3b);
  return (seed >>> 0) / 4294967296;
}
export function radioMix({
  daily = [],
  chart = [],
  likes = [],
  history = [],
  hidden = [],
  seed = '',
  mode = 'mix',
  focus = '',
  size = 20,
  events = [],
}) {
  const affinities = new Map(),
    seen = new Set(),
    mute = new Set(hidden);
  const add = (song, weight) =>
    artists(song).forEach((a) =>
      affinities.set(a, (affinities.get(a) || 0) + weight),
    );
  likes.forEach((t) => add(t, 2));
  history.slice(0, 50).forEach((t, i) => add(t, 1 - i / 60));
  const recent = new Set(history.slice(0, 25).map(recordingKey));
  const liked = new Set(likes.map(recordingKey));
  const taste = listeningTaste(events);
  const scores = [];
  const dailySongs = new Set(daily);
  for (const t of [...daily, ...chart]) {
    const key = recordingKey(t),
      names = artists(t);
    if (
      !t.id ||
      seen.has(key) ||
      mute.has(key) ||
      (focus && !names.includes(norm(focus)))
    )
      continue;
    seen.add(key);
    const strength = Math.max(0, ...names.map((n) => affinities.get(n) || 0));
    if (mode === 'fresh' && (recent.has(key) || liked.has(key))) continue;
    const affinity = mode === 'fresh' ? 0 : Math.min(1, strength / 3);
    const score =
      noise(seed + key) +
      (mode === 'mix' ? taste(t) : 0) +
      affinity +
      (dailySongs.has(t) ? 0.3 : 0) -
      (recent.has(key) ? 1.3 : 0);
    scores.push({ song: t, score, artist: names[0] || t.artist });
  }
  scores.sort((a, b) => b.score - a.score);
  const counts = new Map(),
    mix = [],
    rest = [];
  for (const row of scores) {
    const n = counts.get(row.artist) || 0;
    counts.set(row.artist, n + 1);
    (n < 2 || focus ? mix : rest).push(row.song);
  }
  return [...mix, ...rest].slice(0, size);
}
export const blankRule = {
  text: '',
  artist: '',
  format: '',
  tag: '',
  kind: 'all',
  sort: 'new',
  min: '',
  max: '',
  days: '',
};
export const kinds = {
  all: '所有歌曲',
  liked: '我喜欢的',
  recent: '最近播放',
  unheard: '不在最近播放',
  lossless: '无损',
  noCover: '缺封面',
  duplicates: '疑似重复',
};
export const sorts = {
  new: '最近修改',
  title: '歌名',
  artist: '歌手',
  duration: '时长',
  quality: '码率',
};
export function safeRule(raw) {
  const rule = { ...blankRule };
  for (const key of ['artist', 'format', 'text', 'tag'])
    if (typeof raw?.[key] === 'string')
      rule[key] = raw[key].trim().slice(0, 100);
  for (const key of ['min', 'max', 'days'])
    if (/^\d{1,5}$/.test(raw?.[key])) rule[key] = String(raw[key]);
  if (Object.hasOwn(kinds, raw?.kind)) rule.kind = raw.kind;
  if (Object.hasOwn(sorts, raw?.sort)) rule.sort = raw.sort;
  return rule;
}
export function selectSmart(
  tracks,
  raw,
  { likes = [], history = [], tags = {}, now = Date.now() } = {},
) {
  const rule = safeRule(raw),
    liked = new Set(likes),
    recent = new Set(history);
  const words = norm(rule.text).split(/\s+/).filter(Boolean);
  const dupes = new Set();
  if (rule.kind === 'duplicates') {
    const map = new Map();
    for (const t of tracks) {
      if (!t.duration) continue;
      const k = recordingKey(t);
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(t);
    }
    for (const group of map.values()) {
      group.sort((a, b) => a.duration - b.duration);
      for (let i = 1; i < group.length; i++)
        if (group[i].duration - group[i - 1].duration <= 3) {
          dupes.add(group[i].id);
          dupes.add(group[i - 1].id);
        }
    }
  }
  const items = tracks.filter((t) => {
    if (t.demo != null || t.online) return false;
    if (rule.artist && !norm(t.artist).includes(norm(rule.artist)))
      return false;
    if (rule.format && norm(t.format) !== norm(rule.format)) return false;
    if (rule.tag && !tags[t.id]?.includes(rule.tag)) return false;
    if (
      (rule.min && !(t.duration >= +rule.min)) ||
      (rule.max && !(t.duration > 0 && t.duration <= +rule.max))
    )
      return false;
    if (+rule.days > 0 && !(t.date >= now - rule.days * 86400000)) return false;
    if (words.length) {
      const text = norm([t.title, t.artist, t.album].join(' '));
      if (!words.every((w) => text.includes(w))) return false;
    }
    switch (rule.kind) {
      case 'liked':
        return liked.has(t.id);
      case 'recent':
        return recent.has(t.id);
      case 'unheard':
        return !recent.has(t.id);
      case 'lossless':
        return t.quality?.lossless ?? /^(flac|alac|ape)$/i.test(t.format);
      case 'noCover':
        return !t.cover;
      case 'duplicates':
        return dupes.has(t.id);
      default:
        return true;
    }
  });
  return items.sort((a, b) =>
    rule.sort === 'new'
      ? (b.date || 0) - (a.date || 0)
      : rule.sort === 'quality'
        ? (b.quality?.bitrate || 0) - (a.quality?.bitrate || 0)
        : rule.sort === 'duration'
          ? (b.duration || 0) - (a.duration || 0)
          : norm(a[rule.sort]).localeCompare(norm(b[rule.sort]), 'zh-CN'),
  );
}
export function changeTag(tags, ids, tag, remove = false) {
  const result = { ...tags },
    name = tag.trim().slice(0, 24);
  if (!name) return tags;
  for (const id of ids) {
    const set = new Set(tags[id] || []);
    if (remove) set.delete(name);
    else set.add(name);
    if (set.size) result[id] = [...set];
    else delete result[id];
  }
  return result;
}

export function readSmartBackup(
  input,
  sets,
  tags,
  tracks,
  makeId = () => crypto.randomUUID(),
) {
  if (
    input?.kind !== 'KingMusic.smart' ||
    input.version !== 1 ||
    !Array.isArray(input.sets) ||
    !Array.isArray(input.tags) ||
    input.sets.length > 500 ||
    input.tags.length > 50000
  )
    throw Error('请选择有效的智能歌单备份');
  const names = new Set(sets.map((x) => x.name));
  const next = sets.slice();
  for (const row of input.sets) {
    const name = typeof row?.name === 'string' && row.name.trim().slice(0, 36);
    if (
      !name ||
      names.has(name) ||
      !row.rule ||
      typeof row.rule !== 'object' ||
      Array.isArray(row.rule)
    )
      continue;
    names.add(name);
    next.push({ id: makeId(), name, rule: safeRule(row.rule) });
  }
  const known = new Set(tracks.map((t) => t.id));
  const merged = { ...tags };
  let added = 0;
  for (const row of input.tags) {
    if (!known.has(row?.id) || !Array.isArray(row.labels)) continue;
    const prev = new Set(merged[row.id] || []);
    for (const label of row.labels.slice(0, 64)) {
      if (typeof label !== 'string' || !label.trim()) continue;
      const clean = label.trim().slice(0, 24);
      if (!prev.has(clean)) {
        prev.add(clean);
        added++;
      }
    }
    if (prev.size) merged[row.id] = [...prev];
  }
  return { sets: next, tags: merged, added };
}

// Short skips are negative evidence, never a permanent ban. A full play
// outweighs an accidental skip. Older listening sessions fade gradually.
export function listeningTaste(events, now = Date.now()) {
  const songs = new Map(),
    singers = new Map();
  const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  for (const event of events) {
    const { duration, seconds, at } = event;
    if (
      !event.title ||
      !event.artist ||
      !(seconds > 0) ||
      !(duration > 0) ||
      !(now >= at) ||
      now - at > 90 * 86400000
    )
      continue;
    const fraction = Math.min(1, seconds / duration);
    const effect =
      (event.skipped && fraction < 0.25 && seconds < 35
        ? -1.3
        : fraction >= 0.8
          ? 1.4
          : fraction - 0.25) * Math.pow(0.5, (now - at) / (30 * 86400000));
    add(songs, recordingKey(event), effect);
    artists(event).forEach((a) => add(singers, a, effect));
  }
  return (t) => {
    const song = songs.get(recordingKey(t)) || 0;
    const names = artists(t);
    const artist =
      names.reduce((n, k) => n + (singers.get(k) || 0), 0) /
      Math.max(1, names.length);
    return Math.tanh(song * 0.65) * 0.85 + Math.tanh(artist * 0.25) * 0.55;
  };
}
