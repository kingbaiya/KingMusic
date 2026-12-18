import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoutePool } from '../../src/server/sources/route-pool.mjs';
import {
  resolvePlayback,
  planRoutes,
  alternateStreams,
  verifyMatch,
} from '../../src/shared/library/listening.mjs';
import { createStreaming } from '../../src/server/sources/streaming.mjs';
import { onlineRecord } from '../../src/shared/library/collections.mjs';
import { Deck } from '../../src/shared/playback/playback.mjs';
import { inspect } from '../../src/server/sources/source-health.mjs';
const song = { title: '天后', artist: '陈势安', duration: 285, album: '天后' };
const item = { ...song, key: 'kuwo', id: '548062' };
const group = { ...song, items: [item] };
const track = {
  ...song,
  key: 'kuwo',
  online: true,
  id: 'kw-548062',
  sourceId: '548062',
};
const backup = { ...track, id: 'sy-548062', via: 'sy' };
test('按校验率、实播与耗时调度，连续失败暂时降权，可恢复，历史窗口有限', () => {
  let now = 2,
    store;
  const opts = {
    clock: () => now,
    get: () => store,
    put: (_, v) => (store = structuredClone(v)),
    report: () => ({
      at: 1,
      samples: { sy: { ok: true, ms: 20 }, kuwo: { ok: true, ms: 400 } },
    }),
  };
  const p = createRoutePool(opts);
  const order = () => planRoutes(group, p.status());
  assert.equal(order()[0], 'sy');
  for (let i = 0; i < 3; i++)
    p.command({ op: 'start', key: 'sy', ms: 500, ok: false });
  assert.equal(order().at(-1), 'sy');
  now += 120001;
  assert.equal(order()[0], 'kuwo');
  for (let i = 0; i < 32; i++) p.observe('sy', true, 200);
  const saved = createRoutePool(opts)
    .status()
    .rows.find((x) => x.key === 'sy');
  assert.equal(saved.passed, 24);
  assert.equal(saved.starts, 3);
  assert.throws(() =>
    p.command({ op: 'start', key: '__proto__', ok: true, ms: 10 }),
  );
  now += 8 * 86400000;
  assert.ok(p.status().rows.every((r) => r.checks === 0 && r.starts === 0));
});
test('按同版 ID 先后尝试溯音和原平台，预检失败也能回退', async () => {
  const calls = [];
  const pool = { order: ['qqDirect', 'sy', 'sy', 'unknown', 'kuwo'] };
  const request = async (path, b) => {
    if (path === '/route-pool') return pool;
    assert.equal(path, '/online');
    calls.push(b.key);
    return { track: b.key === 'sy' ? { ...backup, sourceId: 'wrong' } : track };
  };
  const result = await resolvePlayback(group, request, null, {
    nativeOnly: true,
    usePool: true,
  });
  assert.equal(result, track);
  assert.deepEqual(calls, ['sy', 'kuwo']);
  assert.equal(await verifyMatch(group, 'kuwo', request, null, pool), track);
  assert.deepEqual(calls, ['sy', 'kuwo', 'sy', 'kuwo']);
});
test('跨平台无结果时按社区目录补搜并回验真实歌曲，拒绝其他歌手和错版', async () => {
  const requests = [];
  const source = { ...song, key: 'migu', id: '600913000009188929' };
  const f = async (path, b) => {
    if (path === '/route-pool') return { order: ['sy', 'kuwo'] };
    requests.push(b.key);
    if (path === '/music-search')
      return { rows: b.key === 'lx-kuwo' ? [item] : [] };
    if (b.key === 'migu') throw Error('不可用');
    return { track: b.key === 'sy' ? { ...backup, artist: '其他' } : track };
  };
  const t = await resolvePlayback({ ...song, items: [source] }, f, null, {
    nativeOnly: true,
    usePool: true,
  });
  assert.equal(t.id, track.id);
  assert.deepEqual(requests, ['migu', 'kuwo', 'lx-kuwo', 'sy', 'kuwo']);
});
test('模拟主线路中途断流，调度器跳过故障线路，保持原队列身份及进度', async () => {
  const d = new Deck(),
    attempts = [],
    reports = [];
  d.init = async () => {};
  d.dispose = () => {};
  let interrupted;
  d.callbacks.interrupted = (t) => {
    interrupted = t.id;
  };
  d.callbacks.outcome = (t, ok) => reports.push([t.id, ok]);
  d.callbacks.alternates = (t, signal) =>
    alternateStreams(
      t,
      async (path, b) => {
        if (path === '/route-pool') return { order: ['kuwo', 'sy'] };
        assert.equal(b.key, 'sy');
        return { track: backup };
      },
      signal,
      true,
    );
  d.loadStream = async (t, from) => {
    attempts.push([t.id, from]);
    d.current = {
      el: { currentTime: from },
      track: t,
      ready: true,
      duration: t.duration,
    };
  };
  await d.play(track);
  d.current.el.currentTime = 62;
  await d.failed();
  assert.deepEqual(attempts, [
    ['kw-548062', 0],
    ['sy-548062', 62],
  ]);
  assert.equal(d.track, track);
  assert.equal(d.time, 62);
  assert.equal(interrupted, track.id);
  assert.deepEqual(reports, [
    ['kw-548062', true],
    ['sy-548062', true],
  ]);
});
test('切歌会取消聚合调度，不会继续尝试备用来源', async () => {
  const ctl = new AbortController();
  let calls = 0;
  await assert.rejects(
    resolvePlayback(
      group,
      async (path) => {
        if (path === '/route-pool') return { order: ['sy'] };
        calls++;
        ctl.abort();
        return { track: backup };
      },
      ctl.signal,
      { nativeOnly: true, usePool: true },
    ),
    { name: 'AbortError' },
  );
  assert.equal(calls, 1);
});
test('溯音只接受一致的酷我免费标准档位、编号及 CDN，收藏不持久化 URL', async () => {
  const check = { op: 'check', key: 'sy', id: '548062' };
  const mock = (delta = {}, trial = '0') =>
    createStreaming(async (url, opt) => {
      if (url.includes('search.kuwo.cn'))
        return Response.json({
          abslist: [
            {
              MUSICRID: 'MUSIC_548062',
              SONGNAME: song.title,
              ARTIST: song.artist,
              DURATION: 285,
              ONLINE: '1',
              minfo: 'level:h,bitrate:128,format:mp3,size:4.35Mb',
              payInfo: {
                cannotOnlinePlay: '0',
                listen_fragment: trial,
                paytagindex: { H: 1 },
                nplay: '000000000000',
                play: '0000',
                feeType: { album: '0' },
              },
            },
          ],
        });
      if (url.includes('oiapi.net')) {
        assert.equal(trial, '0');
        assert.equal(new URL(url).searchParams.get('br'), '7');
        return Response.json({
          code: 1,
          data: {
            id: '548062',
            rid: 'MUSIC_548062',
            time: 285,
            bitrate: 128,
            level: 'h',
            format: 'mp3',
            url: 'http://kw-lv.kuwo.cn/a.mp3',
            ...delta,
          },
        });
      }
      assert.equal(url, 'https://kw-lv.kuwo.cn/a.mp3');
      assert.equal(opt.redirect, 'error');
      return new Response('ID3demo', {
        status: 206,
        headers: {
          'content-type': 'audio/mpeg',
          'content-range': 'bytes 0-511/4560000',
        },
      });
    });
  const { track: t } = await mock().command(check);
  assert.equal(t.id, backup.id);
  assert.equal(t.downloadBytes, undefined);
  assert.equal(onlineRecord(t).via, 'sy');
  assert.equal(onlineRecord({ ...t, url: 'temporary' }).url, undefined);
  await assert.rejects(mock({}, '1').command(check));
  for (const d of [
    { id: 123 },
    { rid: 'MUSIC_2' },
    { level: 'ff' },
    { bitrate: 320 },
    { time: 30 },
    { url: 'https://kw-lv.kuwo.cn.evil.invalid/a.mp3' },
  ])
    await assert.rejects(mock(d).command(check));
});
test('目录变动按原始脚本摘要对比，临时断网保留基准', async () => {
  const prior = { rows: [{ key: 'old' }] };
  const probe = async () => ({});
  const read = (version) => async (url) => {
    if (url.endsWith('README.md'))
      return new Response(
        'https://raw.githubusercontent.com/pdone/lx-music-source/main/suyin/latest.js',
      );
    if (!version || url.endsWith('.json')) throw Error('offline');
    return new Response('/* @name ' + version + ' */throw Error()');
  };
  const first = await inspect(read('v1'), prior, probe);
  assert.deepEqual(first.added, ['suyin']);
  assert.deepEqual(first.removed, ['old']);
  const down = await inspect(read(''), first, probe);
  assert.deepEqual(down.revisions, first.revisions);
  const next = await inspect(read('v2'), down, probe);
  assert.deepEqual(next.changes, ['suyin']);
});

test('受限曲目计入可播覆盖率，不能触发故障降权', async () => {
  const pool = createRoutePool({
    get: () => null,
    put: () => {},
    report: () => null,
  });
  const initial = pool.status().rows.find((row) => row.key === 'sy');
  const api = createStreaming(
    async () => Response.json({ abslist: [] }),
    pool.observe,
  );
  for (const id of ['51', '52', '53'])
    await assert.rejects(api.command({ op: 'check', key: 'sy', id }), {
      status: 422,
    });
  const row = pool.status().rows.find((r) => r.key === 'sy');
  assert.equal(row.checks, 3);
  assert.equal(row.cooling, false);
  assert.equal(row.score, initial.score);
});
