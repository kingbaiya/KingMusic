import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';
import { decodeLrc, readableLyrics } from '../../shared/library/music-text.mjs';
import { alignTranslation } from '../../shared/lyrics/verses.mjs';
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');
const stem = (file) => file.slice(0, -path.extname(file).length);
const stat = (file) =>
  fs.lstat(file).catch((e) => {
    if (e.code !== 'ENOENT') throw e;
    return null;
  });
async function read(file, limit = 1048576) {
  const st = await stat(file);
  if (st?.isFile() && st.size <= limit) return fs.readFile(file);
}
export function sidecars({ root, get, put }) {
  const history = (id, kind) => get('files:' + kind + ':' + id) || [];
  async function managed(entry, kind, file, bytes) {
    const records = history(entry.track.id, kind).filter(
      (x) => x.name === path.basename(file),
    );
    if (!records.length) return false;
    const data = bytes || (await read(file, 4194304));
    return !!data && records.some((r) => r.hash === digest(data));
  }
  async function words(entry) {
    for (const suffix of ['.lrc', '.KingMusic.lrc']) {
      const file = stem(entry.file) + suffix;
      const data = await read(file);
      if (!data || (await managed(entry, 'lyrics', file, data))) continue;
      const text = readableLyrics(decodeLrc(data));
      if (text) return text;
    }
  }
  async function translate(entry, item) {
    if (!item.text || item.bilingual) return item;
    for (const suffix of ['.zh.lrc', '.zh-CN.lrc', '.翻译.lrc']) {
      const data = await read(stem(entry.file) + suffix);
      if (!data) continue;
      const text = alignTranslation(item.text, readableLyrics(decodeLrc(data)));
      if (text) return { ...item, text, bilingual: true };
    }
    return item;
  }
  async function adjacent(entry) {
    for (const ext of [
      '.jpg',
      '.jpeg',
      '.png',
      '.webp',
      '.KingMusic.jpg',
      '.KingMusic.png',
      '.KingMusic.webp',
    ]) {
      const file = stem(entry.file) + ext;
      const st = await stat(file);
      if (
        !st?.isFile() ||
        st.size > 12000000 ||
        (await managed(entry, 'cover', file))
      )
        continue;
      return {
        path: file,
        type:
          'image/' +
          (ext.endsWith('png')
            ? 'png'
            : ext.endsWith('webp')
              ? 'webp'
              : 'jpeg'),
      };
    }
  }
  async function write(entry, kind, item) {
    if (!item || (kind === 'lyrics' && !item.text)) return;
    const {
      file,
      track: { id },
    } = entry;
    const dir = path.dirname(file);
    const real = await fs.realpath(dir),
      base = await fs.realpath(root);
    if (
      (real !== base && !real.startsWith(base + path.sep)) ||
      !(await stat(file))?.isFile()
    )
      throw new Error('歌曲路径已失效');
    const bytes =
      kind === 'cover'
        ? Buffer.from(item.data, 'base64')
        : Buffer.from(item.text, 'utf8');
    const ext =
      kind === 'lyrics'
        ? '.lrc'
        : { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' }[
            item.type
          ];
    if (
      !ext ||
      !bytes.length ||
      bytes.length > (kind === 'lyrics' ? 1048576 : 4194304)
    )
      throw new Error('无法保存文件');
    const hash = digest(bytes);
    const old = history(id, kind).find((x) => x.hash === hash);
    if (old && old.name === path.basename(old.name)) {
      const buf = await read(path.join(dir, old.name), 4194304);
      if (buf && digest(buf) === hash) return old.name;
    }
    const temp = path.join(dir, '.km-' + randomUUID() + '.part');
    await fs.writeFile(temp, bytes, { flag: 'wx' });
    try {
      for (let n = 0; n < 100; n++) {
        const suffix = n === 0 ? '' : '.KingMusic' + (n === 1 ? '' : '.' + n);
        const target = stem(file) + suffix + ext;
        try {
          // A hard link publishes complete bytes and never replaces an existing file.
          await fs.link(temp, target);
        } catch (e) {
          if (e.code === 'EEXIST') {
            const b = await read(target, 4194304);
            if (b && digest(b) === hash) return path.basename(target);
            continue;
          }
          throw e;
        }
        const name = path.basename(target);
        put('files:' + kind + ':' + id, [...history(id, kind), { name, hash }]);
        return name;
      }
      throw new Error('同名文件过多');
    } finally {
      await fs.unlink(temp).catch(() => {});
    }
  }
  async function exists(entry, item, kind) {
    if (!item?.filename || path.basename(item.filename) !== item.filename)
      return false;
    const file = path.join(path.dirname(entry.file), item.filename);
    const bytes = await read(file, 4194304);
    if (!bytes) return false;
    return (
      digest(bytes) ===
      digest(
        kind === 'lyrics'
          ? Buffer.from(item.text)
          : Buffer.from(item.data, 'base64'),
      )
    );
  }
  return { words, write, exists, adjacent, translate };
}
