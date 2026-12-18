import { accountAccess, validQQKey } from '../../shared/account-access.mjs';
import { netease } from './netease-account.mjs';
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
import { playlistId } from '../../shared/library/playlist-link.mjs';
export { playlistId };
const label = (v) => (typeof v === 'string' ? v.trim().slice(0, 180) : '');
function song(t) {
  const mid = label(t?.songMid),
    title = label(t?.songName);
  if (!/^[a-zA-Z0-9]{1,64}$/.test(mid) || !title) return null;
  return {
    mid,
    title,
    artist: label(t.singerName),
    album: label(t.albumName),
    duration:
      Number.isInteger(t.interval) && t.interval > 0 && t.interval < 86400
        ? t.interval
        : 0,
    playerId: /^[1-9]\d{0,14}$/.test(String(t.songId))
      ? String(t.songId)
      : undefined,
    url: 'https://i2.y.qq.com/a/song/' + mid,
  };
}
async function readReply(res) {
  const chunks = [];
  let n = 0;
  for await (const part of res.body) {
    n += part.length;
    if (n > 2048 * 1024) throw Error();
    chunks.push(part);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
async function query(fetcher, key, id, page) {
  let r, body;
  try {
    const url = id
      ? 'https://a.y.qq.com/playlists/detail'
      : 'https://a.y.qq.com/discover/daily-mix';
    r = await fetcher(url, {
      method: 'POST',
      headers: {
        Authorization: 'Bearer ' + key,
        'Content-Type': 'application/json',
      },
      redirect: 'error',
      signal: AbortSignal.timeout(12500),
      body: JSON.stringify({
        params: id ? { dissId: id, page } : {},
        comm: { skill_version: '0.0.3' },
      }),
    });
    if (r.ok) body = await readReply(r);
  } catch {
    fail(502, '无法读取 QQ 音乐的响应，请稍后重试');
  }
  if ([401, 403].includes(r.status))
    fail(401, 'QQ 音乐未接受授权，请检查 Key 和账号权限');
  if (r.status === 429) fail(429, 'QQ 音乐请求过于频繁，请稍后重试');
  if (
    !r.ok ||
    !body ||
    Number(body.ret ?? 0) !== 0 ||
    Number(body.sub_ret ?? 0) !== 0
  )
    fail(502, 'QQ 音乐未返回结果，请检查授权、歌单权限或请求额度');
  const raw = id ? body.trackList : body.songlist;
  if (
    !Array.isArray(raw) ||
    raw.length > 2000 ||
    (id && body.dissId != null && Number(body.dissId) !== id)
  )
    fail(502, 'QQ 音乐返回的列表格式异常');
  const songs = raw.map(song).filter(Boolean);
  if (raw.length && !songs.length) fail(502, '未能识别 QQ 音乐返回的歌曲');
  return {
    name: id ? label(body.dissName) || 'QQ 音乐歌单' : '每日推荐',
    songs,
    more: !!id && body.hasMore === true,
  };
}
export function createAccounts({ fetcher = fetch, ncm = netease } = {}) {
  // Never serialize the QQ key into library state, backups, logs or errors.
  let session = null,
    generation = 0,
    checking = false;
  async function runNcm(op) {
    if (checking) fail(409, '网易云音乐正在检查授权，请稍候');
    checking = true;
    try {
      return await ncm(op);
    } catch {
      fail(502, '网易云官方工具未完成操作，请检查安装或网络');
    } finally {
      checking = false;
    }
  }
  return async function command(body) {
    const { op } = body || {};
    if (op === 'status')
      return { qq: !!session, netease: await runNcm('status') };
    if (
      op === 'netease' &&
      ['login', 'configure', 'logout'].includes(body.action)
    )
      return { netease: await runNcm(body.action) };
    if (op === 'disconnect') {
      generation++;
      session = null;
      return { qq: false };
    }
    if (!['connect', 'daily', 'playlist'].includes(op))
      fail(400, '账号操作无效');
    const prior = session,
      attempt = generation;
    const access = accountAccess({ qq: !!prior });
    if (op !== 'connect' && !access.can(op, 'qq'))
      fail(401, '请先连接 QQ 音乐');
    const key =
      op === 'connect' && typeof body.key === 'string'
        ? body.key.trim()
        : op === 'connect'
          ? ''
          : prior.key;
    if (!validQQKey(key)) fail(400, '请填写以 qmk- 开头的 QQ 音乐 API Key');
    const id = op === 'playlist' ? playlistId(body.input) : null,
      page = body.page ?? 0;
    if (!Number.isSafeInteger(page) || page < 0 || page > 999)
      fail(400, '歌单页码无效');
    let list;
    try {
      list = await query(fetcher, key, id, page);
    } catch (e) {
      if (op !== 'connect' && e.status === 401 && session === prior)
        session = null;
      throw e;
    }
    if (session !== prior || generation !== attempt)
      fail(409, '连接已更改，请重新打开平台账号');
    if (JSON.stringify(list).includes(key)) fail(502, '平台响应异常');
    if (op === 'connect') session = { key };
    return { qq: true, list: { ...list, id, page } };
  };
}
