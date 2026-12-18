import { LRUCache } from 'lru-cache';
import { qualityPlan, tiers } from './quality-policy.mjs';
import {
  getStreamUrlCacheTtl,
  isStreamUrlExpired,
} from '../../../vendor/music-together/streamUrlLifetime.mjs';
import { isLX } from '../../shared/sources/lx-routes.mjs';
import { parseTrackRef, trackRef } from '../../shared/sources/source-spec.mjs';
import { backupName, platformOf } from '../../shared/sources/lx-routes.mjs';
import { checkMp3 } from './public-audio.mjs';
import { catalogBlock } from '../lx/lx-diagnostics.mjs';
import { readSmall } from './public-audio.mjs';
import { albumArt } from '../library/album-art.mjs';
import { qqTiming } from './community-stream.mjs';
import { qqStream, qqMid, qqLyrics, createGD } from './community-stream.mjs';
import { kugouStream, kugouLyrics } from './kugou-stream.mjs';
import { kuwoStream, kuwoLyrics } from './kuwo-stream.mjs';
import { miguStream, miguLyrics } from './migu-stream.mjs';
import { alignTranslation } from '../../shared/lyrics/verses.mjs';
import { readableLyrics } from '../../shared/library/music-text.mjs';

const fail = (message, status = 502) => {
  throw Object.assign(new Error(message), { status });
};
const unavailable = () =>
  fail('网易云音乐暂未提供这首歌的公开播放，请前往官网查看。', 422);
const short = (s) =>
  typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
function cdn(raw) {
  if (!raw) return null;
  try {
    const u = new URL(raw, 'https://music.163.com');
    if (
      !/^https?:$/.test(u.protocol) ||
      u.port ||
      u.username ||
      u.password ||
      !/^[a-z0-9-]+\.music\.126\.net$/i.test(u.hostname)
    )
      return null;
    u.protocol = 'https:';
    return u.href;
  } catch {
    return null;
  }
}
async function json(request, path) {
  const r = await request('https://music.163.com/api/song/' + path, {
    signal: AbortSignal.timeout(7000),
    redirect: 'error',
  });
  if (!r.ok || !r.body) {
    await r.body?.cancel();
    fail('平台暂时无法返回歌曲信息');
  }
  const parts = [];
  let n = 0;
  for await (const chunk of r.body) {
    n += chunk.length;
    if (n > 1024 * 1024) fail('平台响应过大');
    parts.push(chunk);
  }
  return JSON.parse(Buffer.concat(parts).toString('utf8'));
}
// Check separate download privileges for the exact standard-quality file.
// Missing privileges never prevent ordinary online playback.
async function publicDownloadSize(request, id, song) {
  if (
    song.fee !== 0 ||
    song.status !== 0 ||
    !Number.isSafeInteger(song.lMusic?.size) ||
    song.lMusic?.bitrate !== 128000
  )
    return 0;
  const url =
    'https://music.163.com/api/v3/song/detail?c=' +
    encodeURIComponent(JSON.stringify([{ id: Number(id) }]));
  const brief = (uri, opts) =>
    request(uri, { ...opts, signal: AbortSignal.timeout(2500) });
  const result = JSON.parse(await readSmall(brief, url, unavailable));
  const rights = result.privileges?.find((x) => String(x.id) === id);
  const row = result.songs?.find((x) => String(x.id) === id);
  if (
    result.code !== 200 ||
    rights?.fee !== 0 ||
    rights.st !== 0 ||
    rights.payed !== 0 ||
    !(rights.dl >= 128000 && rights.downloadMaxbr >= 128000) ||
    row?.fee !== 0 ||
    row.l?.br !== 128000 ||
    row.l.size !== song.lMusic.size
  )
    return 0;
  return row.l.size;
}

