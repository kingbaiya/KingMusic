import { neteaseRead } from '../accounts/netease-account.mjs';
import { parsePlaylist } from '../../shared/library/playlist-link.mjs';
export { parsePlaylist };
import { onlineRecord } from '../../shared/library/collections.mjs';
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const label = (v) => (typeof v === 'string' ? v.trim().slice(0, 240) : '');
const digits = /^[1-9]\d{0,14}$/;
export function ncmTrack(t) {
  const sourceId = String(t?.originalId ?? t?.id);
  if (!digits.test(sourceId)) return null;
  return onlineRecord({
    online: true,
    key: 'netease',
    id: 'net-' + sourceId,
    sourceId,
    title: t.name,
    artist: (t.artists?.length ? t.artists : t.fullArtists)
      ?.map((a) => label(a.name))
      .filter(Boolean)
      .join('、'),
    album: t.album?.name,
    duration: Math.round(Number(t.duration) / 1000),
    cover: label(t.coverImgUrl || t.album?.picUrl).replace(/^http:/, 'https:'),
  });
}
export function importQQ(s) {
  const sourceId = s?.mid;
  return onlineRecord({
    online: true,
    key: 'qq',
    id: 'qq-' + sourceId,
    sourceId,
    title: s?.title,
    artist: s?.artist,
    album: s?.album,
    duration: s?.duration || 0,
    playerId: s?.playerId,
  });
}
function playlist(name, rows, convert, total = rows.length) {
  const items = new Map();
  for (const row of rows.slice(0, 500)) {
    const t = convert(row);
    if (t && !items.has(t.id)) {
      if (convert === ncmTrack) {
        if (digits.test(row.artists?.[0]?.id))
          t.artistRef = String(row.artists[0].id);
        if (digits.test(row.album?.id)) t.albumRef = String(row.album.id);
      }
      items.set(t.id, t);
    }
  }
  if (!items.size) fail('歌单为空或暂时无法读取，请确认可见范围', 422);
  return {
    name: label(name) || '在线歌单',
    songs: [...items.values()],
    total: Math.max(rows.length, Number(total) || 0),
  };
}
async function publicList(fetcher, id) {
  const r = await fetcher(
    'https://music.163.com/api/playlist/detail?id=' + id,
    { redirect: 'error', signal: AbortSignal.timeout(11000) },
  );
  if (!r.ok || !r.body) {
    await r.body?.cancel();
    fail('网易云音乐暂时未返回歌单', 502);
  }
  let n = 0;
  const parts = [];
  for await (const b of r.body) {
    n += b.length;
    if (n > 16 * 1024 * 1024) fail('歌单过大，请拆分后导入', 413);
    parts.push(b);
  }
  const { code, result } = JSON.parse(Buffer.concat(parts).toString('utf8'));
  if (
    code !== 200 ||
    String(result?.id) !== id ||
    !Array.isArray(result.tracks)
  )
    fail('无法读取公开歌单，请检查链接或使用我的网易云', 422);
  return playlist(result.name, result.tracks, ncmTrack, result.trackCount);
}
export function createImporter({
  accounts,
  fetcher = fetch,
  ncm = neteaseRead,
}) {
  const choices = new Map();
  let pending = 0;
  async function qq(id) {
    const list = [];
    let page = 0,
      result;
    const seen = new Set();
    do {
      result = (
        await accounts(
          id ? { op: 'playlist', input: id, page } : { op: 'daily' },
        )
      ).list;
      const before = list.length;
      for (const t of result.songs)
        if (!seen.has(t.mid)) {
          seen.add(t.mid);
          list.push(t);
        }
      if (list.length === before) break;
      page++;
    } while (result.more && list.length < 500 && page < 20);
    return { ...playlist(result.name, list, importQQ), partial: !!result.more };
  }
  return async function load(body) {
    if (pending >= 3) fail('请等待已提交的歌单加载完成', 429);
    pending++;
    try {
      const { op, input, key } = body || {};
      if (op === 'link') {
        const ref = parsePlaylist(input, key);
        return await (ref.key === 'qq'
          ? qq(ref.id)
          : publicList(fetcher, ref.id));
      }
      if (op === 'qqDaily') return await qq(null);
      if (op === 'daily')
        return playlist('网易云每日推荐', await ncm('daily'), ncmTrack);
      if (op === 'created' || op === 'collected') {
        const data = await ncm(op);
        const lists = [];
        for (const row of data.records.slice(0, 500)) {
          const id = String(row.originalId);
          if (!digits.test(id) || typeof row.id !== 'string') continue;
          choices.set(id, { row, until: Date.now() + 1800000 });
          lists.push({ id, name: label(row.name), count: row.trackCount });
        }
        while (choices.size > 1500) choices.delete(choices.keys().next().value);
        return { lists, total: data.recordCount };
      }
      if (op === 'favorite' || op === 'tracks') {
        const ref = choices.get(input);
        const row =
          op === 'favorite'
            ? await ncm('favorite')
            : ref?.until > Date.now()
              ? ref.row
              : null;
        if (!row) fail('请重新选择歌单');
        const songs = await ncm('tracks', row.id);
        return playlist(row.name, songs, ncmTrack, row.trackCount);
      }
      fail('歌单操作无效');
    } catch (e) {
      if (e.status) throw e;
      fail('歌单读取失败，请检查平台登录状态或稍后重试', 502);
    } finally {
      pending--;
    }
  };
}
