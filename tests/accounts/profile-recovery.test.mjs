import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { migrate, snapshot, openDatabase } from '../../src/server/storage/database-guard.mjs';
import { restartDelay } from '../../src/server/supervisor.mjs';
import { sourceService } from '../../src/server/sources/source-service.mjs';
import { parseTrackRef, trackRef, capabilities } from '../../src/shared/sources/source-spec.mjs';
import { personalStore } from '../../src/server/storage/personal-store.mjs';
async function folder(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'king-rescue-'));
  t.after(() => fs.rm(dir, { force: true, recursive: true, maxRetries: 3 }));
  return dir;
}
function make(t) {
  const db = new DatabaseSync(':memory:');
  t.after(() => db.close());
  migrate(db);
  return personalStore(db);
}
const save = (store, k, value, rev = 0) =>
  store({ op: 'save', rows: [{ k, value, rev }] }).rows[0];
test('BM upgrades a v1 database in place, preserves existing records and rejects stale changes', async (t) => {
  const dir = await folder(t);
  const { db } = await openDatabase(dir);
  db.exec(
    "CREATE TABLE storage(k TEXT PRIMARY KEY,v TEXT);INSERT INTO storage VALUES('state','{}');PRAGMA user_version=1",
  );
  assert.equal(migrate(db), 2);
  const store = personalStore(db);
  assert.equal(save(store, 'volume', '0.35').rev, 1);
  assert.equal(save(store, 'volume', '0.35').rev, 1);
  assert.equal(save(store, 'volume', '0.99').conflict, true);
  assert.equal(save(store, 'volume', '0.55', 1).rev, 2);
  db.close();
  const second = (await openDatabase(dir)).db;
  assert.equal(personalStore(second)({ op: 'open' }).rows[0].value, '0.55');
  assert.equal(second.prepare('SELECT v FROM storage').get().v, '{}');
  second.close();
});
test('BM filters session state and does not accept arbitrary storage keys', (t) => {
  const store = make(t);
  const track = {
    online: true,
    id: 'net-1',
    key: 'netease',
    sourceId: '1',
    title: '甲',
    artist: '乙',
    duration: 125,
    url: 'signed',
    token: 'token',
    accountPlaying: true,
  };
  save(store, 'queue', {
    'km.queue': '["net-1","dav-123"]',
    'km.onlineQueue': JSON.stringify([track]),
  });
  save(store, 'km.recent', JSON.stringify([track]));
  const text = JSON.stringify(store({ op: 'open' }));
  assert.doesNotMatch(text, /signed|token|accountPlaying|dav-/);
  assert.match(text, /net-1/);
  assert.throws(() =>
    store({
      op: 'save',
      rows: [
        { k: 'volume', value: '0.8', rev: 0 },
        { k: 'state', value: '{}', rev: 0 },
      ],
    }),
  );
  assert.throws(() => save(store, 'km.workspace', '{"apiKey":"test"}'));
  assert.throws(() => save(store, 'position', { track: 'net-1', seconds: -1 }));
  assert.equal(store({ op: 'stats' }).records, 2);
});
test('BM versioned documents restore lyrics and deleted snapshots stay deleted', (t) => {
  const store = make(t),
    k = 'lyrics:edits:net-1',
    id = '12345678-abcd-1234-abcd-123456789012';
  save(store, k, {
    selected: id,
    versions: [
      {
        id,
        name: '改',
        data: { lines: [{ text: '一句', time: 1, duet: true }] },
      },
    ],
  });
  assert.equal(
    store({ op: 'get', k }).value.versions[0].data.lines[0].duet,
    true,
  );
  const key = 'snap:1234567890123';
  save(store, key, { title: 'x', tracks: ['net-1'] });
  save(store, key, null, 1);
  assert.equal(save(store, key, { tracks: [] }).conflict, true);
  assert.equal(store({ op: 'get', k: key }).value, null);
  assert.equal(store({ op: 'open' }).rows.find((x) => x.k === k).value, null);
});
test('BO canonical reference for every registered route', () => {
  const ids = {
    qq: 'a'.repeat(14),
    netease: '126',
    kuwo: '14',
    migu: '1'.repeat(18),
    kugou: 'A'.repeat(32),
  };
  const all = capabilities();
  assert.equal(all.length, 5);
  for (const { key, routes } of all)
    for (const route of routes) {
      const ref = trackRef(route, ids[key]);
      assert.equal(ref.platform, key);
      assert.deepEqual(parseTrackRef(ref.trackId), ref);
      assert.equal(ref.canonical, trackRef(key, ids[key]).trackId);
      assert.equal(trackRef(route, '../x'), null);
    }
  assert.equal(trackRef('qqDirect', ids.qq).route, 'qq');
  assert.equal(parseTrackRef('constructor-111'), null);
});
test('BO rejects wrong platform, keeps account commands isolated and canonicalizes lyric cache', async () => {
  const cache = new Map();
  let hits = 0;
  const hub = sourceService({
    disk: {
      async load(kind, id, cb) {
        if (!cache.has(id)) cache.set(id, await cb());
        return cache.get(id);
      },
    },
    musicSearch: async (q) => ({
      key: q.key,
      rows: [{ key: 'qq', title: 'x', id: '1' }],
    }),
    streaming: {
      lyrics(id) {
        hits++;
        return id;
      },
      command({ id, key }) {
        return {
          url: 's',
          track: {
            key: 'netease',
            online: true,
            id: 'gd-' + id,
            sourceId: id,
            downloadBytes: 5,
            token: 'private',
          },
        };
      },
    },
    accountPlayer: (v) => v,
  });
  assert.equal(await hub.lyrics('lxwy-1'), 'net-1');
  assert.equal(await hub.lyrics('gd-1'), 'net-1');
  assert.equal(hits, 1);
  await assert.rejects(hub.online({ key: 'netease', id: '1', op: 'check' }), {
    status: 502,
  });
  await assert.rejects(hub.search({ key: 'netease', term: 'x' }), {
    status: 502,
  });
  await assert.rejects(hub.search({ key: 'unknown', term: 'x' }), {
    status: 400,
  });
  assert.throws(() => hub.account('qq', {}));
  assert.equal(hub.account('netease', { op: 'profile' }).op, 'profile');
  const { track } = await hub.online({ key: 'gd', id: '1', op: 'check' });
  assert.equal(track.token, undefined);
  assert.equal(track.downloadBytes, undefined);
});
test('BS falls back past a corrupt snapshot and keeps original files', async (t) => {
  const dir = await folder(t),
    file = path.join(dir, 'kingmusic.db');
  const db = new DatabaseSync(':memory:');
  migrate(db);
  db.exec("INSERT INTO storage VALUES('state','{}')");
  save(personalStore(db), 'volume', '0.73');
  const name = await snapshot(db, dir, new Date('2025-04-01'));
  db.close();
  await fs.writeFile(
    path.join(dir, 'automatic-db', 'kingmusic-2025-04-02.sqlite'),
    'bad',
  );
  await fs.writeFile(file, 'broken');
  const opened = await openDatabase(dir);
  assert.equal(opened.recovered.from, name);
  assert.equal(
    await fs.readFile(
      path.join(dir, opened.recovered.original, 'kingmusic.db'),
      'utf8',
    ),
    'broken',
  );
  assert.equal(personalStore(opened.db)({ op: 'open' }).rows[0].value, '0.73');
  opened.db.close();
});
test('BS neither overwrites an unknown future database nor silently creates a blank replacement', async (t) => {
  const dir = await folder(t),
    file = path.join(dir, 'kingmusic.db');
  await fs.writeFile(file, 'bad');
  await assert.rejects(openDatabase(dir), /快照/);
  assert.equal(await fs.readFile(file, 'utf8'), 'bad');
  await fs.unlink(file);
  const { db } = await openDatabase(dir);
  migrate(db);
  await snapshot(db, dir);
  db.exec('PRAGMA user_version=99');
  db.close();
  await assert.rejects(openDatabase(dir), /版本/);
  const copy = new DatabaseSync(file, { readOnly: true });
  assert.equal(copy.prepare('pragma user_version').get().user_version, 99);
  copy.close();
});
test('BS retry delay has a rolling limit and resets after recovery', () => {
  const log = [];
  assert.deepEqual(
    [1, 2, 3, 4, 120006].map((n) => restartDelay(log, n)),
    [1000, 2000, 4000, null, 1000],
  );
});
