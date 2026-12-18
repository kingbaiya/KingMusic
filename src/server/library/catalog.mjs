import { suggestion } from '../../shared/library/cleanup.mjs';
import { standardName } from '../../shared/library/filename.mjs';
import { prepareTags } from './tags.mjs';
import path from 'node:path';
import { promises as fs, createReadStream } from 'node:fs';
import { createHash, randomUUID } from 'node:crypto';
import { parseFile, parseStream } from 'music-metadata';
import { identify, clean } from '../sources/providers.mjs';
const fields = ['title', 'artist', 'album'];
const pick = (track) => Object.fromEntries(fields.map((k) => [k, track[k]]));
const lower = (s) => s.normalize('NFKC').toLowerCase();
const canonical = (s) => lower(clean(s)).replace(/[\s\p{P}]/gu, '');
const invalid = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
export async function readMetadata(file, stat, skipCovers = false) {
  const handle = await fs.open(file, 'r'),
    header = Buffer.alloc(4);
  try {
    await handle.read(header, 0, 4, 0);
  } finally {
    await handle.close();
  }
  const options = { duration: true, skipCovers };
  if (header.toString('ascii') !== 'fLaC') return parseFile(file, options);
  const stream = createReadStream(file);
  try {
    return await parseStream(
      stream,
      { mimeType: 'audio/flac', size: stat.size },
      options,
    );
  } finally {
    stream.destroy();
  }
}
export function quality(format, size) {
  const bitrate = Math.round(
    (format.bitrate || (size * 8) / (format.duration || Infinity)) / 1000,
  );
  return {
    actual: format.codec === 'FLAC' ? 'FLAC' : undefined,
    duration: Math.round(format.duration || 0),
    bytes: size,
    bitrate,
    sampleRate: format.sampleRate || 0,
    bits: format.bitsPerSample || 0,
    codec: format.codec || '',
    channels: format.numberOfChannels || 0,
    lossless: format.lossless ?? null,
  };
}
function guess(track) {
  let title = clean(track.title),
    artist = clean(track.artist);
  if (artist === '未知歌手') {
    const suffix = title.match(/^(.+?)\s*[-–—]\s*([^-–—()（）]+)$/);
    if (suffix && /[\p{L}]/u.test(suffix[2]) && !/^\d+$/.test(suffix[1])) {
      title = suffix[1].trim();
      artist = suffix[2].trim();
    }
  }
  title = title
    .replace(/[(（](?:动漫|动画|电影|电视剧|游戏)《[^》]+》[^)）]*[)）]/g, '')
    .trim();
  return { title, artist: artist === '未知歌手' ? '' : artist };
}
const stem = (name) => path.basename(name, path.extname(name));
const exists = async (file) =>
  fs.lstat(file).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
    return null;
  });
