import test from 'node:test';
import assert from 'node:assert/strict';
import { createStreaming } from '../../src/server/sources/streaming.mjs';
import { resolvePlayback } from '../../src/shared/library/listening.mjs';
const check = { key: 'kuwo', id: '294814', op: 'check' };
function mock({
  fee = {},
  link = 'https://kw-er.kuwo.cn/sample.mp3',
  size = 4543412,
} = {}) {
  const calls = [];
  const p = createStreaming(async (url, options) => {
    calls.push(url);
    if (url.startsWith('https://search.kuwo.cn/'))
      return Response.json({
        TOTAL: '1',
        abslist: [
          {
            MUSICRID: 'MUSIC_294814',
            SONGNAME: '故乡的原风景',
            ARTIST: '周永财',
            DURATION: '282',
            ONLINE: '1',
            payInfo: {
              cannotOnlinePlay: '0',
              listen_fragment: '0',
              paytagindex: { H: 1 },
              nplay: '000000000000',
              play: '0000',
              feeType: { album: '0' },
              ...fee,
            },
            minfo: 'level:h,bitrate:128,format:mp3,size:4.33Mb',
          },
        ],
      });
    if (url.startsWith('https://antiserver.kuwo.cn/'))
      return Response.json({ code: 200, url: link });
    if (url.startsWith('https://m.kuwo.cn/'))
      return Response.json({
        data: {
          songinfo: { musicrId: 'MUSIC_294814' },
          lrclist: [{ time: 62.3, lineLyric: '测试' }],
        },
      });
    assert.equal(options.redirect, 'error');
    assert.equal(options.headers.Range, 'bytes=0-511');
    return new Response('ID3demo', {
      status: 206,
      headers: {
        'content-range': 'bytes 0-511/' + size,
        'content-type': 'audio/mpeg',
      },
    });
  });
  return { p, calls };
}
test('酷我同平台免费直连，播放链接不进入队列，歌词保留时间', async () => {
  const { p, calls } = mock();
  const item = {
    ...check,
    artist: '周永财',
    title: '故乡的原风景',
    duration: 282,
  };
  const track = await resolvePlayback(
    { ...item, items: [item] },
    (path, body) => p.command(body),
  );
  assert.equal(track.id, 'kw-294814');
  assert.equal(track.key, 'kuwo');
  assert.equal(track.url, undefined);
  const { url } = await p.command({ ...check, op: 'play' });
  assert.equal(new URL(url).hostname, 'kw-er.kuwo.cn');
  assert.equal(calls.length, 3);
  assert.match((await p.lyrics(track.id)).text, /\[01:02.300\]测试/);
});
test('酷我排除试听、收费档位及权限不明的歌曲，不申请播放链接', async () => {
  for (const fee of [
    { nplay: '111111111111' },
    { play: '1111' },
    { listen_fragment: '1' },
    { feeType: { album: '1' } },
    { cannotOnlinePlay: '1' },
    { paytagindex: {} },
    { nplay: null },
  ]) {
    const { p, calls } = mock({ fee });
    await assert.rejects(p.command(check), { status: 422 });
    assert.equal(calls.length, 1);
  }
});

test('酷我只为明确免费且无需加密的版本标记下载', async () => {
  const free = {
    cannotDownload: '0',
    local_encrypt: '0',
    paytype: 0,
    feeType: { album: '0', vip: '0', song: '0' },
    limitfree: '0',
    down: '0000',
    download: '0000',
    ndown: '000000000000',
  };
  for (const fee of [
    free,
    { ...free, local_encrypt: '1' },
    { ...free, cannotDownload: '1' },
    { ...free, download: '1000' },
    {},
  ]) {
    const { p } = mock({ fee });
    const { track } = await p.command(check);
    assert.equal(
      track.downloadBytes,
      fee === free ? Math.round(4.33 * 1048576) : undefined,
    );
  }
});
test('酷我兼容已核验的标准 MP3 分发域名，仍验证文件长度与试听标志', async () => {
  for (const host of ['car-lv', 'other-lv', 'car-er', 'other-er']) {
    const link = 'https://' + host + '.kuwo.cn/demo.mp3';
    assert.equal((await mock({ link }).p.command(check)).track.sourceId, check.id);
    await assert.rejects(mock({ link, size: 180000 }).p.command(check), { status: 422 });
    await assert.rejects(mock({ link, fee: { listen_fragment: '1' } }).p.command(check), { status: 422 });
  }
});
test('酷我拒绝短片段、非 HTTPS 及错误域名', async () => {
  for (const opt of [
    { link: 'https://car-lv.kuwo.cn.fake.test/demo.mp3' },
    { link: 'https://other-lv.kuwo.cn/demo.ogg' },
    { size: 181521 },
    { link: 'https://kw-er.kuwo.cn.fake.test/demo.mp3' },
    { link: 'http://kw-er.kuwo.cn/demo.mp3' },
  ]) {
    const { p, calls } = mock(opt);
    await assert.rejects(p.command(check), { status: 422 });
    assert.equal(calls.length, opt.size ? 3 : 2);
  }
});
