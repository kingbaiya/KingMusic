import { testAudio } from '../helpers/qa-audio.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { setTimeout as wait } from 'node:timers/promises';
import { jobService, cleanJob } from '../../src/server/downloads/job-service.mjs';
import {
  libraryGroups,
  related,
  collectPages,
  downloadBatch,
} from '../../src/client/library/catalog-views.mjs';
import { listeningWindow, tasteProfile, runtimeProfile } from '../../src/client/analytics/insights.mjs';
import { probeSong } from '../../src/client/player/probe.mjs';
import { parseBuffer } from 'music-metadata';
import { id3 } from '../../src/server/library/tags.mjs';
const t = {
  title: '海岸',
  artist: '风铃',
  album: '旅行',
  duration: 190,
  online: true,
  key: 'netease',
  id: 'net-123',
  sourceId: '123',
};
const u = { ...t, title: '海风', sourceId: '42', id: 'net-42' };
const add = (...inputs) => ({ op: 'add', inputs, auto: false });
const status = { op: 'status' };
const finish = async (service) => {
  for (let i = 0; i < 45; i++) {
    const { jobs } = service(status);
    if (jobs.every((j) => ['paused', 'done', 'failed'].includes(j.state)))
      return jobs;
    await wait(6);
  }
  throw Error('transfer timeout');
};
test('durable paused jobs, partial restoration, safe metadata and delta reads', async () => {
  const db = new DatabaseSync(':memory:');
  const seen = [];
  const create = () =>
    jobService({
      db,
      lookup: (id) => ({ id }),
      save: async (song) => {
        seen.push(song.title);
        return { track: { id: 'file', title: song.title } };
      },
    });
  let service = create();
  const data = service({
    ...add({ ...t, url: 'private', token: 'private' }, u, t),
    op: 'restore',
    options: { folder: 'album', url: 'private' },
  });
  assert.equal(data.added, 2);
  assert.equal(data.jobs[0].options.folder, 'album');
  assert(
    !JSON.stringify(db.prepare('SELECT * FROM transfer_state').all()).includes(
      'private',
    ),
  );
  assert.equal(
    service({ ...status, version: data.version, instance: data.instance })
      .unchanged,
    true,
  );
  service = create();
  assert(service(status).jobs.every((j) => j.state === 'paused'));
  assert.deepEqual(seen, []);
  service({ op: 'resumeAll' });
  assert((await finish(service)).every((j) => j.state === 'done'));
  assert.deepEqual(seen, [t.title, u.title]);
  assert.equal(create()(status).history.length, 2);
  service({ op: 'clear' });
  assert.equal(create()(status).jobs.length, 0);
  db.close();
});
test('isolated errors survive reload and retry without duplicating successful items', async () => {
  const db = new DatabaseSync(':memory:');
  let shouldFail = true;
  const create = () =>
    jobService({
      db,
      lookup: (id) => ({ id }),
      save: async (x) => {
        if (shouldFail && x.id === t.id) throw Error('unavailable');
        return { track: { id: x.id } };
      },
    });
  const first = create();
  first(add(t, u));
  assert.deepEqual(
    (await finish(first)).map((j) => j.state),
    ['failed', 'done'],
  );
  const second = create();
  shouldFail = false;
  second({ op: 'retry' });
  assert.deepEqual(
    (await finish(second)).map((j) => j.state),
    ['done', 'done'],
  );
  assert.equal(second(status).history.length, 2);
  db.close();
});
test('job boundary rejects arbitrary URL providers and retains stable, authorized catalog keys only', () => {
  for (const input of [
    { ...t, via: 'gd' },
    { ...t, key: 'webdav' },
    { ...t, sourceId: '../bad' },
    null,
  ])
    assert.throws(() => cleanJob(input));
  const group = cleanJob({
    title: '海岸',
    items: [
      { ...t, id: '123', online: false },
      { key: 'migu', id: 'aaa' },
    ],
  });
  assert.equal(group.items.length, 1);
  assert.equal(group.items[0].id, '123');
});
test('whole album download skips unsupported or repeated IDs and stops on identical pages', async () => {
  const a = await collectPages(
    { songs: [t], more: true },
    { op: 'album' },
    async () => ({ songs: [u], more: true }),
    new AbortController().signal,
  );
  assert.deepEqual(a, [t, u]);
  assert.deepEqual(
    downloadBatch([...a, t, { ...t, online: false }, { ...u, via: 'ql' }]),
    [t, u],
  );
});
test('folder grouping, album artists and local version quality ranking keep originals unchanged', () => {
  const original = {
    ...t,
    relative: 'A\\B\\track.mp3',
    quality: { bitrate: 320 },
  };
  const alt = {
    ...t,
    id: 'better',
    relative: 'A/B/track.flac',
    quality: { bitrate: 800, lossless: true },
  };
  const songs = [original, alt];
  assert.equal(libraryGroups(songs, 'folders')[0].name, 'A / B');
  assert.equal(libraryGroups(songs, 'versions')[0].tracks[0].id, 'better');
  assert.equal(songs[0], original);
  assert.equal(
    libraryGroups([t, { ...t, artist: '小岛' }], 'albums').length,
    2,
  );
  assert.equal(
    libraryGroups([{ ...t, artist: '风铃、旅人' }], 'artists').length,
    2,
  );
});
test('related singers require shared works or collections', () => {
  assert.deepEqual(
    related('风铃', [
      [t, { ...u, artist: '小岛' }],
      [{ ...t, artist: '无关' }],
    ]),
    ['小岛'],
  );
});
test('reports handle leap months and prior-year boundaries on local calendar', () => {
  const when = new Date(2024, 2, 4, 9);
  const rows = [
    { ...t, at: +new Date(2024, 1, 29, 22), seconds: 70 },
    { ...u, at: +new Date(2024, 0, 31, 9), seconds: 30 },
  ];
  const report = listeningWindow(rows, '月', -1, when);
  assert.equal(report.end, '2024-02-29');
  assert.equal(report.prior, 30);
  assert.equal(report.total, 70);
  assert.equal(listeningWindow(rows, '年', -1, when).end, '2023-12-31');
  assert.equal(listeningWindow(rows, '全部', 0, when).tracks, 2);
});
test('taste evidence and diagnostics do not use future events', () => {
  const profile = tasteProfile(
    [
      { ...t, seconds: 75, at: 150 },
      { ...u, at: 170, seconds: 100 },
    ],
    [],
    [],
    160,
  );
  assert.deepEqual(profile.top, [[t.artist, 75]]);
  assert.match(profile.reason(t), /常听/);
  assert.deepEqual(
    runtimeProfile([
      { elapsed: 5, status: 200 },
      { elapsed: 97, status: 503 },
    ]),
    { count: 2, errors: 1, p95: 97 },
  );
});
test('a search result is only playable if browser audio advances', async () => {
  const request = async (url, b) => {
    if (url === '/music-search')
      return {
        rows:
          b.key === 'netease' ? [{ ...t, id: t.sourceId, online: false }] : [],
      };
    if (url === '/route-pool') return { order: ['netease'], rows: [] };
    return b.op === 'play' ? { url: '/media/demo' } : { track: t };
  };
  const probe = (f) =>
    probeSong(t.title, request, new AbortController().signal, f);
  assert.equal(
    (
      await probe(async () => {
        throw Error('decode failed');
      })
    ).error,
    'decode failed',
  );
  assert.equal(
    (await probe(async (url) => assert.equal(url, '/media/demo'))).key,
    'netease',
  );
});
test('new MP3 tags preserve sample rate and embedded audio', async () => {
  const bytes = testAudio();
  const rewritten = id3(bytes, { ...t, lyrics: '[00:01.00]海风来信' });
  const before = await parseBuffer(bytes);
  const after = await parseBuffer(rewritten);
  assert.equal(before.format.sampleRate, after.format.sampleRate);
  assert.equal(after.common.artist, t.artist);
  assert.match(JSON.stringify(after.common.lyrics), /海风来信/);
  assert(bytes.subarray(-8000).equals(rewritten.subarray(-8000)));
});
