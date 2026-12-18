import { catalogBlock } from '../lx/lx-diagnostics.mjs';
import { albumArt } from '../library/album-art.mjs';
import { readSmall, checkMp3, options } from './public-audio.mjs';
import { readableLyrics } from '../../shared/library/music-text.mjs';
import { providers } from '../../shared/sources/source-spec.mjs';
export const qqMid = providers.qq[1];
const fail = (message) => {
  throw Object.assign(new Error(message), { status: 422 });
};
const noQQ = () => fail('暂未找到完整的 QQ 免费音源，请尝试同版或官方播放器。');
const noGD = () => fail('GD 音乐台暂未提供这首歌的免费音源。');
const short = (s) => (typeof s === 'string' ? s.trim().slice(0, 240) : '');
async function qqData(request, part) {
  const payload = {
    comm: { ct: 24, cv: 0, format: 'json', uin: 0 },
    info: part,
  };
  const data = JSON.parse(
    await readSmall(
      request,
      'https://u.y.qq.com/cgi-bin/musicu.fcg?data=' +
        encodeURIComponent(JSON.stringify(payload)),
      noQQ,
    ),
  );
  if (data.code !== 0 || data.info?.code !== 0) noQQ();
  return data.info.data;
}
async function details(request, id) {
  if (!qqMid.test(id)) noQQ();
  const data = await qqData(request, {
    module: 'music.pf_song_detail_svr',
    method: 'get_song_detail_yqq',
    param: { song_mid: id },
  });
  const song = data?.track_info;
  if (song?.mid !== id || !Number.isSafeInteger(song.id) || song.id < 1) noQQ();
  return song;
}
export async function qqTiming(request, id) {
  const song = await details(request, id);
  if (
    !(
      Number.isInteger(song.interval) &&
      song.interval > 0 &&
      song.interval < 86400
    )
  )
    noQQ();
  return { duration: song.interval, playerId: String(song.id) };
}
// Adapt the public song lookup used by LX 轻量. Never evaluate a downloaded
// script or give it a session. Only accept a matching QQ CDN file.
export async function qqStream(request, id, plugin) {
  const song = await details(request, id);
  const { file, album, interval } = song;
  if (plugin && song.pay?.pay_play === 1)
    catalogBlock('QQ 音乐标记为付费播放', song.title);
  if (plugin && file?.size_try > 0)
    catalogBlock('QQ 音乐含试听限制', song.title);
  const title = short(song.title) || short(song.name);
  const artist = song.singer
    ?.map((s) => short(s.name))
    .filter(Boolean)
    .join('、');
  if (
    !title ||
    !artist ||
    song.status !== 0 ||
    song.pay?.pay_play !== 0 ||
    file?.size_try !== 0 ||
    !qqMid.test(file.media_mid) ||
    !Number.isInteger(interval) ||
    interval <= 60 ||
    interval >= 86400
  )
    noQQ();
  const result = plugin
    ? {
        code: 200,
        link: 'https://y.qq.com/n/ryqq/songDetail/' + id,
        music_url: await plugin(id, {
          title,
          artist,
          duration: interval,
          album: short(album?.name),
          albumMid: album?.mid,
          albumId: album?.id,
          songId: song.id,
          mediaMid: file.media_mid,
        }),
      }
    : JSON.parse(
        await readSmall(
          request,
          'https://api.xunhuisi.store/API/QQMusic/Song.php?mid=' +
            id +
            '&type=json',
          noQQ,
        ),
      );
  if (
    result.code !== 200 ||
    result.link !== 'https://y.qq.com/n/ryqq/songDetail/' + id ||
    typeof result.music_url !== 'string' ||
    !URL.canParse(result.music_url)
  )
    noQQ();
  const u = new URL(result.music_url);
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    !/^[a-z0-9-]+\.stream\.qqmusic\.qq\.com$/.test(u.hostname)
  )
    noQQ();
  const variant = [
    ['C600', '192aac', 192],
    ['C400', '96aac', 96],
  ].find(([prefix]) => u.pathname === '/' + prefix + file.media_mid + '.m4a');
  if (!variant) noQQ();
  const size = file['size_' + variant[1]];
  const expected = interval * variant[2] * 125;
  if (
    !Number.isSafeInteger(size) ||
    size < expected * 0.85 ||
    size > expected * 1.2 + 131072
  )
    noQQ();
  const r = await request(u.href, {
    ...options(),
    headers: { Range: 'bytes=0-511' },
  });
  const reader = r.body?.getReader();
  try {
    if (
      !reader ||
      r.status !== 206 ||
      r.headers.get('content-range') !== 'bytes 0-511/' + size ||
      r.headers.get('access-control-allow-origin') !== '*' ||
      !/^audio\/(?:mp4|x-m4a)\b/i.test(r.headers.get('content-type') || '')
    )
      noQQ();
    const { value } = await reader.read();
    if (!value || Buffer.from(value).toString('ascii', 4, 8) !== 'ftyp') noQQ();
  } finally {
    await reader?.cancel().catch(() => {});
  }
  return {
    url: u.href,
    track: {
      online: true,
      key: 'qq',
      id: 'qq-' + id,
      ...(song.pay.pay_down === 0 &&
      song.pay.pay_month === 0 &&
      song.pay.price_track === 0 &&
      song.pay.price_album === 0 &&
      song.pay.time_free === 0
        ? { downloadBytes: size }
        : {}),
      sourceId: id,
      playerId: String(song.id),
      title,
      artist,
      album: short(album?.name) || '未知专辑',
      duration: interval,
      format: 'QQ 音乐 · AAC',
      cover: await albumArt('qq', album),
    },
  };
}
export async function qqLyrics(request, id) {
  try {
    const song = await details(request, id);
    const d = await qqData(request, {
      module: 'music.musichallSong.PlayLyricInfo',
      method: 'GetPlayLyricInfo',
      param: { songID: song.id, songMID: id, crypt: 0, trans: 0, roma: 0 },
    });
    if (typeof d?.lyric !== 'string') noQQ();
    const s = d.lyric.includes('[')
      ? d.lyric
      : new TextDecoder('utf8', { fatal: true }).decode(
          Buffer.from(d.lyric, 'base64'),
        );
    const text = readableLyrics(s);
    if (!/\[\d+:\d+/.test(text)) noQQ();
    return { source: 'QQ 音乐', text };
  } catch {
    return { source: '在线歌词暂不可用', text: '' };
  }
}
// GD音乐台 (music.gdstudio.xyz) — user-selected alternate route for Netease.
export function createGD() {
  const times = [];
  return async function gd(request, id, song) {
    const size = song.lMusic?.size;
    if (
      song.status !== 0 ||
      ![0, 8].includes(song.fee) ||
      !Number.isSafeInteger(size) ||
      song.lMusic?.bitrate !== 128000 ||
      !(song.duration > 60000) ||
      size < song.duration * 14 ||
      size > song.duration * 19 + 131072
    )
      noGD();
    const now = Date.now();
    while (times.length && times[0] <= now - 300000) times.shift();
    if (times.length >= 50) fail('GD 音乐台请求较多，请稍后重试。');
    times.push(now);
    const d = JSON.parse(
      await readSmall(
        request,
        'https://music-api.gdstudio.xyz/api.php?types=url&source=netease&id=' +
          id +
          '&br=128',
        noGD,
      ),
    );
    if (
      Number(d.br) !== 128 ||
      Number(d.size) !== size ||
      typeof d.url !== 'string' ||
      !URL.canParse(d.url)
    )
      noGD();
    const u = new URL(d.url);
    if (
      u.protocol !== 'https:' ||
      u.port ||
      u.username ||
      u.password ||
      !/^m[\w-]+\.music\.126\.net$/.test(u.hostname) ||
      !u.pathname.endsWith('.mp3')
    )
      noGD();
    await checkMp3(request, u.href, (n) => n === size, noGD, {
      requireCors: true,
    });
    return u.href;
  };
}
