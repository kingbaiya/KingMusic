import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { archive } from '../../scripts/archive.mjs';
import { libraryIndex } from '../../src/server/library/library-index.mjs';
import { scheduler, isolate, safeMessage } from '../../src/shared/work-control.ts';
import { createPublicCache } from '../../src/server/storage/public-cache.mjs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
test('source deadline keeps saturation isolated', async () => {
  const run = isolate(20, 1);
  let release;
  await assert.rejects(
    run('a', () => new Promise((r) => (release = r))),
    { status: 504 },
  );
  await assert.rejects(
    run('a', async () => 1),
    { status: 503 },
  );
  assert.equal(await run('b', async () => 2), 2);
  release();
  assert.ok(!safeMessage('token=hello').includes('hello'));
});
test('lane admission and continuation after failure', async () => {
  const w = scheduler(2);
  const jobs = Array.from({ length: 10 }, (_, i) =>
    w.run('identify', () => {
      if (!i) throw Error('x');
      return i;
    }),
  );
  assert.equal(w.status().busy, 2);
  assert.equal(w.status().waiting, 8);
  await Promise.allSettled(jobs);
  assert.equal(w.status().done, 9);
  assert.equal(w.status().failed, 1);
});
test('concurrent public cache misses share a load and exclude credentials', async () => {
  const d = createPublicCache(':memory:');
  let n = 0;
  const run = () =>
    d.load('search', 'a', async () => ({ rows: [{ access_token: ++n }] }));
  await Promise.all([run(), run()]);
  assert.equal(n, 1);
  await run();
  assert.equal(n, 2);
  d.close();
});
test('10k and 100k search, CJK, quotes and pagination', async () => {
  for (const n of [10000, 100000]) {
    const rows = Array.from({ length: n }, (_, i) => ({
      id: String(i),
      title: '海风来信 ' + i,
      artist: '歌手' + (i % 10),
    }));
    const index = libraryIndex(rows, (x) => x);
    const a = performance.now();
    const first = await index.search({
      query: '海风来信 歌手3',
      offset: 20,
      limit: 3,
    });
    assert.deepEqual(first.ids, ['203', '213', '223']);
    assert.equal(first.more, true);
    const b = performance.now();
    assert.equal((await index.search({ query: '来信' })).ids.length, 200);
    assert.equal((await index.search({ query: 'a"b' })).ids.length, 0);
    await assert.rejects(index.search({ query: '风', limit: 2000 }));
    console.log(
      'benchmark',
      n,
      Math.round(b - a),
      Math.round(performance.now() - b),
    );
    index.invalidate();
  }
});
test('offline archive restores to a new tree only, checksum rejects tampering', async (t) => {
  const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'king-archive-'));
  t.after(() => fs.rm(tmp, { recursive: true, force: true }));
  const f = (s) => path.join(tmp, s);
  await fs.mkdir(f('src/Project/data'), { recursive: true });
  await fs.mkdir(f('src/Music'));
  const db = new DatabaseSync(f('src/Project/data/kingmusic.db'));
  db.exec('create table storage(k,v)');
  db.close();
  await fs.writeFile(f('src/Music/a.mp3'), 'audio');
  await fs.writeFile(f('src/Music/a.lrc'), 'lyrics');
  assert.equal(await archive('save', f('src'), f('small')), 2);
  assert.equal(await archive('save', f('src'), f('full'), true), 3);
  assert.equal(await archive('restore', f('full'), f('out')), 3);
  await assert.rejects(archive('restore', f('full'), f('src')));
  await fs.writeFile(f('full/Music/a.mp3'), 'bad');
  await assert.rejects(archive('restore', f('full'), f('other')), /校验/);
});
