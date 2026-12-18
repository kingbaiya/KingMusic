import https from 'node:https';
import { lookup } from 'node:dns/promises';
import ipaddr from 'ipaddr.js';

export const rejectLX = (msg, status = 422) => {
  throw Object.assign(Error(msg), { status });
};
export function publicURL(raw) {
  if (
    typeof raw !== 'string' ||
    raw.length > 4096 ||
    !/^https:\/\//i.test(raw) ||
    !URL.canParse(raw)
  )
    rejectLX('请使用有效的 HTTPS 直链');
  const url = new URL(raw);
  if (
    url.username ||
    url.password ||
    url.port ||
    url.hash ||
    !url.hostname.includes('.') ||
    !/^([a-z0-9-]+\.)+[a-z]{2,63}$/i.test(url.hostname) ||
    /\.(local|lan|internal|localhost)$/i.test(url.hostname)
  )
    rejectLX('只支持公网 HTTPS 域名');
  return url;
}
export function pin(records) {
  if (
    !records.length ||
    records.some((r) => ipaddr.process(r.address).range() !== 'unicast')
  )
    rejectLX('禁止连接本机、内网或保留地址');
  return records.find((x) => x.family === 4) || records[0];
}
// One pinned DNS result, one HTTPS connection, no redirects, ambient headers or cookies.
export async function readHTTPS(
  raw,
  {
    method = 'GET',
    contentType,
    body,
    signal,
    limit = 1024 * 1024,
    includeRaw = false,
  } = {},
) {
  const u = publicURL(raw);
  const timeout = AbortSignal.timeout(6500);
  const stop = signal ? AbortSignal.any([signal, timeout]) : timeout;
  const record = pin(await lookup(u.hostname, { all: true }));
  stop.throwIfAborted();
  const headers = {
    'Accept-Encoding': 'identity',
    'User-Agent': 'KingMusic/1.0',
  };
  if (body) {
    headers['Content-Type'] = contentType;
    headers['Content-Length'] = Buffer.byteLength(body);
  }
  return new Promise((resolve, reject) => {
    const req = https.request(
      u,
      {
        method,
        headers,
        signal: stop,
        agent: false,
        family: record.family,
        lookup: (_h, _opts, done) => done(null, record.address, record.family),
      },
      (r) => {
        const chunks = [];
        let n = 0;
        r.on('error', reject);
        r.on('data', (buf) => {
          n += buf.length;
          if (n > limit) r.destroy(Error('response too large'));
          else chunks.push(buf);
        });
        r.on('end', () =>
          resolve({
            statusCode: r.statusCode,
            statusMessage: r.statusMessage,
            ...(includeRaw
              ? { bytes: n, raw: Buffer.concat(chunks).toString('base64') }
              : {}),
            headers: {
              'content-type': r.headers['content-type'],
              'content-length': r.headers['content-length'],
            },
            body: Buffer.concat(chunks).toString('utf8'),
          }),
        );
      },
    );
    req.on('error', reject);
    req.end(body);
  });
}
export async function fetchScript(raw) {
  const u = publicURL(raw);
  if (
    u.hostname === 'github.com' &&
    /^\/[^/]+\/[^/]+\/blob\/.+\.js$/i.test(u.pathname)
  ) {
    u.hostname = 'raw.githubusercontent.com';
    u.pathname = u.pathname.replace('/blob/', '/');
  }
  try {
    const r = await readHTTPS(u.href);
    if (r.statusCode === 200 && !/^\s*</.test(r.body)) return r.body;
  } catch {}
  rejectLX('获取失败，请检查公网 HTTPS 脚本直链和大小（限 1 MB）');
}
const hosts = new Set([
  'oiapi.net',
  'music.163.com',
  'metings.qjqq.cn',
  'api.xunhuisi.store',
  'music-api.gdstudio.xyz',
  'search.kuwo.cn',
  'antiserver.kuwo.cn',
  'm.kugou.com',
  'wwwapi.kugou.com',
  'app.u.nf.migu.cn',
  'u.y.qq.com',
  'ncm.kangqiovo.com',
  'api.yutangxiaowu.cn',
  'music.lzmhhh.com',
]);
export function allowedHost(host) {
  return (
    hosts.has(host) ||
    /^(?:m[\w-]+\.music\.126\.net|kw-[\w-]+\.kuwo\.cn|[\w-]+\.stream\.qqmusic\.qq\.com|sharefs\.kugou\.com|freetyst\.nf\.migu\.cn)$/.test(
      host,
    )
  );
}
export async function pluginRequest(msg, signal, domains = []) {
  if (typeof msg?.url !== 'string') throw Error();
  const u = publicURL(msg.url.replace(/^http:\/\//i, 'https://'));
  if (!allowedHost(u.hostname) && !domains.includes(u.hostname))
    throw Object.assign(Error('域名未授权'), { code: 'DOMAIN_DENIED' });
  const opts = msg.options || {},
    method = String(opts.method || 'get').toUpperCase();
  if (!['GET', 'POST', 'HEAD'].includes(method)) throw Error();
  let body,
    contentType = 'application/x-www-form-urlencoded';
  if (method === 'POST') {
    if (opts.form || opts.formData)
      body = new URLSearchParams(opts.form || opts.formData).toString();
    else if (typeof opts.body === 'object') {
      body = JSON.stringify(opts.body);
      contentType = 'application/json';
    } else {
      body = String(opts.body || '');
      if (
        /application\/json/i.test(
          opts.headers?.['Content-Type'] || opts.headers?.['content-type'],
        )
      )
        contentType = 'application/json';
    }
    if (body.length > 16000) throw Error();
  }
  const timeout =
    Number.isFinite(opts.timeout) && opts.timeout > 0
      ? AbortSignal.timeout(Math.min(6500, Math.ceil(opts.timeout)))
      : null;
  const res = await readHTTPS(u.href, {
    method,
    signal: timeout
      ? signal
        ? AbortSignal.any([signal, timeout])
        : timeout
      : signal,
    includeRaw: true,
    body,
    contentType,
    limit: 384 * 1024,
  });
  try {
    res.body = JSON.parse(res.body);
  } catch {}
  return res;
}
