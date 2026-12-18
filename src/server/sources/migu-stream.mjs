import { options, readSmall, checkMp3 } from './public-audio.mjs';
import { readableLyrics } from '../../shared/library/music-text.mjs';

import { providers } from '../../shared/sources/source-spec.mjs';
export const miguId = providers.migu[1];
function unavailable() {
  throw Object.assign(
    new Error('咪咕没有提供这首歌的完整免费音源，请尝试其他来源。'),
    { status: 422 },
  );
}
const text = (v) =>
  typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
function trusted(raw, host) {
  try {
    const u = new URL(raw);
    if (
      u.protocol === 'https:' &&
      u.hostname === host &&
      !u.port &&
      !u.username &&
      !u.password
    )
      return u.href;
  } catch {}
  return null;
}
function asset(raw) {
  const url = trusted(raw, 'd.musicapp.migu.cn');
  return url?.startsWith('https://d.musicapp.migu.cn/data/') ? url : null;
}
const small = (request, url) => readSmall(request, url, unavailable);
async function detail(request, id) {
  if (!miguId.test(id)) unavailable();
  const url =
    'https://app.u.nf.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do?resourceId=' +
    id +
    '&resourceType=2';
  const reply = JSON.parse(await small(request, url));
  const song = reply.resource?.find((x) => x.contentId === id);
  if (
    reply.code !== '000000' ||
    !song ||
    song.resourceType !== '2' ||
    song.validStatus !== true ||
    !/^[A-Za-z0-9]{6,30}$/.test(song.copyrightId)
  )
    unavailable();
  return song;
}

export async function miguLyrics(request, id) {
  try {
    const song = await detail(request, id);
    const url = asset(song.lrcUrl);
    if (!url) return { source: '咪咕音乐', text: '' };
    const raw = await small(request, url);
    const lyrics = /^\s*\[\d{1,3}:\d{2}/m.test(raw) ? readableLyrics(raw) : '';
    return {
      source: '咪咕音乐',
      text: lyrics,
      instrumental: /纯音乐，请欣赏/.test(lyrics),
    };
  } catch {
    return { source: '在线歌词暂不可用', text: '' };
  }
}
import { catalogBlock } from '../lx/lx-diagnostics.mjs';
export async function miguStream(request, id, plugin) {
  const song = await detail(request, id);
  if (plugin && (song.vipType === '1' || song.chargeAuditions === '1'))
    catalogBlock('咪咕标记为会员或收费试听', song.songName);
  const pq = song.newRateFormats?.find(
    (t) =>
      t.formatType === 'PQ' && t.fileType === 'mp3' && t.resourceType === '2',
  );
  // Only use the anonymous standard-quality stream. Never request a higher
  // quality, an audition clip, or a URL for a gated recording.
  if (
    !pq ||
    !['', '0'].includes(song.vipType) ||
    song.chargeAuditions !== '0' ||
    song.auditionsType !== '00' ||
    song.needEncrypt !== '0' ||
    song.isInDAlbum !== '0' ||
    song.copyright !== '1' ||
    pq.showTag?.length ||
    pq.showTagNew?.length ||
    song.showTag?.some((t) => /vip|pay|trial/i.test(t))
  )
    unavailable();
  const hms = /^(\d{2}):([0-5]\d):([0-5]\d)$/.exec(song.length);
  const duration = hms && +hms[1] * 3600 + +hms[2] * 60 + +hms[3];
  const size = Number(pq.size);
  const artist =
    text(song.singer) ||
    song.artists
      ?.map((a) => text(a.name))
      .filter(Boolean)
      .join('、');
  const title = text(song.songName);
  if (
    !title ||
    !artist ||
    !duration ||
    !Number.isSafeInteger(size) ||
    size < duration * 6000 ||
    size > duration * 32000 + 1048576
  )
    unavailable();
  let url;
  if (plugin) {
    url = trusted(
      await plugin(id, {
        title,
        artist,
        duration,
        album: text(song.album),
        albumId: song.albumId,
        copyrightId: song.copyrightId,
      }),
      'freetyst.nf.migu.cn',
    );
    if (!url) unavailable();
  } else {
    const query = new URLSearchParams({
      toneFlag: 'PQ',
      netType: '00',
      copyrightId: song.copyrightId,
      contentId: id,
      resourceType: '2',
      channel: '0',
    });
    const reply = await request(
      'https://app.pd.nf.migu.cn/MIGUM2.0/v1.0/content/sub/listenSong.do?' +
        query,
      { ...options(), redirect: 'manual' },
    );
    url = trusted(reply.headers.get('location'), 'freetyst.nf.migu.cn');
    await reply.body?.cancel();
    if (reply.status !== 302 || !url) unavailable();
  }
  await checkMp3(request, url, (n) => n === size, unavailable);
  const covers = song.albumImgs || [];
  return {
    url,
    track: {
      id: 'mg-' + id,
      key: 'migu',
      sourceId: id,
      online: true,
      title,
      artist,
      album: text(song.album) || '未知专辑',
      duration,
      format: '咪咕音乐 · 标准',
      cover: asset(
        (covers.find((x) => x.imgSizeType === '03') || covers[0])?.img,
      ),
    },
  };
}
