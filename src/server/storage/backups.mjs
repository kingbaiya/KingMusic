import { referencedSongs } from '../../shared/library/collections.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

const sha = (b) => createHash('sha256').update(b).digest('hex');
const keyPattern = /^\d{13}-[a-f0-9]{64}$/;
const digestPattern = /^[a-f0-9]{64}$/;
const idPattern = /^[a-f0-9]{24}$/;
const suffixPattern =
  /^\.(?:(?:(?:zh|zh-CN|翻译)\.)?lrc|(?:KingMusic(?:\.\d+)?\.)?(?:lrc|jpe?g|png|webp))$/i;
const shared = /^(?:folder|cover)\.(?:jpg|png)$/i;
const fields = ['title', 'artist', 'album'];
const savedKeys = [
  'edits',
  'picked',
  'lyrics',
  'artInfo',
  'artData',
  'files:lyrics',
  'files:cover',
];
const stem = (f) => path.basename(f, path.extname(f));
function requireOk(ok, message = '备份已损坏或格式不受支持，请选择其他备份') {
  if (!ok) throw Object.assign(new Error(message), { status: 409 });
}
const stat = (f) =>
  fs.lstat(f).catch((e) => {
    if (e.code === 'ENOENT') return null;
    throw e;
  });
async function read(f, limit = 32 * 1024 * 1024) {
  const st = await stat(f);
  requireOk(st?.isFile() && st.size <= limit, '备份文件缺失、过大或类型异常');
  return fs.readFile(f);
}
async function checkedDir(dir, base) {
  const parent = await fs.realpath(base),
    real = await fs.realpath(dir);
  requireOk(
    real === parent || real.startsWith(parent + path.sep),
    '文件路径超出曲库范围',
  );
}
function localName(file, name) {
  if (shared.test(name)) return { shared: name };
  const base = stem(file),
    suffix = name.slice(base.length);
  if (
    name.slice(0, base.length).toLowerCase() === base.toLowerCase() &&
    suffixPattern.test(suffix)
  )
    return { suffix };
}
function targetOf(file, id, data, ref) {
  if (ref.cache === true) return path.join(data, id + '.cover');
  if (typeof ref.shared === 'string' && shared.test(ref.shared))
    return path.join(path.dirname(file), ref.shared);
  requireOk(typeof ref.suffix === 'string' && suffixPattern.test(ref.suffix));
  return path.join(path.dirname(file), stem(file) + ref.suffix);
}
function count(state) {
  return {
    lists: state.lists.length,
    likes: state.likes.length,
    history: state.history.length,
  };
}
export function createBackups({
  data,
  root,
  db,
  get,
  put,
  state,
  library,
  remember,
  audioTypes,
}) {
  const home = path.join(data, 'backups');
  const previews = new Map();
  async function init() {
    await fs.mkdir(home, { recursive: true });
    requireOk((await fs.lstat(home)).isDirectory(), '备份目录异常');
  }
  async function create(auto = false) {
    await init();
    const created = Date.now(),
      tmp = await fs.mkdtemp(path.join(home, '.pending-'));
    const rows = [],
      assets = new Set(),
      dirs = new Map(),
      refs = new Map();
    let bytes = 0,
      lyrics = 0,
      covers = 0;
    async function add(file, ref) {
      if (refs.has(file)) return { ...ref, hash: refs.get(file) };
      const buf = await read(file);
      const hash = sha(buf);
      if (!assets.has(hash)) {
        await fs.writeFile(path.join(tmp, hash), buf, { flag: 'wx' });
        requireOk(
          sha(await read(path.join(tmp, hash))) === hash,
          '备份写入校验失败',
        );
        bytes += buf.length;
        assets.add(hash);
      }
      refs.set(file, hash);
      if (/\.lrc$/i.test(file)) lyrics++;
      else covers++;
      return { ...ref, hash };
    }
    try {
      for (const { file, track, artwork } of library.values()) {
        if (track.demo != null) continue;
        const { id } = track,
          dir = path.dirname(file);
        requireOk(idPattern.test(id));
        if (!dirs.has(dir)) {
          const exists = await stat(dir);
          if (exists) await checkedDir(dir, root);
          dirs.set(dir, exists ? await fs.readdir(dir) : []);
        }
        const side = [];
        for (const name of dirs.get(dir)) {
          const ref = localName(file, name);
          if (ref) side.push(await add(path.join(dir, name), ref));
        }
        const cache = path.join(data, id + '.cover');
        if (await stat(cache)) side.push(await add(cache, { cache: true }));
        const records = Object.fromEntries(
          savedKeys.map((k) => [k, get(k + ':' + id)]),
        );
        rows.push({
          id,
          relative: path.relative(root, file),
          track,
          meta: get('track:' + id),
          tech: get('quality:' + id),
          records,
          side,
          artwork: artwork
            ? { name: path.basename(artwork.path), type: artwork.type }
            : null,
        });
      }
      const manifest = Buffer.from(JSON.stringify({ version: 1, state, rows }));
      requireOk(
        manifest.length <= 256 * 1024 * 1024,
        '备份索引超过 256 MB，请先检查曲库',
      );
      await fs.writeFile(path.join(tmp, 'library.json'), manifest, {
        flag: 'wx',
      });
      const digest = sha(manifest);
      requireOk(
        sha(await read(path.join(tmp, 'library.json'), 256 * 1024 * 1024)) ===
          digest,
        '曲库写入校验失败',
      );
      const info = {
        created,
        auto,
        version: 1,
        digest,
        bytes: bytes + manifest.length,
        tracks: rows.length,
        ...count(state),
        lyrics,
        covers,
      };
      const header = JSON.stringify(info),
        id = created + '-' + sha(header);
      await fs.writeFile(path.join(tmp, 'info.json'), header, { flag: 'wx' });
      await fs.rename(tmp, path.join(home, id));
      return { id, ...info };
    } catch (err) {
      if (
        path.dirname(tmp) === home &&
        path.basename(tmp).startsWith('.pending-')
      )
        await fs.rm(tmp, { recursive: true, force: true }).catch(() => {});
      throw err;
    }
  }
  async function header(id) {
    requireOk(typeof id === 'string' && keyPattern.test(id));
    const dir = path.join(home, id);
    requireOk((await stat(dir))?.isDirectory());
    const raw = await read(path.join(dir, 'info.json'), 16384);
    requireOk(id.endsWith('-' + sha(raw)));
    const info = JSON.parse(raw);
    requireOk(
      info.version === 1 &&
        digestPattern.test(info.digest) &&
        Number.isSafeInteger(info.created),
    );
    return { ...info, id };
  }
  async function list() {
    await init();
    const items = [];
    for (const name of (await fs.readdir(home)).sort().reverse()) {
      if (!keyPattern.test(name)) continue;
      try {
        items.push(await header(name));
      } catch {
        items.push({
          id: name,
          created: Number(name.slice(0, 13)),
          broken: true,
        });
      }
    }
    return { items, folder: home };
  }
  async function load(id) {
    const info = await header(id),
      dir = path.join(home, id);
    const raw = await read(path.join(dir, 'library.json'), 256 * 1024 * 1024);
    requireOk(sha(raw) === info.digest);
    const value = JSON.parse(raw);
    const { rows, state: s } = value;
    requireOk(
      value.version === 1 &&
        Array.isArray(rows) &&
        rows.length === info.tracks &&
        Array.isArray(s?.likes) &&
        Array.isArray(s.history) &&
        (s.savedOnline === undefined || Array.isArray(s.savedOnline)) &&
        Array.isArray(s.lists) &&
        s.lists.every(
          (x) => typeof x.name === 'string' && Array.isArray(x.ids),
        ) &&
        s.offsets &&
        typeof s.offsets === 'object',
    );
    const seen = new Set(),
      checked = new Set();
    for (const row of rows) {
      requireOk(
        idPattern.test(row.id) &&
          !seen.has(row.id) &&
          row.track.id === row.id &&
          row.track.demo == null &&
          fields.every((k) => typeof row.track[k] === 'string') &&
          row.records &&
          Array.isArray(row.side),
      );
      seen.add(row.id);
      requireOk(
        typeof row.relative === 'string' &&
          !path.isAbsolute(row.relative) &&
          !row.relative.includes(':') &&
          path.resolve(root, row.relative).startsWith(root + path.sep) &&
          Object.hasOwn(audioTypes, path.extname(row.relative).toLowerCase()),
      );
      for (const ref of row.side) {
        targetOf(row.relative, row.id, data, ref);
        requireOk(typeof ref.hash === 'string' && digestPattern.test(ref.hash));
        if (checked.has(ref.hash)) continue;
        requireOk(
          sha(await read(path.join(dir, ref.hash))) === ref.hash,
          '歌词或封面校验失败，已停止恢复',
        );
        checked.add(ref.hash);
      }
    }
    return { dir, info, rows, s };
  }
  async function prepare(id) {
    const saved = await load(id),
      entries = [],
      jobs = new Map(),
      mapped = new Map();
    const paths = new Map(
      Array.from(library.values(), (e) => [e.file.toLowerCase(), e]),
    );
    const counts = {
      missing: 0,
      changed: 0,
      missingFiles: 0,
      replacedFiles: 0,
      matched: 0,
      reindexed: 0,
    };
    const claimed = new Set();
    for (const row of saved.rows) {
      const original = path.resolve(root, row.relative);
      const current = library.get(row.id) || paths.get(original.toLowerCase());
      const file = current?.file || original,
        trackId = current?.track.id || row.id;
      const st = await stat(file);
      if (!st?.isFile()) {
        counts.missing++;
        continue;
      }
      await checkedDir(path.dirname(file), root);
      requireOk(!claimed.has(trackId), '歌曲映射有冲突，请手动刷新曲库后重试');
      claimed.add(trackId);
      mapped.set(row.id, trackId);
      if (!current) counts.reindexed++;
      if (current && fields.some((k) => current.track[k] !== row.track[k]))
        counts.changed++;
      counts.matched++;
      for (const ref of row.side) {
        const dst = targetOf(file, trackId, data, ref);
        const prior = jobs.get(dst.toLowerCase());
        if (prior) {
          requireOk(prior.hash === ref.hash, '备份中的同名资源存在冲突');
          continue;
        }
        const existing = await stat(dst),
          oldHash = existing ? sha(await read(dst)) : null;
        if (!oldHash) counts.missingFiles++;
        else if (oldHash !== ref.hash) {
          requireOk(
            current,
            '未入库歌曲旁已有不同内容的歌词或封面，请先手动刷新曲库',
          );
          counts.replacedFiles++;
        }
        jobs.set(dst.toLowerCase(), { dst, hash: ref.hash, oldHash });
      }
      entries.push({
        row,
        current,
        file,
        trackId,
        version: st.mtimeMs + '-' + st.size,
      });
    }
    const files = Array.from(jobs.values()).filter((x) => x.hash !== x.oldHash);
    const stamp = sha(
      JSON.stringify([
        id,
        state,
        counts,
        entries.map((x) => [x.file, x.version, x.current?.track.revision]),
        Array.from(jobs.values()),
      ]),
    );
    return { ...saved, files, entries, mapped, stamp, counts };
  }

  function commit(plan) {
    const { s, mapped, entries } = plan;
    const mapId = (id) => mapped.get(id) || id;
    // An old backup never enables network access on the user's behalf.
    const restored = {
      online: state.online,
      likes: s.likes.map(mapId),
      savedOnline: referencedSongs(s),
      history: s.history.map(mapId),
      lists: s.lists.map(({ id, name, ids }) => ({
        id,
        name,
        ids: ids.map(mapId),
      })),
      offsets: Object.fromEntries(
        Object.entries(s.offsets).map(([id, v]) => [mapId(id), v]),
      ),
    };
    const updates = [];
    db.exec('BEGIN IMMEDIATE');
    try {
      put('state', restored);
      for (const { row, current, file, trackId: id, version } of entries) {
        const base = current?.track || row.track,
          relative = path.relative(root, file);
        const remap = (name) => {
          if (!name) return;
          if (name === row.id + '.cover') return id + '.cover';
          const ref = localName(row.relative, name);
          return ref ? path.basename(targetOf(file, id, data, ref)) : undefined;
        };
        const pick = (t) => Object.fromEntries(fields.map((k) => [k, t[k]]));
        const values = pick(row.track),
          meta = get('track:' + id);
        const edits =
          row.records.edits ||
          (meta?.track && fields.some((k) => meta.track[k] !== values[k])
            ? {
                original: pick(meta.track),
                values,
                modified: false,
                written: pick(meta.track),
              }
            : null);
        put('edits:' + id, edits);
        for (const key of savedKeys) {
          if (key === 'edits') continue;
          let obj = row.records[key] ?? null;
          if (obj && key.startsWith('files:'))
            obj = obj
              .map((x) => ({ ...x, name: remap(x.name) }))
              .filter((x) => x.name);
          if (obj?.filename) obj = { ...obj, filename: remap(obj.filename) };
          if (key === 'artInfo' && obj) obj = { ...obj, version: randomUUID() };
          put(key + ':' + id, obj);
        }
        if (!current) {
          put('fileId:' + relative.toLowerCase(), id);
          put('moved:' + id, true);
          if (row.tech) put('quality:' + id, row.tech);
        }
        if (row.meta) {
          const source = current && meta ? meta : row.meta;
          put('track:' + id, {
            ...source,
            words: row.meta.words,
            track: { ...source.track, id },
          });
        }
        const name = remap(row.artwork?.name);
        const artwork = name
          ? {
              path: path.join(
                name === id + '.cover' ? data : path.dirname(file),
                name,
              ),
              type: row.artwork.type,
            }
          : null;
        const track = {
          ...base,
          ...values,
          id,
          revision: randomUUID(),
          relative,
          filename: path.basename(file),
          modified: !!row.track.modified,
          cover: artwork ? '/cover/' + id + '?v=' + randomUUID() : null,
        };
        const next = { file, track, artwork };
        remember(next);
        updates.push(next);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    Object.assign(state, restored);
    for (const entry of updates) library.set(entry.track.id, entry);
  }
  async function apply(plan) {
    const staged = [];
    let committed = false;
    try {
      for (const job of plan.files) {
        const { dst, hash, oldHash } = job;
        const dir = path.dirname(dst);
        if (dir !== data) await checkedDir(dir, root);
        const pending = path.join(dir, '.km-' + randomUUID() + '.part');
        const old = path.join(dir, '.km-' + randomUUID() + '.old');
        const bytes = await read(path.join(plan.dir, hash));
        requireOk(sha(bytes) === hash);
        await fs.writeFile(pending, bytes, { flag: 'wx' });
        const step = { ...job, pending, old };
        staged.push(step);
        requireOk(sha(await read(pending)) === hash, '临时文件校验失败');
        if (oldHash) {
          await fs.link(dst, old);
          step.linked = true;
          requireOk(
            sha(await read(old)) === oldHash,
            '文件已经变化，请重新预览',
          );
        }
      }
      for (const step of staged) {
        const { dst, oldHash, pending } = step;
        if (oldHash) {
          requireOk(
            sha(await read(dst)) === oldHash,
            '文件已经变化，请重新预览',
          );
          await fs.rename(pending, dst);
        } else await fs.link(pending, dst);
        step.done = true;
      }
      commit(plan);
      committed = true;
    } finally {
      let rollbackFailed = false;
      for (const step of staged.reverse()) {
        const { dst, old, pending, hash } = step;
        if (!committed && step.done) {
          try {
            requireOk(sha(await read(dst)) === hash);
            if (step.linked) await fs.rename(old, dst);
            else await fs.unlink(dst);
          } catch {
            rollbackFailed = true;
            continue;
          }
        }
        if (step.linked) await fs.unlink(old).catch(() => {});
        await fs.unlink(pending).catch(() => {});
      }
      requireOk(
        !rollbackFailed,
        '恢复中断，部分文件回滚失败，请检查恢复前自动备份',
      );
    }
  }
  async function command(body) {
    try {
      if (body.op === 'list') return await list();
      if (body.op === 'create')
        return { created: await create(), ...(await list()) };
      if (body.op === 'preview') {
        await init();
        const plan = await prepare(body.id),
          token = randomUUID();
        if (previews.size >= 8) previews.delete(previews.keys().next().value);
        previews.set(token, {
          id: body.id,
          stamp: plan.stamp,
          until: Date.now() + 300000,
        });
        return {
          token,
          info: plan.info,
          current: count(state),
          ...plan.counts,
        };
      }
      if (body.op === 'restore') {
        const ticket = previews.get(body.token);
        previews.delete(body.token);
        requireOk(
          ticket && ticket.until > Date.now(),
          '预览已过期，请重新预览',
        );
        await init();
        const plan = await prepare(ticket.id);
        requireOk(
          plan.stamp === ticket.stamp,
          '曲库或播放记录已变化，请重新预览',
        );
        const safety = await create(true);
        await apply(plan);
        previews.clear();
        return { safety, ...plan.counts };
      }
      requireOk(false, '不支持的备份操作');
    } catch (err) {
      if (err.status) throw err;
      requireOk(
        false,
        err.code === 'ENOSPC'
          ? '磁盘空间不足，请先释放空间'
          : '备份操作失败，请检查文件完整性、占用和目录权限',
      );
    }
  }
  return { command };
}
