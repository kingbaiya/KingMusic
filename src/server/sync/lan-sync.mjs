import { Bonjour } from 'bonjour-service';
import https from 'node:https';
import { networkInterfaces } from 'node:os';
import { createHash, X509Certificate } from 'node:crypto';
import { promises as fs, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import path from 'node:path';
import { parseFile } from 'music-metadata';
import selfsigned from 'selfsigned';

const port = 17324;
const sha = (data) => createHash('sha256').update(data).digest('hex');
const check = (ok, status = 400) => {
  if (!ok) throw Object.assign(Error('传输请求无效'), { status });
};
const ip = (v) => v.split('.').reduce((n, x) => (n << 8) | Number(x), 0);
export function privateV4(v) {
  return /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(v);
}
function adapters() {
  return Object.entries(networkInterfaces()).flatMap(([name, entries]) =>
    entries
      .filter(
        (r) =>
          !r.internal &&
          r.family === 'IPv4' &&
          privateV4(r.address) &&
          ip(r.netmask) !== 0,
      )
      .map(({ address, netmask }) => ({ address, name, netmask })),
  );
}
async function digest(handle, s) {
  const h = createHash('sha256');
  for await (const b of handle.createReadStream({
    autoClose: false,
    start: 0,
  })) {
    check(!s.closed, 410);
    h.update(b);
  }
  return h.digest('hex');
}
async function openFile(root, file) {
  const real = await fs.realpath(file);
  check(real.startsWith(root + path.sep), 404);
  const stat = await fs.lstat(file);
  check(stat.isFile() && stat.nlink === 1 && stat.size > 0, 404);
  const f = await fs.open(real, 'r');
  const actual = await f.stat();
  if (actual.dev !== stat.dev || actual.ino !== stat.ino) {
    await f.close();
    check(false, 409);
  }
  return { f, stat: actual };
}
const stamp = (st) =>
  [st.dev, st.ino, st.size, st.mtimeMs, st.ctimeMs].join('-');
const json = (res, data, code = 200) => {
  res.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(JSON.stringify(data));
};
const maxBytes = 512 * 1024 ** 2;
export function transferService({
  bridge,
  root,
  library,
  audioTypes,
  lyrics,
  install,
  interfaces = adapters,
  listenPort = port,
  now = Date.now,
}) {
  let active,
    starting = false;
  const cache = new Map();
  function stop(s = active) {
    if (!s) return;
    s.closed = true;
    if (s === active) active = null;
    clearInterval(s.timer);
    if (s.mdns) {
      const md = s.mdns;
      try {
        md.unpublishAll(() => md.destroy());
      } catch {
        md.destroy();
      }
    }
    s.server.close();
    for (const socket of s.sockets) socket.destroy();
  }
  function valid(s) {
    const t = now();
    if (
      s.closed ||
      t > s.until ||
      t - s.last > (s.approved ? 600000 : 180000) ||
      !interfaces().some(
        (a) => a.address === s.host.address && a.netmask === s.host.netmask,
      )
    ) {
      stop(s);
      return false;
    }
    return true;
  }
  function state() {
    const s = active;
    if (!s || !valid(s))
      return {
        open: false,
        adapters: interfaces().map(({ address, name }) => ({ address, name })),
      };
    return {
      open: true,
      address: s.host.address,
      port: s.port,
      code: s.code,
      peer: s.peer,
      approved: s.approved,
      extra: !!s.extra,
      member: !!s.member,
      write: s.write,
      received: s.received,
      sent: s.sent,
      done: s.rows.length,
      reading: s.reading,
      skipped: s.skipped,
    };
  }
  async function scan(s) {
    s.reading = true;
    const entries = Array.from(library.values());
    for (const entry of entries) {
      if (s.closed) return;
      const { track, file } = entry;
      if (track.demo != null || track.online || !file) continue;
      const ext = path.extname(file).toLowerCase();
      if (!Object.hasOwn(audioTypes, ext)) continue;
      let f;
      try {
        const opened = await openFile(s.root, file);
        f = opened.f;
        const { stat } = opened;
        const key = stamp(stat);
        const hash =
          cache.get(file)?.key === key
            ? cache.get(file).hash
            : await digest(f, s);
        check(stamp(await f.stat()) === key, 409);
        if (cache.size > 100000) cache.clear();
        cache.set(file, { key, hash });
        if (s.files.has(hash)) continue;
        const row = {
          hash,
          bytes: stat.size,
          ext: ext.slice(1),
          title: String(track.title || '未知歌曲').slice(0, 180),
          artist: String(track.artist || '').slice(0, 100),
        };
        s.files.set(hash, { entry, key, row });
        s.rows.push(row);
      } catch {
        s.skipped++;
      } finally {
        await f?.close().catch(() => {});
      }
    }
    s.reading = false;
  }
  async function receive(s, req, hash, ext) {
    check(s.write && !s.reading, 403);
    const n = Number(req.headers['content-length']);
    check(
      Number.isSafeInteger(n) &&
        n > 0 &&
        !req.headers['transfer-encoding'] &&
        n <= (ext === 'lrc' ? 350000 : maxBytes),
      413,
    );
    const dir = path.join(s.root, '手机同步');
    await fs.mkdir(dir, { recursive: true });
    check((await fs.realpath(dir)) === dir, 403);
    const temp = path.join(dir, '.' + crypto.randomUUID() + '.part');
    try {
      if (ext === 'lrc') {
        const file = s.imports.get(hash);
        check(file, 403);
        const chunks = [];
        for await (const b of req) chunks.push(b);
        const body = Buffer.concat(chunks);
        check(body.length === n && !body.includes(0) && !s.closed);
        new TextDecoder('utf-8', { fatal: true }).decode(body);
        await fs.writeFile(temp, body, { flag: 'wx' });
        check(!s.closed && s.write, 403);
        await fs.link(temp, file.slice(0, -path.extname(file).length) + '.lrc');
        return;
      }
      check(Object.hasOwn(audioTypes, '.' + ext), 409);
      if (s.files.has(hash)) {
        for await (const part of req) {
          if (s.closed) break;
        }
        check(false, 409);
      }
      const title =
        Buffer.from(
          String(req.headers['x-track-name'] || '').slice(0, 1024),
          'base64',
        )
          .toString('utf8')
          .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
          .trim()
          .slice(0, 100)
          .replace(/[. ]+$/, '') || '手机音乐';
      const h = createHash('sha256');
      await pipeline(
        req,
        async function* (parts) {
          for await (const b of parts) {
            h.update(b);
            yield b;
          }
        },
        createWriteStream(temp, { flags: 'wx' }),
      );
      check(h.digest('hex') === hash, 422);
      const meta = await parseFile(temp, { skipCovers: true }).catch(
        () => null,
      );
      check(meta?.format?.container && meta.format.sampleRate > 0, 422);
      const file = path.join(
        dir,
        title + ' · ' + hash.slice(0, 10) + '.' + ext,
      );
      check(!s.closed && s.write && (await fs.realpath(dir)) === dir, 403);
      const entry = await install(
        temp,
        path.join(root, '手机同步', path.basename(file)),
        () => !s.closed && s.write,
      );
      await fs.unlink(temp);
      s.imports.set(hash, file);
      const st = await fs.stat(file);
      const row = {
        hash,
        bytes: st.size,
        ext,
        title: entry.track.title || '未知歌曲',
        artist: entry.track.artist || '',
      };
      s.files.set(hash, { entry, row, key: stamp(st) });
      s.rows.push(row);
      s.received++;
    } finally {
      await fs.unlink(temp).catch(() => {});
    }
  }

  async function handle(s, req, res) {
    const remote = req.socket.remoteAddress;
    const mask = ip(s.host.netmask);
    check(
      valid(s) &&
        (ip(remote) & mask) === (ip(s.host.address) & mask) &&
        !req.headers.origin,
      403,
    );
    const m = /^Bearer ([\da-f]{64})$/.exec(req.headers.authorization || '');
    check(m, 401);
    const token = m[1];
    if (req.method === 'POST' && req.url === '/pair') {
      check(
        Number(req.headers['content-length'] || 0) === 0 &&
          !req.headers['transfer-encoding'],
      );
      if (!s.peer) {
        s.peer = remote;
        s.token = token;
        s.code = sha(Buffer.concat([s.der, Buffer.from(token, 'hex')]))
          .slice(0, 12)
          .toUpperCase()
          .match(/.{4}/g)
          .join(' ');
      }
      check(s.peer === remote && s.token === token, 403);
      if (s.approved) s.last = now();
      return json(res, {
        approved: s.approved,
        extra: !!s.extra,
        member: !!s.member,
        write: s.write,
        reading: s.reading,
        done: s.rows.length,
        skipped: s.skipped,
      });
    }
    check(s.peer === remote && token === s.token, 403);
    s.last = now();
    if (req.method === 'POST' && req.url === '/close') {
      res.once('finish', () => stop(s));
      return json(res, { closed: true });
    }
    check(s.approved, 403);
    check(!s.reading && !s.busy, 409);
    if (req.method === 'POST' && req.url === '/companion') {
      check(bridge && s.extra, 403);
      const len = Number(req.headers['content-length']);
      check(len > 0 && len <= 700000 && !s.rpc, 409);
      s.rpc = true;
      try {
        const chunks = [];
        let n = 0;
        for await (const b of req) {
          n += b.length;
          check(n <= len);
          chunks.push(b);
        }
        check(!s.closed && n === len);
        const result = await bridge.phone(
          s,
          JSON.parse(Buffer.concat(chunks).toString()),
        );
        check(!s.closed);
        return json(res, result);
      } finally {
        s.rpc = false;
      }
    }
    const page = /^\/list\/(\d{1,7})$/.exec(req.url);
    if (page && req.method === 'GET') {
      const start = Number(page[1]);
      return json(res, {
        items: s.rows.slice(start, start + 200),
        more: start + 200 < s.rows.length,
      });
    }
    const push = /^\/push\/([a-f0-9]{64})\.([a-z0-9]{2,4})$/.exec(req.url);
    if (push && req.method === 'PUT') {
      s.busy = true;
      try {
        await receive(s, req, push[1], push[2]);
        return json(res, { saved: true });
      } finally {
        s.busy = false;
      }
    }
    const match = /^\/(audio|lyrics)\/([a-f0-9]{64})$/.exec(req.url);
    check(match && req.method === 'GET', 404);
    const record = s.files.get(match[2]);
    check(record && library.get(record.entry.track.id) === record.entry, 404);
    const { entry, key, row } = record;
    const { f, stat } = await openFile(s.root, entry.file);
    try {
      check(stamp(stat) === key, 409);
      if (match[1] === 'lyrics') {
        const text = (await lyrics(entry))?.text || '';
        return json(res, { text: text.length <= 150000 ? text : '' });
      }
      let start = 0,
        end = row.bytes - 1;
      const range = req.headers.range;
      if (range !== undefined) {
        const m = /^bytes=(\d+)-(\d*)$/.exec(range);
        check(m, 416);
        start = Number(m[1]);
        if (m[2]) end = Math.min(end, Number(m[2]));
        check(start <= end, 416);
        res.setHeader(
          'Content-Range',
          'bytes ' + start + '-' + end + '/' + row.bytes,
        );
      }
      res.writeHead(range ? 206 : 200, {
        'Accept-Ranges': 'bytes',
        'Content-Type': 'application/octet-stream',
        'Content-Length': end - start + 1,
        'Cache-Control': 'no-store',
      });
      await pipeline(f.createReadStream({ autoClose: false, start, end }), res);
      s.sent++;
    } finally {
      await f.close();
    }
  }
  async function command(input) {
    const op = input?.op;
    if (op === 'status') return state();
    if (op === 'stop') {
      stop();
      return state();
    }
    if (op === 'approve') {
      const s = active;
      check(
        s && valid(s) && s.code && s.code === input.code && !s.approved,
        409,
      );
      s.write = input.write === true;
      s.extra = input.extra === true;
      s.member = s.extra && input.member === true;
      s.approved = true;
      s.last = now();
      scan(s).catch(() => stop(s));
      return state();
    }
    check(op === 'start' && !active && !starting, 409);
    const host = interfaces().find((a) => a.address === input.address);
    check(host, 400);
    starting = true;
    try {
      const pair = await selfsigned.generate(
        [{ name: 'commonName', value: 'KingMusic LAN' }],
        {
          algorithm: 'sha256',
          keySize: 2048,
          notAfterDate: new Date(Date.now() + 86400000),
        },
      );
      const s = {
        host,
        closed: false,
        root: await fs.realpath(root),
        der: new X509Certificate(pair.cert).raw,
        approved: false,
        write: false,
        received: 0,
        sent: 0,
        skipped: 0,
        rows: [],
        files: new Map(),
        imports: new Map(),
        sockets: new Set(),
        until: now() + 7200000,
        last: now(),
      };
      const server = (s.server = https.createServer(
        {
          key: pair.private,
          cert: pair.cert,
          minVersion: 'TLSv1.2',
          handshakeTimeout: 8000,
          requestTimeout: 600000,
          headersTimeout: 10000,
        },
        (req, res) => {
          handle(s, req, res).catch((e) => {
            if (res.headersSent) return res.destroy();
            json(res, { error: true }, e.status || 409);
          });
        },
      ));
      server.maxConnections = 8;
      server.on('connection', (socket) => {
        s.sockets.add(socket);
        socket.once('close', () => s.sockets.delete(socket));
      });
      await new Promise((resolve, reject) => {
        server.once('error', reject);
        server.listen(listenPort, host.address, resolve);
      });
      s.port = server.address().port;
      active = s;
      if (input.discover === true)
        try {
          const md = (s.mdns = new Bonjour(
            { interface: host.address },
            () => {},
          ));
          const service = md.publish({
            name: 'KingMusic ' + host.address.split('.').at(-1),
            type: 'kingmusic',
            port: s.port,
            host: 'kingmusic-' + host.address.replaceAll('.', '-') + '.local',
            probe: true,
          });
          service.on('error', () => {});
          const records = service.records.bind(service);
          service.records = () =>
            records().filter(
              (r) =>
                r.type !== 'AAAA' &&
                (r.type !== 'A' || r.data === host.address),
            );
        } catch {}
      s.timer = setInterval(() => valid(s), 3000);
      s.timer.unref();
      return state();
    } catch {
      throw Object.assign(Error('无法启动传歌，请检查所选网卡和 17324 端口'), {
        status: 409,
      });
    } finally {
      starting = false;
    }
  }
  return {
    command,
    deck: (b) => bridge?.deck(active, b) ?? { active: false },
    stop: () => stop(),
  };
}
