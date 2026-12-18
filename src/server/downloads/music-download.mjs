import { downloadPlatforms } from '../../shared/sources/source-spec.mjs';
import { id3 } from '../library/tags.mjs';
import { safeFolder } from '../library/library-tools.mjs';
import { LRUCache } from 'lru-cache';
import { setTimeout as wait } from 'node:timers/promises';
import path from 'node:path';
import { createWriteStream, promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { pipeline } from 'node:stream/promises';
import { parseFile } from 'music-metadata';
import { createStreaming } from '../sources/streaming.mjs';
import { sameRecording } from '../../shared/library/discovery.mjs';

const limit = 128 * 1024 * 1024;
const hosts = {
  netease: /^[a-z0-9-]+\.music\.126\.net$/i,
  kuwo: /^kw-[a-z0-9-]+\.kuwo\.cn$/i,
  qq: /^[a-z0-9-]+\.stream\.qqmusic\.qq\.com$/i,
};
const fail = (status, message) => {
  throw Object.assign(Error(message), { status });
};
const denied = () =>
  fail(403, '此版本没有可确认的免费下载权限，仅支持在线播放');
const bad = () => fail(422, '音频不完整或版本不符，未加入曲库');

function clean(s) {
  return (
    Array.from(
      s
        .normalize('NFC')
        .replace(
          /[<>:"/\\|?*\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu,
          ' ',
        )
        .replace(/\s+/gu, ' ')
        .trim(),
    )
      .slice(0, 40)
      .join('')
      .replace(/[. ]+$/u, '') || '未命名'
  );
}
export function songFilename(t, order = 'artist') {
  const name =
    order === 'title'
      ? clean(t.title) + ' - ' + clean(t.artist)
      : clean(t.artist) + ' - ' + clean(t.title);
  return (
    (/^(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(name) ? '_' : '') +
    name +
    (t.key === 'qq' ? '.m4a' : '.mp3')
  );
}

async function receive(request, track, url, temp, signal, progress, job) {
  const remote = new URL(url);
  if (
    remote.protocol !== 'https:' ||
    remote.username ||
    remote.password ||
    remote.port ||
    !hosts[track.key].test(remote.hostname)
  )
    denied();
  const bytes = track.downloadBytes;
  const tolerance = track.key === 'kuwo' ? 11000 : 0;
  const valid = (n) =>
    Number.isSafeInteger(n) &&
    n > 0 &&
    n <= limit &&
    Math.abs(n - bytes) <= tolerance;
  const m4a = track.key === 'qq';
  const prev = job.prior;
  let offset = prev?.audio.length || 0;
  const headers = { 'Accept-Encoding': 'identity' };
  if (offset) {
    headers.Range = 'bytes=' + offset + '-';
    headers['If-Range'] = prev.tag;
  }
  const response = await request(remote.href, {
    signal,
    redirect: 'error',
    headers,
  });
  if (offset && response.status === 416) {
    await response.body?.cancel();
    return receive(
      request,
      track,
      url,
      temp,
      signal,
      progress,
      Object.assign(job, { prior: null }),
    );
  }
  const tag = response.headers.get('etag');
  const part = offset > 0 && response.status === 206;
  if (!part) offset = 0;
  const length = response.headers.get('content-length');
  if (
    part &&
    (tag !== prev.tag ||
      length === null ||
      response.headers.get('content-range') !==
        'bytes ' + offset + '-' + (prev.total - 1) + '/' + prev.total ||
      Number(length) + offset !== prev.total)
  ) {
    await response.body?.cancel();
    bad();
  }
  const mime = response.headers.get('content-type') || '';
  if (
    (!part && response.status !== 200) ||
    !response.body ||
    (length !== null && !valid(Number(length) + offset)) ||
    !(m4a ? /^audio\/(?:mp4|x-m4a)\b/i : /^audio\/(?:mp3|mpeg)\b/i).test(mime)
  ) {
    await response.body?.cancel();
    bad();
  }
  let count = offset,
    last = 0;
  const total = Number(length) + offset || bytes;
  if (tag && /^"[^"]+"$/.test(tag) && length) job.resume = { tag, total };
  if (part) await fs.writeFile(temp, prev.audio, { flag: 'wx' });
  const start = Date.now();
  progress?.({ bytes: offset, total });
  await pipeline(
    response.body,
    async function* (input) {
      for await (const chunk of input) {
        count += chunk.length;
        if (count > limit || count > bytes + tolerance) bad();
        if (progress && Date.now() - last >= 150) {
          progress({ bytes: count, total });
          last = Date.now();
        }
        if (job.speed) {
          const delay =
            ((count - offset) * 1000) / (job.speed * 1024) -
            (Date.now() - start);
          if (delay > 1) await wait(delay, null, { signal });
        }
        yield chunk;
      }
    },
    createWriteStream(temp, { flags: part ? 'a' : 'wx' }),
    { signal },
  );
  if (!valid(count) || (length !== null && count !== Number(length) + offset))
    bad();
  progress?.({ bytes: count, total: count });
  const { format } = await parseFile(temp, {
    duration: true,
    skipCovers: true,
  }).catch(bad);
  if (
    !format.duration ||
    !track.duration ||
    Math.abs(format.duration - track.duration) > 3 ||
    !(m4a ? /AAC/i : /MPEG.*Layer (?:3|III)|MP3/i).test(format.codec || '')
  )
    bad();
}

// Accept catalogue IDs only. Recheck permissions on each click with a fresh
// resolver. Temporary signed URLs stay in memory and never enter the library.
export function createDownloads({
  root,
  library,
  queueChange,
  register,
  request = fetch,
  resolve = () => createStreaming(request).command,
}) {
  const chunks = new LRUCache({
    maxSize: 64 * 1024 * 1024,
    sizeCalculation: (x) => x.audio.length,
    ttl: 1800000,
  });
  const busy = new Set();
  return async (body, signal, progress) => {
    const { key, id } = body || {};
    if (
      typeof key !== 'string' ||
      !downloadPlatforms.includes(key) ||
      !Object.hasOwn(hosts, key) ||
      typeof id !== 'string' ||
      !/^[a-zA-Z0-9]{1,15}$/.test(id) ||
      Object.keys(body).some(
        (k) =>
          !['key', 'id', 'order', 'folder', 'speed', 'metadata'].includes(k),
      ) ||
      !['title', 'artist'].includes(body.order ?? 'artist') ||
      !['artist', 'root', 'downloads', 'album'].includes(
        body.folder ?? 'root',
      ) ||
      ![0, 128, 256, 512, 1024, 2048].includes(body.speed ?? 0)
    )
      fail(400, '无效的下载来源');
    if (busy.size >= 3 || busy.has(key + ':' + id))
      fail(429, '已有歌曲正在下载，请稍后再试');
    busy.add(key + ':' + id);
    const token = key + ':' + id,
      job = { speed: body.speed, prior: chunks.get(token) };
    chunks.delete(token);
    const temp = path.join(root, '.' + randomUUID() + '.part');
    try {
      const command = resolve();
      const { track } = await command({ op: 'check', key, id });
      if (
        !track?.online ||
        track.key !== key ||
        track.sourceId !== id ||
        track.via ||
        !Number.isSafeInteger(track.downloadBytes) ||
        track.downloadBytes <= 0 ||
        track.downloadBytes > limit
      )
        denied();
      const folder =
        body.folder === 'album'
          ? [
              '下载',
              clean(track.artist || '未知歌手'),
              clean(track.album || '未知专辑'),
            ]
          : body.folder === 'artist'
            ? ['下载', clean(track.artist)]
            : body.folder === 'downloads'
              ? ['下载']
              : [];
      const dir = await safeFolder(root, folder);
      const target = path.join(dir, songFilename(track, body.order));
      const existing = async () => {
        for (const entry of library.values()) {
          if (
            entry.track.demo == null &&
            sameRecording(entry.track, track) &&
            (await fs.lstat(entry.file).catch(() => null))?.isFile()
          )
            return entry;
        }
        if (
          await fs.lstat(target).catch((e) => {
            if (e.code !== 'ENOENT') throw e;
          })
        )
          fail(409, '已有同名文件，未覆盖。请检查本地音乐或手动刷新曲库');
      };
      const previous = await existing();
      if (previous) return { entry: previous, existing: true };
      const { url } = await command({ op: 'play', key, id });
      const deadline = AbortSignal.timeout(
        90000 +
          (job.speed
            ? Math.ceil((track.downloadBytes * 1000) / (job.speed * 1024))
            : 0),
      );
      await receive(
        request,
        track,
        url,
        temp,
        signal ? AbortSignal.any([signal, deadline]) : deadline,
        progress,
        job,
      );
      // Only tag a new temporary MP3. Unsupported headers leave the download intact.
      if (body.metadata === true && key !== 'qq') {
        const bytes = await fs.readFile(temp);
        let tagged;
        try {
          tagged = id3(bytes, {
            title: track.title,
            artist: track.artist,
            album: track.album,
          });
        } catch {}
        if (tagged) await fs.writeFile(temp, tagged);
      }
      return await queueChange(async () => {
        signal?.throwIfAborted();
        const duplicate = await existing();
        if (duplicate) return { entry: duplicate, existing: true };
        await fs.link(temp, target);
        try {
          const entry = await register(target, track);
          return { entry, existing: false };
        } catch (e) {
          const a = await fs.lstat(temp),
            b = await fs.lstat(target).catch(() => null);
          if (a.ino === b?.ino && a.dev === b.dev) await fs.unlink(target);
          throw e;
        }
      });
    } catch (e) {
      if (
        job.resume &&
        (signal?.aborted ||
          e.name === 'TypeError' ||
          e.name === 'TimeoutError' ||
          e.name === 'AbortError')
      ) {
        try {
          const stat = await fs.lstat(temp);
          if (
            stat.isFile() &&
            stat.size > 0 &&
            stat.size < job.resume.total &&
            stat.size <= 32 * 1024 * 1024
          )
            chunks.set(token, {
              ...job.resume,
              audio: await fs.readFile(temp),
            });
        } catch {}
      }
      if (e.status) throw e;
      if (e.code === 'EEXIST') fail(409, '已有同名文件，未覆盖');
      if (e.code === 'ENOSPC') fail(507, '磁盘剩余空间不足');
      if (e.name === 'AbortError' || e.name === 'TimeoutError')
        fail(408, '下载取消或超时');
      fail(502, '下载未完成，请检查网络和音乐库目录后重试');
    } finally {
      await fs.unlink(temp).catch(() => {});
      busy.delete(token);
    }
  };
}
