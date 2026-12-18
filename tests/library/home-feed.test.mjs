import test from 'node:test';
import assert from 'node:assert/strict';
import { QueryClient } from '@tanstack/react-query';
import { chinaDay, homeFeedQuery, dailyKey } from '../../src/client/discovery/home-feed.mjs';

test('daily recommendations roll over at midnight in China', () => {
  assert.equal(chinaDay(Date.parse('2026-12-31T15:59:59Z')), '2026-12-31');
  assert.equal(chinaDay(Date.parse('2026-12-31T16:00:00Z')), '2027-01-01');
});

test('home reads both lists without importing, caches across navigation and resets only personal data on account change', async (t) => {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  t.after(() => cache.clear());
  const calls = [];
  const request = async (path, body) => {
    assert.equal(path, '/playlist-import');
    calls.push(body);
    return { songs: [{ id: 'net-123' }, { id: 'net-456' }] };
  };
  const read = (daily, day = '2026-12-15') =>
    cache.fetchQuery(homeFeedQuery(request, daily, day));
  const [rec, chart] = await Promise.all([read(true), read(false)]);
  assert.deepEqual(calls, [
    { op: 'daily' },
    { op: 'link', key: 'netease', input: '3778678' },
  ]);
  assert.equal(await read(true), rec);
  assert.equal(await read(false), chart);
  assert.equal(calls.length, 2);
  await cache.resetQueries({ queryKey: dailyKey });
  assert.equal(await read(false), chart);
  await read(true);
  await read(true, '2026-12-16');
  assert.equal(calls.length, 4);
});

test('the public chart is independent of an unavailable or empty daily list', async (t) => {
  const cache = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  t.after(() => cache.clear());
  const request = async (_, body) => ({
    songs: body.op === 'daily' ? [] : [{ id: 'net-42' }],
  });
  await assert.rejects(
    cache.fetchQuery(homeFeedQuery(request, true, '2026-12-15')),
    /暂未返回/,
  );
  assert.deepEqual(await cache.fetchQuery(homeFeedQuery(request, false)), [
    { id: 'net-42' },
  ]);
});