const signature = (st) => st.mtimeMs + '-' + st.size;
export async function fingerprint(file) {
  const h = createHash('sha256');
  for await (const block of createReadStream(file)) h.update(block);
  return h.digest('hex');
}
export function createCatalog({
  root,
  library,
  db,
  get,
  put,
  remember,
  media,
  hash,
  audioTypes,
  data,
}) {
  const previews = new Map();
  const pathKey = (p) => 'fileId:' + p.toLowerCase();
  function idFor(relative) {
    const assigned = get(pathKey(relative));
    if (assigned) return assigned;
    const standard = hash(relative);
    if (!get('moved:' + standard)) return standard;
    const fresh = hash(randomUUID());
    put(pathKey(relative), fresh);
    return fresh;
  }
  function decorate(track, file) {
    if (track.demo != null) return track;
    const edited = get('edits:' + track.id),
      tech = get('quality:' + track.id);
    const info = tech?.value || track.quality;
    return {
      ...track,
      ...edited?.values,
      modified: edited?.modified ?? !!edited,
      quality: info,
      format: info?.actual || track.format,
      duration: info?.duration || track.duration,
      filename: path.basename(file),
      relative: path.relative(root, file),
    };
  }
  function row(entry) {
    const t = media.view(entry);
    return { ...t, suggestion: guess(t) };
  }
  function lookup(id) {
    const entry = library.get(id);
    if (!entry || entry.track.demo != null)
      invalid('歌曲已移走，请刷新曲库', 404);
    return entry;
  }
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      fn();
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  async function edit(changes, syncFiles, cleanup = false) {
    if (!Array.isArray(changes) || !changes.length || changes.length > 2000)
      invalid('请选择要修改的歌曲');
    const seen = new Set();
    const updates = changes.map(({ id, revision, values, reset, before }) => {
      const e = lookup(id),
        prev = get('edits:' + id);
      if (seen.has(id)) invalid('不能重复修改同一首歌');
      seen.add(id);
      if (revision !== e.track.revision)
        invalid('歌曲信息已更新，请重新打开后核对', 409);
      if (cleanup) {
        const keys = Object.keys(values || {});
        if (
          reset ||
          !keys.length ||
          keys.some(
            (k) =>
              !fields.includes(k) ||
              before?.[k] !== e.track[k] ||
              suggestion(e.track[k], k)?.after !== values[k],
          )
        )
          invalid('清洗建议已变化，请重新检查', 409);
      }
      const original = prev?.original || pick(e.track);
      const next = reset ? { ...original } : pick(e.track);
      if (!reset) {
        for (const k of fields) {
          if (!Object.hasOwn(values || {}, k)) continue;
          if (
            typeof values[k] !== 'string' ||
            values[k].length > 240 ||
            /[\u0000-\u001f]/.test(values[k])
          )
            invalid('信息格式无效');
          next[k] =
            values[k].trim() ||
            (k === 'artist' ? '未知歌手' : k === 'album' ? '未知专辑' : '');
        }
      }
      if (!next.title) invalid('歌名不能为空');
      const modified = fields.some((k) => next[k] !== original[k]);
      const overlay =
        modified ||
        (prev?.written && fields.some((k) => prev.written[k] !== next[k]));
      return {
        e,
        patch: cleanup ? values : null,
        track: { ...e.track, ...next, revision: randomUUID(), modified },
        record: overlay
          ? { original, values: next, written: prev?.written, modified }
          : null,
      };
    });
    if (syncFiles) {
      const tracks = [],
        issues = [];
      for (const u of updates) {
        const id = u.track.id;
        try {
          const proposed = { ...u.e, track: u.track };
          const item = await plan(proposed, true, undefined, !!u.patch);
          const { track, kept, warning } = await applyOne(item, u);
          tracks.push(track);
          const error = [
            warning,
            kept.length ? '旧文件仍保留 ' + kept.join('、') : '',
          ]
            .filter(Boolean)
            .join(' · ');
          if (error)
            issues.push({ id, filename: track.filename, error, saved: true });
        } catch (err) {
          issues.push({
            id,
            filename: path.basename(u.e.file),
            error: err.status
              ? err.message
              : '保存失败，请检查文件占用、权限和剩余空间',
            saved: false,
          });
        }
      }
      if (!tracks.length)
        invalid(
          issues[0].filename +
            ' · ' +
            issues[0].error +
            '。未保存。可取消文件同步，仅更新曲库。',
          409,
        );
      return { tracks, issues };
    }
    transaction(() => {
      for (const u of updates) {
        put('edits:' + u.track.id, u.record);
        remember({ ...u.e, track: u.track });
      }
    });
    for (const u of updates) u.e.track = u.track;
    return { tracks: updates.map((u) => row(u.e)) };
  }
  async function inspect(entries) {
    const errors = [];
    for (const e of entries) {
      try {
        const stat = await fs.lstat(e.file);
        if (!stat.isFile()) throw new Error();
        const k = 'quality:' + e.track.id;
        let rec = get(k);
        if (rec?.version !== signature(stat)) {
          const { format } = await readMetadata(e.file, stat, true);
          rec = { version: signature(stat), value: quality(format, stat.size) };
          put(k, rec);
        }
        e.track = decorate(e.track, e.file);
      } catch {
        errors.push(e.track.id);
      }
    }
    return { tracks: entries.map(row), errors };
  }
  async function duplicates(entries) {
    const bins = new Map(),
      names = new Map(),
      groups = [],
      errors = [];
    function add(map, key, value) {
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(value);
    }
    for (const e of entries) {
      try {
        const st = await fs.lstat(e.file);
        if (!st.isFile()) throw new Error();
        add(bins, st.size, e);
        const { title, artist } = e.track;
        if (artist !== '未知歌手' && canonical(title) && canonical(artist))
          add(names, canonical(title) + '/' + canonical(artist), e);
      } catch {
        errors.push(e.track.id);
      }
    }
    const identical = new Map();
    for (const bin of bins.values()) {
      if (bin.length < 2) continue;
      const contents = new Map();
      for (const e of bin) {
        try {
          add(contents, await fingerprint(e.file), e.track.id);
        } catch {
          errors.push(e.track.id);
        }
      }
      for (const [sum, ids] of contents)
        if (ids.length > 1) {
          groups.push({ type: 'exact', ids });
          ids.forEach((id) => identical.set(id, sum));
        }
    }
    for (const bin of names.values()) {
      const sorted = bin
        .map((e) => e.track)
        .filter((t) => t.duration)
        .sort((a, b) => a.duration - b.duration);
      for (let i = 0; i < sorted.length; ) {
        const first = sorted[i],
          ids = [];
        while (i < sorted.length && sorted[i].duration - first.duration <= 3)
          ids.push(sorted[i++].id);
        if (
          ids.length > 1 &&
          new Set(ids.map((id) => identical.get(id) || id)).size > 1
        )
          groups.push({ type: 'similar', ids });
      }
    }
    return { groups, errors };
  }

  // Share directory reads only within a single read-only pass. Execution always
  // reopens the directory and checks the original file identities again.
  async function directory(dir, cache) {
    if (cache?.has(dir)) return cache.get(dir);
    const base = await fs.realpath(root),
      real = await fs.realpath(dir);
    if (real !== base && !real.startsWith(base + path.sep))
      invalid('不在曲库内');
    const names = await fs.readdir(dir);
    const audio = names.filter((n) =>
      Object.hasOwn(audioTypes, path.extname(n).toLowerCase()),
    );
    const snapshot = { names, audio };
    cache?.set(dir, snapshot);
    return snapshot;
  }
  async function plan(e, allowSame = false, cache, keepName = false) {
    const { file, track } = e,
      dir = path.dirname(file);
    const { names, audio } = await directory(dir, cache);
    const old = stem(file),
      next = keepName ? old : standardName(track, invalid);
    if (old === next) {
      if (!allowSame) invalid('名称已规范');
      const st = await fs.lstat(file);
      if (!st.isFile() || get('track:' + track.id)?.version !== signature(st))
        invalid('音频已变化，请先手动刷新');
      const from = path.basename(file);
      return {
        id: track.id,
        dir,
        pairs: [{ from, to: from, stamp: signature(st), ino: st.ino }],
        revision: track.revision,
      };
    }
    if (lower(old) === lower(next)) invalid('只差字母大小写，已跳过');
    if (audio.some((n) => lower(stem(n)) === lower(next)))
      invalid('已有同名歌曲');
    if (audio.filter((n) => lower(stem(n)) === lower(old)).length !== 1)
      invalid('同名音频共用资源，请先检查');
    const matches = (name, prefix) =>
      name.slice(0, prefix.length).toLowerCase() === prefix.toLowerCase() &&
      /^(?:\.(?:zh|zh-CN|翻译))?\.lrc$|^\.(?:jpe?g|png|webp)$|^\.KingMusic(?:\.\d+)?\.(?:lrc|jpe?g|png|webp)$/i.test(
        name.slice(prefix.length),
      );
    if (names.some((n) => matches(n, next))) invalid('目标名称已有歌词或封面');
    const related = names.filter(
      (n) => matches(n, old) && !/^(?:cover|folder)\.(?:jpg|png)$/i.test(n),
    );
    for (const other of audio) {
      const prefix = stem(other);
      if (
        lower(prefix) !== lower(old) &&
        related.some((n) => matches(n, prefix))
      )
        invalid('与其他歌曲共用资源');
    }
    const pairs = [];
    for (const from of [path.basename(file), ...related]) {
      const to = next + from.slice(old.length);
      const src = path.join(dir, from),
        dst = path.join(dir, to);
      if (path.dirname(dst) !== dir || dst.length > 250 || (await exists(dst)))
        invalid('目标已存在或路径过长');
      const st = await fs.lstat(src);
      if (!st.isFile()) invalid('原文件类型异常');
      if (src === file && get('track:' + track.id)?.version !== signature(st))
        invalid('音频已变化，请先手动刷新');
      pairs.push({ from, to, stamp: signature(st), ino: st.ino });
    }
    return { id: track.id, dir, pairs, revision: track.revision };
  }
  function reviewReason(file, track) {
    const site =
      /(?:https?:\/\/|www\.|[\[【(（][\w.-]+\.[a-z]{2,}(?:[/?\]】)）]|$))/i;
    if (site.test(track.title) || site.test(track.artist))
      return '曲库信息含网址，请先编辑歌名或歌手';
    const parts = stem(file).match(/^(.+?)\s+[-–—]\s+(.+)$/);
    if (!parts) return;
    // Ignore case, punctuation and spacing. A conflicting credit or version
    // deserves review even when the destination is available on disk.
    const comparable = (value) => lower(value).replace(/[\s\p{P}]/gu, '');
    const [, artist, title] = parts;
    if (
      !/^(?:未知歌手|unknown(?: artist)?)$/i.test(artist.trim()) &&
      comparable(artist) !== comparable(track.artist)
    )
      return '文件中的歌手与曲库不同，请核对合唱或署名';
    if (
      !/^\d{5,}$/.test(title) &&
      comparable(title) !== comparable(track.title)
    )
      return '歌名或版本有差异，请核对现场版、伴奏等信息';
  }
  async function auditNames() {
    const cache = new Map(),
      targets = new Map(),
      items = [];
    let total = 0,
      matched = 0;
    for (const entry of library.values()) {
      const { track, file } = entry;
      if (track.demo != null) continue;
      total++;
      const item = {
        id: track.id,
        from: path.relative(root, file),
        title: track.title,
        artist: track.artist,
      };
      try {
        const expected = standardName(track, invalid);
        item.to = expected + path.extname(file);
        const planned = await plan(entry, true, cache);
        if (planned.pairs[0].from === planned.pairs[0].to) {
          matched++;
          continue;
        }
        item.associated = planned.pairs.length - 1;
        item.error = reviewReason(file, track);
        // A pair of different formats can also share the same future LRC.
        const key = lower(path.join(planned.dir, expected));
        const prior = targets.get(key);
        if (prior)
          prior.error = item.error = '多首歌曲将使用同一文件名，请先核对版本';
        else targets.set(key, item);
      } catch (err) {
        item.error = err.status
          ? err.message
          : err.code === 'ENOENT'
            ? '原文件已移走，请手动刷新曲库'
            : '无法读取文件，请检查权限';
      }
      items.push(item);
    }
    items.sort((a, b) => Number(!!a.error) - Number(!!b.error));
    return { total, matched, items };
  }
  async function preview(entries, fromAudit) {
    const cache = new Map();
    const items = [],
      reserved = new Set();
    for (const entry of entries) {
      try {
        if (fromAudit) {
          const reason = reviewReason(entry.file, entry.track);
          if (reason) invalid(reason);
        }
        const item = await plan(entry, false, cache);
        const key = lower(path.join(item.dir, item.pairs[0].to));
        if (reserved.has(key)) invalid('与本批其他目标重名');
        reserved.add(key);
        items.push(item);
      } catch (err) {
        items.push({
          id: entry.track.id,
          error: err.status ? err.message : '原文件不可用',
        });
      }
    }
    const token = randomUUID();
    if (previews.size >= 10) previews.delete(previews.keys().next().value);
    previews.set(token, { items, until: Date.now() + 300000 });
    return {
      token,
      items: items.map(({ id, error, pairs }) => ({
        id,
        error,
        pairs: pairs?.map(({ from, to }) => ({ from, to })),
      })),
    };
  }
  async function applyOne(item, update) {
    const { id, dir, pairs } = item,
      e = lookup(id);
    const source = update ? { ...e, track: update.track } : e;
    if (
      JSON.stringify(
        await plan(source, !!update, undefined, !!update?.patch),
      ) !== JSON.stringify(item)
    )
      invalid('文件已变化，请重新预览');
    const file = path.join(dir, pairs[0].to),
      old = path.relative(root, e.file),
      target = path.relative(root, file);
    const renamed = (n) => pairs.find((p) => p.from === n)?.to || n;
    let artwork = e.artwork;
    if (artwork && path.dirname(artwork.path) === dir)
      artwork = {
        ...artwork,
        path: path.join(dir, renamed(path.basename(artwork.path))),
      };
    const next = {
      file,
      artwork,
      track: {
        ...source.track,
        relative: target,
        filename: path.basename(file),
        revision: randomUUID(),
      },
    };
    const moving = e.file !== file;
    const linked = [];
    const staged = update
      ? await prepareTags(
          source,
          await fs.lstat(e.file),
          path.join(data, 'tag-backups'),
          update.patch,
        )
      : {};
    let replaced = false;
    try {
      if (
        update &&
        JSON.stringify(await plan(source, true, undefined, !!update.patch)) !==
          JSON.stringify(item)
      )
        invalid('文件已变化，请重新检查');
      // Reserve each new name exclusively. Keep originals until the database commits.
      if (moving)
        for (const p of pairs) {
          const tagged = p === pairs[0] && staged.temp;
          const from = tagged || path.join(dir, p.from),
            to = path.join(dir, p.to);
          await fs.link(from, to);
          linked.push({ to, ino: tagged ? staged.staged.ino : p.ino });
        }
      if (!moving && staged.temp) {
        await fs.rename(staged.temp, file);
        replaced = true;
      }
      const stat = await fs.lstat(file);
      if (
        stat.ino !== (staged.staged?.ino ?? pairs[0].ino) ||
        signature(stat) !==
          (staged.staged ? signature(staged.staged) : pairs[0].stamp)
      )
        invalid('文件已变化，请重新检查');
      transaction(() => {
        if (update) {
          const key = 'track:' + id,
            meta = get(key);
          if (staged.temp) {
            const version = signature(stat);
            put(key, {
              ...meta,
              version,
              track: { ...meta.track, ...(update.patch || pick(next.track)) },
            });
            const tech = get('quality:' + id);
            if (tech?.value) {
              next.track.quality = { ...tech.value, bytes: stat.size };
              put('quality:' + id, { version, value: next.track.quality });
            }
          }
          if (update.record && !staged.warning)
            update.record.written = update.patch
              ? {
                  ...(update.record.written || pick(meta.track || e.track)),
                  ...update.patch,
                }
              : pick(next.track);
          put('edits:' + id, update.record);
        }
        if (moving) {
          put(pathKey(old), null);
          put('moved:' + id, true);
          put(pathKey(target), id);
          for (const key of ['artInfo:', 'lyrics:', 'picked:']) {
            const info = get(key + id);
            if (info?.filename)
              put(key + id, { ...info, filename: renamed(info.filename) });
          }
          for (const kind of ['cover', 'lyrics']) {
            const key = 'files:' + kind + ':' + id,
              values = get(key);
            if (values)
              put(
                key,
                values.map((x) => ({ ...x, name: renamed(x.name) })),
              );
          }
        }
        remember(next);
      });
    } catch (err) {
      if (replaced && (await exists(file))?.ino === staged.staged.ino)
        await fs.rename(staged.backup, file);
      for (const { to, ino } of linked) {
        if ((await exists(to))?.ino === ino)
          await fs.unlink(to).catch(() => {});
      }
      throw err;
    } finally {
      if (staged.temp && !replaced)
        await fs.unlink(staged.temp).catch(() => {});
    }
    library.set(id, next);
    const kept = [];
    if (moving)
      for (const p of pairs) {
        try {
          const src = path.join(dir, p.from),
            st = await fs.lstat(src),
            made = await fs.lstat(path.join(dir, p.to));
          if (
            made.ino !==
              (p === pairs[0] && staged.staged ? staged.staged.ino : p.ino) ||
            st.ino !== p.ino ||
            signature(st) !== p.stamp
          )
            throw new Error();
          await fs.unlink(src);
        } catch {
          kept.push(p.from);
        }
      }
    return { track: row(next), kept, warning: staged.warning };
  }
  async function apply(token) {
    const preview = previews.get(token);
    if (!preview || preview.until < Date.now())
      invalid('预览已失效，请重新生成');
    previews.delete(token);
    const tracks = [],
      issues = [];
    for (const item of preview.items) {
      if (item.error) {
        issues.push(item);
        continue;
      }
      try {
        const { track, kept } = await applyOne(item);
        tracks.push(track);
        if (kept.length)
          issues.push({
            id: item.id,
            error: '新文件已就绪，部分旧名称仍保留：' + kept.join('、'),
          });
      } catch (err) {
        issues.push({
          id: item.id,
          error: err.status ? err.message : '未改名，请检查占用和目录权限',
        });
      }
    }
    return { tracks, issues };
  }
  async function command(body) {
    if (body.op === 'identify') {
      const { track } = lookup(body.id);
      return identify(body.title, body.artist, track.duration, track.album);
    }
    if (body.op === 'cleanup')
      return edit(body.changes, body.syncTags === true, true);
    if (body.op === 'edit')
      return edit(
        body.changes,
        body.syncFiles === true && !body.changes?.some?.((x) => x.reset),
      );
    if (body.op === 'auditNames') return auditNames();
    if (body.op === 'apply') return apply(body.token);
    if (!Array.isArray(body.ids) || !body.ids.length) invalid('请选择歌曲');
    const entries = Array.from(new Set(body.ids), lookup);
    if (body.op === 'inspect') return inspect(entries);
    if (body.op === 'duplicates') return duplicates(entries);
    if (body.op === 'preview') return preview(entries, body.fromAudit === true);
    invalid('不支持的操作');
  }
  return { idFor, decorate, command };
}
