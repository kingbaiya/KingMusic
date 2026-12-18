import { DatabaseSync, backup } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';

export const schemaVersion = 2;
export function migrate(db) {
  const current = db.prepare('PRAGMA user_version').get().user_version;
  if (current > schemaVersion)
    throw Error('KingMusic 数据库由更新版本创建，请使用相应版本');
  if (current === schemaVersion) return current;
  db.exec('BEGIN IMMEDIATE');
  try {
    db.exec(
      'CREATE TABLE IF NOT EXISTS storage(k TEXT PRIMARY KEY,v TEXT); CREATE TABLE IF NOT EXISTS transfer_state(id INTEGER PRIMARY KEY, body TEXT NOT NULL);CREATE TABLE IF NOT EXISTS personal(k TEXT PRIMARY KEY,rev INTEGER NOT NULL,body TEXT,updated INTEGER NOT NULL);PRAGMA user_version=2;COMMIT',
    );
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  }
  return schemaVersion;
}
const corrupt = () =>
  Object.assign(Error('数据库完整性检查失败'), { damaged: true });
function validate(db, required) {
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version > schemaVersion) throw Error('数据库版本较新，请升级 KingMusic');
  if (db.prepare('PRAGMA quick_check(1)').get().quick_check !== 'ok')
    throw corrupt();
  const tables = db
    .prepare("select name from sqlite_master where type='table'")
    .all()
    .map((x) => x.name);
  if (!tables.includes('storage')) {
    if (required || tables.length || version)
      throw Error('未识别的数据库结构，已停止写入');
    return;
  }
  if (
    version === 2 &&
    (!tables.includes('personal') || !tables.includes('transfer_state'))
  )
    throw corrupt();
  if (
    db
      .prepare(
        "SELECT 1 FROM storage WHERE k='state' AND (v IS NULL OR NOT json_valid(v))",
      )
      .get()
  )
    throw corrupt();
  if (
    db
      .prepare(
        "SELECT 1 FROM storage WHERE k GLOB 'library:*' AND (v IS NULL OR NOT json_valid(v)) LIMIT 1",
      )
      .get()
  )
    throw corrupt();
  if (
    db
      .prepare(
        "SELECT 1 FROM storage WHERE k GLOB 'library:*' AND (json_type(v,'$.path') IS NOT 'text' OR json_type(v,'$.track.id') IS NOT 'text') LIMIT 1",
      )
      .get()
  )
    throw corrupt();
  if (
    tables.includes('transfer_state') &&
    db
      .prepare(
        'SELECT 1 FROM transfer_state WHERE NOT json_valid(body) LIMIT 1',
      )
      .get()
  )
    throw corrupt();
  if (
    version === 2 &&
    db
      .prepare(
        'SELECT 1 FROM personal WHERE body IS NOT NULL AND NOT json_valid(body) LIMIT 1',
      )
      .get()
  )
    throw corrupt();
}
// Save a fresh pre-upgrade copy even if today's rotating snapshot already exists.
export async function beforeUpgrade(db, data) {
  const v = db.prepare('PRAGMA user_version').get().user_version;
  if (v >= schemaVersion || !db.prepare('SELECT 1 FROM storage LIMIT 1').get())
    return;
  const folder = await fs.mkdtemp(
    path.join(data, 'before-schema-' + schemaVersion + '-'),
  );
  const dest = path.join(folder, 'kingmusic.db');
  await backup(db, dest);
  check(dest);
  return path.basename(folder);
}
function check(file) {
  const copy = new DatabaseSync(file, { readOnly: true });
  try {
    validate(copy, true);
    return true;
  } finally {
    copy.close();
  }
}
const snapshots = /^kingmusic-\d{4}-\d\d-\d\d\.sqlite$/;
async function stat(file) {
  try {
    return await fs.lstat(file);
  } catch (e) {
    if (e.code !== 'ENOENT') throw e;
  }
}
async function newest(data) {
  const folder = path.join(data, 'automatic-db');
  if (!(await stat(folder))?.isDirectory()) return;
  const files = (await fs.readdir(folder, { withFileTypes: true }))
    .filter((e) => e.isFile() && snapshots.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();
  for (const file of files) {
    const src = path.join(folder, file);
    try {
      if (check(src)) return src;
    } catch (e) {
      if (!isDamage(e)) throw e;
    }
  }
  if (files.length)
    throw Error('数据库快照均未通过校验，已保留原文件，请手动恢复');
}
function isDamage(e) {
  return e.damaged || [11, 26].includes(e.errcode & 255);
}
// Never replace an unknown, newer, locked or inaccessible database.
export async function openDatabase(data) {
  const file = path.join(data, 'kingmusic.db');
  const info = await stat(file);
  if (info && !info.isFile()) throw Error('数据库路径异常');
  let db;
  if (info?.size) {
    try {
      db = new DatabaseSync(file);
      validate(db, true);
      return { db };
    } catch (e) {
      db?.close();
      if (!isDamage(e)) throw e;
    }
  }
  const source = await newest(data);
  const sidecars = ['-wal', '-shm', '-journal'];
  if (!source) {
    if (
      info ||
      (await Promise.all(sidecars.map((s) => stat(file + s)))).some(Boolean)
    )
      throw Error('数据库损坏且没有可用快照，已保留原文件，停止启动');
    return { db: new DatabaseSync(file) };
  }
  const dir = await fs.mkdtemp(path.join(data, 'recovery-'));
  const staged = path.join(dir, 'verified.sqlite');
  await fs.copyFile(source, staged);
  check(staged);
  const moved = [];
  let installed = false;
  try {
    for (const suffix of [...sidecars, '']) {
      const original = file + suffix,
        backup = path.join(dir, path.basename(original));
      const item = await stat(original);
      if (!item) continue;
      if (!item.isFile()) throw Error('数据库附属文件异常');
      await fs.rename(original, backup);
      moved.push([backup, original]);
    }
    await fs.link(staged, file);
    installed = true;
    await fs.unlink(staged);
    db = new DatabaseSync(file);
    validate(db, true);
    const recovered = {
      from: path.basename(source),
      original: path.basename(dir),
      at: Date.now(),
    };
    await fs.writeFile(
      path.join(dir, 'recovery.json'),
      JSON.stringify(recovered),
    );
    return { db, recovered };
  } catch (e) {
    db?.close();
    if (installed) await fs.rename(file, path.join(dir, 'failed.sqlite'));
    for (const [backup, original] of moved.reverse())
      await fs.rename(backup, original);
    throw e;
  }
}
export async function snapshot(db, data, now = new Date()) {
  const folder = path.join(data, 'automatic-db');
  await fs.mkdir(folder, { recursive: true });
  if (!(await fs.lstat(folder)).isDirectory())
    throw Error('Invalid snapshot directory');
  const name = 'kingmusic-' + now.toISOString().slice(0, 10) + '.sqlite';
  const dest = path.join(folder, name);
  const prior = await fs.lstat(dest).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (prior) {
    if (!prior.isFile() || !check(dest))
      throw Error('Snapshot failed validation');
    return name;
  }
  const temp = path.join(folder, randomUUID() + '.tmp');
  try {
    await backup(db, temp);
    if (!check(temp)) throw Error('Snapshot failed validation');
    await fs.link(temp, dest);
  } finally {
    await fs.unlink(temp).catch(() => {});
    for (const ext of ['-wal', '-shm'])
      await fs.unlink(temp + ext).catch(() => {});
  }
  const files = (await fs.readdir(folder, { withFileTypes: true }))
    .filter((e) => e.isFile() && snapshots.test(e.name))
    .map((e) => e.name)
    .sort()
    .reverse();
  for (const file of files.slice(5))
    if (file < name) await fs.unlink(path.join(folder, file));
  return name;
}
export function startGuard(db, data) {
  const state = { name: null, issue: false, schema: 0 };
  let pending;
  const run = () =>
    (pending ??= snapshot(db, data)
      .then((name) => {
        state.name = name;
        state.issue = false;
      })
      .catch(() => {
        state.issue = true;
      })
      .finally(() => {
        pending = null;
      }));
  const interval = setInterval(run, 86400000);
  interval.unref();
  return {
    state,
    run,
    close() {
      clearInterval(interval);
    },
  };
}
