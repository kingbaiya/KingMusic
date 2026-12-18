import {
  playbackSource,
  isLX,
  platformOf,
  isBackup,
  backupName,
} from '../sources/lx-routes.mjs';
import { sources, communitySources, searchSources } from '../sources/source-spec.mjs';
export { sources, communitySources, searchSources };

export function mergeSearch(results) {
  const merged = { ...results };
  for (const { key, platform } of communitySources) {
    const byId = new Map((results[platform] || []).map((row) => [row.id, row]));
    for (const row of results[key] || []) {
      if (row.key !== platform) continue;
      const direct = byId.get(row.id);
      byId.set(row.id, { ...(direct || row), community: true });
    }
    merged[platform] = [...byId.values()];
  }
  return merged;
}
export const sourceLabel = (key) =>
  key === 'webdav'
    ? 'WebDAV'
    : key === 'community'
      ? '社区音源'
      : sources.find((s) => s.key === key)?.label || '在线音乐';
export const routeLabel = (k) =>
  isBackup(k)
    ? isLX(k)
      ? 'LX · ' + sourceLabel(platformOf(k))
      : backupName(k)
    : k === 'qqDirect'
      ? 'QQ 轻量直连'
      : sourceLabel(k);
export const playbackLabel = (track) =>
  track?.accountPlaying
    ? '网易云音乐 · 账号播放'
    : sourceLabel(playbackSource(track));
// Keep separators visible while making each credited performer searchable.
// A bare slash may be part of a band name, e.g. AC/DC.
export function artistParts(artist) {
  return (artist || '')
    .split(
      /(\s*(?:[、，；;,&|｜]|\s+\/\s+|(?<=\p{Script=Han})\/|\/(?=\p{Script=Han})|\s+feat\.?\s+)\s*)/iu,
    )
    .map((text, i) => {
      const name = text.trim();
      return i % 2 || !name || name === '未知歌手' || name.length > 120
        ? { text }
        : { name };
    });
}

export function searchLink(key, query) {
  const q = encodeURIComponent(query);
  return {
    netease: 'https://music.163.com/#/search/m/?s=' + q + '&type=1',
    qq: 'https://y.qq.com/n/ryqq/search?w=' + q,
    kugou:
      'https://www.kugou.com/yy/html/search.html#searchType=song&searchKeyWord=' +
      q,
    kuwo: 'https://www.kuwo.cn/search/list?key=' + q,
    migu:
      'https://music.migu.cn/v5/#/playlist?search=' +
      q +
      '&playlistType=ordinary',
  }[key];
}
export function trackLink(item) {
  const { key, id } = item;
  const search = searchLink(key, item.title + ' ' + item.artist);
  if (key === 'migu') return searchLink(key, item.title);
  if (key === 'qq' && /^[a-z0-9]+$/i.test(id))
    return 'https://y.qq.com/n/ryqq/songDetail/' + id;
  if (
    key === 'kugou' &&
    /^[a-f0-9]{32}$/i.test(item.hash) &&
    /^\d+$/.test(item.albumId)
  )
    return (
      'https://www.kugou.com/song/#hash=' +
      item.hash +
      '&album_id=' +
      item.albumId
    );
  if (!/^\d+$/.test(id)) return search;
  if (key === 'netease') return 'https://music.163.com/#/song?id=' + id;
  if (key === 'kuwo') return 'https://www.kuwo.cn/play_detail/' + id;
  return search;
}
const clean = (s) =>
  String(s || '')
    .normalize('NFKC')
    .replace(/\\+u0026/gi, '&')
    .toLowerCase()
    .replace(/\[music\.migu\.cn\]/gi, '')
    .trim();
