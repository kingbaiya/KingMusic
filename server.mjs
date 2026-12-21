import { createSession } from './src/server/netease-session.mjs';
import { windowsVault } from './src/server/storage/windows-vault.mjs';
let localNetease;
import {
  migrate,
  startGuard,
  openDatabase,
  beforeUpgrade,
} from './src/server/storage/database-guard.mjs';
import { discoverExtra, serveEpisode } from './src/server/sources/discovery-extra.mjs';
import { personalStore } from './src/server/storage/personal-store.mjs';
import { historyApi } from './src/server/storage/history-api.mjs';
import { measureAudio, libraryTools } from './src/server/library/library-tools.mjs';
import { createPublicCache } from './src/server/storage/public-cache.mjs';
import PQueue from 'p-queue';
import { coverSample } from './src/server/library/cover-sample.mjs';
import { accountPlayer } from './src/server/accounts/netease-account.mjs';
import { validDraft } from './src/shared/lyrics/word-studio.mjs';
import { createTimings, localTiming, parseTiming } from './src/server/library/word-lyrics.mjs';
const timings = createTimings();
import { createAudit } from './src/server/lx/lx-audit.mjs';
import { createLXPlugins, lxSamples } from './src/server/lx/lx-plugins.mjs';
import { isLX, platformOf } from './src/shared/sources/lx-routes.mjs';
import { createRoutePool } from './src/server/sources/route-pool.mjs';
import { createHealth, inspect } from './src/server/sources/source-health.mjs';
import { jobService } from './src/server/downloads/job-service.mjs';
import { createDownloads } from './src/server/downloads/music-download.mjs';
import { createImporter } from './src/server/library/playlist-import.mjs';
import { changeCollection } from './src/shared/library/collections.mjs';
import { createQQPlayer } from './src/server/sources/qq-player.mjs';
const qqPlayer = createQQPlayer();
import { createAccounts } from './src/server/accounts/accounts.mjs';
const accounts = createAccounts();
const importList = createImporter({ accounts });
import { sourceService } from './src/server/sources/source-service.mjs';
import { parseTrackRef } from './src/shared/sources/source-spec.mjs';
import { createStreaming } from './src/server/sources/streaming.mjs';

import { createBuiltinSearch } from './src/server/sources/music-search.mjs';
import { createExplore } from './src/server/sources/explore.mjs';
import { createRemote } from './src/server/sync/remote-library.mjs';
const musicSearch = createBuiltinSearch();
const explore = createExplore(importList);
const remote = createRemote();
import { createBackups } from './src/server/storage/backups.mjs';
import http from 'node:http';

import fs from 'node:fs';
import { promises as files } from 'node:fs';
import path from 'node:path';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { pipeline } from 'node:stream/promises';
import { parseFile } from 'music-metadata';
import { createMedia } from './src/server/library/media.mjs';
import { createCatalog, quality, readMetadata } from './src/server/library/catalog.mjs';
import { displayTags } from './src/shared/library/music-text.mjs';

const base = path.dirname(fileURLToPath(import.meta.url));
const root = path.join(base, '..', 'Music');
const pub = path.join(base, 'public');
const data = path.join(base, 'data');
const port = Number(process.env.KING_PORT || 17322);
const audioTypes = {
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.flac': 'audio/flac',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.opus': 'audio/ogg',
  '.oga': 'audio/ogg',
  '.weba': 'audio/webm',
  '.aac': 'audio/aac',
};
for (const folder of [root, data]) fs.mkdirSync(folder, { recursive: true });
let disk,
  cacheFallback = false;
