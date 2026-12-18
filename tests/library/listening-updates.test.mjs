import test from 'node:test';
import assert from 'node:assert/strict';
import { planRoutes } from '../../src/shared/library/listening.mjs';
import { routeAdjustment, rememberStart } from '../../src/shared/sources/route-memory.mjs';
import { editions, updateHistory } from '../../src/client/search/search-tools.mjs';
import {
  preferredDownload,
  pendingTransfers,
  createTransfers,
} from '../../src/shared/transfers.mjs';
import { listeningTaste } from '../../src/client/discovery/curation.mjs';
import { playlistLink } from '../../src/shared/library/playlist-link.mjs';
import { syncTracks } from '../../src/client/library/playlist-files.mjs';

const song = {
  title: '海风',
  artist: '灯塔',
  id: 'net-76212',
  sourceId: '76212',
  key: 'netease',
  online: true,
  duration: 200,
};
const next = { ...song, id: 'net-76213', sourceId: '76213', title: '海岸' };
test('real playback misses demote one recording and expire or clear on success', () => {
  const item = { ...song, id: song.sourceId };
  rememberStart(song, false, 1);
  assert(routeAdjustment('netease', [item], {}, 10) > 0);
  assert.equal(routeAdjustment('netease', [next], {}, 10), 0);
  assert.equal(routeAdjustment('netease', [item], {}, 120001), 0);
  rememberStart(song, false);
  const group = { items: [item, { id: '74', key: 'kuwo' }] };
  const pool = { order: ['netease', 'kuwo'] };
  assert.equal(planRoutes(group, pool)[0], 'kuwo');
  rememberStart(song, true);
  assert.equal(planRoutes(group, pool)[0], 'netease');
  assert.equal(
    planRoutes(group, {
      ...pool,
      rows: [{ key: 'kuwo', starts: 5, played: 5 }],
    })[0],
    'kuwo',
  );
});
test('edition folding keeps the selected recording visible and preserves IDs', () => {
  const a = { uid: 1, title: '海风' },
    b = { uid: 2, title: '海风（Live）' },
    c = { uid: 3, title: '海岸' };
  const folded = editions([a, b, c], new Set(), b);
  assert.deepEqual(folded.rows, [b, c]);
  assert.deepEqual(
    editions([a, b, c], new Set([folded.heads.get(2).key]), b).rows,
    [b, a, c],
  );
  assert.equal(folded.heads.get(2).count, 2);
});
test('recent query terms are bounded, unique and exclude links and credentials', () => {
  let rows = [];
  for (let i = 0; i < 20; i++) rows = updateHistory(rows, 'Test' + i);
  rows = updateHistory(rows, ' test12 ');
  assert.equal(rows.length, 16);
  assert.equal(rows[0], 'test12');
  assert(!rows.includes('Test12'));
  for (const input of ['qmk-test', 'https://example.org', '>find', '  '])
    assert.deepEqual(updateHistory(rows, input), rows);
});
test('download preference preserves manual choice and resumed jobs omit signed URLs', () => {
  const a = { ...song, downloadBytes: 2000, url: 'sensitive' },
    b = { ...song, downloadBytes: 3100 };
  assert.equal(preferredDownload([a, b], 'best'), b);
  assert.equal(preferredDownload([b, a], 'small'), a);
  assert.equal(preferredDownload([a, b], 'first'), a);
  const saved = pendingTransfers([
    { input: a, source: a, state: 'saving' },
    { input: b, state: 'done' },
  ]);
  assert.equal(saved.length, 1);
  assert(!JSON.stringify(saved).includes('sensitive'));
  assert.equal(saved[0].input.sourceId, song.sourceId);
});
test('pause and resume a batch including the in-flight request without duplicate saves', async () => {
  const saved = [];
  let first = true;
  const manager = createTransfers({
    auto: false,
    notify: () => {},
    onTrack: (t) => saved.push(t.title),
    save: async (t, report, signal) => {
      if (first) {
        first = false;
        return new Promise((_, reject) =>
          signal.addEventListener('abort', () => reject(signal.reason), {
            once: true,
          }),
        );
      }
      return { track: t };
    },
  });
  const run = manager.add([song, next, song]);
  manager.pauseAll();
  await run;
  assert.deepEqual(
    manager.store.getState().jobs.map((j) => j.state),
    ['paused', 'paused'],
  );
  await manager.resumeAll();
  assert.deepEqual(saved, [song.title, next.title]);
});
test('completion, early skips and recency influence personalized picks', () => {
  const taste = (seconds, skipped = false, at = 0) =>
    listeningTaste([{ ...song, seconds, at, skipped }], 0);
  assert(taste(175)(song) > taste(45)(song));
  assert(taste(10, true)(song) < 0);
  assert(taste(175)(next) > 0);
  assert(taste(175)(song) > taste(175, false, -31 * 86400000)(song));
  assert.equal(taste(175, false, -91 * 86400000)(song), 0);
});
test('playlist sources only persist canonical service links', () => {
  assert.equal(
    playlistLink('https://music.163.com/#/playlist?id=123&token=foo'),
    'https://music.163.com/playlist?id=123',
  );
  assert.equal(
    playlistLink('https://y.qq.com/n/ryqq/playlist/987?user=foo'),
    'https://y.qq.com/n/ryqq/playlist/987',
  );
  assert.throws(() => playlistLink('https://example.org/playlist?id=12'));
});
test('incremental sync leaves existing order, same-recording duplicates and user removals intact', () => {
  const local = { ...song, id: 'file', online: false };
  const first = syncTracks([song, local], [song, next]);
  assert.deepEqual(first.rows, [song, local, next]);
  assert.equal(first.added, 1);
  assert.equal(syncTracks(first.rows, [song, next], first.seen).added, 0);
  assert.equal(syncTracks([local], [song, next], first.seen).added, 0);
  assert.throws(() => syncTracks([null], [song]));
  assert.throws(() => syncTracks([song], []));
});
