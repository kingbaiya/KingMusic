import { catalogBlock } from '../lx/lx-diagnostics.mjs';
import { checkMp3, readSmall } from './public-audio.mjs';
import { readableLyrics } from '../../shared/library/music-text.mjs';

import { providers } from '../../shared/sources/source-spec.mjs';
export const kugouId = providers.kugou[1];
function unavailable() {
  throw Object.assign(
    new Error('酷狗暂未提供这首歌的完整免费音源，请尝试其他来源。'),
    { status: 422 },
  );
}
const clean = (s) =>
  typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, 240) : '';
export async function kugouStream(request, id, plugin) {
  if (!kugouId.test(id)) unavailable();
  const song = JSON.parse(
    await readSmall(
      request,
      'https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=' + id,
      unavailable,
    ),
  );
  // Check the exact standard stream again, even for restored queue entries.
  const { timeLength: duration, fileSize: size, bitRate: rate } = song;
  if (plugin && song.pay_type > 0)
    catalogBlock('酷狗标记为付费歌曲', song.songName);
  if (
    song.status !== 1 ||
    song.errcode !== 0 ||
    song.hash !== id ||
    song.pay_type !== 0 ||
    song.privilege !== 0 ||
    song['128privilege'] !== 0 ||
    song.fail_process !== 0 ||
    song.extName !== 'mp3' ||
    rate !== 128 ||
    !Number.isInteger(duration) ||
    duration <= 60 ||
    duration >= 86400 ||
    !Number.isSafeInteger(size) ||
    size < duration * 14500 ||
    size > duration * 18000 + 131072 ||
    (!plugin && (typeof song.url !== 'string' || !URL.canParse(song.url)))
  )
    unavailable();
  const artist = clean(song.singerName);
  const file = clean(song.fileName);
  // The short name omits Live/DJ/cover labels. Retain the full version name.
  const title = file.startsWith(artist + ' - ')
    ? file.slice(artist.length + 3)
    : clean(song.songName);
  if (!artist || !title) unavailable();
  const u = new URL(
    plugin
      ? await plugin(id, {
          artist,
          title,
          duration,
          albumId: String(song.albumid || 0),
          albumAudioId: song.album_audio_id,
        })
      : song.url,
  );
  if (
    u.origin !== 'https://sharefs.kugou.com' ||
    u.username ||
    u.password ||
    !u.pathname.endsWith('.mp3')
  )
    unavailable();
  await checkMp3(request, u.href, (n) => n === size, unavailable, {
    requireCors: true,
  });
  const pic =
    /^https?:\/\/imge\.kugou\.com\/stdmusic\/\{size\}\/(\d{8}\/\d+\.jpg)$/.exec(
      song.album_img,
    );
  return {
    url: u.href,
    track: {
      key: 'kugou',
      id: 'kg-' + id,
      sourceId: id,
      online: true,
      title,
      artist,
      album: '未知专辑',
      albumId: String(song.albumid || 0),
      duration,
      format: '酷狗音乐 · 标准',
      cover: pic ? 'https://imge.kugou.com/stdmusic/400/' + pic[1] : null,
    },
  };
}
export async function kugouLyrics(request, id) {
  try {
    if (!kugouId.test(id)) unavailable();
    const query = async (path) =>
      JSON.parse(
        await readSmall(
          request,
          'https://lyrics.kugou.com/' + path,
          unavailable,
        ),
      );
    const list = await query('search?ver=1&man=yes&client=pc&hash=' + id);
    const row = list.candidates?.[0];
    if (
      list.status !== 200 ||
      !/^\d{1,20}$/.test(row?.id) ||
      typeof row.accesskey !== 'string' ||
      !row.accesskey ||
      row.accesskey.length > 256
    )
      unavailable();
    const result = await query(
      'download?ver=1&client=pc&fmt=lrc&charset=utf8&id=' +
        row.id +
        '&accesskey=' +
        encodeURIComponent(row.accesskey),
    );
    if (
      result.status !== 200 ||
      result.fmt !== 'lrc' ||
      result.charset !== 'utf8' ||
      typeof result.content !== 'string'
    )
      unavailable();
    const text = readableLyrics(
      new TextDecoder('utf-8', { fatal: true }).decode(
        Buffer.from(result.content, 'base64'),
      ),
    );
    return {
      source: '酷狗音乐',
      text,
      instrumental: /纯音乐，请欣赏/.test(text),
    };
  } catch {
    return { source: '在线歌词暂不可用', text: '' };
  }
}