try {
  disk = createPublicCache(path.join(data, 'public-cache.sqlite'));
} catch {
  disk = createPublicCache(':memory:');
  cacheFallback = true;
}
const { db, recovered } = await openDatabase(data);
db.exec(
  'PRAGMA journal_mode=WAL; CREATE TABLE IF NOT EXISTS storage (k TEXT PRIMARY KEY,v TEXT)',
);
const guard = startGuard(db, data);
guard.state.beforeUpgrade = await beforeUpgrade(db, data);
guard.state.schema = migrate(db);
await guard.run();
if (recovered) guard.state.recovered = recovered;
guard.state.restarts = Number(process.env.KING_RESTARTS) || 0;
guard.state.supervised = process.env.KING_SUPERVISED === '1' && !!process.send;
guard.state.cacheFallback = cacheFallback;
const read = db.prepare('SELECT v FROM storage WHERE k=?');
const write = db.prepare('INSERT OR REPLACE INTO storage VALUES(?,?)');
const get = (k) => JSON.parse(read.get(k)?.v ?? 'null');
const put = (k, v) => write.run(k, JSON.stringify(v));
const personal = personalStore(db);
const plays = historyApi(db);
const plugins = createLXPlugins({ get, put });
const health = createHealth({
  get,
  put,
  inspectNow: async (request, prior) => {
    const [report] = await Promise.all([
      inspect(request, prior),
      plugins.refresh(),
    ]);
    for (const key of plugins.routes()) {
      const start = Date.now();
      let ok = false;
      try {
        const r = await streaming.pluginStream(
          key,
          lxSamples[key],
          undefined,
          true,
        );
        ok = r.track.via === key;
      } catch {}
      report.samples[key] = { ok, ms: Date.now() - start };
    }
    // Two additional public catalog recordings, no private playlist data.
    for (const id of ['186016', '167876'])
      for (const key of ['netease', 'gd', 'ql']) {
        const item = report.samples[key];
        if (!item) continue;
        item.total ??= 1;
        item.passed ??= Number(item.ok);
        item.total++;
        try {
          const r = await sources.online({ op: 'check', key, id });
          if (r.track?.online && r.track?.sourceId === id) item.passed++;
        } catch {}
        item.ok = item.passed > 0;
      }
    return report;
  },
});
const audit = createAudit({ get, put, report: () => health.status().report });
const pool = createRoutePool({
  plugins,
  get,
  put,
  report: () => health.status().report,
});
const streaming = createStreaming(fetch, pool.observe, plugins);
const sources = sourceService({
  streaming,
  musicSearch,
  disk,
  accountPlayer,
  remote,
});
const state = get('state') ?? {
  likes: [],
  history: [],
  lists: [],
  offsets: {},
  online: false,
};
const hash = (v) => createHash('sha256').update(v).digest('hex').slice(0, 24);
const random = () => randomBytes(20).toString('hex');
function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}
function send(res, obj, status = 200) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(obj));
}
import { scheduler, safeMessage } from './src/shared/work-control.ts';
import { libraryIndex } from './src/server/library/library-index.mjs';
const work = scheduler();
const library = new Map();
const index = libraryIndex(library, (e) => media.view(e));
// The saved index is authoritative until a manual refresh or an explicit import.
// Cache entries for removed files may still exist under "track:".
const indexKey = 'library:';
function remember(entry) {
  put(indexKey + entry.track.id, {
    path: path.relative(root, entry.file),
    track: entry.track,
    artwork: entry.artwork && {
      type: entry.artwork.type,
      name: path.basename(entry.artwork.path),
    },
  });
}
async function restoreLibrary() {
  for (const { v } of db
    .prepare("SELECT v FROM storage WHERE k GLOB 'library:*' ORDER BY rowid")
    .iterate()) {
    const saved = JSON.parse(v);
    const file = path.resolve(root, saved.path);
    if (
      !file.startsWith(root + path.sep) ||
      catalog.idFor(saved.path) !== saved.track.id
    )
      continue;
    let artwork = null;
    if (saved.artwork) {
      const name = path.basename(saved.artwork.name);
      const folder =
        name === saved.track.id + '.cover' ? data : path.dirname(file);
      artwork = { type: saved.artwork.type, path: path.join(folder, name) };
    }
    library.set(saved.track.id, {
      file,
      artwork,
      track: catalog.decorate(saved.track, file),
    });
  }
}
// Keep imports and manual refreshes ordered even with multiple browser windows.
const libraryWrites = new PQueue({ concurrency: 1 });
const queueChange = (change) =>
  libraryWrites.add(async () => {
    try {
      return await change();
    } finally {
      index.invalidate();
    }
  });
