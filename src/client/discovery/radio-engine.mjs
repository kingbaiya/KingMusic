import cosine from 'compute-cosine-similarity';
import { radioMix, recordingKey } from './curation.mjs';
import { performers, normalizeName } from './artist-data.mjs';
export const channels = {
  曲风: ['流行', '摇滚', '电子', '说唱', '民谣', '轻音乐', '古风'],
  场景: ['夜晚', '旅行', '运动', '学习'],
  心情: ['治愈', '放松', '伤感', '快乐'],
  语种: ['华语', '欧美', '日语', '韩语', '粤语'],
  年代: ['80年代', '90年代', '00年代', '10年代', '20年代'],
};
const byName = (t) => performers(t).map(normalizeName);
export const allowed = (t, blocked) => !byName(t).some((a) => blocked.has(a));
export async function station(request, label, round, signal) {
  const read = (b) => request('/explore', { ...b, page: 0 }, signal);
  if (label === '新歌速递') return (await read({ op: 'newSongs' })).songs;
  const search = [...channels.心情, ...channels.年代, '粤语'].includes(label);
  const lists = search
    ? (
        await read({
          op: 'directory',
          category: 'list',
          key: 'netease',
          term: label + ' 歌单',
        })
      ).items
    : (await read({ op: 'lists', category: label, key: 'hot' })).lists;
  if (!lists?.length) throw Error('当前分类没有可用歌单');
  const selected = Array.from(
    { length: Math.min(lists.length, 3) },
    (_, i) => lists[(round * 3 + i) % lists.length],
  );
  const result = await Promise.allSettled(
    selected.map(({ id }) => read({ op: 'list', key: 'netease', id })),
  );
  const seen = new Set(),
    tracks = [];
  for (const item of result)
    if (item.status === 'fulfilled')
      for (const t of item.value.songs || []) {
        if (!seen.has(t.id)) {
          tracks.push(t);
          seen.add(t.id);
        }
      }
  if (!tracks.length) throw Error('暂时读不到该分类的歌曲');
  return tracks;
}
// Compare artists by co-occurrence in public collections and user playlists.
// The source vectors never leave this page.
export function artistAffinity(anchor, lists) {
  const vectors = new Map();
  for (const [i, list] of lists.entries())
    for (const t of list)
      for (const name of byName(t)) {
        if (!vectors.has(name)) vectors.set(name, Array(lists.length).fill(0));
        vectors.get(name)[i]++;
      }
  const self = byName(anchor),
    result = new Map();
  for (const [key, v] of vectors) {
    if (self.includes(key)) continue;
    let best = 0;
    for (const name of self) {
      const a = vectors.get(name);
      if (a) best = Math.max(best, cosine(a, v) || 0);
    }
    if (best) result.set(key, best);
  }
  return result;
}
export function chooseStation({
  daily = [],
  chart = [],
  extras = [],
  local = [],
  likes = [],
  history = [],
  lists = [],
  tags = {},
  hidden = [],
  blocked = [],
  mode = 'mix',
  focus = '',
  seed = '',
  anchor,
  category = '',
  count = 20,
  events = [],
}) {
  const banned = new Set(blocked.map(normalizeName));
  const eligible = (t) =>
    t && t.demo == null && t.key !== 'webdav' && allowed(t, banned);
  const hot = new Set(chart.map(recordingKey));
  const loved = new Set(likes.map(recordingKey)),
    heard = new Set(history.map(recordingKey));
  const origin =
    mode === 'heart' ? likes.filter(eligible) : [anchor].filter(eligible);
  const artists = new Set(origin.flatMap(byName));
  const vector =
    (mode === 'heart' || mode === 'similar') && origin.length
      ? artistAffinity(origin[0], [
          daily,
          chart,
          extras,
          likes,
          history,
          ...lists,
        ])
      : new Map();
  const mood = category
    ? extras
    : [
        ...extras,
        ...daily,
        ...chart,
        ...(mode === 'mix' || mode === 'fresh' ? [] : local),
      ];
  const candidates = mood.filter((t) => {
    if (!eligible(t)) return false;
    const id = recordingKey(t);
    if (mode === 'rare' && (hot.has(id) || heard.has(id) || loved.has(id)))
      return false;
    if (
      mode === 'similar' &&
      (!origin.length || id === recordingKey(origin[0]))
    )
      return false;
    if (mode === 'heart' && !origin.length) return false;
    return true;
  });
  const shuffled = radioMix({
    daily: candidates,
    likes,
    history,
    hidden,
    mode,
    focus,
    seed,
    size: candidates.length,
    events,
  });
  const out = shuffled.map((t, i) => {
    const a = byName(t),
      artist = a.some((x) => artists.has(x)),
      match = Math.max(0, ...a.map((x) => vector.get(x) || 0));
    const common = (tags[t.id] || []).some((x) =>
      tags[anchor?.id]?.includes(x),
    );
    const sameAlbum =
      anchor?.album &&
      anchor.album !== '未知专辑' &&
      t.album === anchor.album &&
      artist;
    const fave = loved.has(recordingKey(t));
    const weight =
      mode === 'similar'
        ? Number(artist) * 2 +
          Number(!!sameAlbum) +
          Number(common) +
          match +
          (anchor?.genre && anchor.genre === t.genre ? 1 : 0)
        : mode === 'heart'
          ? Number(fave) + Number(artist) * 2 + match
          : 0;
    return {
      t,
      weight,
      i,
      reason: artist
        ? '同歌手'
        : common
          ? '共同标签'
          : match
            ? '同歌单歌手'
            : '',
    };
  });
  out.sort((a, b) => b.weight - a.weight || a.i - b.i);
  const unique = new Map();
  for (const item of out) {
    if (mode === 'similar' && !item.weight) continue;
    if (mode === 'heart' && !item.weight) continue;
    if (!unique.has(item.t.id)) unique.set(item.t.id, item);
  }
  const rows = [...unique.values()].slice(0, count);
  return {
    songs: rows.map((r) => r.t),
    related: [
      ...new Set(
        rows
          .flatMap((r) => performers(r.t))
          .filter(
            (n) =>
              !artists.has(normalizeName(n)) && vector.has(normalizeName(n)),
          ),
      ),
    ]
      .sort(
        (a, b) => vector.get(normalizeName(b)) - vector.get(normalizeName(a)),
      )
      .slice(0, 6),
  };
}
export async function artistPicks(request, name, signal) {
  const read = (body) =>
    request('/explore', { ...body, key: 'netease', page: 0 }, signal);
  const found = await read({ op: 'directory', category: 'artist', term: name });
  const exact = found.items.filter(
    (t) => normalizeName(t.name) === normalizeName(name),
  );
  if (exact.length !== 1) return [];
  const full = await read({ op: 'artist', name, id: exact[0].id });
  return (full.songs || []).filter((t) =>
    byName(t).includes(normalizeName(name)),
  );
}
