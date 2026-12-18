import { SaxesParser } from 'saxes';
import { createHash } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import ipaddr from 'ipaddr.js';
import { decodeLrc, readableLyrics } from '../../shared/library/music-text.mjs';

const formats = new Map(
  Object.entries({
    mp3: 'audio/mpeg',
    m4a: 'audio/mp4',
    flac: 'audio/flac',
    aac: 'audio/aac',
    wav: 'audio/wav',
    ogg: 'audio/ogg',
    opus: 'audio/ogg',
  }),
);
const hash = (s) => createHash('sha256').update(s).digest('hex').slice(0, 32);
function fail(message, status = 400) {
  throw Object.assign(Error(message), { status });
}
function rootOf(raw) {
  let u;
  try {
    u = new URL(raw);
  } catch {
    fail('请输入完整的 WebDAV 目录地址');
  }
  const host = u.hostname.replace(/^\[|\]$/g, '');
  const lan =
    host === 'localhost' ||
    host.endsWith('.local') ||
    host.endsWith('.lan') ||
    (ipaddr.isValid(host) &&
      ['loopback', 'private', 'uniqueLocal'].includes(
        ipaddr.process(host).range(),
      ));
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    !(u.protocol === 'https:' || (u.protocol === 'http:' && lan))
  )
    fail('请使用 HTTPS 或局域网 IP 地址，账号和密码请分开填写');
  if (!u.pathname.endsWith('/')) u.pathname += '/';
  return u.href;
}
// Accept only direct children of the requested folder. Never follow a server-supplied host.
export function directory(xml, base) {
  const rows = new Map(),
    parser = new SaxesParser({ xmlns: true });
  let row,
    field = '',
    prop;
  parser.on('doctype', () => fail('不支持的目录格式', 502));
  parser.on('opentag', ({ local }) => {
    field = local;
    if (local === 'response') row = { href: '', dir: false };
    if (local === 'propstat') prop = { dir: false, status: '', size: '' };
    if (local === 'collection' && prop) prop.dir = true;
  });
  parser.on('text', (text) => {
    if (field === 'href' && row) row.href += text;
    if (field === 'status' && prop) prop.status += text;
    if (field === 'getcontentlength' && prop) prop.size += text;
  });
  parser.on('closetag', ({ local }) => {
    field = '';
    if (local === 'propstat') {
      if (row && prop && (!prop.status || /\s200\b/.test(prop.status))) {
        row.dir ||= prop.dir;
        row.size ||= Number(prop.size) || 0;
        row.valid = true;
      }
      prop = null;
    }
    if (local !== 'response' || !row) return;
    const item = row;
    row = null;
    if (!item.valid || !item.href.trim()) return;
    let name;
    try {
      const u = new URL(item.href.trim(), base);
      if (
        u.origin !== new URL(base).origin ||
        u.username ||
        u.password ||
        u.search ||
        u.hash
      )
        return;
      const path = decodeURIComponent(u.pathname).replace(/\/$/, '');
      const prefix = decodeURIComponent(new URL(base).pathname);
      if (!path.startsWith(prefix)) return;
      name = path.slice(prefix.length);
    } catch {
      return;
    }
    if (
      !name ||
      name === '.' ||
      name === '..' ||
      /[\\/\u0000-\u001f]|%(?:2e|2f|5c)/i.test(name)
    )
      return;
    const url = base + encodeURIComponent(name) + (item.dir ? '/' : '');
    rows.set(name, { name, url, dir: item.dir, size: item.size || 0 });
  });
  parser.write(xml).close();
  return [...rows.values()].sort((a, b) =>
    a.name.localeCompare(b.name, 'zh-CN', { numeric: true }),
  );
}
const propfind =
  '<?xml version="1.0" encoding="utf-8"?><D:propfind xmlns:D="DAV:"><D:prop><D:resourcetype/><D:getcontentlength/></D:prop></D:propfind>';
