import { catalogBlock } from '../lx/lx-diagnostics.mjs';
import { checkMp3, readSmall } from './public-audio.mjs';
import { decodeResults, kuwoJson } from './music-search.mjs';
import { readableLyrics } from '../../shared/library/music-text.mjs';
import { providers } from '../../shared/sources/source-spec.mjs';
export const kuwoId = providers.kuwo[1];
function unavailable() {
  throw Object.assign(
    new Error('酷我未提供这首歌的完整免费音源，请尝试其他来源。'),
    { status: 422 },
  );
}
// LX 溯音's Kuwo keyword resolver can return the wrong cover or quality.
// Use it only after checking the catalog permissions, and pin both IDs.
async function suyin(request, song) {
  const term = encodeURIComponent(song.title + ' ' + song.artist);
  const reply = JSON.parse(
    await readSmall(
      request,
      'https://oiapi.net/api/Kuwo?msg=' + term + '&n=1&br=7',
      unavailable,
    ),
  );
  const row = reply.data;
  if (
    reply.code !== 1 ||
    row?.rid !== 'MUSIC_' + song.id ||
    String(row.id) !== song.id ||
    row.format !== 'mp3' ||
    Number(row.bitrate) !== 128 ||
    row.level !== 'h' ||
    Number(row.time) !== song.duration ||
    typeof row.url !== 'string' ||
    !/^https?:\/\//i.test(row.url)
  )
    unavailable();
  return { code: 200, url: row.url.replace(/^http:/i, 'https:') };
}
export async function kuwoStream(request, id, via, plugin) {
  if (!kuwoId.test(id)) unavailable();
  const raw = await readSmall(
    request,
    'https://search.kuwo.cn/r.s?ft=music&rid=MUSIC_' +
      id +
      '&rformat=json&encoding=utf8&vipver=1&rn=1&pn=0&client=kt',
    unavailable,
  );
  const record = kuwoJson(raw).abslist?.find(
    (x) => x.MUSICRID === 'MUSIC_' + id,
  );
  const p = record?.payInfo;
  if (plugin && p?.listen_fragment === '1')
    catalogBlock('酷我标记为片段试听', record.SONGNAME);
  // H is the catalog's standard 128 kbps MP3 tier. Require it to
  // be available for full online playback, independently of downloads.
  const size =
    Number(
      /(?:^|;)level:h,bitrate:128,format:mp3,size:([\d.]+)Mb(?:;|$)/i.exec(
        record?.minfo,
      )?.[1],
    ) * 1048576;
  if (
    !p ||
    record.ONLINE !== '1' ||
    p.cannotOnlinePlay !== '0' ||
    p.listen_fragment !== '0' ||
    p.paytagindex?.H !== 1 ||
    !/^00[01]+$/.test(p.nplay) ||
    !/^[01]{2}00$/.test(p.play) ||
    p.feeType?.album !== '0' ||
    !Number.isFinite(size)
  )
    unavailable();
  const song = decodeResults('kuwo', raw).rows.find((x) => x.id === id);
  if (
    !song?.duration ||
    size < song.duration * 14500 ||
    size > song.duration * 18800 + 131072
  )
    unavailable();
  const result = plugin
    ? {
        code: 200,
        url: await plugin(id, { ...song, albumId: record.ALBUMID || '' }),
      }
    : via === 'sy'
      ? await suyin(request, song)
      : JSON.parse(
          await readSmall(
            request,
            'https://antiserver.kuwo.cn/anti.s?type=convert_url3&rid=MUSIC_' +
              id +
              '&format=mp3&response=url',
            unavailable,
          ),
        );
  if (result.code !== 200 || typeof result.url !== 'string') unavailable();
  const u = new URL(result.url);
  if (
    u.protocol !== 'https:' ||
    u.username ||
    u.password ||
    u.port ||
    !/^(?:kw-[a-z0-9-]+|(?:car|other)-(?:lv|er))\.kuwo\.cn$/.test(u.hostname) ||
    !u.pathname.toLowerCase().endsWith('.mp3')
  )
    unavailable();
  // Kuwo reports size to 0.01 MiB. Short prompt/preview files do not qualify.
  await checkMp3(
    request,
    u.href,
    (n) => Math.abs(n - size) < 11000,
    unavailable,
  );
  // Offline access is independent of the streaming flags. Accept only
  // unencrypted recordings with no paid download tiers or temporary waiver.
  const downloadable =
    p.cannotDownload === '0' &&
    p.local_encrypt === '0' &&
    p.paytype === 0 &&
    p.feeType.song === '0' &&
    p.feeType.vip === '0' &&
    p.limitfree === '0' &&
    p.down === '0000' &&
    p.download === '0000' &&
    /^0{12}$/.test(p.ndown);
  const pic = record.web_albumpic_short;
  const cover = /^\d+\/[a-z0-9]+\/\d+\/\d+\.(?:jpg|png|webp)$/i.test(pic)
    ? 'https://img1.kuwo.cn/star/albumcover/' + pic
    : null;
  return {
    url: u.href,
    track: {
      ...song,
      ...(downloadable && !via ? { downloadBytes: Math.round(size) } : {}),
      id: (via || 'kw') + '-' + id,
      ...(via ? { via } : {}),
      sourceId: id,
      online: true,
      format: via ? '酷我音乐 · 溯音' : '酷我音乐 · 标准',
      album: song.album || '未知专辑',
      cover,
    },
  };
}
export async function kuwoLyrics(request, id) {
  try {
    if (!kuwoId.test(id)) unavailable();
    const data = JSON.parse(
      await readSmall(
        request,
        'https://m.kuwo.cn/newh5/singles/songinfoandlrc?musicId=' + id,
        unavailable,
      ),
    ).data;
    if (
      data?.songinfo?.musicrId !== 'MUSIC_' + id ||
      !Array.isArray(data.lrclist)
    )
      unavailable();
    const rows = [];
    for (const line of data.lrclist) {
      const ms = Math.round(Number(line.time) * 1000);
      if (
        !Number.isFinite(ms) ||
        ms < 0 ||
        ms >= 36000000 ||
        typeof line.lineLyric !== 'string'
      )
        continue;
      rows.push(
        '[' +
          String(Math.floor(ms / 60000)).padStart(2, '0') +
          ':' +
          ((ms % 60000) / 1000).toFixed(3).padStart(6, '0') +
          ']' +
          line.lineLyric.replace(/[\r\n]/g, ' '),
      );
    }
    const text = readableLyrics(rows.join('\n'));
    return {
      source: '酷我音乐',
      text,
      instrumental: /纯音乐，请欣赏/.test(text),
    };
  } catch {
    return { source: '在线歌词暂不可用', text: '' };
  }
}
