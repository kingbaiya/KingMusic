import { readableLyrics } from '../../shared/library/music-text.mjs';
import { alignTranslation } from '../../shared/lyrics/verses.mjs';
export const clean = (s) =>
  String(s ?? '')
    .replace(/\s*\[music\.migu\.cn\]\s*/gi, ' ')
    .trim()
    .slice(0, 160);
const norm = (s) =>
  clean(s)
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[\s\p{P}]+/gu, '');
const timed = (s) => /\[\d+:\d+/.test(s);
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
export function confidence(track, item) {
  if (
    !norm(track.title) ||
    !norm(track.artist) ||
    track.artist === '未知歌手' ||
    ![item.title, ...(item.aliases || [])].some(
      (x) => norm(x) === norm(track.title),
    ) ||
    ![item.artist, ...(item.credits || [])].some(
      (x) => norm(x) === norm(track.artist),
    ) ||
    item.alternate ||
    !track.duration ||
    !item.duration ||
    Math.abs(track.duration - item.duration) > 3
  )
    return 0;
  if (item.albumId && norm(item.album) !== norm(track.album)) return 0;
  const album = norm(track.album) === norm(item.album) && !!item.album;
  return (
    20 +
    (item.bilingual ? 2 : 0) +
    (album ? 8 : 0) +
    (timed(item.text) ? 4 : 0) -
    Math.abs(track.duration - item.duration)
  );
}
const pending = new Map();
async function remote(url, binary = false, html = false) {
  const host = new URL(url).hostname;
  if (!binary) {
    const when = Math.max(pending.get(host) || 0, Date.now());
    if (when - Date.now() > 4500) fail('请求过于频繁', 429);
    pending.set(host, when + 1150);
    if (when > Date.now())
      await new Promise((resolve) => setTimeout(resolve, when - Date.now()));
  }
  const signal = AbortSignal.timeout(12000);
  let r;
  for (let i = 0; i < 5; i++) {
    r = await fetch(url, {
      signal,
      redirect: 'manual',
      headers: {
        'User-Agent': 'KingMusic/1.2 (personal music player)',
        'Accept-Language': 'en-US',
      },
    });
    if (!binary && r.status === 503 && host === 'musicbrainz.org' && i === 0) {
      await r.body?.cancel();
      await new Promise((resolve) => setTimeout(resolve, 1600));
      continue;
    }
    if (!binary || ![301, 302, 303, 307, 308].includes(r.status)) break;
    await r.body?.cancel();
    const to = new URL(r.headers.get('location'), url);
    if (
      to.protocol !== 'https:' ||
      to.port ||
      to.username ||
      to.password ||
      !/(^|\.)(archive\.org|coverartarchive\.org)$/i.test(to.hostname)
    )
      fail('封面地址不可用');
    url = to.href;
  }
  if (!binary && r.status === 404) return null;
  if (!r.ok) fail('来源暂时不可用', 503);
  let len = 0;
  const chunks = [];
  for await (const chunk of r.body) {
    len += chunk.length;
    if (len > 4194304) fail('响应过大');
    chunks.push(chunk);
  }
  const value = Buffer.concat(chunks);
  return binary
    ? value
    : html
      ? value.toString('utf8')
      : JSON.parse(value.toString('utf8'));
}
// Only accept the cover attached to a server-resolved recording.
export async function sourcePicture({ key, cover }) {
  const url = new URL(cover);
  const host = {
    netease: /^[a-z0-9-]+\.music\.126\.net$/i,
    kuwo: /^img1\.kuwo\.cn$/i,
    qq: /^y\.gtimg\.cn$/i,
  }[key];
  if (
    !host?.test(url.hostname) ||
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port
  )
    fail('封面来源不可用');
  return picture(await remote(url.href, true));
}
export function picture(bytes) {
  let type;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255)
    type = 'image/jpeg';
  if (bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a')
    type = 'image/png';
  if (
    bytes.toString('ascii', 0, 4) === 'RIFF' &&
    bytes.toString('ascii', 8, 12) === 'WEBP'
  )
    type = 'image/webp';
  if (!type || bytes.length < 32 || bytes.length > 4194304)
    fail('请选择 4 MB 以内的 JPG、PNG 或 WebP 图片');
  return { type, data: bytes.toString('base64') };
}
const validHash = (hash) => /^[0-9a-f]{32}$/.test(hash) && !/^0+$/.test(hash);
export async function art(hash, size = 500) {
  if (!validHash(hash)) fail('无效的封面');
  return picture(
    await remote(
      'https://cdn-images.dzcdn.net/images/cover/' +
        hash +
        '/' +
        size +
        'x' +
        size +
        '-000000-80-0-0.jpg',
      true,
    ),
  );
}
async function primary(kind, title, artist, plain = false) {
  title = clean(title);
  artist = clean(artist);
  if (!title) fail('请填写歌名');
  if (kind === 'cover') {
    const response = await remote(
      'https://api.deezer.com/search?q=' +
        encodeURIComponent([artist, title].filter(Boolean).join(' ')),
    );
    if (!response?.data) fail('封面来源暂时不可用', 503);
    const seen = new Set();
    return response.data.flatMap((x) => {
      const hash = x.album?.cover_big?.match(/\/cover\/([0-9a-f]{32})\//)?.[1];
      if (!validHash(hash) || seen.has(hash)) return [];
      seen.add(hash);
      return [
        {
          title: x.title,
          artist: x.artist.name,
          album: x.album.title,
          duration: x.duration,
          source: 'Deezer',
          hash,
        },
      ];
    });
  }
  if (plain) {
    if (!artist) fail('请填写歌手');
    const data = await remote(
      'https://api.lyrics.ovh/v1/' +
        encodeURIComponent(artist) +
        '/' +
        encodeURIComponent(title),
    );
    const text = readableLyrics(data?.lyrics);
    return text ? [{ title, artist, text, source: 'lyrics.ovh' }] : [];
  }
  const params =
    'track_name=' +
    encodeURIComponent(title) +
    (artist ? '&artist_name=' + encodeURIComponent(artist) : '');
  const data = await remote('https://lrclib.net/api/search?' + params);
  return (data || []).flatMap((x) => {
    const text =
      readableLyrics(x.syncedLyrics) || readableLyrics(x.plainLyrics);
    if (!text && !x.instrumental) return [];
    return [
      {
        title: x.trackName,
        artist: x.artistName,
        album: x.albumName,
        duration: Math.round(x.duration),
        source: 'LRCLIB',
        text,
        instrumental: !!x.instrumental,
      },
    ];
  });
}

const cache = new Map();
async function cached(url) {
  const hit = cache.get(url);
  if (hit && Date.now() - hit.when < 300000) return hit.data;
  const data = remote(url);
  cache.set(url, { when: Date.now(), data });
  if (cache.size > 30) cache.delete(cache.keys().next().value);
  try {
    return await data;
  } catch (e) {
    cache.delete(url);
    throw e;
  }
}
async function voca(title, kind) {
  const data = await cached(
    'https://vocadb.net/api/songs?query=' +
      encodeURIComponent(title) +
      '&fields=Lyrics,Artists,Names,Albums&maxResults=10&sort=RatingScore',
  );
  return data.items.flatMap((x) => {
    const song = {
      title: x.name,
      artist: x.artistString,
      aliases: x.names.map((n) => n.value),
      duration: x.lengthSeconds,
      album: x.albums[0]?.name,
      source: 'VocaDB',
      alternate: !!x.originalVersionId,
    };
    if (kind === 'cover')
      return x.albums
        .filter(
          (a) => a.coverPictureMime && !a.deleted && Number.isSafeInteger(a.id),
        )
        .slice(0, 5)
        .map((a) => ({ ...song, album: a.name, albumId: a.id }));
    const orig = x.lyrics.find(
      (l) => l.translationType === 'Original' && l.value,
    );
    const text = readableLyrics(orig?.value);
    if (!text) return [];
    const zh = x.lyrics.find(
      (l) =>
        l.translationType === 'Translation' &&
        l.cultureCodes.some((c) => /^zh/i.test(c)),
    );
    const merged = zh && alignTranslation(text, zh.value);
    return [{ ...song, text: merged || text, bilingual: !!merged }];
  });
}
async function archives(title, artist) {
  const quote = (s) => '"' + s.replace(/["\\]/g, ' ') + '"';
  const term =
    'recording:' +
    quote(title) +
    (artist ? ' AND artist:' + quote(artist) : '') +
    ' AND status:official';
  const d = await cached(
    'https://musicbrainz.org/ws/2/recording?query=' +
      encodeURIComponent(term) +
      '&fmt=json&limit=20',
  );
  return d.recordings.flatMap((x) => {
    const people = x['artist-credit'] || [];
    const name = people.map((a) => a.name + (a.joinphrase || '')).join('');
    const credits =
      people.length === 1
        ? [
            people[0].artist.name,
            ...(people[0].artist.aliases || []).map((a) => a.name),
          ]
        : [];
    return (x.releases || []).flatMap((r) => {
      const group = r['release-group'];
      if (
        !/^[a-f0-9-]{36}$/.test(group?.id) ||
        group['secondary-types']?.length
      )
        return [];
      return [
        {
          title: x.title,
          artist: name,
          credits,
          album: group.title,
          mbid: group.id,
          duration: Math.round(
            (x.length || r.media?.[0]?.track?.[0]?.length || 0) / 1000,
          ),
          source: 'MusicBrainz · CAA',
          alternate: /live|remix|karaoke|instrumental|demo|version|cover/i.test(
            x.disambiguation || '',
          ),
        },
      ];
    });
  });
}
export async function imageFor(item, size = 500) {
  if (item.mbid) {
    return picture(
      await remote(
        'https://coverartarchive.org/release-group/' +
          item.mbid +
          '/front-' +
          size,
        true,
      ),
    );
  }
  if (item.albumId) {
    const d = await cached(
      'https://vocadb.net/api/albums/' + item.albumId + '?fields=MainPicture',
    );
    const url =
      size === 250 ? d.mainPicture.urlThumb : d.mainPicture.urlOriginal;
    if (
      !/^https:\/\/static\.vocadb\.net\/img\/Album\/[a-zA-Z]+\/[\d-]+\.(jpg|png|webp)$/i.test(
        url,
      )
    )
      fail('封面不可用');
    return picture(await remote(url, true));
  }
  return art(item.hash, size);
}
const ids = {
  lyrics: ['LRCLIB', 'VocaDB', 'lyrics.ovh'],
  cover: ['Deezer', 'MusicBrainz', 'VocaDB'],
};
export async function search(
  track,
  kind,
  title,
  artist,
  source = 'all',
  automatic = false,
) {
  title = clean(title);
  artist = clean(artist);
  if (!title) fail('请填写歌名');
  const list =
    source === 'all'
      ? ids[kind].filter((k) => !automatic || k !== 'lyrics.ovh')
      : ids[kind].filter((k) => k === source);
  if (!list.length) fail('未知来源');
  const failed = [];
  const grouped = await Promise.all(
    list.map(async (key) => {
      try {
        if (key === 'VocaDB') return await voca(title, kind);
        if (key === 'MusicBrainz') return await archives(title, artist);
        return await primary(kind, title, artist, key === 'lyrics.ovh');
      } catch {
        failed.push(key);
        return [];
      }
    }),
  );
  if (failed.length === list.length) fail('所选来源暂不可用，请稍后重试', 503);
  const score = (x) => confidence(track, x);
  const rank = (x) =>
    score(x) * 100 +
    (norm(title) === norm(x.title) ? 15 : 0) +
    (norm(artist) && norm(artist) === norm(x.artist) ? 10 : 0) +
    (norm(track.album) === norm(x.album) ? 5 : 0) +
    (timed(x.text) ? 3 : 0);
  const seen = new Set();
  const groups = grouped.map((items) =>
    items
      .sort((a, b) => rank(b) - rank(a))
      .filter((x) => {
        if (!x.title || (!x.instrumental && !x.text && kind === 'lyrics'))
          return false;
        const key =
          x.mbid || x.albumId || x.hash || x.source + '#' + (x.text || x.title);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, list.length > 1 ? 6 : 12),
  );
  const results = groups.flat().sort((a, b) => rank(b) - rank(a));
  return { results, failed };
}

export async function identify(title, artist, duration, album) {
  title = clean(title);
  artist = clean(artist);
  if (!title) fail('请输入歌名或网易云歌曲编号');
  if (artist === '未知歌手') artist = '';
  const track = { title, artist, duration, album };
  const numeric = /^\d{5,13}$/.test(title) && !artist;
  let results = [],
    failed = [];
  if (numeric) {
    const page = await remote(
      'https://music.163.com/song?id=' + title,
      false,
      true,
    );
    const props = {};
    for (const [, key, value] of (page || '').matchAll(
      /<meta\s+property="([^"]+)"\s+content="([^"]*)"/gi,
    )) {
      props[key] = value.replace(
        /&(?:quot|amp|lt|gt|#39);/g,
        (x) =>
          ({
            '&quot;': '"',
            '&amp;': '&',
            '&lt;': '<',
            '&gt;': '>',
            '&#39;': "'",
          })[x],
      );
    }
    if (
      props['og:title'] &&
      props['og:music:artist'] &&
      props['og:type'] === 'music.song' &&
      props['og:url']?.endsWith('id=' + title)
    )
      results.push({
        title: props['og:title'],
        artist: props['og:music:artist'],
        album: props['og:music:album'],
        duration: Number(props['music:duration']) || 0,
        source: '网易云公开歌曲页',
      });
  } else {
    const providers = await Promise.allSettled([
      search(track, 'cover', title, artist),
      search(track, 'lyrics', title, artist, 'LRCLIB'),
    ]);
    for (const p of providers) {
      if (p.status === 'fulfilled') {
        results.push(...p.value.results);
        failed.push(...p.value.failed);
      } else failed.push('部分来源');
    }
    if (providers.every((p) => p.status === 'rejected'))
      fail('识别服务暂时不可用', 503);
  }
  const seen = new Set();
  const rows = results
    .filter((x) => x.title && x.artist)
    .map((x) => {
      const delta =
        x.duration && duration ? Math.abs(x.duration - duration) : null;
      const exact = Boolean(
        delta !== null && delta <= 3 && (numeric || confidence(track, x) > 0),
      );
      const score =
        (exact ? 100 : 0) +
        (norm(x.title) === norm(title) ? 35 : 0) +
        (norm(x.artist) === norm(artist) ? 20 : 0) +
        (delta !== null ? Math.max(0, 20 - delta) : 0) +
        (x.album && norm(album) === norm(x.album) ? 8 : 0);
      return {
        title: x.title,
        artist: x.artist,
        album: x.album || '',
        duration: x.duration || 0,
        source: x.source,
        delta,
        exact,
        score,
      };
    })
    .sort((a, b) => b.score - a.score)
    .filter((x) => {
      const key = [x.title, x.artist, x.album].map(norm).join('/');
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, 10);
  return { rows, failed: [...new Set(failed)] };
}
