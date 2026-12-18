import test from 'node:test';
import assert from 'node:assert/strict';
import { createStreaming } from '../../src/server/sources/streaming.mjs';
import { Deck } from '../../src/shared/playback/playback.mjs';

const check = { op: 'check', key: 'migu', id: '600902000009525578' };
const location = 'https://freetyst.nf.migu.cn/audio.mp3?temporary=1';
function setup(
  change = {},
  link = location,
  range = 'bytes 0-511/3641721',
  bytes = 'ID3',
) {
  const song = {
    contentId: check.id,
    copyrightId: '60084600193',
    resourceType: '2',
    validStatus: true,
    songName: '断桥残雪',
    singer: '许嵩',
    length: '00:03:47',
    vipType: '',
    chargeAuditions: '0',
    auditionsType: '00',
    needEncrypt: '0',
    isInDAlbum: '0',
    copyright: '1',
    showTag: [],
    lrcUrl: 'https://d.musicapp.migu.cn/data/test.lrc',
    albumImgs: [{ img: 'https://d.musicapp.migu.cn/data/test.webp' }],
    newRateFormats: [
      {
        resourceType: '2',
        formatType: 'PQ',
        size: '3641721',
        fileType: 'mp3',
        showTagNew: [],
      },
    ],
    ...change,
  };
  const calls = [];
  const api = createStreaming(async (url, options) => {
    calls.push({ url, options });
    if (url.includes('resourceinfo.do'))
      return Response.json({ code: '000000', resource: [song] });
    if (url.includes('listenSong.do'))
      return link
        ? new Response(null, { status: 302, headers: { location: link } })
        : Response.json({ code: '200002' });
    if (url.endsWith('test.lrc')) return new Response('[00:03.00]测试歌词');
    return new Response(bytes, {
      status: 206,
      headers: { 'content-type': 'audio/mpeg', 'content-range': range },
    });
  });
  return { api, calls };
}
test('咪咕仅向播放器返回短期地址，检查结果与歌词中不包含地址', async () => {
  const { api, calls } = setup();
  const [{ track }, checked] = await Promise.all([
    api.command(check),
    api.command(check),
  ]);
  assert.equal(track.id, 'mg-' + check.id);
  assert.equal(track.duration, 227);
  assert.ok(!JSON.stringify(checked).includes('temporary'));
  assert.equal((await api.command({ ...check, op: 'play' })).url, location);
  assert.equal(calls.length, 3);
  assert.equal(calls[2].options.headers.Range, 'bytes=0-511');
  assert.equal(new URL(calls[1].url).searchParams.get('toneFlag'), 'PQ');
  assert.match((await api.lyrics(track.id)).text, /测试歌词/);
  assert.ok(
    calls.every(
      (c) => !c.options.headers?.cookie && !c.options.headers?.Authorization,
    ),
  );
});
test('会员、试听、下架、不明音质或错误曲号一律不请求播放地址', async () => {
  for (const change of [
    { vipType: '1' },
    { chargeAuditions: '1' },
    { validStatus: false },
    { contentId: '1' },
    { auditionsType: '04' },
    { needEncrypt: '1' },
    { isInDAlbum: '1' },
    { newRateFormats: [] },
    { showTag: ['vip'] },
  ]) {
    const { api, calls } = setup(change);
    await assert.rejects(api.command(check), { status: 422 });
    assert.equal(calls.length, 1);
  }
  const { api, calls } = setup();
  await assert.rejects(api.command({ ...check, id: '1&url=evil' }), {
    status: 400,
  });
  assert.equal(calls.length, 0);
});
test('不接受外站跳转、试听片段、坏音频、未发放的地址', async () => {
  for (const args of [
    [{}, 'https://freetyst.nf.migu.cn.example.com/song.mp3'],
    [{}, null],
    [{}, location, 'bytes 0-511/300000'],
    [{}, location, undefined, 'bad'],
  ]) {
    const { api, calls } = setup(...args);
    await assert.rejects(api.command(check), { status: 422 });
    assert.ok(!calls.some((c) => c.url.includes('example.com')));
  }
});
test('咪咕使用浏览器音频直接播放，音量、进度、暂停及资源清理正常', async (t) => {
  const old = globalThis.Audio,
    originalFetch = globalThis.fetch;
  t.after(() => {
    globalThis.Audio = old;
    globalThis.fetch = originalFetch;
  });
  globalThis.Audio = class {
    async play() {
      this.started = true;
    }
    pause() {
      this.paused = true;
    }
    removeAttribute() {
      delete this.src;
    }
    load() {}
  };
  globalThis.fetch = async () => Response.json({ url: location });
  const deck = new Deck();
  deck.init = async () => {};
  const { track } = await setup().api.command(check);
  await deck.play(track, 9);
  const { el } = deck.current;
  assert.equal(el.crossOrigin, undefined);
  assert.equal(el.currentTime, 9);
  assert.equal(el.src, location);
  deck.setVolume(0.23);
  assert.equal(el.volume, 0.23);
  deck.seek(101);
  assert.equal(el.currentTime, 101);
  deck.pause();
  assert.equal(deck.time, 101);
  assert.equal(el.paused, true);
  assert.equal(el.src, undefined);
});
