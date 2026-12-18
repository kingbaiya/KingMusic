import test from 'node:test';
import assert from 'node:assert/strict';
import { catalog, inspect, period, createHealth } from '../../src/server/sources/source-health.mjs';
import { createStreaming } from '../../src/server/sources/streaming.mjs';
import { onlineRecord } from '../../src/shared/library/collections.mjs';
import { resolveSource } from '../../src/shared/library/listening.mjs';

const base = 'https://raw.githubusercontent.com/pdone/lx-music-source/';
const script = base + 'main/qdy/latest.js';
test('LX catalog accepts only direct, bounded names in the repository', () => {
  assert.deepEqual(
    catalog(
      [
        script,
        script,
        script + '?x',
        script.replace('qdy', '../qdy'),
        script.replace('qdy', 'b/x'),
        script.replace('raw.', 'fake.'),
      ].join('\r\n'),
    ),
    ['qdy'],
  );
  assert.throws(() => catalog('https://example.com/latest.js'));
  assert.throws(() =>
    catalog(
      Array.from({ length: 41 }, (_, i) => script.replace('qdy', 's' + i)).join(
        '\n',
      ),
    ),
  );
});
test('script data never runs, a stale proxy and failed sample stay distinct from upstream reports', async () => {
  const probe = async ({ key, id }) => ({
    track: { key, sourceId: id, via: key, online: key === 'ql' },
  });
  const r = await inspect(
    async (url, opt) => {
      assert.equal(opt.redirect, 'error');
      if (url.endsWith('README.md')) return new Response(script);
      if (url.endsWith('health-state.json'))
        return Response.json({
          updated_at: '2026-12-14 01:15',
          sources: { qdy: '失效' },
        });
      return new Response(
        '/* @name test */ throw Error("no")' + (url === script ? '' : ' '),
      );
    },
    null,
    probe,
  );
  assert.deepEqual(r.rows, [
    { key: 'qdy', raw: '可读', proxy: '内容不同', upstream: '失效' },
  ]);
  assert.deepEqual(r.tests, { ql: true, gd: false, qq: false });
  const partial = await inspect(
    async (url) =>
      url === script
        ? new Response('<html>@name</html>')
        : new Response(null, { status: 503 }),
    r,
    probe,
  );
  assert.equal(partial.warnings.length, 2);
  assert.equal(partial.rows[0].raw, '内容异常');
  assert.equal(partial.rows[0].proxy, 'HTTP 503');
  assert.equal(partial.upstreamAt, r.upstreamAt);
});
test('China 02:00 boundary, single flight, manual cooldown, persisted opt out and catch-up', async () => {
  let now = Date.parse('2026-12-14T17:50:00Z'),
    calls = 0,
    db = null;
  const make = () =>
    createHealth({
      clock: () => now,
      get: () => db,
      put: (key, v) => (db = v),
      inspectNow: async () => {
        calls++;
        return { rows: [] };
      },
    });
  const a = make();
  assert.equal(a.status().next, Date.parse('2026-12-14T18:00:00Z'));
  const first = a.start();
  assert.equal(first, a.start(true));
  await first;
  await a.start(true);
  await make().start();
  assert.equal(calls, 1);
  now += 60000;
  await a.start(true);
  assert.equal(calls, 2);
  const old = period(now);
  now += 9 * 60000;
  assert.equal(period(now), old + 1);
  await a.start();
  assert.equal(calls, 3);
  a.command({ op: 'auto', enabled: false });
  now += 86400000 * 3;
  const b = make();
  b.schedule();
  b.stop();
  assert.equal(b.status().next, null);
  assert.equal(calls, 3);
  b.command({ op: 'auto', enabled: true });
  await b.start();
  assert.equal(calls, 4);
  assert.throws(() => b.command({ op: 'url', url: 'https://example.com' }), {
    status: 400,
  });
});
function fixture({
  fee = 0,
  pl = 128000,
  wrong = false,
  url = 'http://m8.music.126.net/a.mp3',
  count = 4528631,
} = {}) {
  const calls = [];
  const api = createStreaming(async (path, opt) => {
    calls.push(path);
    if (path.includes('/api/song/detail'))
      return Response.json({
        songs: [
          {
            id: 42,
            fee,
            status: 0,
            name: 'Song',
            duration: 283000,
            artists: [{ name: 'Artist' }],
            album: { name: 'Album', picUrl: 'https://p1.music.126.net/a.jpg' },
            lMusic: { bitrate: 128000, size: 4528631 },
          },
        ],
      });
    if (path.includes('/api/v3/song/detail'))
      return Response.json({
        code: 200,
        songs: [{ id: 42, fee, l: { br: 128000, size: 4528631 } }],
        privileges: [{ id: 42, st: 0, fee, pl, playMaxbr: 128000 }],
      });
    if (path === 'https://metings.qjqq.cn/Song_V1') {
      assert.equal(opt.method, 'POST');
      assert.equal(opt.redirect, 'error');
      assert.equal(String(opt.body), 'url=42&level=standard&type=json');
      return Response.json({
        success: true,
        status: 200,
        data: { id: wrong ? 43 : 42, name: 'Song', level: 'standard', url },
      });
    }
    assert.equal(path, 'https://m8.music.126.net/a.mp3');
    assert.equal(opt.headers.Range, 'bytes=0-511');
    return new Response('ID3', {
      status: 206,
      headers: {
        'access-control-allow-origin': '*',
        'content-type': 'audio/mpeg',
        'content-range': 'bytes 0-511/' + count,
      },
    });
  });
  return { api, calls };
}
test('QingLiang maps to the original NetEase recording and preserves the route without a URL or download', async () => {
  const { api } = fixture();
  const t = await resolveSource(
    {
      title: 'Song',
      artist: 'Artist',
      duration: 283,
      album: 'Album',
      items: [{ id: '42', key: 'netease', title: 'Song', artist: 'Artist' }],
    },
    'ql',
    (_, b) => api.command(b),
  );
  assert.equal(t.id, 'ql-42');
  assert.equal(t.downloadBytes, undefined);
  assert.equal(t.url, undefined);
  assert.equal(onlineRecord(t).via, 'ql');
  assert.equal(
    (await api.command({ key: 'ql', op: 'play', id: '42' })).url,
    'https://m8.music.126.net/a.mp3',
  );
});
test('QingLiang rejects restricted, mismatched or truncated media and untrusted redirects', async () => {
  for (const opt of [
    { fee: 8 },
    { pl: 0 },
    { wrong: true },
    { url: 'https://m8.music.126.net.invalid/a.mp3' },
    { count: 11000 },
  ]) {
    const { api, calls } = fixture(opt);
    await assert.rejects(api.command({ key: 'ql', op: 'check', id: '42' }), {
      status: 422,
    });
    if (opt.fee || opt.pl === 0)
      assert.ok(calls.every((url) => url.startsWith('https://music.163.com/')));
    if (opt.url || opt.wrong) assert.equal(calls.length, 3);
  }
});
