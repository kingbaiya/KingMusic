import test from 'node:test';
import assert from 'node:assert/strict';
import { createStreaming } from '../../src/server/sources/streaming.mjs';
import { sameRecording } from '../../src/shared/library/discovery.mjs';
import { Deck } from '../../src/shared/playback/playback.mjs';

const check = { op: 'check', key: 'netease', id: '42' };
function mock({
  fee = 8,
  location = 'http://m1.music.126.net/demo.mp3',
  bytes = 'ID3mock',
  cors = '*',
  type = 'audio/mpeg',
} = {}) {
  const calls = [];
  const provider = createStreaming(async (url, options) => {
    calls.push({ url, options });
    if (url.includes('/detail/'))
      return Response.json({
        songs: [
          {
            id: 42,
            fee,
            status: 0,
            name: 'Song',
            artists: [{ name: 'A' }],
            album: {
              name: 'Album',
              picUrl: 'http://p1.music.126.net/demo.jpg',
            },
            duration: 120000,
          },
        ],
      });
    if (url.includes('/outer/'))
      return new Response(null, { status: 302, headers: { location } });
    if (url.includes('/lyric?'))
      return Response.json({ lrc: { lyric: '[00:01.00]One\n[00:02.00]Two' } });
    return new Response(bytes, {
      status: 206,
      headers: { 'content-type': type, 'access-control-allow-origin': cors },
    });
  });
  return { provider, calls };
}
test('核验公开流并升级 HTTPS，只在播放时返回短期链接', async () => {
  const { calls, provider } = mock();
  const [a, b] = await Promise.all([
    provider.command(check),
    provider.command(check),
  ]);
  assert.equal(a.url, undefined);
  assert.equal(a.track.id, 'net-42');
  assert.equal(a.track.duration, 120);
  assert.equal(b.track.cover, 'https://p1.music.126.net/demo.jpg');
  const played = await provider.command({ ...check, op: 'play' });
  assert.equal(played.url, 'https://m1.music.126.net/demo.mp3');
  assert.equal(calls.length, 3);
  assert.equal(calls[2].options.headers.Range, 'bytes=0-511');
  assert.ok(
    calls.every(
      (c) => c.url.startsWith('https://') && !c.options.headers?.Cookie,
    ),
  );
  assert.match((await provider.lyrics('net-42')).text, /One/);
});
test('需要付费、返回网页、跨域不允许或音频损坏的歌曲不启用播放', async () => {
  for (const setup of [
    { fee: 1 },
    { fee: 4 },
    { location: 'https://music.163.com/404' },
    { type: 'text/html' },
    { cors: 'null' },
    { bytes: 'not audio' },
  ]) {
    const { provider, calls } = mock(setup);
    await assert.rejects(provider.command(check), { status: 422 });
    if (setup.fee) assert.equal(calls.length, 1);
  }
});
test('拒绝其他域名、外部地址和非法歌曲编号', async () => {
  const { provider, calls } = mock({
    location: 'https://m1.music.126.net.invalid/track',
  });
  await assert.rejects(provider.command(check), { status: 422 });
  assert.equal(calls.length, 2);
  await assert.rejects(provider.command({ ...check, key: 'qq' }), {
    status: 400,
  });
  await assert.rejects(
    provider.command({ ...check, id: 'https://example.org/' }),
    { status: 400 },
  );
  await assert.rejects(provider.lyrics('net-42/other'));
  assert.equal(calls.length, 2);
});
test('同版查找考虑合唱歌手和录音版本，不能替换成翻唱或伴奏', () => {
  const t = { title: 'Song', artist: 'A、B', album: 'Album', duration: 220 };
  assert.ok(sameRecording(t, { ...t, artist: 'B & A', duration: 222 }));
  for (const diff of [
    { artist: 'A' },
    { artist: 'Cover' },
    { title: 'Song (伴奏)' },
    { title: 'Song (Live)' },
    { album: 'Remix' },
    { duration: 225 },
  ])
    assert.equal(sameRecording(t, { ...t, ...diff }), false);
});
test('在线曲目不预下载，暂停会取消迟到的音源解析', async (t) => {
  const deck = new Deck();
  const song = {
    id: 'net-42',
    online: true,
    sourceId: '42',
    key: 'netease',
    duration: 120,
  };
  const orig = globalThis.fetch;
  t.after(() => {
    globalThis.fetch = orig;
  });
  let calls = 0,
    signal;
  globalThis.fetch = (_url, init) => {
    calls++;
    signal = init.signal;
    return new Promise((_, reject) =>
      signal.addEventListener('abort', () => reject(Error('aborted'))),
    );
  };
  assert.equal(await deck.buffer(song), null);
  assert.equal(calls, 0);
  deck.init = async () => {};
  let errors = 0;
  deck.callbacks = { error: () => errors++ };
  const play = deck.play(song);
  await new Promise((resolve) => setImmediate(resolve));
  deck.pause();
  await play;
  assert.ok(signal.aborted);
  assert.equal(deck.running, false);
  assert.equal(errors, 0);
});
