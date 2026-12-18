import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createStreaming } from '../../src/server/sources/streaming.mjs';
import { onlineRecord } from '../../src/shared/library/collections.mjs';
import { resolvePlayback, resolveSource } from '../../src/shared/library/listening.mjs';
const id = '001al98243E0Lx',
  media = '003w8lu30dpi68',
  url =
    'https://isure6.stream.qqmusic.qq.com/C600' + media + '.m4a?temporary=1';
const base = { key: 'qq', id, op: 'check' };
const group = { title: '星星', artist: 'CMJ', duration: 0, album: '' };
const target = {
  ...group,
  items: [{ ...group, key: 'qq', id, playerId: '31' }],
};
function fixture({
  song = {},
  file = {},
  link = url,
  head = {},
  signature = 'ftyp',
  fee = 8,
} = {}) {
  const calls = [];
  const st = createStreaming(async (path, opt) => {
    calls.push(path);
    assert.equal(opt.redirect, 'error');
    assert.ok(!opt.headers?.Cookie && !opt.headers?.Authorization);
    const u = new URL(path);
    if (u.host === 'u.y.qq.com')
      return Response.json({
        code: 0,
        info: {
          code: 0,
          data: {
            track_info: {
              id: 31,
              mid: id,
              status: 0,
              pay: { pay_play: 0 },
              title: '星星',
              interval: 220,
              file: {
                size_try: 0,
                size_192aac: 5344819,
                media_mid: media,
                ...file,
              },
              singer: [{ name: 'CMJ' }],
              album: { mid: media, name: '星星' },
              ...song,
            },
          },
        },
      });
    if (u.host === 'api.xunhuisi.store') {
      assert.deepEqual(
        [...u.searchParams],
        [
          ['mid', id],
          ['type', 'json'],
        ],
      );
      return Response.json({
        code: 200,
        link: 'https://y.qq.com/n/ryqq/songDetail/' + id,
        music_url: link,
      });
    }
    if (u.host === 'music.163.com')
      return Response.json({
        songs: [
          {
            id: 42,
            status: 0,
            fee,
            name: '星星',
            duration: 220000,
            artists: [{ name: 'CMJ' }],
            lMusic: { size: 3529773, bitrate: 128000 },
          },
        ],
      });
    if (u.host === 'music-api.gdstudio.xyz')
      return Response.json({
        url: 'https://m701.music.126.net/track.mp3',
        size: 3529773,
        br: 128,
      });
    assert.equal(opt.headers.Range, 'bytes=0-511');
    const gd = u.host === 'm701.music.126.net';
    return new Response(gd ? 'ID3' : '0000' + signature, {
      status: 206,
      headers: {
        'content-type': gd ? 'audio/mpeg' : 'audio/mp4',
        'content-range': 'bytes 0-511/' + (gd ? 3529773 : 5344819),
        'access-control-allow-origin': '*',
        ...head,
      },
    });
  });
  return { st, calls };
}
test('QQ 搜索先用轻量直连，收藏和队列不持有临时链接', async () => {
  const { st, calls } = fixture();
  const a = await resolvePlayback(target, (path, b) => {
    assert.equal(path, '/online');
    return st.command(b);
  });
  assert.equal(a.online, true);
  assert.equal(a.key, 'qq');
  assert.equal(a.playerId, '31');
  assert.equal(a.id, 'qq-' + id);
  const saved = onlineRecord(a);
  assert.equal(saved.id, a.id);
  assert.equal(saved.playerId, '31');
  assert.ok(!JSON.stringify(saved).includes('temporary'));
  assert.equal((await st.command({ ...base, op: 'play' })).url, url);
  assert.equal(calls.length, 3);
});
test('QQ 付费、权限缺失、版本错误、试听不向第三方发送编号，保留官方播放器', async () => {
  for (const opt of [
    { song: { pay: { pay_play: 1 } } },
    { song: { pay: null } },
    { song: { mid: 'invalid' } },
    { file: { size_try: 432000 } },
    { song: { interval: 30 } },
    { song: { status: 1 } },
  ]) {
    const { st, calls } = fixture(opt);
    const x = await resolvePlayback(target, (path, b) =>
      path === '/online'
        ? st.command(b)
        : path === '/qq-player'
          ? { duration: 220 }
          : { rows: [] },
    );
    assert.equal(x.online, undefined);
    assert.equal(x.playerId, '31');
    assert.equal(calls.length, 1);
  }
});
test('QQ 不使用任意域名、错误媒体编号、损坏或不完整的音频', async () => {
  for (const link of [
    url.replace('.com/', '.com.evil.test/'),
    url.replace(media, id),
    url.replace('https:', 'http:'),
    url.replace('isure6', 'user@isure6'),
    'file:///tmp/a.m4a',
  ]) {
    const { st, calls } = fixture({ link });
    await assert.rejects(st.command(base), { status: 422 });
    assert.equal(calls.length, 2);
  }
  for (const opt of [
    { head: { 'content-range': 'bytes 0-511/3100' } },
    { signature: 'HTML' },
    { head: { 'access-control-allow-origin': 'null' } },
  ])
    await assert.rejects(fixture(opt).st.command(base), { status: 422 });
});
test('GD 备用线路单独选择、收藏和缓存，严格校验网易云公开标准音源', async () => {
  const { st, calls } = fixture();
  const a = await resolveSource(
    { ...group, items: [{ ...group, key: 'netease', id: '42' }] },
    'gd',
    (path, b) => st.command(b),
  );
  assert.equal(a.id, 'gd-42');
  assert.equal(onlineRecord(a).via, 'gd');
  assert.equal(a.key, 'netease');
  const b = { op: 'play', key: 'gd', id: '42' };
  assert.equal(
    (await st.command(b)).url,
    'https://m701.music.126.net/track.mp3',
  );
  assert.equal(calls.length, 3);
  const denied = fixture({ fee: 1 });
  await assert.rejects(denied.st.command(b), { status: 422 });
  assert.equal(denied.calls.length, 1);
  await assert.rejects(
    fixture({ head: { 'content-range': 'bytes 0-511/3500000' } }).st.command(b),
    { status: 422 },
  );
});

test('QQ 播放许可和下载许可独立判断', async () => {
  const free = {
    pay_play: 0,
    pay_down: 0,
    pay_month: 0,
    price_track: 0,
    price_album: 0,
    time_free: 0,
  };
  for (const pay of [
    free,
    { ...free, pay_down: 1 },
    { ...free, time_free: 1 },
    { pay_play: 0 },
  ]) {
    const { st } = fixture({ song: { pay } });
    const { track } = await st.command(base);
    assert.equal(track.downloadBytes, pay === free ? 5344819 : undefined);
  }
});
