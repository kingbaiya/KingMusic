import path from 'node:path';
import fs from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { parseFile } from 'music-metadata';
import { id3 } from './tags.mjs';
import { fingerprint } from './catalog.mjs';
import { customName, standardName } from '../../shared/library/filename.mjs';
const exe = fileURLToPath(
  new URL(
    '../../../node_modules/@seydx/node-av-ffmpeg-win32-x64/ffmpeg.exe',
    import.meta.url,
  ),
);
const run = promisify(execFile);
const fail = (message) => {
  throw Object.assign(Error(message), { status: 400 });
};
const codecs = {
  mp3: ['libmp3lame', '-b:a', '320k'],
  wav: ['pcm_s24le'],
  flac: ['flac'],
};
const input = (file) => [
  '-protocol_whitelist',
  'file',
  '-format_whitelist',
  'mp3,wav,flac,mov,mp4,m4a,3gp,3g2,mj2,ogg,aac,matroska,webm,image2,jpeg_pipe,png_pipe,webp_pipe',
  '-i',
  file,
];
async function ff(args, log = 'error') {
  return run(
    exe,
    ['-nostdin', '-hide_banner', '-v', log, '-xerror', '-n', ...args],
    {
      encoding: 'buffer',
      windowsHide: true,
      timeout: 180000,
      maxBuffer: 5000000,
    },
  );
}
export async function safeFolder(root, parts) {
  let dir = root;
  for (const p of parts) {
    if (
      !p ||
      /[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(p) ||
      /^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(p)
    )
      fail('文件夹名称不可用');
    dir = path.join(dir, p);
    await fs.mkdir(dir).catch((e) => {
      if (e.code !== 'EEXIST') throw e;
    });
    if (!(await fs.lstat(dir)).isDirectory()) fail('目录异常或存在链接');
  }
  return dir;
}
async function verify(root, file) {
  const rel = path.relative(root, file);
  if (
    !rel ||
    rel.startsWith('..') ||
    path.isAbsolute(rel) ||
    !(await fs.lstat(file)).isFile() ||
    path.relative(await fs.realpath(root), await fs.realpath(file)) !== rel
  )
    fail('文件路径异常');
}
export async function audioPrint(file) {
  const { fingerprintFromSamples } = await import('rusty-chromaprint-wasm');
  const { stdout } = await ff([
    ...input(file),
    '-map',
    '0:a:0',
    '-t',
    '90',
    '-ar',
    '11025',
    '-ac',
    '1',
    '-f',
    's16le',
    'pipe:1',
  ]);
  const result = fingerprintFromSamples(
    11025,
    1,
    new Int16Array(
      stdout.buffer.slice(stdout.byteOffset, stdout.byteOffset + stdout.length),
    ),
  );
  try {
    return result.raw;
  } finally {
    result.free();
  }
}
export async function similarPrints(left, right) {
  if (Math.min(left.length, right.length) < 65) return 0;
  const { matchFingerprints } = await import('rusty-chromaprint-wasm');
  const match = matchFingerprints(left, right);
  try {
    let span = 0;
    for (const segment of match.segments) {
      span = Math.max(span, segment.duration);
      segment.free();
    }
    return Math.floor(span);
  } finally {
    match.free();
  }
}
export function exportName(t, options) {
  if (!Object.hasOwn(codecs, options.format)) fail('不支持的格式');
  const swap = options.order === 'title';
  const label = options.template
    ? customName(t, options.template)
    : standardName(swap ? { title: t.artist, artist: t.title } : t, fail);
  const parts = ['整理副本'];
  if (options.group === 'artist' || options.group === 'album')
    parts.push(t.artist.slice(0, 68));
  if (options.group === 'album')
    parts.push((t.album || '未知专辑').slice(0, 68));
  if (options.group === 'year') parts.push(String(t.year || '未知年份'));
  if (options.group === 'genre')
    parts.push(String(t.genre || '未知流派').slice(0, 68));
  return { parts, name: label + '.' + options.format };
}
export async function convert(root, data, entry, options) {
  const { file, artwork, track: t } = entry;
  await verify(root, file);
  const { parts, name } = exportName(t, options);
  const dir = await safeFolder(root, parts);
  const target = path.join(dir, name),
    temp = path.join(dir, '.' + randomUUID() + '.' + options.format);
  const art = options.embed && options.format !== 'wav' && artwork?.path;
  const args = input(file);
  if (art) {
    await verify(art.startsWith(data + path.sep) ? data : root, art);
    args.push(...input(art));
  }
  args.push(
    '-map',
    '0:a:0',
    '-c:a',
    ...codecs[options.format],
    '-map_metadata',
    '-1',
  );
  for (const k of ['title', 'artist', 'album'])
    args.push('-metadata', k + '=' + String(t[k] || '').slice(0, 240));
  if (options.lyricText && options.format === 'flac')
    args.push('-metadata', 'lyrics=' + options.lyricText);
  if (art)
    args.push(
      '-map',
      '1:v:0',
      '-c:v',
      'mjpeg',
      '-disposition:v',
      'attached_pic',
    );
  try {
    await ff([...args, temp]);
    if (options.lyricText && options.format === 'mp3')
      await fs.writeFile(
        temp,
        id3(await fs.readFile(temp), { lyrics: options.lyricText }),
      );
    const result = await parseFile(temp, { duration: true, skipCovers: !art });
    if (
      options.lyricText &&
      options.format !== 'wav' &&
      !result.common.lyrics?.length
    )
      fail('嵌入歌词校验失败，未生成副本');
    if (
      !result.format.duration ||
      (t.duration && Math.abs(result.format.duration - t.duration) > 3) ||
      (art && !result.common.picture?.length)
    )
      fail('副本校验失败');
    await fs.link(temp, target);
    return path.relative(root, target);
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}
export function libraryTools({
  library,
  get,
  put,
  data,
  root,
  register,
  lyrics,
  forget,
}) {
  const bin = () => get('recycled') || [];
  const pathInBin = async (x) =>
    path.join(await safeFolder(data, ['recycle']), x.key);
  const cache = new Map();
  async function signature(e) {
    await verify(root, e.file);
    const s = await fs.stat(e.file),
      key = e.track.id,
      old = cache.get(key);
    if (
      old &&
      old.file === e.file &&
      old.size === s.size &&
      old.time === s.mtimeMs
    )
      return old.raw;
    const raw = await audioPrint(e.file);
    cache.set(key, { file: e.file, time: s.mtimeMs, size: s.size, raw });
    if (cache.size > 800) cache.delete(cache.keys().next().value);
    return raw;
  }
  return async function action(b) {
    if (b.op === 'bin') return { bin: bin() };
    if (b.op === 'restore') {
      const item = bin().find((r) => r.key === b.key);
      if (!item) fail('回收记录不存在');
      const parts = item.relative.split(path.sep),
        name = parts.pop();
      if (
        path.basename(name) !== name ||
        !name ||
        name === '..' ||
        name === '.'
      )
        fail('路径无效');
      const target = path.join(await safeFolder(root, parts), name),
        file = await pathInBin(item);
      await verify(data, file);
      await fs
        .link(file, target)
        .catch(() => fail('无法恢复，原位置可能已有同名文件'));
      try {
        await register(target);
      } catch (e) {
        const a = await fs.lstat(file),
          b = await fs.lstat(target).catch(() => null);
        if (b && a.ino === b.ino && a.dev === b.dev) await fs.unlink(target);
        throw e;
      }
      put(
        'recycled',
        bin().filter((x) => x.key !== item.key),
      );
      await fs.unlink(file);
      return { bin: bin(), changed: true };
    }
    if (
      !Array.isArray(b.ids) ||
      !b.ids.length ||
      b.ids.length > 500 ||
      ![
        'prints',
        'previewCopy',
        'duplicates',
        'convert',
        'audit',
        'recycle',
      ].includes(b.op)
    )
      fail('请选择 1 至 500 首歌曲');
    const rows = [],
      prints = [];
    const ids = [...new Set(b.ids)];
    if (
      ids.some((id) => !library.has(id) || library.get(id).track.demo != null)
    )
      fail('歌曲已变动，请刷新后再试');
    if (b.op === 'previewCopy') {
      const used = new Set();
      for (const id of ids) {
        const t = library.get(id).track;
        try {
          const { parts, name } = exportName(t, b);
          const rel = path.join(...parts, name),
            label = rel.toLowerCase();
          if (parts.some((p) => !p || /[<>:"/\\|?*\x00-\x1f]|[. ]$/.test(p)))
            fail('目录名称不可用');
          const conflict =
            used.has(label) ||
            (await fs.lstat(path.join(root, rel)).then(
              () => true,
              (e) => e.code !== 'ENOENT',
            ));
          used.add(label);
          rows.push({
            id,
            title: t.title,
            text: rel + (conflict ? ' · 同名将跳过' : ''),
            conflict,
          });
        } catch {
          rows.push({
            id,
            title: t.title,
            text: '命名失败，请检查标签和模板',
            failed: true,
          });
        }
      }
      return { rows, bin: bin() };
    }
    if (b.op === 'prints') {
      if (ids.length > 50) fail('一次最多比对 50 首');
      const targets = ids.map((id) => library.get(id));
      const pairs = new Set(),
        matches = [],
        failed = new Set(),
        localPrints = new Map();
      const readPrint = async (e) => {
        if (!localPrints.has(e)) localPrints.set(e, await signature(e));
        return localPrints.get(e);
      };
      let examined = 0,
        truncated = false;
      outer: for (const a of targets)
        for (const other of library.values()) {
          const x = a.track,
            y = other.track;
          if (
            x.id === y.id ||
            y.demo != null ||
            !x.duration ||
            !y.duration ||
            Math.abs(x.duration - y.duration) > 4
          )
            continue;
          const pair = [x.id, y.id].sort().join('/');
          if (pairs.has(pair)) continue;
          pairs.add(pair);
          if (examined >= 500) {
            truncated = true;
            break outer;
          }
          examined++;
          if (failed.has(x.id) || failed.has(y.id)) continue;
          let left, right;
          try {
            left = await readPrint(a);
          } catch {
            failed.add(x.id);
            continue;
          }
          try {
            right = await readPrint(other);
          } catch {
            failed.add(y.id);
            continue;
          }
          const seconds = await similarPrints(left, right);
          if (
            seconds >=
            Math.min(45, Math.max(12, Math.min(x.duration, y.duration) * 0.72))
          )
            matches.push({ id: x.id, other: y.id, seconds });
        }
      return { matches, examined, truncated, failed: failed.size, bin: bin() };
    }
    if (b.op === 'duplicates') {
      const sizes = new Map(),
        matches = new Map();
      for (const id of ids) {
        const e = library.get(id);
        try {
          await verify(root, e.file);
          const { size } = await fs.lstat(e.file);
          if (!sizes.has(size)) sizes.set(size, []);
          sizes.get(size).push(e);
        } catch {
          rows.push({
            id,
            title: e.track.title,
            text: '无法读取，请手动刷新曲库',
          });
        }
      }
      for (const [size, items] of sizes) {
        if (items.length < 2) continue;
        for (const e of items) {
          try {
            await verify(root, e.file);
            const hash = await fingerprint(e.file);
            const other = matches.get(hash);
            if (!other) matches.set(hash, e);
            else
              rows.push({
                id: e.track.id,
                title: e.track.title,
                text:
                  path.relative(root, e.file) +
                  ' 与 ' +
                  path.relative(root, other.file) +
                  ' 内容完全一致 · ' +
                  (size / 1048576).toFixed(2) +
                  ' MB',
              });
          } catch {
            rows.push({
              id: e.track.id,
              title: e.track.title,
              text: '文件检查失败',
            });
          }
        }
      }
      return {
        rows: rows.length
          ? rows
          : [{ title: '检查完成', text: '未发现内容完全相同的文件' }],
        bin: bin(),
      };
    }
    if (b.op === 'convert' && b.template)
      for (const id of ids) {
        try {
          customName(library.get(id).track, b.template);
        } catch (e) {
          fail(e.message);
        }
      }
    for (const id of ids) {
      const e = library.get(id);
      if (!e || e.track.demo != null) fail('曲目已移走');
      const row = { id, title: e.track.title };
      rows.push(row);
      try {
        await verify(root, e.file);
        if (b.op === 'recycle') {
          const x = {
            relative: path.relative(root, e.file),
            key: randomUUID() + path.extname(e.file),
            title: e.track.title,
          };
          const dest = await pathInBin(x);
          await fs.link(e.file, dest);
          put('recycled', [x, ...bin()]);
          try {
            await fs.unlink(e.file);
          } catch (err) {
            put(
              'recycled',
              bin().filter((i) => i.key !== x.key),
            );
            await fs.unlink(dest);
            throw err;
          }
          forget(id);
          row.text = '已移入回收站';
        } else if (b.op === 'convert') {
          const songText =
            b.embedLyrics && lyrics && b.format !== 'wav'
              ? (await lyrics(e))?.text
              : '';
          const lyricText =
            songText && songText.length <= 14000 && !songText.includes('\0')
              ? songText
              : '';
          const options = { ...b, lyricText };
          const stored = b.embed && b.format !== 'wav' && get('artData:' + id);
          let file;
          if (stored?.data) {
            const pic = path.join(data, randomUUID() + '.cover');
            await fs.writeFile(pic, Buffer.from(stored.data, 'base64'), {
              flag: 'wx',
            });
            try {
              file = await convert(
                root,
                data,
                { ...e, artwork: { path: pic } },
                options,
              );
            } finally {
              await fs.unlink(pic).catch(() => {});
            }
          } else file = await convert(root, data, e, options);
          row.text =
            file +
            (songText && !lyricText ? ' · 歌词过长或格式不支持，未嵌入' : '');
          await register(path.join(root, file));
        } else {
          await ff([...input(e.file), '-map', '0:a:0', '-f', 'null', '-']);
          const raw = await audioPrint(e.file);
          const q = e.track.quality || {};
          row.text =
            '解码通过 · ' +
            (q.codec || e.track.format) +
            ' · ' +
            (q.bitrate || '—') +
            ' kbps';
          if (q.lossless && q.sampleRate >= 44100) {
            const { stderr } = await ff(
              [
                ...input(e.file),
                '-t',
                '60',
                '-vn',
                '-af',
                'highpass=f=16000:p=2,highpass=f=16000:p=2,highpass=f=16000:p=2,volumedetect',
                '-f',
                'null',
                '-',
              ],
              'info',
            );
            const db = Number(
              /max_volume:\s*(-?[\d.]+)/.exec(stderr.toString())?.[1],
            );
            if (db < -70) row.text += ' · 高频能量较低，仅供复核';
          }
          for (const other of prints) {
            if (Math.abs(other.duration - e.track.duration) > 4) continue;
            const seconds = await similarPrints(other.raw, raw);
            if (seconds >= Math.min(30, Math.max(8, e.track.duration * 0.6))) {
              row.text +=
                ' · 与「' + other.title + '」声纹相似 ' + seconds + ' 秒';
              break;
            }
          }
          prints.push({
            raw,
            title: e.track.title,
            duration: e.track.duration,
          });
        }
      } catch (err) {
        row.text = err.status
          ? err.message
          : err.code === 'EEXIST'
            ? '已有同名文件，已跳过'
            : err.code === 'ENOENT'
              ? '文件或 FFmpeg 不可用'
              : '处理失败，请检查文件、格式或占用情况';
        row.failed = true;
      }
    }
    return { rows, changed: b.op !== 'audit', bin: bin() };
  };
}

export async function measureAudio(root, entry) {
  const file = entry.file;
  await verify(root, file);
  if (entry.track.duration > 7200) fail('请使用两小时内的曲目');
  const { stdout, stderr } = await ff(
    [
      ...input(file),
      '-map',
      '0:a:0',
      '-vn',
      '-af',
      'ebur128=peak=true:framelog=verbose',
      '-ac',
      '1',
      '-ar',
      '300',
      '-f',
      's16le',
      'pipe:1',
    ],
    'info',
  );
  const log = stderr.toString('utf8'),
    lufs = Number(/I:\s*([-\d.]+) LUFS/.exec(log.split('Summary:').pop())?.[1]),
    tp = Number(/Peak:\s*([-\d.]+) dBFS/.exec(log)?.[1]);
  if (!stdout.length || !Number.isFinite(lufs) || lufs <= -70)
    fail('音频过短或接近静音');
  const wave = Array(200).fill(0);
  for (let i = 0; i < stdout.length - 1; i += 2) {
    const j = Math.floor((200 * i) / stdout.length);
    wave[j] = Math.max(wave[j], Math.abs(stdout.readInt16LE(i)));
  }
  const peak = Math.max(...wave, 1);
  return {
    lufs,
    peak: Number.isFinite(tp) ? 10 ** (tp / 20) : 1,
    replayGain: Math.max(-18, Math.min(9, -16 - lufs)),
    wave: wave.map((v) => Math.round((v / peak) * 100)),
  };
}
