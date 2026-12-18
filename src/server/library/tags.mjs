import path from 'node:path';
import fs from 'node:fs/promises';
import { parseBuffer } from 'music-metadata';

// Only rewrite well-formed, unencrypted headers. Copy all other frames, padding
// permitting, and the entire audio stream verbatim. Never transcode a song.
function check(valid) {
  if (!valid) throw new Error('Unsupported tag structure');
}
function syncSize(b, i) {
  let n = 0;
  for (let j = i; j < i + 4; j++) {
    check(b[j] < 128);
    n = n * 128 + b[j];
  }
  return n;
}
function putSize(n) {
  check(n < 0x10000000);
  return Buffer.from([n >>> 21, (n >>> 14) & 127, (n >>> 7) & 127, n & 127]);
}
export function id3(b, values) {
  const tagged = b.toString('latin1', 0, 3) === 'ID3';
  const v = tagged ? b[3] : 3;
  check(!tagged || ([3, 4].includes(v) && b[4] === 0 && b[5] === 0));
  const end = tagged ? 10 + syncSize(b, 6) : 0;
  check(b[end] === 255 && (b[end + 1] & 0xe6) === 0xe2);
  const frames = [],
    keys = {
      TIT2: values.title,
      TPE1: values.artist,
      TALB: values.album,
      USLT: values.lyrics,
    };
  for (let p = 10; p < end; ) {
    if (!b[p]) {
      check(!b.subarray(p, end).some(Boolean));
      break;
    }
    const key = b.toString('latin1', p, p + 4);
    check(/^[A-Z0-9]{4}$/.test(key) && p + 10 <= end);
    const size = v === 4 ? syncSize(b, p + 4) : b.readUInt32BE(p + 4);
    const next = p + 10 + size;
    check(next <= end && size > 0);
    if (!keys[key]) frames.push(b.subarray(p, next));
    else check(!b[p + 8] && !b[p + 9]);
    p = next;
  }
  for (const [key, value] of Object.entries(keys)) {
    if (!value) continue;
    const content =
      key === 'USLT'
        ? v === 4
          ? Buffer.from('\x03und\x00' + value, 'utf8')
          : Buffer.concat([
              Buffer.from([1, 117, 110, 100, 255, 254, 0, 0, 255, 254]),
              Buffer.from(value, 'utf16le'),
            ])
        : v === 4
          ? Buffer.from('\x03' + value)
          : Buffer.concat([
              Buffer.from([1, 255, 254]),
              Buffer.from(value, 'utf16le'),
            ]);
    const frame = Buffer.alloc(10);
    frame.write(key);
    if (v === 4) putSize(content.length).copy(frame, 4);
    else frame.writeUInt32BE(content.length, 4);
    frames.push(frame, content);
  }
  const size = frames.reduce((n, x) => n + x.length, 0);
  const length = Math.max(size, end - 10);
  return Buffer.concat([
    Buffer.from([73, 68, 51, v, 0, 0]),
    putSize(length),
    ...frames,
    Buffer.alloc(length - size),
    b.subarray(end),
  ]);
}
function u32(n) {
  const a = Buffer.alloc(4);
  a.writeUInt32LE(n);
  return a;
}
function comments(input, values) {
  let p = 0;
  const read = () => {
    const size = input.readUInt32LE(p);
    p += 4;
    check(p + size <= input.length);
    const out = input.subarray(p, p + size);
    p += size;
    return out;
  };
  const vendor = read(),
    count = input.readUInt32LE(p);
  p += 4;
  const fields = [];
  for (let i = 0; i < count; i++) {
    const field = read(),
      split = field.indexOf(61);
    check(split > 0);
    const key = field.toString('latin1', 0, split).toLowerCase();
    if (!Object.hasOwn(values, key) || !values[key]) fields.push(field);
  }
  check(p === input.length);
  for (const [key, value] of Object.entries(values))
    if (value) fields.push(Buffer.from(key.toUpperCase() + '=' + value));
  return Buffer.concat([
    u32(vendor.length),
    vendor,
    u32(fields.length),
    ...fields.flatMap((f) => [u32(f.length), f]),
  ]);
}
function flac(b, values) {
  const blocks = [];
  let p = 4,
    found = false;
  while (true) {
    const type = b[p] & 127,
      last = b[p] & 128;
    const next = p + 4 + b.readUIntBE(p + 1, 3);
    check(next <= b.length && type < 127 && blocks.length < 4096);
    if (type === 4) {
      check(!found);
      found = true;
      blocks.push([4, comments(b.subarray(p + 4, next), values)]);
    } else blocks.push([type, b.subarray(p + 4, next)]);
    p = next;
    if (last) break;
  }
  check(
    blocks[0][0] === 0 &&
      blocks[0][1].length === 34 &&
      b[p] === 255 &&
      (b[p + 1] & 254) === 248,
  );
  if (!found) blocks.splice(1, 0, [4, comments(Buffer.alloc(8), values)]);
  return Buffer.concat([
    b.subarray(0, 4),
    ...blocks.flatMap(([type, data], i) => {
      const head = Buffer.alloc(4);
      head[0] = type | (i === blocks.length - 1 ? 128 : 0);
      head.writeUIntBE(data.length, 1, 3);
      return [head, data];
    }),
    b.subarray(p),
  ]);
}
export async function prepareTags(entry, stat, backupRoot, patch = null) {
  const { file, track } = entry;
  const prefix = patch ? '仅更新曲库，' : '仅同步文件名，';
  const skip = { warning: prefix + '音频格式或标签结构暂不支持写入' };
  if (stat.size > 192 * 1024 * 1024)
    return { warning: prefix + '音频超过 192 MB' };
  check(stat.isFile());
  const original = await fs.readFile(file);
  const isFlac = original.toString('latin1', 0, 4) === 'fLaC';
  const values = patch || {
    title: track.title,
    artist: track.artist,
    album: track.album === '未知专辑' ? undefined : track.album,
  };
  let output;
  try {
    const read = (buf) =>
      parseBuffer(
        buf,
        { mimeType: isFlac ? 'audio/flac' : 'audio/mpeg' },
        { skipCovers: true },
      );
    const before = await read(original);
    check(
      isFlac
        ? before.format.codec === 'FLAC'
        : before.format.codec === 'MPEG 1 Layer 3' ||
            /Layer 3$/i.test(before.format.codec || ''),
    );
    const matches = ({ common }) =>
      Object.entries(values).every(([k, v]) => !v || common[k] === v);
    if (matches(before)) return {};
    output = (isFlac ? flac : id3)(original, values);
    const after = await read(output);
    check(
      matches(after) &&
        before.format.codec === after.format.codec &&
        before.format.sampleRate === after.format.sampleRate,
    );
  } catch {
    return skip;
  }
  await fs.mkdir(backupRoot, { recursive: true });
  const folder = await fs.mkdtemp(path.join(backupRoot, Date.now() + '-'));
  const backup = path.join(folder, path.basename(file)),
    temp = path.join(folder, 'audio.tmp');
  try {
    await fs.writeFile(backup, original, { flag: 'wx' });
    await fs.writeFile(temp, output, { flag: 'wx' });
    await fs.utimes(temp, stat.atime, stat.mtime);
    check((await fs.readFile(temp)).equals(output));
    const staged = await fs.lstat(temp);
    return { temp, backup, staged };
  } catch (err) {
    await fs.unlink(temp).catch(() => {});
    throw err;
  }
}