async function bounded(r, max) {
  const out = [];
  let n = 0;
  for await (const part of r.body) {
    if ((n += part.length) > max) fail('目录或歌词过大，请选择更小的目录', 413);
    out.push(part);
  }
  return Buffer.concat(out);
}
export function createRemote(fetcher = fetch) {
  let session,
    revision = 0;
  const current = () => {
    if (!session) fail('请先连接 WebDAV 曲库', 409);
    return session;
  };
  async function call(
    s,
    url,
    method,
    headers = {},
    body,
    signal = AbortSignal.timeout(14000),
  ) {
    if (!url.startsWith(s.root)) fail('目录不在曲库内');
    if (s.auth) headers.Authorization = s.auth;
    let r;
    try {
      r = await fetcher(url, {
        method,
        headers,
        body,
        redirect: 'manual',
        signal: AbortSignal.any([signal, s.stop.signal]),
      });
    } catch {
      fail('无法连接 WebDAV，请检查网络和证书', 502);
    }
    if (!r.ok) {
      await r.body?.cancel();
      if ([401, 403].includes(r.status))
        fail('登录失败，请核对账号、应用密码和读取权限', 403);
      if (r.status >= 300 && r.status < 400)
        fail('请填写重定向后的 WebDAV 目录地址', 422);
      fail('无法读取远程目录或文件，请核对路径', 502);
    }
    return r;
  }
  async function command(input) {
    const { op, id } = input || {};
    if (op === 'status') return session?.view || { connected: false };
    if (op === 'disconnect') {
      revision++;
      session?.stop.abort();
      session = null;
      return { connected: false };
    }
    if (!['connect', 'open', 'refresh'].includes(op)) fail('无效的曲库操作');
    let s = session;
    if (op === 'connect') {
      const { url, username = '', password = '' } = input;
      if (
        ![url, username, password].every(
          (v) => typeof v === 'string' && v.length <= 2048,
        ) ||
        username.includes(':')
      )
        fail('请检查连接信息');
      const root = rootOf(url);
      s = {
        root,
        username,
        auth:
          username || password
            ? 'Basic ' +
              Buffer.from(username + ':' + password).toString('base64')
            : '',
        stop: new AbortController(),
        folders: new Map(),
        media: new Map(),
      };
      s.folders.set('root', {
        url: root,
        crumbs: [{ name: '根目录', id: 'root' }],
      });
    } else current();
    const folder = s.folders.get(
      op === 'connect' ? 'root' : op === 'refresh' ? s.view.id : id,
    );
    if (!folder) fail('目录已变更，请重新打开');
    const token = ++revision;
    const r = await call(
      s,
      folder.url,
      'PROPFIND',
      { Depth: '1', 'Content-Type': 'application/xml; charset=utf-8' },
      propfind,
    );
    if (r.status !== 207) {
      await r.body?.cancel();
      fail('此地址未返回 WebDAV 目录', 422);
    }
    const raw = await bounded(r, 8 * 1024 * 1024);
    let entries;
    try {
      entries = directory(raw.toString('utf8'), folder.url);
    } catch {
      fail('目录格式无法识别', 422);
    }
    if (token !== revision) fail('已切换目录', 409);
    const folders = [],
      songs = [],
      lyrics = new Map(
        entries
          .filter((x) => !x.dir && /\.lrc$/i.test(x.name))
          .map((x) => [x.name.slice(0, -4).toLowerCase(), x.url]),
      );
    const active = new Set();
    for (const item of entries) {
      const id = hash(s.username + '\n' + item.url);
      if (item.dir) {
        const child = { id, name: item.name };
        folders.push(child);
        s.folders.set(id, { url: item.url, crumbs: [...folder.crumbs, child] });
        continue;
      }
      const ext = item.name.split('.').at(-1).toLowerCase();
      if (!formats.has(ext)) continue;
      const stem = item.name.slice(0, -1 - ext.length),
        lrc = lyrics.get(stem.toLowerCase());
      const parts = stem.split(' - '),
        artist = parts.length > 1 ? parts.shift() : '未知歌手';
      const song = {
        id: 'dav-' + id,
        key: 'webdav',
        sourceId: id,
        online: true,
        title: parts.join(' - ') || stem,
        artist,
        album: folder.crumbs.at(-1).name,
        duration: 0,
        format: 'WebDAV · ' + ext.toUpperCase(),
        bytes: item.size,
        hasLrc: !!lrc,
      };
      active.add(id);
      s.media.set(id, {
        ...item,
        folder: folder.url,
        lrc,
        type: formats.get(ext),
      });
      songs.push(song);
    }
    for (const [id, item] of s.media)
      if (item.folder === folder.url && !active.has(id)) s.media.delete(id);
    s.view = {
      connected: true,
      server: new URL(s.root).host,
      id: folder.crumbs.at(-1).id,
      crumbs: folder.crumbs,
      folders,
      songs,
    };
    if (session !== s) session?.stop.abort();
    session = s;
    return s.view;
  }
  function resolve(id) {
    const m = current().media.get(id);
    if (!m) fail('请重新打开歌曲所在的 WebDAV 文件夹', 404);
    return m;
  }
  async function lyrics(id) {
    const { lrc } = resolve(id);
    if (!lrc) return { text: '' };
    const r = await call(current(), lrc, 'GET');
    return {
      text: readableLyrics(decodeLrc(await bounded(r, 1024 * 1024))),
      source: 'WebDAV',
    };
  }
  async function serve(req, res, id) {
    if (
      req.headers['sec-fetch-site'] &&
      !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])
    )
      fail('请求来源无效', 403);
    const m = resolve(id),
      headers = { 'Accept-Encoding': 'identity' };
    const range = req.headers.range;
    if (range) {
      if (!/^bytes=(?:\d+-\d*|-\d+)$/.test(range)) fail('无效的播放范围', 416);
      headers.Range = range;
    }
    const ac = new AbortController();
    res.once('close', () => ac.abort());
    const timer = setTimeout(() => ac.abort(), 16000);
    let r;
    try {
      r = await call(
        current(),
        m.url,
        req.method,
        headers,
        undefined,
        ac.signal,
      );
    } finally {
      clearTimeout(timer);
    }
    if (
      ![200, 206].includes(r.status) ||
      /html|json|xml/i.test(r.headers.get('content-type') || '')
    ) {
      await r.body?.cancel();
      fail('远程服务器未返回音频', 502);
    }
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
    res.setHeader('Content-Type', m.type);
    for (const k of ['content-length', 'content-range', 'accept-ranges']) {
      const value = r.headers.get(k);
      if (value) res.setHeader(k, value);
    }
    res.writeHead(r.status);
    if (req.method === 'HEAD' || !r.body) return res.end();
    await pipeline(r.body, res);
  }
  return { command, serve, lyrics, resolve };
}
