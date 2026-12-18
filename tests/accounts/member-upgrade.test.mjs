import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import { memberService, profileOf } from '../../src/server/accounts/member-service.mjs';
import { openMember, accountTrack } from '../../src/client/accounts/member-client.mjs';
import { migrate, snapshot } from '../../src/server/storage/database-guard.mjs';
import { continuity } from '../../src/shared/playback/continuity.mjs';
import { customName } from '../../src/shared/library/filename.mjs';
import { jobService } from '../../src/server/downloads/job-service.mjs';
import { libraryTools } from '../../src/server/library/library-tools.mjs';
const token = randomUUID();
const item = {
  key: 'netease',
  id: '100',
  title: '晴天',
  artist: '歌手',
  duration: 222,
};
const launch = {
  op: 'open',
  term: item.title,
  id: item.id,
  duration: 222,
  volume: 15,
  from: 0,
  token,
};
function fixture() {
  const ops = [];
  let s = { status: 'stopped' };
  const song = {
    name: item.title,
    originalId: 100,
    id: 'a'.repeat(32),
    playFlag: true,
    userMaxBr: 320000,
    vipFlag: true,
    freeTrailFlag: false,
  };
  const run = memberService({
    wait: async () => {},
    invoke: async (args) => {
      const [op, value] = args;
      ops.push(op);
      if (op === 'user')
        return {
          code: 200,
          data: {
            nickname: '听众',
            fullVipDetail: [{ expireTime: Date.now() + 900000 }],
          },
        };
      if (op === 'search')
        return {
          code: 200,
          data: {
            records: [song, { ...song, originalId: 999, freeTrailFlag: true }],
          },
        };
      if (op === 'state') return { state: s };
      if (op === 'play')
        s = {
          title: item.title + ' - 歌手',
          status: 'playing',
          duration: song.seconds || 222,
          position: 1,
        };
      if (op === 'pause') s.status = 'stopped';
      if (op === 'resume') s.status = 'playing';
      if (op === 'seek') s.position = Number(value);
      if (op === 'stop') s = { status: 'stopped' };
      return { success: true };
    },
  });
  return { run, song, ops, state: () => s };
}
test('member profile exposes only sanitized display fields and expiration', () => {
  const p = profileOf(
    {
      originalId: 9,
      nickname: '听众',
      avatarUrl: 'https://bad.test',
      fullVipDetail: [{ expireTime: 1000 }],
    },
    2000,
  );
  assert.deepEqual(p, {
    nickname: '听众',
    member: false,
    expires: null,
    avatar: null,
  });
  assert.equal(
    profileOf({ vipDetail: [{ expireTime: 2222 }] }, 2000).member,
    true,
  );
  assert.equal(profileOf({}).member, null);
});
test('membership does not grant previews, zero bitrate or mismatched catalog IDs', async () => {
  for (const patch of [
    { playFlag: false },
    { freeTrailFlag: true },
    { freeTrialFlag: true },
    { userMaxBr: 0 },
    { originalId: 123 },
    { noCopyrightRcmd: {} },
    { id: 'bad' },
  ]) {
    const { run, song, ops } = fixture();
    Object.assign(song, patch);
    await assert.rejects(run(launch));
    assert(!ops.includes('play'));
  }
});
test('authorized VIP track uses official Windows backend and supports controls without disclosing a media URI', async () => {
  const { run, ops } = fixture();
  assert.deepEqual(await run({ op: 'discover', term: '晴天' }), {
    ids: ['100'],
  });
  const r = await run({ ...launch, from: 8 });
  assert.deepEqual(r, {
    duration: 222,
    position: 8,
    paused: false,
    ended: false,
  });
  const action = (op, value) => run({ op, value, token });
  await action('pause');
  assert.equal((await action('sync')).paused, true);
  await action('resume');
  await action('volume', 60);
  await action('seek', 78);
  assert.equal((await action('sync')).position, 78);
  await run({ op: 'close', token: randomUUID() });
  assert(!ops.includes('stop'));
  await action('close');
  assert.equal(ops.at(-1), 'stop');
});
test('short preview is stopped and a different external playback is never stopped', async () => {
  let f = fixture();
  f.song.seconds = 30;
  await assert.rejects(f.run(launch), /片段/);
  assert.equal(f.ops.at(-1), 'stop');
  f = fixture();
  await f.run(launch);
  f.state().title = '晴天 (Live)';
  await f.run({ op: 'close', token });
  assert(!f.ops.includes('stop'));
});
test('changing track during official startup disposes the stale session', async () => {
  const ops = [];
  const track = accountTrack(item, true);
  assert.equal(track.sourceId, '100');
  assert.equal(accountTrack({ ...item, key: 'qq' }), null);
  await openMember({
    track,
    valid: () => false,
    call: async (b) => {
      ops.push(b.op);
      return { duration: 222 };
    },
    volume: 0.4,
    from: 0,
  });
  assert.deepEqual(ops, ['open', 'close']);
});
test('steady playback excludes stalls and skipped positions', () => {
  let now = 1,
    v;
  const c = continuity({
    store: { getItem: () => v, setItem: (_, s) => (v = s) },
    now: () => now,
  });
  c.start('account');
  now += 150;
  c.tick(90);
  for (let i = 0; i < 32; i++) {
    now += 1000;
    c.tick(90);
  }
  assert.equal(c.summary()[0].steady, 0);
  for (let i = 1; i <= 31; i++) {
    now += 1000;
    c.tick(90 + i);
  }
  c.interrupt();
  assert.equal(c.summary()[0].steady, 1);
  assert.equal(c.summary()[0].broken, 1);
});
test('priority and concurrency are durable and pause is per transfer', async () => {
  const db = new DatabaseSync(':memory:');
  const saves = [];
  const service = () =>
    jobService({
      db,
      lookup: () => null,
      save: (t, p, s) =>
        new Promise((resolve, reject) => {
          s.addEventListener('abort', () => reject(Error('cancelled')));
          saves.push([t.title, () => resolve({ track: t, existing: true })]);
        }),
    });
  const status = { op: 'status' };
  let run = service();
  const inputs = [1, 2, 3].map((i) => ({
    ...accountTrack({ ...item, id: String(i) }),
    title: '歌曲' + i,
  }));
  const jobs = run({ op: 'restore', inputs }).jobs;
  run({ op: 'prioritize', id: jobs[2].id });
  run({ op: 'concurrency', value: 2 });
  run = service();
  assert.equal(run(status).concurrency, 2);
  run({ op: 'resumeAll' });
  assert.deepEqual(
    saves.map((x) => x[0]),
    ['歌曲3', '歌曲1'],
  );
  run({ op: 'pause', id: jobs[2].id });
  await new Promise((r) => setImmediate(r));
  assert.equal(run(status).jobs[2].state, 'paused');
  assert.equal(saves.length, 3);
  for (const s of saves) s[1]();
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(
    run(status).jobs.map((x) => x.state),
    ['done', 'done', 'paused'],
  );
  db.close();
});
test('database upgrade preserves data, snapshots rotate only owned filenames', async (t) => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'km-snap-'));
  const db = new DatabaseSync(':memory:');
  t.after(async () => {
    db.close();
    await fs.rm(dir, { recursive: true, force: true });
  });
  assert.equal(migrate(db), 2);
  db.prepare('insert into storage values(?,?)').run('likes', '[1]');
  assert.equal(migrate(db), 2);
  for (let i = 1; i < 7; i++) await snapshot(db, dir, new Date(2026, 5, i, 12));
  const folder = path.join(dir, 'automatic-db');
  const names = await fs.readdir(folder);
  assert.equal(names.length, 5);
  const copy = new DatabaseSync(path.join(folder, names[0]), {
    readOnly: true,
  });
  assert.equal(
    copy.prepare("select v from storage where k='likes'").get().v,
    '[1]',
  );
  copy.close();
  db.exec('PRAGMA user_version=8');
  assert.throws(() => migrate(db));
});
test('sanitized copy templates cannot specify directories', () => {
  assert.equal(
    customName({ ...item, artist: '声/音' }, '{歌名} - {歌手}'),
    '晴天 - 声 音',
  );
  for (const value of ['../{歌名}', '{歌手}', '{歌名}{未知}'])
    assert.throws(() => customName(item, value));
});
test('hash comparison separates equal sized files with different content and leaves originals alone', async (t) => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'km-test-'));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const library = new Map();
  for (const id of ['a', 'b', 'c']) {
    const file = path.join(root, id + '.mp3');
    await fs.writeFile(file, id === 'c' ? 'abc' : 'xyz');
    library.set(id, { file, track: { title: id, id } });
  }
  const tools = libraryTools({ library, root, get: () => [] });
  const r = await tools({ op: 'duplicates', ids: ['a', 'b', 'c'] });
  assert.equal(r.rows.length, 1);
  assert.match(r.rows[0].text, /内容完全一致/);
  assert.equal((await fs.readdir(root)).length, 3);
});

test('account catalog is usable briefly without title search and is cleared on logout', async () => {
  const f = fixture();
  f.run.index([f.song]);
  await f.run(launch);
  assert.ok(!f.ops.includes('search'));
  await f.run({ op: 'reset' });
  await f.run(launch);
  assert.ok(f.ops.includes('search'));
});
test('scheduling only applies to paused jobs and cancel keeps them paused', async () => {
  const db = new DatabaseSync(':memory:');
  const run = jobService({
    db,
    lookup: () => null,
    save: async (t) => ({ track: t, existing: true }),
  });
  const status = { op: 'status' };
  run({ op: 'restore', inputs: [accountTrack(item)] });
  assert.throws(() => run({ op: 'schedule', at: 1 }));
  const at = Date.now() + 30000;
  assert.equal(run({ op: 'schedule', at }).jobs[0].scheduled, at);
  assert.equal(run({ op: 'schedule', at: null }).jobs[0].state, 'paused');
  assert.equal(run(status).jobs[0].scheduled, undefined);
  run({ op: 'schedule', at: Date.now() + 75 });
  await new Promise((r) => setTimeout(r, 220));
  assert.equal(run(status).jobs[0].state, 'done');
  db.close();
});