// Only the provider's public, unauthenticated media link is eligible. Do not
// accept user-supplied URLs, forward cookies or follow website redirects.
async function netease(request, id, route, via, preferred = '128k') {
  const info = await json(request, 'detail/?ids=%5B' + id + '%5D');
  const song = info.songs?.find((x) => String(x.id) === id);
  if (isLX(via) && song && [1, 4].includes(song.fee))
    catalogBlock('网易云标记为会员或付费播放', song.name);
  if (
    !song ||
    ![0, 8].includes(song.fee) ||
    song.status < 0 ||
    song.noCopyrightRcmd ||
    !short(song.name)
  )
    unavailable();
  let quality;
  const selected = async () => {
    if (preferred !== '128k') {
      const upgraded = await publicPlayback(request, id, song, preferred).catch(
        () => null,
      );
      if (upgraded) {
        quality = upgraded.quality;
        return upgraded.url;
      }
    }
    return primaryNetease(request, id);
  };
  const [url, downloadBytes] = route
    ? [await route(request, id, song), 0]
    : await Promise.all([
        selected(),
        publicDownloadSize(request, id, song).catch(() => 0),
      ]);
  const artist = (song.artists || [])
    .map((a) => short(a.name))
    .filter(Boolean)
    .join('、');
  if (!artist) unavailable();
  return {
    url,
    track: {
      id: (via ? via + '-' : 'net-') + id,
      ...(downloadBytes > 0 ? { downloadBytes } : {}),
      ...(quality ? { quality } : {}),
      ...(via ? { via } : {}),
      online: true,
      key: 'netease',
      sourceId: id,
      title: short(song.name),
      artist,
      album: short(song.album?.name) || '未知专辑',
      duration: Math.round(Number(song.duration) / 1000) || 0,
      format: via
        ? '网易云音乐 · ' + backupName(via)
        : '网易云音乐 · ' + (quality || '在线'),
      cover: cdn(song.album?.picUrl) || (await albumArt('netease', song.album)),
    },
  };
}
// Only advertise tiers explicitly available to this anonymous listener.
// A file listed in the catalogue is not itself permission to play it.
export function lxNeteaseSizes(row, rights, duration) {
  const sizes = { '128k': row.l.size };
  const cap = Math.min(rights.pl, rights.playMaxbr);
  if (
    cap >= 192000 &&
    row.m?.br === 192000 &&
    Number.isSafeInteger(row.m.size) &&
    row.m.size >= duration * 21 &&
    row.m.size <= duration * 27 + 131072
  )
    sizes['192k'] = row.m.size;
  if (
    cap >= 320000 &&
    row.h?.br === 320000 &&
    Number.isSafeInteger(row.h.size) &&
    row.h.size >= duration * 37 &&
    row.h.size <= duration * 43 + 131072
  )
    sizes['320k'] = row.h.size;
  for (const [type, tier, threshold] of [
    ['flac', 'sq', 999000],
    ['flac24bit', 'hr', 1999000],
  ]) {
    const q = row[tier];
    if (
      cap >= threshold &&
      Number.isSafeInteger(q?.size) &&
      q.br > 0 &&
      q.br < 10000000 &&
      Math.abs(q.size - (duration * q.br) / 8000) <
        Math.max(131072, q.size * 0.03)
    )
      sizes[type] = q.size;
  }
  return sizes;
}
async function validateLXMedia(request, link, type, size, deny) {
  const u = new URL(link);
  if (
    !/^m[\w-]+\.music\.126\.net$/i.test(u.hostname) ||
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password
  )
    deny();
  if (type === '128k' || type === '192k' || type === '320k') {
    if (!u.pathname.endsWith('.mp3')) deny();
    return checkMp3(request, link, (n) => n === size, deny, {
      requireCors: true,
    });
  }
  if (!u.pathname.endsWith('.flac')) deny();
  const r = await request(link, {
    redirect: 'error',
    signal: AbortSignal.timeout(5500),
    headers: { Range: 'bytes=0-511' },
  });
  const reader = r.body?.getReader();
  try {
    if (
      !reader ||
      r.status !== 206 ||
      r.headers.get('access-control-allow-origin') !== '*' ||
      r.headers.get('content-range') !== 'bytes 0-511/' + size ||
      !/^audio\/(?:x-)?flac\b/i.test(r.headers.get('content-type') || '')
    )
      deny();
    const { value } = await reader.read();
    if (!value || Buffer.from(value).subarray(0, 4).toString() !== 'fLaC')
      deny();
  } finally {
    await reader?.cancel().catch(() => {});
  }
}
// QingLiang wy-qjqq protocol, reviewed from pdone/lx-music-source.
async function qingliang(request, id, song, plugin) {
  const deny = () => fail('轻量线路未能验证此版本的免费标准音源', 422);
  if (
    song.fee !== 0 ||
    song.status !== 0 ||
    song.lMusic?.bitrate !== 128000 ||
    !Number.isSafeInteger(song.lMusic?.size) ||
    !(song.duration > 60000)
  )
    deny();
  const size = song.lMusic.size;
  if (size < song.duration * 14 || size > song.duration * 19 + 131072) deny();
  const detail = JSON.parse(
    await readSmall(
      request,
      'https://music.163.com/api/v3/song/detail?c=' +
        encodeURIComponent(JSON.stringify([{ id: Number(id) }])),
      deny,
    ),
  );
  const rights = detail.privileges?.find((r) => String(r.id) === id);
  const row = detail.songs?.find((r) => String(r.id) === id);
  if (
    detail.code !== 200 ||
    rights?.fee !== 0 ||
    rights.st !== 0 ||
    !(rights.pl >= 128000 && rights.playMaxbr >= 128000) ||
    row?.fee !== 0 ||
    row.l?.br !== 128000 ||
    row.l.size !== size
  )
    deny();
  if (plugin) {
    const sizes = lxNeteaseSizes(row, rights, song.duration);
    return plugin(
      id,
      {
        title: song.name,
        artist: song.artists.map((t) => t.name).join('、'),
        duration: Math.round(song.duration / 1000),
        album: song.album?.name,
        albumId: song.album?.id,
        img: cdn(song.album?.picUrl),
        sizes,
      },
      (link, type) => validateLXMedia(request, link, type, sizes[type], deny),
    );
  }
  const result = JSON.parse(
    await readSmall(
      (url, options) =>
        request(url, {
          ...options,
          method: 'POST',
          body: new URLSearchParams({
            url: id,
            level: 'standard',
            type: 'json',
          }),
        }),
      'https://metings.qjqq.cn/Song_V1',
      deny,
    ),
  );
  const data = result.data;
  if (
    result.success !== true ||
    Number(result.status) !== 200 ||
    String(data?.id) !== id ||
    data.level !== 'standard' ||
    short(data.name) !== short(song.name) ||
    typeof data.url !== 'string' ||
    !/^https?:\/\//i.test(data.url)
  )
    deny();
  const url = cdn(data.url);
  if (
    !url ||
    !/^m[\w-]+\.music\.126\.net$/i.test(new URL(url).hostname) ||
    !new URL(url).pathname.endsWith('.mp3')
  )
    deny();
  await checkMp3(request, url, (n) => n === size, deny, { requireCors: true });
  return url;
}
// Ask only for publicly playable tiers. Independently verify declared rights,
// exact sizes and CORS. Standard downloads use their own unmodified resolver.
export async function publicPlayback(request, id, song, preferred) {
  const deadline = AbortSignal.timeout(3900);
  const bounded = (url, opts) =>
    request(url, { ...opts, signal: AbortSignal.any([opts.signal, deadline]) });
  return qingliang(bounded, id, song, async (mid, track, validate) => {
    for (const tier of qualityPlan(preferred, tiers, track.sizes)) {
      if (tier === '128k' || deadline.aborted) break;
      const br = {
        flac24bit: 1999000,
        flac: 999000,
        '320k': 320000,
        '192k': 192000,
      }[tier];
      try {
        const data = await json(
          bounded,
          'enhance/player/url?ids=%5B' + mid + '%5D&br=' + br,
        );
        const row = data.data?.find((t) => String(t.id) === mid);
        const url = cdn(row?.url);
        if (
          !url ||
          data.code !== 200 ||
          row.code !== 200 ||
          row.fee !== 0 ||
          row.freeTrialInfo ||
          row.size !== track.sizes[tier] ||
          isStreamUrlExpired('netease', url)
        )
          continue;
        await validate(url, tier);
        return { url, quality: tier };
      } catch {
        if (deadline.aborted) break;
      }
    }
    return null;
  });
}
async function primaryNetease(request, id) {
  const redirect = await request(
    'https://music.163.com/song/media/outer/url?id=' + id + '.mp3',
    {
      redirect: 'manual',
      signal: AbortSignal.timeout(6500),
    },
  );
  const url = cdn(redirect.headers.get('location'));
  await redirect.body?.cancel();
  if (![301, 302, 303, 307, 308].includes(redirect.status) || !url)
    unavailable();
  const sample = await request(url, {
    redirect: 'error',
    headers: { Range: 'bytes=0-511' },
    signal: AbortSignal.timeout(7000),
  });
  const reader = sample.body?.getReader();
  try {
    if (
      !reader ||
      !sample.ok ||
      !/^audio\/(?:mpeg|mp3)\b/i.test(
        sample.headers.get('content-type') || '',
      ) ||
      sample.headers.get('access-control-allow-origin') !== '*'
    )
      unavailable();
    const { value: b } = await reader.read();
    if (
      !b ||
      !(
        (b[0] === 73 && b[1] === 68 && b[2] === 51) ||
        (b[0] === 255 && (b[1] & 224) === 224)
      )
    )
      unavailable();
  } finally {
    await reader?.cancel().catch(() => {});
  }
  return url;
}
export function createStreaming(request = fetch, observe = () => {}, plugins) {
  async function pluginStream(key, id, only, sample = false) {
    if (!plugins || !isLX(key)) fail('插件线路不可用', 422);
    // All plugins in this race need the same verified catalog entry. Share
    // only bounded metadata, never a media response or plugin HTTP request.
    const metadata = new Map();
    return plugins.race(
      key,
      async (resolve, signal) => {
        const req = async (url, options = {}) => {
          const fetchCurrent = () =>
            request(url, {
              ...options,
              signal: options.signal
                ? AbortSignal.any([options.signal, signal])
                : signal,
            });
          if (options.method || options.headers || options.body)
            return fetchCurrent();
          if (!metadata.has(url))
            metadata.set(
              url,
              readSmall(fetchCurrent, url, () => fail('曲目信息暂不可用', 502)),
            );
          const body = await metadata.get(url);
          signal.throwIfAborted();
          return new Response(body);
        };
        const result = await {
          lxkw: () => kuwoStream(req, id, key, resolve),
          lxwy: () =>
            netease(req, id, (r, i, s) => qingliang(r, i, s, resolve), key),
          lxkg: () => kugouStream(req, id, resolve),
          lxmg: () => miguStream(req, id, resolve),
          lxtx: () => qqStream(req, id, resolve),
        }[key]();
        const track = result.track;
        if (
          track.sourceId !== id ||
          track.key !== platformOf(key) ||
          track.duration <= 60
        )
          unavailable();
        delete track.downloadBytes;
        track.via = key;
        track.id = key + '-' + id;
        return result;
      },
      only,
      undefined,
      sample,
    );
  }
  const gd = createGD();
  const cache = new LRUCache({ max: 40 }),
    pending = new Map();
  const cacheId = (key, sourceId) =>
    key +
    ':' +
    sourceId +
    (isLX(key) || key === 'netease' ? ':' + plugins?.revision : '');
  const forget = (key, id) =>
    cache.delete(cacheId(key === 'qqDirect' ? 'qq' : key, id));
  async function resolve(key, sourceId) {
    const id = cacheId(key, sourceId);
    const hit = cache.get(id);
    const platform = platformOf(key);
    if (hit && !isStreamUrlExpired(platform, hit.url)) return hit;
    cache.delete(id);
    if (pending.has(id)) return pending.get(id);
    if (pending.size >= 5) fail('请等待正在检查的歌曲完成', 429);
    const stream = {
      netease: (req, id) => netease(req, id, null, null, plugins?.quality),
      qq: qqStream,
      gd: (req, mid) => netease(req, mid, gd, 'gd'),
      ql: (req, mid) => netease(req, mid, qingliang, 'ql'),
      migu: miguStream,
      kuwo: kuwoStream,
      sy: (req, id) => kuwoStream(req, id, 'sy'),
      kugou: kugouStream,
    }[key];
    const start = Date.now();
    const task = (
      isLX(key) ? pluginStream(key, sourceId) : stream(request, sourceId)
    )
      .then((value) => {
        if (isStreamUrlExpired(platform, value.url))
          fail('音频地址即将失效，正在尝试其他来源', 422);
        observe(key, true, Date.now() - start);
        const ttl = Math.min(60000, getStreamUrlCacheTtl(platform, value.url));
        if (ttl > 0) cache.set(id, value, { ttl });
        return value;
      })
      .catch((e) => {
        // A missing or restricted recording is not a broken connection.
        // Rate limits from our own queue also say nothing about upstream health.
        if (e.status !== 429)
          observe(key, false, Date.now() - start, e.status !== 422);
        if (e.status) throw e;
        fail('平台连接失败，请稍后重试');
      })
      .finally(() => pending.delete(id));
    pending.set(id, task);
    return task;
  }
  async function command(body) {
    const { op, id, key } = body || {};
    if (
      op === 'timing' &&
      key === 'qq' &&
      typeof id === 'string' &&
      qqMid.test(id)
    )
      return qqTiming(request, id);
    const ref = trackRef(key, id);
    if (!ref || !['check', 'play'].includes(op))
      fail('不支持的播放来源或歌曲编号', 400);
    const { track, url } = await resolve(ref.route, id);
    return op === 'play' ? { url } : { track };
  }
  async function lyrics(id) {
    const ref = parseTrackRef(id);
    if (!ref) fail('无效歌曲编号', 400);
    const read = {
      qq: qqLyrics,
      kuwo: kuwoLyrics,
      kugou: kugouLyrics,
      migu: miguLyrics,
    }[ref.platform];
    if (read) return read(request, ref.id);
    try {
      const data = await json(
        request,
        'lyric?id=' + ref.id + '&lv=-1&kv=-1&tv=-1',
      );
      const text = readableLyrics(data.lrc?.lyric) || '';
      const translation = readableLyrics(data.tlyric?.lyric) || '';
      return {
        source: '网易云音乐',
        text:
          text && translation
            ? alignTranslation(text, translation) || text
            : text,
        instrumental: !!data.nolyric || /纯音乐，请欣赏/.test(text),
      };
    } catch {
      return { source: '在线歌词暂不可用', text: '' };
    }
  }
  return { command, lyrics, pluginStream, forget };
}
