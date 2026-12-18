import { LRUCache } from 'lru-cache';
import { setTimeout as delay } from 'node:timers/promises';
import { qqLookup } from './together-api.mjs';
import { artworkURL } from '../../shared/theme.mjs';
import { searchSources, communitySources } from '../../shared/sources/source-spec.mjs';
const limit = 20,
  maxBytes = 2 * 1024 * 1024;
function error(message, status = 502) {
  return Object.assign(new Error(message), { status });
}
function endpoint(key, term, page) {
  const q = encodeURIComponent(term),
    offset = (page - 1) * limit;
  return {
    'lx-netease': 'https://oiapi.net/api/Music_163?name=' + q + '&page=' + page,
    'lx-kuwo': 'https://oiapi.net/api/Kuwo?msg=' + q + '&page=' + page,
    'lx-migu': 'https://oiapi.net/api/MiGu_Music?msg=' + q + '&page=' + page,
    netease:
      'https://music.163.com/api/search/get/web?s=' +
      q +
      '&type=1&offset=' +
      offset +
      '&limit=' +
      limit,
    qq:
      'https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?key=' +
      q +
      '&format=json',
    kugou:
      'https://songsearch.kugou.com/song_search_v2?keyword=' +
      q +
      '&page=' +
      page +
      '&pagesize=' +
      limit +
      '&platform=WebFilter&format=json',
    kuwo:
      'https://search.kuwo.cn/r.s?all=' +
      q +
      '&ft=music&client=kt&cluster=0&pn=' +
      (page - 1) +
      '&rn=' +
      limit +
      '&rformat=json&encoding=utf8&vipver=1&correct=1&strategy=2012&issubtitle=1&ver=mbox',
    migu:
      'https://app.u.nf.migu.cn/pc/resource/song/item/search/v1.0?text=' +
      q +
      '&pageNo=' +
      page +
      '&pageSize=' +
      limit,
  }[key];
}
const entities = {
  amp: '&',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  lt: '<',
  gt: '>',
};
function text(value) {
  if (typeof value !== 'string') return '';
  return value
    .slice(0, 1200)
    .replace(/\\+u0026/gi, '&')
    .replace(/<\/?(?:em|strong|span|b)(?:\s[^>]*)?>/gi, '')
    .replace(
      /&(amp|quot|apos|nbsp|lt|gt|#39|#x27);/gi,
      (_, x) => entities[x.toLowerCase()] || "'",
    )
    .replace(/[\s\u0000-\u001f]+/gu, ' ')
    .trim()
    .slice(0, 240);
}
// Kuwo's catalog sometimes uses single-quoted JSON strings. Decode the
// strings only, then require the full document to parse as JSON.
export function kuwoJson(raw) {
  try {
    return JSON.parse(raw);
  } catch {
    return JSON.parse(
      raw.replace(/"(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'/g, (s) => {
        if (s[0] === '"') return s;
        return (
          '"' +
          s
            .slice(1, -1)
            .replace(/\\.|"/g, (c) =>
              c === "\\'" ? "'" : c === '"' ? '\\"' : c,
            ) +
          '"'
        );
      }),
    );
  }
}
const names = (list) =>
  Array.isArray(list)
    ? list
        .map((x) => text(x?.name))
        .filter(Boolean)
        .join('、')
    : '';