async function indexFile(file, source) {
  const stat = await files.lstat(file);
  if (!stat.isFile()) return;
  const id = catalog.idFor(path.relative(root, file));
  const version = stat.mtimeMs + '-' + stat.size;
  let meta = get('track:' + id);
  const ext = path.extname(file);
  if (meta?.version === version && (!meta.readGain || !meta.readStyle)) {
    const tags = (await readMetadata(file, stat, true).catch(() => null))
      ?.common;
    if (tags) {
      meta.track.replayGain = tags.replaygain_track_gain?.dB;
      meta.track.peak = tags.replaygain_track_peak?.ratio;
      meta.readGain = true;
      meta.readStyle = true;
      meta.track.genre = tags.genre?.[0];
      meta.track.year = tags.year;
      put('track:' + id, meta);
    }
  }
  if (meta?.version !== version) {
    const info = await readMetadata(file, stat).catch(() => null);
    const tags = info?.common ?? {};
    if (info)
      put('quality:' + id, { version, value: quality(info.format, stat.size) });
    const name = path.basename(file, ext).replace(/^\d+[.、 ]+/, '');
    const parts = name.split(' - ');
    const cover = tags.picture?.find(
      (x) =>
        ['image/png', 'image/jpeg', 'image/webp'].includes(x.format) &&
        x.data.length < 12000000,
    );
    if (cover)
      await files.writeFile(path.join(data, id + '.cover'), cover.data);
    const lyrics = tags.lyrics?.[0];
    let words = lyrics?.text ?? (typeof lyrics === 'string' ? lyrics : '');
    if (lyrics?.syncText?.length)
      words = lyrics.syncText
        .map((line) => {
          const sec = line.timestamp / 1000;
          return (
            '[' +
            Math.floor(sec / 60) +
            ':' +
            (sec % 60).toFixed(3) +
            ']' +
            line.text
          );
        })
        .join('\n');
    meta = {
      version,
      readGain: true,
      readStyle: true,
      words,
      image: cover?.format,
      track: {
        id,
        genre: tags.genre?.[0],
        year: tags.year,
        replayGain: tags.replaygain_track_gain?.dB,
        peak: tags.replaygain_track_peak?.ratio,
        title: source?.title || tags.title || parts.at(-1) || name,
        artist:
          source?.artist ||
          tags.artist ||
          (parts.length > 1 ? parts[0] : '未知歌手'),
        album: source?.album || tags.album || '未知专辑',
        duration: Math.round(info?.format.duration || 0),
        format: ext.slice(1).toUpperCase(),
        date: stat.mtimeMs,
      },
    };
    put('track:' + id, meta);
  }
  let artwork = meta.image
    ? { path: path.join(data, id + '.cover'), type: meta.image }
    : null;
  artwork = (await media.adjacent({ file, track: meta.track })) || artwork;
  if (!artwork) {
    for (const n of ['cover.jpg', 'folder.jpg', 'cover.png', 'folder.png']) {
      const p = path.join(path.dirname(file), n);
      if ((await files.lstat(p).catch(() => null))?.isFile()) {
        artwork = {
          path: p,
          type: n.endsWith('png') ? 'image/png' : 'image/jpeg',
        };
        break;
      }
    }
  }
  return {
    file,
    artwork,
    track: {
      ...catalog.decorate(
        displayTags(meta.track, path.basename(file, ext)),
        file,
      ),
      cover: artwork ? '/cover/' + id + '?v=' + version : null,
    },
  };
}
async function scan() {
  const skipped = new Set(
    (get('scanFolders') || []).map((n) => n.toLowerCase()),
  );
  const next = new Map();
  async function add(file) {
    try {
      const entry = await indexFile(file);
      if (entry) next.set(entry.track.id, entry);
    } catch (e) {
      console.warn('音频读取失败', e.code || 'INVALID_AUDIO');
    }
  }
  async function visit(dir) {
    for (const entry of await files.readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        if (!skipped.has(entry.name.toLowerCase())) await visit(p);
      } else if (entry.isFile() && audioTypes[path.extname(p).toLowerCase()])
        await add(p);
    }
  }
  await visit(root);
  db.exec('BEGIN IMMEDIATE');
  try {
    const drop = db.prepare('DELETE FROM storage WHERE k=?');
    for (const id of library.keys()) if (!next.has(id)) drop.run(indexKey + id);
    for (const [id, entry] of next) {
      const prior = library.get(id);
      if (
        !prior ||
        prior.file !== entry.file ||
        JSON.stringify(prior.track) !== JSON.stringify(entry.track) ||
        JSON.stringify(prior.artwork) !== JSON.stringify(entry.artwork)
      )
        remember(entry);
    }
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
  library.clear();
  for (const [id, entry] of next) library.set(id, entry);
}
const media = createMedia({
  get,
  put,
  library,
  root,
  sourceLyrics: sources.lyrics,
});
import { transferService } from './src/server/sync/lan-sync.mjs';
import { duet } from './src/server/sync/duet.mjs';
const bridge = duet({
  state,
  get,
  put,
  queueChange,
  member: () => importList({ op: 'daily' }),
  community: async (b) => {
    const platform = ['netease', 'qq', 'kugou', 'kuwo', 'migu'][b.source];
    if (
      !platform ||
      !Number.isInteger(b.source) ||
      typeof b.id !== 'string' ||
      !/^[A-Za-z0-9_-]{1,90}$/.test(b.id)
    )
      throw Error();
    for (const key of ['gd', 'ql', 'sy', ...plugins.routes()])
      if (platformOf(key) === platform)
        try {
          const { url } = await sources.online({ op: 'play', key, id: b.id });
          if (/^https:\/\//.test(url)) return { url };
        } catch {}
    throw Error();
  },
  art: async (entry) => {
    if (library.get(entry.track.id) !== entry || !entry.artwork) return {};
    const file = await files.realpath(entry.artwork.path);
    if (
      ![data, root].some((r) => file.startsWith(r + path.sep)) ||
      !/[.](cover|jpg|jpeg|png|webp)$/i.test(file) ||
      (await files.stat(file)).size > 1050000
    )
      return {};
    const buf = await files.readFile(file);
    return /^(ffd8ff|89504e47|52494646)/.test(
      buf.subarray(0, 4).toString('hex'),
    )
      ? { bytes: buf.toString('base64') }
      : {};
  },
});
const transfer = transferService({
  bridge,
  root,
  library,
  audioTypes,
  lyrics: (entry) => media.lyrics(entry, false),
  install: (temp, file, allowed) =>
    queueChange(async () => {
      if (!allowed()) fail(403, '已停止同步');
      await files.link(temp, file);
      try {
        const entry = await indexFile(file);
        if (!entry || !allowed()) fail(409, '入库中断');
        remember(entry);
        library.set(entry.track.id, entry);
        return entry;
      } catch (e) {
        await files.unlink(file).catch(() => {});
        throw e;
      }
    }),
});
const catalog = createCatalog({
  data,
  root,
  library,
  db,
  get,
  put,
  remember,
  media,
  hash,
  audioTypes,
});
const download = createDownloads({
  root,
  library,
  queueChange,
  async register(file, source) {
    const entry = await indexFile(file, source);
    if (!entry) fail(500, '下载文件无法入库');
    entry.downloadSource = {
      id: source.id,
      key: source.key,
      cover: source.cover,
    };
    remember(entry);
    library.set(entry.track.id, entry);
    return entry;
  },
});
const backups = createBackups({
  data,
  root,
  db,
  get,
  put,
  state,
  library,
  remember,
  audioTypes,
});
const tools = libraryTools({
  lyrics: (entry) => media.lyrics(entry, false),
  root,
  data,
  library,
  get,
  put,
  forget(id) {
    db.prepare('DELETE FROM storage WHERE k=?').run(indexKey + id);
    library.delete(id);
  },
  async register(file) {
    const e = await indexFile(file);
    if (!e) fail(400, '无法入库');
    remember(e);
    library.set(e.track.id, e);
  },
});
function view() {
  return {
    jobsVersion: 1,
    profileVersion: 1,
    databaseRecovery: guard.state.recovered,
    scanFolders: get('scanFolders') || [],
    textVersion: 2,
    mediaVersion: 2,
    catalogVersion: 1,
    tracks: Array.from(library.values(), media.view),
    ...state,
  };
}
async function serveFile(req, res, p, type) {
  const st = await files.lstat(p);
  if (!st.isFile()) fail(404, '文件已移走，请刷新曲库');
  const size = st.size;
  const range = req.headers.range;
  let start = 0,
    end = size - 1;
  const headers = {
    'Content-Type': type,
    'Accept-Ranges': 'bytes',
    'Cache-Control': /[\\/]chunks[\\/][\w-]+-[A-Z0-9]{8}\.js$/.test(p)
      ? 'private, max-age=31536000, immutable'
      : 'private, no-cache',
  };
  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (match) {
      start = match[1]
        ? Number(match[1])
        : Math.max(0, size - Number(match[2]));
      if (match[1] && match[2]) end = Math.min(end, Number(match[2]));
    }
    if (!match || start > end || (!match[1] && !match[2])) {
      res.writeHead(416, { 'Content-Range': 'bytes */' + size });
      return res.end();
    }
    headers['Content-Range'] = 'bytes ' + start + '-' + end + '/' + size;
  }
  headers['Content-Length'] = end - start + 1;
  res.writeHead(range ? 206 : 200, headers);
  if (req.method === 'HEAD' || !size) return res.end();
  await pipeline(fs.createReadStream(p, { start, end }), res);
}
async function readJSON(req, max = 20000) {
  let raw = '';
  req.setEncoding('utf8');
  for await (const piece of req) {
    raw += piece;
    if (raw.length > max) fail(413, '请求过大');
  }
  return JSON.parse(raw);
}
async function upload(req) {
  const name = decodeURIComponent(req.headers['x-filename'] || '');
  const ext = path.extname(name).toLowerCase();
  if (
    name.length > 190 ||
    /[\\/:*?"<>|\x00-\x1F]/.test(name) ||
    /^(con|prn|aux|nul|com\d|lpt\d)\./i.test(name) ||
    (!audioTypes[ext] && ext !== '.lrc')
  )
    fail(400, '文件名或格式不支持');
  const max = ext === '.lrc' ? 1024 ** 2 : 512 * 1024 ** 2;
  if (
    !Number(req.headers['content-length']) ||
    Number(req.headers['content-length']) > max
  )
    fail(413, '文件过大或为空');
  const temp = path.join(root, '.' + random() + '.part');
  try {
    await pipeline(req, fs.createWriteStream(temp, { flags: 'wx' }));
    if (ext !== '.lrc' && !(await parseFile(temp).catch(() => null)))
      fail(400, '无法识别音频');
    const target = path.join(root, name);
    await files.link(temp, target);
    if (ext !== '.lrc') {
      const entry = await indexFile(target);
      remember(entry);
      library.set(entry.track.id, entry);
    }
  } catch (e) {
    if (e.code === 'EEXIST') fail(409, '已有同名文件');
    throw e;
  } finally {
    await files.unlink(temp).catch(() => {});
  }
}
function update(action) {
  const { op, id } = action;
  if (
    [
      'like',
      'new',
      'delete',
      'add',
      'remove',
      'move',
      'import',
      'revise',
    ].includes(op)
  ) {
    const changes = changeCollection(state, action, library, random);
    const prev = state.lists.find((l) => l.id === action.listId);
    if (
      prev &&
      ['move', 'remove', 'add', 'revise'].includes(op) &&
      JSON.stringify(prev.ids) !==
        JSON.stringify(changes.lists.find((l) => l.id === prev.id)?.ids)
    ) {
      const key = 'versions:' + prev.id,
        online = new Map((state.savedOnline || []).map((t) => [t.id, t]));
      put(
        key,
        [
          {
            time: Date.now(),
            items: prev.ids.map((id) => online.get(id) || id),
          },
          ...(get(key) || []),
        ].slice(0, 8),
      );
    }
    if (op === 'delete' && prev) put('versions:' + prev.id, []);
    put('state', { ...state, ...changes });
    Object.assign(state, changes);
    return;
  }
  if (['play', 'offset'].includes(op) && !library.has(id))
    fail(404, '歌曲已移走');
  switch (op) {
    case 'play':
      state.history = [id, ...state.history.filter((x) => x !== id)].slice(
        0,
        150,
      );
      break;
    case 'offsetMany':
      if (
        !Array.isArray(action.ids) ||
        action.ids.length > 500 ||
        action.ids.some((i) => !library.has(i)) ||
        !Number.isFinite(action.seconds) ||
        Math.abs(action.seconds) > 30
      )
        fail(400, '无效歌词偏移');
      for (const i of action.ids) state.offsets[i] = action.seconds;
      break;
    case 'offset':
      state.offsets[id] = Math.max(
        -30,
        Math.min(30, Number(action.seconds) || 0),
      );
      break;
    case 'online':
      state.online = Boolean(action.enabled);
      break;
    default:
      fail(400, '操作无效');
  }
  put('state', state);
}
const staticFiles = {
  '/': 'index.html',
  '/app.js': 'app.js',
  '/style.css': 'style.css',
  '/ui.css': 'ui.css',
  '/explore.css': 'explore.css',
  '/hero.png': 'hero.png',
  '/icon.svg': 'icon.svg',
};
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};
async function handle(req, res) {
  const host = req.headers.host;
  if (
    host !== req.socket.localAddress + ':' + port &&
    !(host === 'localhost:' + port)
  )
    fail(403, '地址无效');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://*.music.126.net https://d.musicapp.migu.cn https://img1.kuwo.cn https://imge.kugou.com https://y.gtimg.cn https://qpic.y.qq.com; media-src 'self' https://*.music.126.net https://freetyst.nf.migu.cn https://*.kuwo.cn https://sharefs.kugou.com https://*.stream.qqmusic.qq.com; frame-src https://i.y.qq.com/n2/m/outchain/player/index.html; frame-ancestors 'none'; base-uri 'none'",
  );
  const u = new URL(req.url, 'http://' + host);
  const route = u.pathname;
  if (route === '/' && /^[a-f0-9]{32}$/.test(process.env.KING_INSTANCE))
    res.setHeader('X-King-Instance', process.env.KING_INSTANCE);
  const post = req.method === 'POST';
  if (
    post &&
    (req.headers.origin !== 'http://' + host || req.headers['x-king'] !== '1')
  )
    fail(403, '请求来源无效');
  if (!post && !['HEAD', 'GET'].includes(req.method)) fail(405, '请求无效');
  if (!post && /^\/chunks\/[\w-]+-[A-Z0-9]{8}\.js$/.test(route))
    return serveFile(req, res, path.join(pub, route.slice(1)), types['.js']);
  if (!post && Object.hasOwn(staticFiles, route)) {
    const name = staticFiles[route];
    return serveFile(req, res, path.join(pub, name), types[path.extname(name)]);
  }
  if (route === '/library') return send(res, view());
  const [, kind, id] = route.split('/');
  const entry = library.get(id);
  if (entry && kind === 'audio')
    return serveFile(
      req,
      res,
      entry.file,
      audioTypes['.' + entry.track.format.toLowerCase()] ||
        audioTypes[path.extname(entry.file).toLowerCase()],
    );
  if (entry?.artwork && kind === 'cover')
    return serveFile(req, res, entry.artwork.path, entry.artwork.type);
  if (!post && kind === 'episode') return serveEpisode(req, res, id);
  if (post && route === '/market')
    return send(res, await discoverExtra(await readJSON(req, 4096)));
  if (post && route === '/line-search') {
    const b = await readJSON(req, 600);
    const term = String(b.term || '')
      .toLowerCase()
      .trim();
    if (!term || term.length > 80) fail(400, '请输入歌词片段');
    const rows = [];
    for (const t of [...library.values()]
      .map((x) => x.track)
      .concat(state.savedOnline || [])) {
      if (t.demo != null) continue;
      const entry = library.get(t.id);
      const data =
        get('user:copy:' + t.id) ||
        (entry ? await media.lyrics(entry, false).catch(() => null) : null);
      const line = data?.text
        ?.split(/\r?\n/)
        .find((l) => l.toLowerCase().includes(term));
      if (line)
        rows.push({
          id: t.id,
          artist: t.artist,
          title: t.title,
          line: line.slice(0, 240),
        });
      if (rows.length === 100) break;
    }
    return send(res, rows);
  }
  if (post && route === '/plays')
    return send(res, await plays(await readJSON(req, 8192)));
  if (post && route === '/word-import') {
    const b = await readJSON(req, 1450000);
    if (
      !['qrc', 'krc', 'ttml', 'yrc'].includes(b.kind) ||
      typeof b.data !== 'string'
    )
      fail(400, '格式不支持');
    const result = await parseTiming(
      b.kind,
      Buffer.from(b.data, 'base64'),
      true,
    ).catch(() => null);
    if (!result) fail(400, '格式无效、文件超过 512 KB 或歌词加密');
    return send(res, result);
  }
  if (post && kind === 'lyric-copy') {
    if (!/^[a-zA-Z0-9_-]{1,100}$/.test(id)) fail(400, '曲目编号无效');
    const key = 'user:copy:' + id,
      b = await readJSON(req, 1650000);
    if (b.op === 'save') {
      if (b.missing && get(key)) return send(res, { skipped: true });
      try {
        const lines = validDraft(b.lines, entry?.track.duration);
        put(key, {
          lines,
          text: lines.map((l) => l.text).join('\n'),
          source: '曲库版',
        });
      } catch {
        fail(400, '歌词内容或时间有误');
      }
    }
    return send(res, get(key) || {});
  }
  if (post && route === '/library-search')
    return send(res, await index.search(await readJSON(req, 1024)));
  if (post && route === '/lan-deck')
    return send(res, transfer.deck(await readJSON(req, 150000)));
  if (post && route === '/lan-sync')
    return send(res, await transfer.command(await readJSON(req, 512)));
  if (post && route === '/public-cache')
    return send(res, disk.command(await readJSON(req, 256)));
  if (post && route === '/theme-cover') {
    const b = await readJSON(req, 2048);
    return send(res, await disk.load('cover', b, () => coverSample(b)));
  }
  if (post && route === '/netease-session') {
    res.setHeader('Cache-Control','no-store');
    const body=await readJSON(req,2048);
    try {
      const sdk = (await import('./src/server/netease-sdk.cjs')).default;
      localNetease ??= createSession(sdk, windowsVault(data));
      const result=await localNetease(body);
      return send(res,result,result.error ? (result.expired ? 401 : 422) : 200);
    } catch {
      return send(res,{error:'网易云账号服务暂不可用'},503);
    }
  }
  if (post && route === '/account-player') {
    const body = await readJSON(req, 2048);
    const ctrl = new AbortController();
    res.once('close', () => {
      if (!res.writableEnded && body?.op === 'open') {
        ctrl.abort();
        sources
          .account('netease', { op: 'close', token: body.token })
          .catch(() => {});
      }
    });
    return send(
      res,
      await sources.account('netease', { ...body, signal: ctrl.signal }),
    );
  }
  if (post && route === '/accounts')
    return send(res, await accounts(await readJSON(req, 4096)));
  if (post && route === '/qq-player')
    return send(res, await qqPlayer(await readJSON(req, 256)));
  if (post && route === '/download-jobs')
    return send(res, jobs(await readJSON(req, 2400000)));
  if (post && route === '/personal')
    return send(res, personal(await readJSON(req, 12000000)));
  if (post && route === '/service-health')
    return send(res, {
      tasks: work.status(),
      uptime: Math.floor(process.uptime()),
      pending: libraryWrites.pending,
      waiting: libraryWrites.size,
      trackCount: library.size,
      memory: Math.round(process.memoryUsage().rss / 1048576),
      database: guard.state,
      sources: sources.capabilities(),
      personal: personal({ op: 'stats' }),
      sqlite: db.prepare('PRAGMA quick_check(1)').get().quick_check === 'ok',
    });
  if (post && route === '/download') {
    const controller = new AbortController();
    res.once('close', () => {
      if (!res.writableEnded) controller.abort();
    });
    const input = await readJSON(req, 512);
    const live = req.headers.accept === 'application/x-ndjson';
    const emit = (event) => {
      if (res.destroyed) return;
      if (!res.headersSent)
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson; charset=utf-8',
          'Cache-Control': 'no-store',
        });
      res.write(JSON.stringify(event) + '\n');
    };
    try {
      const { entry, existing } = await download(
        input,
        controller.signal,
        live ? emit : undefined,
      );
      const result = { track: media.view(entry), existing };
      if (!live) return send(res, result);
      emit(result);
    } catch (e) {
      if (!res.headersSent) throw e;
      emit({
        error: e.status ? safeMessage(e.message) : '下载失败，请重试',
        status: e.status || 500,
      });
    }
    return res.end();
  }
  if (post && route === '/lx-plugins') {
    const input = await readJSON(req, 2200000);
    if (input?.op === 'audit' || input?.op === 'auditStatus') {
      const result = await work.run('detect', () => audit(input));
      const installed = new Set(plugins.status().list.map((p) => p.catalogKey));
      for (const row of result.rows) row.installed = installed.has(row.key);
      return send(res, result);
    }
    if (input?.op === 'probe') {
      if (!isLX(input.key) || typeof input.id !== 'string' || !input.id)
        fail(400, '无效插件');
      const result = await streaming.pluginStream(
        input.key,
        lxSamples[input.key],
        input.id,
      );
      return send(res, {
        ...plugins.status(),
        sample: result.track.title,
        sampleQuality: result.track.quality,
      });
    }
    return send(res, await plugins.command(input));
  }
  if (post && route === '/route-pool') {
    const body = await readJSON(req, 512);
    const result = pool.command(body);
    if (body.op === 'start' && body.ok === false && typeof body.id === 'string')
      streaming.forget(body.key, body.id);
    return send(res, result);
  }
  if (post && route === '/source-health')
    return send(res, {
      ...health.command(await readJSON(req, 256)),
      pool: pool.status(),
    });
  if (post && route === '/explore') {
    const b = await readJSON(req, 2048);
    return send(
      res,
      await disk.load(
        ['album', 'artist', 'directory'].includes(b?.op) ? b.op : null,
        b,
        () => explore(b),
      ),
    );
  }
  if (post && route === '/webdav')
    return send(res, await remote.command(await readJSON(req, 8192)));
  if (!post && kind === 'dav-audio') return remote.serve(req, res, id);
  if (post && route === '/online')
    return send(res, await sources.online(await readJSON(req, 512)));
  if (
    post &&
    kind === 'lyrics' &&
    (parseTrackRef(id) || id?.startsWith('dav-'))
  )
    return send(res, await sources.lyrics(id));
  if (post && kind === 'timing') {
    const input = await readJSON(req, 128);
    const result =
      input?.kind === 'local'
        ? await localTiming(entry?.file)
        : await timings(input?.kind, id);
    return send(res, result || {});
  }
  if (post && route === '/music-search') {
    const b = await readJSON(req, 2048);
    return send(res, await sources.search(b));
  }
  if (post && route === '/backups') {
    const body = await readJSON(req);
    return send(
      res,
      await queueChange(async () => {
        const result = await backups.command(body);
        return body.op === 'restore' ? { ...result, library: view() } : result;
      }),
    );
  }
  if (post && kind === 'measure' && entry?.track && entry.track.demo == null) {
    const key = 'meter:' + id,
      prior = get(key);
    if (prior && prior.version === entry.track.date) return send(res, prior);
    const result = await queueChange(async () => {
      if (library.get(id) !== entry) fail(409, '请刷新后重试');
      return measureAudio(root, entry);
    });
    const value = { ...result, version: entry.track.date };
    put(key, value);
    return send(res, value);
  }
  if (post && route === '/library-tools') {
    const b = await readJSON(req, 36000);
    return send(
      res,
      await work.run('identify', () => queueChange(() => tools(b))),
    );
  }
  if (post && route === '/catalog') {
    const body = await readJSON(req, 1600000);
    const call = () => catalog.command(body);
    return send(
      res,
      await (body.op === 'identify'
        ? work.run('identify', call)
        : queueChange(call)),
    );
  }
  if (post && entry && kind === 'lyrics')
    return send(
      res,
      await (state.online && !u.searchParams.has('local')
        ? queueChange(() => media.lyrics(library.get(id), true))
        : media.lyrics(entry, false)),
    );
  if (post && route === '/gaps') return send(res, await media.gaps());
  if (post && entry && kind === 'media') {
    const body = await readJSON(req, 5700000);
    const call = () => {
      if (!library.has(id)) fail(404, '歌曲已移走');
      return media.command(library.get(id), body);
    };
    return send(
      res,
      await work.run('enrich', () =>
        body.op === 'search' ? call() : queueChange(call),
      ),
    );
  }
  if (!post && ((kind === 'art' && entry) || kind === 'preview')) {
    const picture =
      kind === 'art' ? get('artData:' + id) : await media.preview(id);
    if (!picture) fail(404, '找不到封面');
    res.writeHead(200, {
      'Content-Type': picture.type,
      'Cache-Control': 'private, max-age=86400',
    });
    return res.end(Buffer.from(picture.data, 'base64'));
  }
  if (post && route === '/playlist-import')
    return send(res, await importList(await readJSON(req, 8192)));
  if (post && route === '/list-versions') {
    const { id } = await readJSON(req, 256);
    if (!state.lists.some((l) => l.id === id)) fail(404, '歌单已移走');
    return send(res, { versions: get('versions:' + id) || [] });
  }
  if (post && route === '/action') {
    const body = await readJSON(req, 2200000);
    return queueChange(() => {
      update(body);
      send(res, state);
    });
  }
  if (post && route === '/scan-folders') {
    const { folders } = await readJSON(req, 8192);
    if (
      !Array.isArray(folders) ||
      folders.length > 40 ||
      folders.some(
        (x) =>
          typeof x !== 'string' ||
          x.length > 80 ||
          !x.trim() ||
          /[\\/:*?"<>|]/.test(x) ||
          x === '..' ||
          x === '.',
      )
    )
      fail(400, '只填写目录名称，每行一个，最多 40 项');
    const values = [...new Set(folders.map((x) => x.trim()))];
    put('scanFolders', values);
    return send(res, { folders: values });
  }
  if (post && route === '/scan') {
    await queueChange(scan);
    return send(res, view());
  }
  if (post && route === '/upload') {
    await queueChange(() => upload(req));
    return send(res, { ok: true });
  }
  fail(404, '没有找到文件');
}
function makeServer() {
  return http.createServer((req, res) =>
    handle(req, res).catch((err) => {
      if (res.headersSent || res.destroyed) return res.destroy();
      send(
        res,
        {
          error: err.status
            ? safeMessage(err.message)
            : '操作失败，请刷新后重试',
        },
        err.status || 500,
      );
    }),
  );
}
await restoreLibrary();
const jobs = jobService({
  db,
  lookup: (id) => (library.has(id) ? media.view(library.get(id)) : undefined),
  async save(t, progress, signal, options) {
    const { folder, order, speed, metadata } = options;
    const { entry, existing } = await work.run('download', () =>
      download(
        { key: t.key, id: t.sourceId, folder, order, speed, metadata },
        signal,
        progress,
      ),
    );
    return { track: media.view(entry), existing };
  },
  async assign(id, listId) {
    return queueChange(() => update({ op: 'add', id, listId }));
  },
  async request(route, body, signal) {
    signal?.throwIfAborted();
    if (route === '/online') return sources.online(body);
    if (route === '/music-search') return sources.search(body);
    if (route.startsWith('/media/'))
      return queueChange(() => {
        const entry = library.get(route.slice(7));
        if (!entry) fail(404, '曲目已移走');
        return media.command(entry, body);
      });
    fail(400, '不支持此任务');
  },
});
const server = makeServer();
export default server;
server.on('error', (e) => {
  console.error(safeMessage(e.message));
  process.exitCode = 1;
  if (guard.state.supervised) process.exit(1);
});
server.once('close', guard.close);
server.once('close', health.stop);
if (guard.state.supervised) {
  let closing = false;
  function shutdown() {
    if (closing) return;
    closing = true;
    transfer.stop();
    server.close(() => {
      disk.close();
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  }
  process.once('disconnect', shutdown);
  process.on('message', (msg) => {
    if (msg === 'stop') shutdown();
  });
  process.once('SIGINT', shutdown);
  process.once('SIGTERM', shutdown);
}
server.listen(port, '127.0.0.1', () => {
  health.schedule();
  if (guard.state.supervised) process.send('ready');
  console.log('KingMusic  http://127.0.0.1:' + port + '   曲库 ' + root);
  console.log('请保持此窗口运行。按 Ctrl+C 退出。');
});
