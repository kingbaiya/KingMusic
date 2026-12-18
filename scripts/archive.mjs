import { DatabaseSync, backup } from 'node:sqlite';
import fs from 'node:fs/promises';
import { createReadStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, resolve, sep, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
async function digest(file) {
  const h = createHash('sha256');
  for await (const part of createReadStream(file)) h.update(part);
  return h.digest('hex');
}
async function collect(folder, prefix, entries, includeAudio) {
  for (const f of await fs.readdir(folder, { withFileTypes: true })) {
    const key = prefix + '/' + f.name;
    if (f.isSymbolicLink()) throw Error('请先移除备份范围内的链接');
    if (f.isDirectory())
      await collect(join(folder, f.name), key, entries, includeAudio);
    else if (
      f.isFile() &&
      (includeAudio ||
        /\.(lrc|yrc|krc|qrc|ttml|srt|png|jpg|jpeg|webp|avif)$/i.test(f.name))
    )
      entries.push(key);
  }
}
async function copyFiles(from, to, keys, expected) {
  const hashes = {};
  for (const key of keys) {
    if (
      !/^(?:Music\/.+|Project\/data\/(?:kingmusic\.db|[0-9a-f]+\.cover))$/.test(
        key,
      ) ||
      key
        .split('/')
        .some((x) => !x || x === '.' || x === '..' || /[\\:]|[. ]$/.test(x))
    )
      throw Error('备份包含无效路径');
    const file = join(from, key),
      dest = join(to, key);
    if (
      !(await fs.lstat(file)).isFile() ||
      !(await fs.realpath(file)).startsWith(from + sep)
    )
      throw Error('文件路径异常');
    const hash = await digest(file);
    if (expected && hash !== expected[key]) throw Error('文件校验失败');
    await fs.mkdir(dirname(dest), { recursive: true });
    await fs.copyFile(file, dest, fs.constants.COPYFILE_EXCL);
    if ((await digest(dest)) !== hash) throw Error('副本校验失败');
    hashes[key] = hash;
  }
  return hashes;
}
export async function archive(mode, source, destination, includeAudio = false) {
  const from = await fs.realpath(source);
  const to = resolve(destination);
  const parent = await fs.realpath(dirname(to));
  if ((parent + sep).toLowerCase().startsWith((from + sep).toLowerCase()))
    throw Error('请指定源目录之外的目标');
  const key = 'Project/data/kingmusic.db';
  if (mode === 'save') {
    const data = join(from, 'Project/data');
    const files = (await fs.readdir(data))
      .filter((x) => /^[0-9a-f]+\.cover$/.test(x))
      .map((x) => 'Project/data/' + x);
    await collect(join(from, 'Music'), 'Music', files, includeAudio);
    await fs.mkdir(to);
    await fs.mkdir(join(to, 'Project/data'), { recursive: true });
    const db = new DatabaseSync(join(from, key), { readOnly: true });
    try {
      await backup(db, join(to, key));
    } finally {
      db.close();
    }
    const filesums = await copyFiles(from, to, files);
    filesums[key] = await digest(join(to, key));
    await fs.writeFile(
      join(to, 'manifest.json'),
      JSON.stringify({ version: 1, includeAudio, filesums }),
    );
    return files.length + 1;
  }
  if (mode !== 'restore') throw Error('仅支持 save 或 restore');
  const { version, filesums } = JSON.parse(
    await fs.readFile(join(from, 'manifest.json'), 'utf8'),
  );
  if (version !== 1 || !filesums?.[key]) throw Error('不支持的备份格式');
  await fs.mkdir(to);
  await fs.mkdir(join(to, 'Music'));
  await copyFiles(from, to, Object.keys(filesums), filesums);
  const db = new DatabaseSync(join(to, key), { readOnly: true });
  try {
    if (db.prepare('PRAGMA quick_check(1)').get().quick_check !== 'ok')
      throw Error('数据库损坏');
  } finally {
    db.close();
  }
  return Object.keys(filesums).length;
}
if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const [mode, source, target, arg] = process.argv.slice(2);
  console.log(
    '校验完成，文件数',
    await archive(mode, source, target, arg === '--audio'),
  );
}
