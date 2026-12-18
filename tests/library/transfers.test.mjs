import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createTransfers, readEvents, supported } from '../../src/shared/transfers.mjs';
import { createMedia } from '../../src/server/library/media.mjs';
import { sourcePicture } from '../../src/server/sources/providers.mjs';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const online = (id) => ({
  id: 'net-' + id,
  sourceId: String(id),
  key: 'netease',
  online: true,
  downloadBytes: 1200,
  title: 'Song ' + id,
  artist: 'Test',
  duration: 185,
});
const local = { id: 'local', title: 'Song 1', artist: 'Test', duration: 185 };
const setup = (opts = {}) =>
  createTransfers({ onTrack: () => {}, notify: () => {}, ...opts });
const jobs = (m) => m.store.getState().jobs;

test('batch is sequential, deduplicates, supports queue cancellation and continues past errors', async () => {
  const calls = [];
  let fail = true;
  const m = setup({
    auto: false,
    save: async (t) => {
      calls.push(t.id);
      if (fail) {
        fail = false;
        throw Error('断开');
      }
      return { track: local };
    },
  });
  const batch = m.add([online(1), online(1), online(2), online(3)]);
  m.remove(3);
  m.remove(1);
  await batch;
  assert.deepEqual(calls, ['net-1', 'net-2']);
  assert.deepEqual(
    jobs(m).map((j) => j.state),
    ['failed', 'done'],
  );
  await m.retry();
  assert.deepEqual(calls, ['net-1', 'net-2', 'net-1']);
  m.clear();
  assert.equal(jobs(m).length, 0);
});
test('metadata retry never downloads the audio again or touches preexisting tracks', async () => {
  let saves = 0,
    lookups = 0;
  const m = setup({
    save: async () => ({ track: local, existing: ++saves > 1 }),
    request: async (url, body) => {
      assert.equal(url, '/media/local');
      assert.equal(body.fromDownload, true);
      return { track: local, gap: { lyrics: ++lookups === 1, cover: false } };
    },
  });
  await m.add([online(1), online(2)]);
  assert.equal(jobs(m)[0].missing, '歌词');
  assert.equal(lookups, 1);
  await m.retry(1);
  assert.equal(jobs(m)[0].missing, '');
  assert.equal(lookups, 2);
  assert.equal(saves, 2);
});
test('batch checks only listed sources and skips restricted versions', async () => {
  const t = online(1),
    group = {
      ...local,
      uid: 'netease:1',
      items: [{ ...local, key: 'netease', id: '1' }],
    };
  assert.ok(supported(group));
  assert.ok(!supported({ ...group, local }));
  let saves = 0;
  const m = setup({
    auto: false,
    request: async () => ({ track: { ...t, downloadBytes: undefined } }),
    save: async () => {
      saves++;
    },
  });
  await m.add([group]);
  assert.equal(jobs(m)[0].state, 'failed');
  assert.equal(saves, 0);
});
test('handle split JSON and UTF-8, report bytes, reject partial successes', async () => {
  const stream = (str) =>
    new ReadableStream({
      start(c) {
        for (const ch of new TextEncoder().encode(str))
          c.enqueue(Uint8Array.of(ch));
        c.close();
      },
    });
  const progress = [];
  const line = JSON.stringify({ bytes: 55, total: 123 }) + '\n';
  const result = await readEvents(
    stream(line + JSON.stringify({ track: { title: '故乡' } }) + '\n'),
    (v) => progress.push(v),
  );
  assert.equal(result.track.title, '故乡');
  assert.deepEqual(progress, [{ bytes: 55, total: 123 }]);
  await assert.rejects(
    readEvents(stream(line), () => {}),
    /中断/,
  );
  await assert.rejects(
    readEvents(stream(line + '{"error":"校验失败"}\n'), () => {}),
    /校验失败/,
  );
});
test('source cover URLs must match provider, protocol and hostname', async () => {
  for (const cover of [
    'http://p1.music.126.net/a',
    'https://p1.music.126.net.invalid/a',
    'https://y.gtimg.cn/a',
    'https://127.0.0.1/',
  ])
    await assert.rejects(sourcePicture({ key: 'netease', cover }), /不可用/);
});
test('download matches source ID, writes adjacent files and skips existing media on retry', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'king-source-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const db = new Map(),
    file = path.join(root, 'Test.mp3');
  await fs.writeFile(file, 'audio');
  const entry = {
    track: local,
    file,
    downloadSource: { id: 'net-1', key: 'netease', cover: 'cover' },
  };
  let count = 0;
  const media = createMedia({
    root,
    library: new Map([[local.id, entry]]),
    get: (k) => db.get(k),
    put: (k, v) => db.set(k, v),
    sourceLyrics: async (id) => {
      assert.equal(id, 'net-1');
      count++;
      return { text: '[00:01.00]test', source: 'test' };
    },
    artwork: async () => {
      count++;
      return {
        type: 'image/jpeg',
        data: Buffer.from('cover').toString('base64'),
      };
    },
  });
  const body = { op: 'fill', fromDownload: true, lyrics: true, cover: true };
  const a = await media.command(entry, body);
  assert.deepEqual(a.outcome, { lyrics: 'saved', cover: 'saved' });
  assert.equal(a.gap.lyrics, false);
  assert.equal(a.gap.cover, false);
  assert.deepEqual((await fs.readdir(root)).sort(), [
    'Test.jpg',
    'Test.lrc',
    'Test.mp3',
  ]);
  await media.command(entry, body);
  assert.equal(count, 2);
});