// Provider numbers use different scales. Keep only bounded numeric hints;
// raw media metadata never leaves the search service.
function popularity(key, song) {
  const unit = (n) => Math.min(1, Math.max(0, n));
  if (key === 'kuwo') {
    const score = Number(song.SCORE100);
    if (score > 0 && score <= 100) return score / 100;
  }
  if (key === 'kugou') {
    const heat = Number(song.HeatLevel);
    const owners = Number(song.OwnerCount);
    const count =
      Number.isSafeInteger(owners) && owners > 0
        ? unit(Math.log10(owners + 1) / 7)
        : null;
    if (heat > 0 && heat <= 10)
      return 0.65 * unit(heat / 6) + 0.35 * (count ?? unit(heat / 6));
    if (count !== null) return count;
  }
  if (key === 'migu') {
    const m = /^(\d{1,12}(?:\.\d{1,3})?)\s*([万亿]?)$/.exec(
      text(song.playNumDesc),
    );
    if (m) {
      const plays = +m[1] * (m[2] === '万' ? 1e4 : m[2] === '亿' ? 1e8 : 1);
      if (plays > 0) return unit(Math.log10(plays + 1) / 9);
    }
  }
  return null;
}
export function decodeResults(key, raw, page = 1) {
  const v = key === 'kuwo' ? kuwoJson(raw) : JSON.parse(raw);
  let items,
    total,
    extract,
    size = limit;
  const route = communitySources.find((s) => s.key === key);
  const platform = route?.platform || key;
  // OIAPI list mode returns metadata only to the app. Never request a
  // numbered playback result or trust media URLs / pay flags from the list.
  if (route) {
    if (v?.code !== (platform === 'netease' ? 0 : 1))
      throw error('社区搜索暂时不可用');
    items = Array.isArray(v.data) ? v.data : v.data?.items;
    size = platform === 'netease' ? 30 : platform === 'kuwo' ? 10 : 20;
    extract =
      platform === 'netease'
        ? (x) => [x.id, x.name, names(x.singers), '', 0]
        : platform === 'kuwo'
          ? (x) => [
              String(x.rid ?? '').replace(/^MUSIC_/, ''),
              x.song,
              x.singer,
              x.album,
              x.time,
            ]
          : (x) => [
              x.contentId,
              x.song,
              x.singer ||
                (Array.isArray(x.singers)
                  ? x.singers.map(text).filter(Boolean).join('、')
                  : ''),
              '',
              0,
            ];
  } else if (key === 'netease' && v.code === 200) {
    items = v.result?.songs;
    total = v.result?.songCount;
    extract = (x) => [
      x.id,
      x.name,
      names(x.artists || x.ar),
      x.album?.name || x.al?.name,
      (x.duration ?? x.dt) / 1000,
    ];
  } else if (key === 'qq' && v.code === 0) {
    const song = v.data?.song;
    items = song?.itemlist;
    total = song?.count;
    extract = (x) => [x.mid, x.name, x.singer, '', 0];
  } else if (key === 'kugou' && v.status === 1) {
    items = v.data?.lists;
    total = v.data?.total;
    extract = (x) => [
      x.MixSongID || x.ID || x.Audioid,
      x.SongName,
      x.SingerName,
      x.AlbumName,
      x.Duration,
    ];
  } else if (key === 'kuwo') {
    items = v.abslist;
    total = v.TOTAL;
    extract = (x) => [
      String(x.MUSICRID || '').replace(/^MUSIC_/, ''),
      x.SONGNAME || x.NAME,
      x.ARTIST,
      x.ALBUM,
      x.DURATION,
    ];
  } else if (key === 'migu') {
    items = Array.isArray(v)
      ? v
      : v.data?.songList || v.songList || v.songResultData?.result;
    extract = (x) => [
      x.contentId || x.songId,
      x.songName,
      names(x.singerList) || x.singer,
      x.album,
      x.duration,
    ];
  }
  if (!items && Number(total) === 0) items = [];
  if (!Array.isArray(items)) throw error('平台暂未提供可用结果');
  const rows = [],
    ids = new Set();
  for (const x of items.slice(0, size)) {
    if (!x || typeof x !== 'object') continue;
    const [rawId, title, artist, album, seconds] = extract(x);
    const id = String(rawId ?? '');
    if (
      route &&
      ((typeof rawId !== 'string' && !Number.isSafeInteger(rawId)) ||
        !(platform === 'migu' ? /^[1-9]\d{17}$/ : /^[1-9]\d{0,11}$/).test(id))
    )
      continue;
    if (
      !/^[\da-zA-Z_-]{1,64}$/.test(id) ||
      ids.has(id) ||
      !text(title) ||
      !text(artist)
    )
      continue;
    ids.add(id);
    const img = artworkURL(
      String(
        x.album?.picUrl ||
          x.al?.picUrl ||
          x.albumImgs?.[1]?.img ||
          x.Image ||
          x.img ||
          '',
      )
        .replace(/^http:/, 'https:')
        .replace('{size}', '150'),
    );
    const item = {
      ...(img ? { img } : {}),
      key: platform,
      ...(route ? { community: true } : {}),
      id,
      title: text(title),
      artist: text(artist),
      album: text(album),
      duration: seconds > 0 && seconds < 86400 ? Math.round(seconds) : 0,
    };
    if (
      (key === 'kuwo' && [1, '1'].includes(x.originalsongtype)) ||
      (key === 'kugou' && [1, '1'].includes(x.IsOriginal))
    )
      item.original = true;
    const published =
      x.publishTime ||
      x.album?.publishTime ||
      x.PublishTime ||
      x.publishDate ||
      x.RELEASEDATE ||
      x.time_public;
    const year = Number(
      String(
        typeof published === 'number' && published > 100000000000
          ? new Date(published).getUTCFullYear()
          : published,
      ).slice(0, 4),
    );
    if (year >= 1900 && year <= new Date().getFullYear()) item.year = year;
    const heat = popularity(key, x);
    if (heat !== null) item.heat = Math.round(heat * 1000) / 1000;
    if (key === 'kugou' && /^[a-f0-9]{32}$/i.test(x.FileHash)) {
      item.hash = x.FileHash.toUpperCase();
      item.free = x.PayType === 0 && x.Privilege === 0 && item.duration > 60;
      if (/^\d{1,20}$/.test(x.AlbumID)) item.albumId = String(x.AlbumID);
    }
    if (key === 'qq' && /^[1-9]\d{0,14}$/.test(String(x.id)))
      item.playerId = String(x.id);
    rows.push(item);
  }
  if (items.length && !rows.length) throw error('平台返回格式有变化');
  const more =
    page < 20 &&
    key !== 'qq' &&
    rows.length > 0 &&
    (Number.isFinite(Number(total))
      ? page * size < Number(total)
      : items.length >= size);
  return { key, rows, more };
}
async function download(url, request) {
  const res = await request(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(8500),
    headers: { Accept: 'application/json, text/plain, */*' },
  });
  if (
    !res.ok ||
    !res.body ||
    Number(res.headers.get('content-length')) > maxBytes
  ) {
    await res.body?.cancel();
    throw error(res.status === 429 ? '平台繁忙，请稍后重试' : '平台暂时不可用');
  }
  const parts = [];
  let bytes = 0;
  for await (const part of res.body) {
    bytes += part.length;
    if (bytes > maxBytes) throw error('平台返回内容过大');
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}
export async function qqPage(request, term, page) {
  const { rows, more } = await qqLookup(request, term, page, 'song');
  const ids = new Map();
  for (const s of rows) {
    if (
      !/^[A-Za-z0-9]{14}$/.test(s.mid) ||
      !text(s.title || s.name) ||
      !names(s.singer)
    )
      continue;
    const row = {
      key: 'qq',
      id: s.mid,
      title: text(s.title || s.name),
      artist: names(s.singer),
      album: text(s.album?.name),
      duration: Math.max(
        0,
        Math.min(86399, Math.round(Number(s.interval) || 0)),
      ),
    };
    if (/^[A-Za-z0-9]{14}$/.test(s.album?.mid))
      row.img =
        'https://y.gtimg.cn/music/photo_new/T002R150x150M000' +
        s.album.mid +
        '.jpg';
    if (/^[1-9]\d{0,14}$/.test(String(s.id))) row.playerId = String(s.id);
    ids.set(row.id, row);
  }
  if (!ids.size && page === 1) throw Error('没有完整结果');
  return {
    key: 'qq',
    rows: [...ids.values()],
    more: !!ids.size && more && page < 20,
    paged: true,
  };
}
export function createSearch(
  request = fetch,
  lookup = endpoint,
  desktop = false,
) {
  const cache = new LRUCache({ max: 160, ttl: 180000 }),
    pending = new Map(),
    last = new Map();
  return async function search(body) {
    const { key, term, page = 1 } = body || {};
    if (
      !searchSources.some((s) => s.key === key) ||
      typeof term !== 'string' ||
      !term.trim() ||
      term.length > 120 ||
      /[\u0000-\u001f]/.test(term) ||
      !term.isWellFormed() ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > 20 ||
      (key === 'qq' && page !== 1 && !desktop)
    )
      throw error('请检查平台、关键词或页码', 400);
    const query = term.trim(),
      id = JSON.stringify([key, query, page]);
    const hit = cache.get(id);
    if (hit) return hit;
    if (pending.has(id)) return pending.get(id);
    if (Date.now() - (last.get(key) || 0) < 450 || pending.size >= 24)
      throw error('搜索过于频繁，请稍后重试', 429);
    last.set(key, Date.now());
    const normal = () =>
      download(lookup(key, query, page), request).then((raw) =>
        decodeResults(key, raw, page),
      );
    const task = (
      key === 'qq' && desktop
        ? qqPage(request, query, page)
            .catch(async (e) => {
              // Retry one short transport failure, never an upstream refusal or rate limit.
              if (
                (e instanceof TypeError && e.cause) ||
                [502, 503, 504].includes(e.statusCode)
              ) {
                await delay(500);
                return qqPage(request, query, page);
              }
              throw e;
            })
            .catch(() => {
              if (page !== 1) throw error('QQ 音乐暂时无法加载下一页，请重试');
              return normal().then((d) => ({ ...d, suggestions: true }));
            })
        : normal()
    )
      .then((data) => {
        if (data.suggestions) return data;
        cache.set(id, data);
        return data;
      })
      .catch((e) => {
        if (e.status) throw e;
        throw error(
          e.name === 'TimeoutError'
            ? '平台响应超时'
            : '平台暂时无法连接或返回了异常数据',
        );
      })
      .finally(() => pending.delete(id));
    pending.set(id, task);
    return task;
  };
}

