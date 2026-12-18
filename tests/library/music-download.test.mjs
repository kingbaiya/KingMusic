import { testAudio } from '../helpers/qa-audio.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import * as fs from 'node:fs/promises';
import { createDownloads, songFilename } from '../../src/server/downloads/music-download.mjs';
import { createStreaming } from '../../src/server/sources/streaming.mjs';

const audio = testAudio();
const item = { key: 'netease', id: '42' };
const fileUrl = 'https://m1.music.126.net/file.mp3';
const data = () =>
  new Response(audio, { headers: { 'Content-Type': 'audio/mpeg' } });
async function fixture(t, opts = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'king-download-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const track = {
    key: item.key,
    online: true,
    sourceId: item.id,
    title: 'Song',
    artist: 'Artist',
    duration: 71,
    downloadBytes: audio.length,
  };
  const library = new Map();
  let downloads = 0;
  const save = createDownloads({
    root,
    library,
    queueChange: (fn) => fn(),
    register: async (file, src) => {
      const entry = {
        file,
        track: { title: src.title, artist: src.artist, duration: src.duration },
      };
      library.set(file, entry);
      return entry;
    },
    resolve:
      () =>
      async ({ op }) =>
        op === 'check' ? { track } : { url: opts.url || fileUrl },
    request: async (url, init) => {
      downloads++;
      assert.equal(url, fileUrl);
      assert.equal(init.redirect, 'error');
      return data();
    },
    ...opts,
  });
  return {
    root,
    save,
    track,
    library,
    files: () => fs.readdir(root),
    downloads: () => downloads,
  };
}

test('download writes one complete song and recognizes repeat requests after a rename', async (t) => {
  const f = await fixture(t);
  const { entry, existing } = await f.save(item);
  assert.equal(existing, false);
  assert.deepEqual(await f.files(), ['Artist - Song.mp3']);
  assert.deepEqual(await fs.readFile(entry.file), audio);
  const target = path.join(f.root, 'new.mp3');
  await fs.rename(entry.file, target);
  entry.file = target;
  assert.equal((await f.save(item)).existing, true);
  assert.equal(f.downloads(), 1);
  assert.equal(f.library.size, 1);
});
test('use safe Windows filenames and preserve a preexisting file', async (t) => {
  const f = await fixture(t);
  f.track.artist = 'aux.mp3';
  f.track.title = '../song: test?';
  const name = songFilename(f.track);
  assert.equal(name, '_aux.mp3 - .. song test.mp3');
  const file = path.join(f.root, name);
  await fs.writeFile(file, 'mine');
  await assert.rejects(f.save(item), { status: 409 });
  assert.equal(await fs.readFile(file, 'utf8'), 'mine');
  assert.equal(f.downloads(), 0);
});
test('download accepts catalogue IDs only and requires fresh rights', async (t) => {
  const f = await fixture(t);
  for (const input of [
    null,
    { ...item, url: fileUrl },
    { ...item, id: '../song' },
    { ...item, key: 'gd' },
    { ...item, key: '__proto__' },
  ])
    await assert.rejects(f.save(input), { status: 400 });
  for (const change of [
    { via: 'gd' },
    { sourceId: '43' },
    { downloadBytes: null },
    { downloadBytes: 200 * 1024 * 1024 },
  ]) {
    const original = { ...f.track };
    Object.assign(f.track, change);
    await assert.rejects(f.save(item), { status: 403 });
    delete f.track.via;
    Object.assign(f.track, original);
  }
  assert.equal(f.downloads(), 0);
  for (const url of [
    'http://m1.music.126.net/song.mp3',
    'https://m1.music.126.net.example.com/a',
    'https://127.0.0.1/a',
  ]) {
    const other = await fixture(t, { url });
    await assert.rejects(other.save(item), { status: 403 });
    assert.equal(other.downloads(), 0);
  }
});
test('reject partial, malformed or incorrect recordings and remove partial files', async (t) => {
  for (const request of [
    () =>
      new Response(audio, {
        status: 206,
        headers: { 'content-type': 'audio/mpeg' },
      }),
    () =>
      new Response(audio.subarray(0, 1000), {
        headers: { 'content-type': 'audio/mpeg' },
      }),
    () =>
      new Response(Buffer.alloc(audio.length), {
        headers: { 'content-type': 'audio/mpeg' },
      }),
    () => new Response(audio, { headers: { 'content-type': 'text/html' } }),
  ]) {
    const f = await fixture(t, { request });
    await assert.rejects(f.save(item), { status: 422 });
    assert.deepEqual(await f.files(), []);
  }
  const f = await fixture(t);
  f.track.duration = 180;
  await assert.rejects(f.save(item), { status: 422 });
  assert.deepEqual(await f.files(), []);
});
test('rollback a failed registration and guard concurrent saves and cancellation', async (t) => {
  const f = await fixture(t, {
    register: async () => {
      throw Error('index failed');
    },
  });
  const running = f.save(item);
  await assert.rejects(f.save(item), { status: 429 });
  await assert.rejects(running, { status: 502 });
  assert.deepEqual(await f.files(), []);
  await assert.rejects(f.save(item, AbortSignal.abort()), { status: 408 });
  assert.deepEqual(await f.files(), []);
});
test('NetEase public playback alone does not confer download rights', async () => {
  for (const dl of [128000, 0, undefined]) {
    const req = async (url) => {
      if (url.includes('/v3/song/detail'))
        return Response.json({
          code: 200,
          privileges: [
            { id: 42, fee: 0, st: 0, payed: 0, dl, downloadMaxbr: 128000 },
          ],
          songs: [{ id: 42, fee: 0, l: { br: 128000, size: audio.length } }],
        });
      if (url.includes('/api/song/detail'))
        return Response.json({
          songs: [
            {
              id: 42,
              fee: 0,
              status: 0,
              name: 'Song',
              artists: [{ name: 'Artist' }],
              album: { picUrl: fileUrl },
              duration: 71000,
              lMusic: { bitrate: 128000, size: audio.length },
            },
          ],
        });
      if (url.includes('/outer/')) return Response.redirect(fileUrl);
      return new Response(Buffer.from('ID3'), {
        headers: {
          'content-type': 'audio/mpeg',
          'access-control-allow-origin': '*',
        },
      });
    };
    const { track } = await createStreaming(req).command({
      ...item,
      op: 'check',
    });
    assert.equal(track.downloadBytes, dl ? audio.length : undefined);
  }
});

