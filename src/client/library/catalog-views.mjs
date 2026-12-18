import { performers, normalizeName } from '../discovery/artist-data.mjs';
import { recordingKey } from '../discovery/curation.mjs';
import { artistAffinity } from '../discovery/radio-engine.mjs';
export function libraryGroups(tracks, mode) {
  const out = new Map();
  for (const song of tracks) {
    const names = performers(song);
    const labels =
      mode === 'artists'
        ? names.length
          ? names
          : ['未知歌手']
        : mode === 'folders'
          ? [
              song.relative?.split(/[\\/]/).slice(0, -1).join(' / ') ||
                '音乐库根目录',
            ]
          : mode === 'versions'
            ? [song.title]
            : [song.album || '未知专辑'];
    for (const name of new Set(labels)) {
      const key =
        mode === 'versions'
          ? recordingKey(song)
          : mode === 'albums'
            ? JSON.stringify([
                normalizeName(name),
                normalizeName(song.albumArtist || names[0]),
              ])
            : normalizeName(name);
      const group = out.get(key) || {
        key,
        name,
        tracks: [],
        by:
          mode === 'versions'
            ? song.artist
            : mode === 'albums'
              ? song.albumArtist || names[0]
              : '',
      };
      group.tracks.push(song);
      if (!group.art && song.cover) group.art = song.cover;
      out.set(key, group);
    }
  }
  const quality = (t) =>
    (t.quality?.lossless ? 100000 : 0) + (t.quality?.bitrate || 0);
  if (mode === 'versions')
    for (const g of out.values())
      g.tracks.sort((a, b) => quality(b) - quality(a));
  return [...out.values()]
    .filter((g) => mode !== 'versions' || g.tracks.length > 1)
    .sort(
      (a, b) =>
        b.tracks.length - a.tracks.length ||
        a.name.localeCompare(b.name, 'zh-CN'),
    );
}
export function related(name, collections) {
  if (!name) return [];
  const sets = collections
    .filter(
      (s) =>
        s.length &&
        s.some((t) =>
          performers(t).some((n) => normalizeName(n) === normalizeName(name)),
        ),
    )
    .slice(0, 48);
  const scores = artistAffinity({ artist: name }, sets);
  const display = new Map();
  for (const t of sets.flat())
    for (const n of performers(t)) display.set(normalizeName(n), n);
  return [...scores]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 8)
    .map(([k]) => display.get(k))
    .filter(Boolean);
}
export function downloadBatch(items) {
  const seen = new Set(),
    result = [];
  for (const t of items) {
    if (
      !t.online ||
      t.via ||
      !['netease', 'kuwo', 'qq'].includes(t.key) ||
      !t.sourceId ||
      seen.has(t.id)
    )
      continue;
    seen.add(t.id);
    result.push(t);
  }
  return result;
}
export async function collectPages(first, body, request, signal) {
  const ids = new Map();
  let page = 0,
    d = first || (await request('/explore', { ...body, page: 0 }, signal));
  while (true) {
    for (const t of d.songs || []) ids.set(t.id, t);
    if (!d.more || ids.size >= 500 || ++page >= 25) break;
    const size = ids.size;
    d = await request('/explore', { ...body, page }, signal);
    if (!(d.songs || []).some((t) => !ids.has(t.id)) && ids.size === size)
      break;
  }
  return [...ids.values()].slice(0, 500);
}