const norm = (s) =>
  clean(s).replace(/[\s·,，、。:：_—–\-()（）\[\]【】!?！？'’"]/gu, '');
const credits = (s) =>
  clean(s)
    .split(/\s*(?:[、,&;|/]|\s+feat\.?\s+)\s*/i)
    .map(norm)
    .filter(Boolean)
    .sort()
    .join('|');
export const identity = (t) => norm(t.title) + '\n' + credits(t.artist);
const close = (x, y) =>
  !x.duration || !y.duration || Math.abs(x.duration - y.duration) <= 3;
function known(album) {
  if (!album || album === '未知专辑') return '';
  // Keep the work and medium in the key, including any season/volume.
  return norm(album).replace(
    /(.+)(电视剧|电影|网剧|动画|游戏)原声专辑$/u,
    '$1$2原声带',
  );
}
export function matchPlaylist(songs, own) {
  const index = new Map();
  for (const t of own) {
    const k = identity(t);
    index.set(k, index.has(k) ? null : t);
  }
  return songs.map((s) => {
    const t = index.get(identity(s));
    return t && sameRecording(s, t) ? t : null;
  });
}
export function sameRecording(a, b) {
  return (
    !!norm(a.title) &&
    !!credits(a.artist) &&
    identity(a) === identity(b) &&
    close(a, b) &&
    (!known(a.album) || !known(b.album) || known(a.album) === known(b.album))
  );
}
// Preserve the listener's explicit song/artist/version before ranking
// comparable hits. Title simplification here never affects playback matching.
const rendition =
  /\b(?:live|remix|cover|instrumental|karaoke|acoustic|dj)\b|翻唱|伴奏|现场|混音|改编|纯音乐|演唱会|原唱[:：]|dj版/i;
function relevance(group, keyword) {
  const title = norm(group.title);
  const artist = norm(group.artist);
  const base = norm(clean(group.title).replace(/(?:\s*\([^()]*\))+\s*$/u, ''));
  if (!keyword) return 0;
  if (
    [title + artist, artist + title, base + artist, artist + base].includes(
      keyword,
    )
  )
    return 5;
  if ([title, base, artist].includes(keyword)) return 4;
  if (title.includes(keyword) || artist.includes(keyword)) return 3;
  if ((title + artist).includes(keyword) || (artist + title).includes(keyword))
    return 2;
  return 1;
}

function rankResults(groups, query, results) {
  const keyword = norm(query);
  const originals = new Map();
  const positions = new Map();
  for (const { key } of sources) {
    (results[key] || []).forEach((t, i) => {
      const uid = key + ':' + t.id;
      if (!positions.has(uid)) positions.set(uid, i);
      if (!t.original || rendition.test(clean(t.title))) return;
      const k = identity(t);
      if (!originals.has(k)) originals.set(k, []);
      originals.get(k).push(t);
    });
  }
  for (const group of groups) {
    const items = [...group.items, ...(group.backups || [])];
    // A scoped search can reuse an explicit flag from a matching recording
    // on another platform, only with a known duration on both sides.
    const marked = (originals.get(identity(group)) || []).filter(
      (t) =>
        items.includes(t) ||
        (t.duration > 0 && group.duration > 0 && sameRecording(group, t)),
    );
    group.originalSources = [...new Set(marked.map((t) => t.key))];
    group.relevance = relevance(group, keyword);
    // Use one vote per platform, even for lists containing duplicate IDs.
    // Metadata-free platforms contribute via position, not a zero play count.
    const signals = new Map();
    for (const item of items) {
      const position = positions.get(item.key + ':' + item.id) ?? group.rank;
      const placement = 1 / (1 + position / 5);
      const weight = Number.isFinite(item.heat)
        ? 0.68 * item.heat + 0.32 * placement
        : 0.74 * placement;
      signals.set(item.key, Math.max(signals.get(item.key) || 0, weight));
    }
    const votes = [...signals.values()].sort((a, b) => b - a);
    group.score =
      votes[0] +
      0.22 * (votes[1] || 0) +
      0.08 * (votes[2] || 0) +
      0.04 * (votes[3] || 0) +
      0.02 * (votes[4] || 0);
  }
  return groups.sort(
    (a, b) =>
      b.relevance - a.relevance ||
      Number(!!b.originalSources.length) - Number(!!a.originalSources.length) ||
      b.score - a.score ||
      Number(!!b.local) - Number(!!a.local) ||
      a.rank - b.rank,
  );
}

// Group only compatible recordings. Do not erase version labels or infer an
// artist from a title. A local play button always points to a real library id.
export function aggregate(results, local, query, scope = 'all') {
  const index = new Map(),
    buckets = new Map(),
    groups = [];
  for (const t of local) {
    if (
      t.demo != null ||
      !norm(t.title) ||
      !credits(t.artist) ||
      t.artist === '未知歌手'
    )
      continue;
    const k = identity(t);
    if (!index.has(k)) index.set(k, []);
    index.get(k).push(t);
  }
  const seen = new Set();
  for (const { key } of sources) {
    if (scope !== 'all' && scope !== 'community' && scope !== key) continue;
    const rows = results[key] || [];
    rows.forEach((item, rank) => {
      const uid = key + ':' + item.id;
      if (seen.has(uid)) return;
      seen.add(uid);
      const k = identity(item);
      if (!buckets.has(k)) buckets.set(k, []);
      const bucket = buckets.get(k);
      let group = bucket.find(
        (g) =>
          (!g.items.some((t) => t.key === key) ||
            (item.duration > 0 && g.duration > 0)) &&
          g.items.every((t) => close(t, item)) &&
          (!known(g.album) ||
            !known(item.album) ||
            known(g.album) === known(item.album)),
      );
      if (!group) {
        group = {
          uid,
          title: item.title,
          artist: item.artist,
          album: '',
          duration: 0,
          rank,
          items: [],
        };
        bucket.push(group);
        groups.push(group);
      }
      group.album ||= item.album;
      group.duration ||= item.duration;
      group.rank = Math.min(rank, group.rank);
      const first = group.items.find((t) => t.key === key);
      if (!first) group.items.push(item);
      // One platform badge per recording, but its catalogue can have multiple
      // IDs with different playback rights. Keep those candidates for checks.
      else if (item.duration && first.duration && sameRecording(first, item)) {
        (group.backups ??= []).push(item);
      }
    });
  }
  for (const group of groups) {
    let possible = (index.get(identity(group)) || []).filter((t) =>
      group.items.every((i) => close(t, i)),
    );
    const exactAlbum = possible.filter(
      (t) => known(group.album) && known(t.album) === known(group.album),
    );
    if (exactAlbum.length) possible = exactAlbum;
    if (
      possible.length === 1 &&
      (!known(group.album) || !known(possible[0].album) || exactAlbum.length)
    )
      group.local = possible[0];
  }
  for (const group of groups) {
    group.community =
      group.items.some((t) => t.community) ||
      !!group.backups?.some((t) => t.community);
  }
  return rankResults(
    scope === 'community' ? groups.filter((g) => g.community) : groups,
    query,
    results,
  );
}
