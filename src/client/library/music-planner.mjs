import { performers } from '../discovery/artist-data.mjs';
import { recordingKey } from '../discovery/curation.mjs';
import { syncTracks } from './playlist-files.mjs';
export function sessionMix(
  pool,
  {
    likes = [],
    history = [],
    events = [],
    mode = '均衡',
    anchor,
    tags = {},
    seed = '',
  } = {},
) {
  const fav = new Set(likes.map(recordingKey)),
    recent = new Set(history.map(recordingKey));
  const strength = new Map(),
    albums = new Set();
  for (const t of [...likes, ...history]) {
    for (const a of performers(t))
      strength.set(
        a,
        (strength.get(a) || 0) + (fav.has(recordingKey(t)) ? 2 : 1),
      );
    if (t.album && t.album !== '未知专辑') albums.add(t.album + '|' + t.artist);
  }
  for (const e of events) {
    if (!e.artist) continue;
    const time = Math.max(0, Number(e.seconds) || 0);
    const n = e.skipped && time < 25 ? -1 : Math.min(2, time / 90);
    for (const a of performers(e)) strength.set(a, (strength.get(a) || 0) + n);
  }
  const ranked = pool
    .map((t, i) => {
      const id = recordingKey(t),
        artists = performers(t),
        familiar = Math.max(0, ...artists.map((a) => strength.get(a) || 0));
      const affinity =
        Number(fav.has(id)) * 2 +
        Math.min(3, Math.log1p(familiar)) +
        Number(albums.has(t.album + '|' + t.artist));
      let related = 0;
      if (anchor) {
        if (anchor.genre && anchor.genre === t.genre) related += 2;
        if (anchor.year && t.year && Math.abs(t.year - anchor.year) <= 2)
          related += 0.4;
        if (
          anchor.duration &&
          t.duration &&
          Math.abs(t.duration - anchor.duration) < 15
        )
          related += 0.4;
        if ((tags[t.id] || []).some((tag) => tags[anchor.id]?.includes(tag)))
          related += 2;
      }
      let hash = 0;
      for (const ch of seed + t.id)
        hash = (Math.imul(hash, 31) + ch.charCodeAt(0)) >>> 0;
      const spice = mode === '探索' ? 1.8 : 0.35;
      return {
        t,
        id,
        artist: artists[0],
        score:
          -i / 13 +
          related +
          (mode === '熟悉' ? 1.4 : mode === '探索' ? -0.85 : 0.36) * affinity -
          (mode === '熟悉' ? 0 : recent.has(id) ? 2 : 0) +
          ((hash % 1000) / 1000) * spice,
      };
    })
    .sort((a, b) => b.score - a.score);
  const seen = new Set(),
    out = [],
    defer = [],
    last = [];
  for (const r of ranked) {
    if (seen.has(r.id)) continue;
    seen.add(r.id);
    if (mode !== '熟悉' && last.includes(r.artist)) {
      defer.push(r.t);
      continue;
    }
    out.push(r.t);
    last.unshift(r.artist);
    last.length = Math.min(3, last.length);
  }
  return [...out, ...defer];
}
export function planAccountMerge(list, byId, incoming) {
  if (!list) return null;
  const { rows, added } = syncTracks(
    list.ids.map((id) => byId.get(id)),
    incoming,
  );
  return {
    added,
    newSongs: rows.slice(list.ids.length),
    payload: {
      base: list.ids,
      listId: list.id,
      items: rows.map((t) => (t.online ? t : t.id)),
    },
  };
}
export function favoriteFilter(items, term, kind, tags) {
  const words = term.toLowerCase().trim().split(/\s+/);
  return items.filter(
    (t) =>
      (kind === '全部' ||
        (kind === '本地'
          ? !t.online
          : kind === '在线'
            ? t.online
            : kind === '无损'
              ? t.quality?.lossless
              : (tags[t.id] || []).includes(kind.slice(1)))) &&
      words.every((w) =>
        [t.title, t.artist, t.album, ...(tags[t.id] || [])]
          .join(' ')
          .toLowerCase()
          .includes(w),
      ),
  );
}
export function failureGroup(j) {
  if (j.state !== 'failed') return '';
  const s = j.error || '';
  return /权限|会员|下载授权|付费|版权|试听/.test(s)
    ? '授权限制'
    : /超时|网络|连接|fetch/i.test(s)
      ? '网络'
      : /磁盘|文件|目录|空间/.test(s)
        ? '文件'
        : /匹配|版本|音源/.test(s)
          ? '版本与音源'
          : '其他';
}