// Built-in secondary catalog. A platform still has one vote in the merged list.
// Treat the two lookups independently so a timeout never hides a healthy result.
export function createBuiltinSearch(request = fetch) {
  const primary = createSearch(request, endpoint, true);
  const cloud = createSearch(
    request,
    (_key, term, page) =>
      'https://music.163.com/api/cloudsearch/pc?s=' +
      encodeURIComponent(term) +
      '&type=1&limit=20&offset=' +
      (page - 1) * 20,
  );
  return async (input) => {
    if (input?.key !== 'netease') return primary(input);
    const jobs = [primary(input), cloud(input)];
    const all = Promise.allSettled(jobs);
    const first = await Promise.any(jobs).catch((e) => {
      throw e.errors[0];
    });
    let timer;
    const settled = await Promise.race([
      all,
      new Promise((r) => {
        timer = setTimeout(() => r(null), first.rows.length ? 950 : 3500);
      }),
    ]);
    clearTimeout(timer);
    if (!settled) return first;
    const lists = settled
      .filter((r) => r.status === 'fulfilled')
      .map((r) => r.value);
    const rows = new Map();
    for (const data of lists)
      for (const t of data.rows) if (!rows.has(t.id)) rows.set(t.id, t);
    return {
      key: 'netease',
      rows: [...rows.values()],
      more: lists.some((d) => d.more),
    };
  };
}