test('E 强 ETag 续传只拼接相同文件，重新验证下载许可', async (t) => {
  const ctl = new AbortController();
  let count = 0;
  const f = await fixture(t, {
    request: async (url, { headers }) => {
      const common = { ETag: '"same"', 'Content-Type': 'audio/mpeg' };
      if (!count++) {
        const stream = new ReadableStream({
          start(c) {
            c.enqueue(audio.subarray(0, 32768));
            setTimeout(() => {
              ctl.abort();
              c.error(ctl.signal.reason);
            }, 120);
          },
        });
        return new Response(stream, {
          headers: { ...common, 'Content-Length': String(audio.length) },
        });
      }
      assert.equal(headers.Range, 'bytes=32768-');
      assert.equal(headers['If-Range'], '"same"');
      return new Response(audio.subarray(32768), {
        status: 206,
        headers: {
          ...common,
          'Content-Length': String(audio.length - 32768),
          'Content-Range':
            'bytes 32768-' + (audio.length - 1) + '/' + audio.length,
        },
      });
    },
  });
  await assert.rejects(f.save(item, ctl.signal));
  assert.deepEqual(await f.files(), []);
  const { entry } = await f.save({
    ...item,
    folder: 'downloads',
    order: 'title',
  });
  assert.deepEqual(await fs.readFile(entry.file), audio);
  assert.equal(path.basename(entry.file), 'Song - Artist.mp3');
});

test('E 续传拒绝被更换的文件', async (t) => {
  const ctl = new AbortController();
  let count = 0;
  const f = await fixture(t, {
    request: async (url, { headers }) => {
      const common = { ETag: '"same"', 'Content-Type': 'audio/mpeg' };
      if (!count++) {
        const stream = new ReadableStream({
          start(c) {
            c.enqueue(audio.subarray(0, 32768));
            setTimeout(() => {
              ctl.abort();
              c.error(ctl.signal.reason);
            }, 120);
          },
        });
        return new Response(stream, {
          headers: { ...common, 'Content-Length': String(audio.length) },
        });
      }
      assert.equal(headers.Range, 'bytes=32768-');
      assert.equal(headers['If-Range'], '"same"');
      return new Response(audio.subarray(32768), {
        status: 206,
        headers: {
          ...common,
          ETag: '\"other\"',
          'Content-Length': String(audio.length - 32768),
          'Content-Range':
            'bytes 32768-' + (audio.length - 1) + '/' + audio.length,
        },
      });
    },
  });
  await assert.rejects(f.save(item, ctl.signal));
  assert.deepEqual(await f.files(), []);
  await assert.rejects(f.save(item), { status: 422 });
  assert.deepEqual(await f.files(), []);
});
