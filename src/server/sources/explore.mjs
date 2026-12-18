import { buildDirectory } from './together-catalog.mjs';
import { charts, categories } from '../../shared/library/explore-data.mjs';
import { onlineRecord } from '../../shared/library/collections.mjs';
import { ncmTrack } from '../library/playlist-import.mjs';
const clean = (s) =>
  typeof s === 'string'
    ? s
        .replace(/&amp;|\\+u0026/gi, '&')
        .trim()
        .slice(0, 240)
    : '';
const image = (s) =>
  /^https?:\/\/[\w-]+\.music\.126\.net\//i.test(s)
    ? s.replace(/^http:/, 'https:') + '?param=400y400'
    : '';
const valid = (n) => /^[1-9]\d{0,14}$/.test(String(n));
const api = 'https://music.163.com/api/';
function fail(message, status = 502) {
  throw Object.assign(Error(message), { status });
}
const invalid = () => fail('无效的发现音乐请求', 400);
function detail(name, rows, info = {}) {
  const songs = [
    ...new Map(rows.filter(Boolean).map((t) => [t.id, t])).values(),
  ].slice(0, 500);
  if (!songs.length) fail('平台暂时没有返回歌曲，稍后再试');
  return { name: clean(name), songs, ...info };
}
function cloudSong(t) {
  const artists = t.ar || t.artists,
    album = t.al || t.album;
  const song = ncmTrack({ ...t, artists, album, duration: t.dt ?? t.duration });
  return (
    song && {
      ...song,
      artistRef: valid(artists?.[0]?.id) ? String(artists[0].id) : '',
      albumRef: valid(album?.id) ? String(album.id) : '',
    }
  );
}
export function chartTracks(key, raw) {
  const data =
    key === 'kugou'
      ? JSON.parse(
          raw.match(/global\.features\s*=\s*(\[.*\])\s*;?\s*$/m)?.[1] || '[]',
        )
      : JSON.parse(raw);
  const prefix = { qq: 'qq-', kuwo: 'kw-', migu: 'mg-', kugou: 'kg-' }[key];
  const song = (id, title, artist, album, duration, extra = {}) =>
    onlineRecord({
      online: true,
      id: prefix + id,
      sourceId: String(id),
      title: clean(title),
      artist: clean(artist),
      album: clean(album),
      duration: Number(duration) || 0,
      key,
      ...extra,
    });
  if (key === 'qq')
    return data.songlist.map(({ data: s }) =>
      song(
        s.songmid,
        s.songname,
        s.singer.map((a) => a.name).join('、'),
        s.albumname,
        s.interval,
        {
          playerId: String(s.songid),
          cover: s.albummid
            ? 'https://y.gtimg.cn/music/photo_new/T002R300x300M000' +
              s.albummid +
              '.jpg'
            : null,
        },
      ),
    );
  if (key === 'kuwo')
    return data.musiclist.map((s) =>
      song(s.id, s.name, s.artist, s.album, s.song_duration || s.duration),
    );
  if (key === 'kugou')
    return data.map((s) =>
      song(
        s.Hash,
        s.FileName.replace(/^[\s\S]*? - /, ''),
        s.author_name || s.FileName.split(' - ')[0],
        '',
        s.timeLen,
        { albumId: String(s.album_id) },
      ),
    );
  return data.columnInfo.contents.map(
    ({ objectInfo: s }) =>
      s &&
      song(
        s.contentId,
        s.songName,
        s.singer,
        s.album,
        String(s.length)
          .split(':')
          .reduce((v, t) => 60 * v + Number(t), 0),
        { cover: s.albumImgs?.[1]?.img },
      ),
  );
}
export function createExplore(importList, fetcher = fetch) {
  const cache = new Map(),
    pending = new Map();
  async function read(url, asText = false) {
    const r = await fetcher(url, {
      signal: AbortSignal.timeout(10500),
      redirect: 'error',
      headers: {
        'User-Agent': 'Mozilla/5.0',
        Referer: new URL(url).origin + '/',
      },
    });
    if (!r.ok || !r.body) {
      await r.body?.cancel();
      fail('平台暂时无法访问');
    }
    const chunks = [];
    let n = 0;
    for await (const b of r.body) {
      if ((n += b.length) > 8 * 1024 * 1024) fail('平台返回数据过大');
      chunks.push(b);
    }
    const text = Buffer.concat(chunks).toString('utf8');
    return asText ? text : JSON.parse(text);
  }
  const directory = buildDirectory({
    read,
    fetcher,
    cloudSong,
    detail,
    importList,
  });
  async function load(input) {
    const { op, id, key, category, page, term } = input;
    if (
      [
        'directory',
        'picks',
        'radar',
        'releases',
        'trending',
        'newSongs',
        'artistSongs',
        'artistAlbums',
      ].includes(op) ||
      (['artist', 'album', 'list'].includes(op) && key && key !== 'netease')
    )
      return directory(input);
    if (op === 'hot') {
      const d = await read(api + 'search/hot?type=1111');
      return {
        words: d.result.hots
          .map((x) => clean(x.first))
          .filter(Boolean)
          .slice(0, 12),
      };
    }
    if (op === 'suggest') {
      if (
        typeof term !== 'string' ||
        !term.trim() ||
        term.length > 120 ||
        !term.isWellFormed()
      )
        invalid();
      const { result: r } = await read(
        api + 'search/suggest/web?s=' + encodeURIComponent(term),
      );
      const map = (rows, kind) =>
        (rows || [])
          .filter((t) => valid(t.id))
          .slice(0, kind === 'song' ? 5 : 2)
          .map((t) => ({
            kind,
            id: String(t.id),
            name: clean(t.name),
            by: clean(t.artist?.name || t.artists?.[0]?.name),
          }));
      return {
        items: [
          ...map(r?.artists, 'artist'),
          ...map(r?.albums, 'album'),
          ...map(r?.songs, 'song'),
        ],
      };
    }
    if (op === 'lists') {
      if (
        !categories.includes(category) ||
        !Number.isInteger(page) ||
        page < 0 ||
        page > 49 ||
        !['hot', 'new'].includes(key)
      )
        invalid();
      const data = await read(
        api +
          'playlist/list?cat=' +
          encodeURIComponent(category) +
          '&order=' +
          key +
          '&limit=18&offset=' +
          page * 18,
      );
      return {
        lists: data.playlists
          .filter((x) => valid(x.id))
          .map((x) => ({
            id: String(x.id),
            name: clean(x.name),
            cover: image(x.coverImgUrl),
            count: Number(x.trackCount),
            plays: Number(x.playCount),
          })),
        more: !!data.more && page < 49,
      };
    }
    if (typeof id !== 'string' || !valid(id)) invalid();
    if (op === 'biography') {
      if (key !== 'netease') invalid();
      const d = await read(api + 'artist/introduction?id=' + id);
      if (d.code !== 200) fail('歌手简介暂不可用');
      const text = (s) =>
        typeof s === 'string' ? s.trim().slice(0, 3600) : '';
      return {
        intro: text(d.briefDesc),
        sections: (Array.isArray(d.introduction) ? d.introduction : [])
          .slice(0, 8)
          .map((x) => ({ title: clean(x.ti), body: text(x.txt) }))
          .filter((x) => x.title && x.body),
      };
    }
    if (op === 'chart') {
      const group = charts.find((x) => x.key === key),
        chart = group?.entries.find((x) => x[0] === id);
      if (!chart) invalid();
      if (key !== 'netease') {
        const index = page ?? 0;
        if (!Number.isInteger(index) || index < 0 || index > 22) invalid();
        const url = {
          qq:
            'https://c.y.qq.com/v8/fcg-bin/fcg_v8_toplist_cp.fcg?topid=' +
            id +
            '&format=json&num=100',
          kuwo:
            'https://kbangserver.kuwo.cn/ksong.s?from=pc&fmt=json&type=bang&data=content&id=' +
            id +
            '&pn=0&rn=100',
          migu:
            'https://app.c.nf.migu.cn/MIGUM2.0/v1.0/content/querycontentbyId.do?columnId=' +
            id +
            '&needAll=0',
          kugou:
            'https://www.kugou.com/yy/rank/home/' +
            (index + 1) +
            '-' +
            id +
            '.html',
        }[key];
        const tracks = chartTracks(key, await read(url, true));
        return detail(group.label + ' · ' + chart[1], tracks, {
          more: key === 'kugou' && tracks.length >= 22 && index < 22,
        });
      }
    }
    if (op === 'list' || op === 'chart')
      return importList({ op: 'link', key: 'netease', input: id });
    if (op === 'artist' || op === 'album') {
      const d = await read(
        api + (op === 'artist' ? 'artist/' : 'v1/album/') + id,
      );
      const parent = d[op];
      if (String(parent?.id) !== id) fail('平台暂未开放此详情');
      return detail(
        parent.name,
        (op === 'artist' ? d.hotSongs : d.songs).map(cloudSong),
        {
          cover: image(parent.picUrl),
          intro: clean(
            parent.briefDesc || parent.artist?.name || parent.description,
          ),
        },
      );
    }
    invalid();
  }
  return async (input) => {
    if (!input || typeof input !== 'object') invalid();
    const k = JSON.stringify(input),
      hit = cache.get(k);
    if (input.op !== 'picks' && hit?.until > Date.now()) return hit.result;
    if (pending.has(k)) return pending.get(k);
    if (pending.size >= 10) fail('正在读取其他榜单，请稍后重试', 429);
    const task = load(input)
      .then((result) => {
        if (cache.size >= 80) cache.delete(cache.keys().next().value);
        if (input.op !== 'picks')
          cache.set(k, { result, until: Date.now() + 300000 });
        return result;
      })
      .catch((e) => {
        if (e.status) throw e;
        fail('暂时无法读取平台数据，请重试或切换来源');
      })
      .finally(() => pending.delete(k));
    pending.set(k, task);
    return task;
  };
}
