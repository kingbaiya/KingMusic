import test from 'node:test';
import assert from 'node:assert/strict';
import { createStreaming } from '../../src/server/sources/streaming.mjs';
import { decodeResults } from '../../src/server/sources/music-search.mjs';
import { resolveSource, resolvePlayback, isCurrent } from '../../src/shared/library/listening.mjs';
const hash = 'A'.repeat(32),
  url = 'https://sharefs.kugou.com/demo.mp3',
  check = { op: 'check', key: 'kugou', id: hash };
function search(change = {}) {
  return decodeResults(
    'kugou',
    JSON.stringify({
      status: 1,
      data: {
        lists: [
          {
            MixSongID: 123,
            SongName: '星河 (Live)',
            SingerName: '乐队',
            AlbumName: '星河',
            AlbumID: 32,
            FileHash: hash.toLowerCase(),
            Duration: 244,
            PayType: 0,
            Privilege: 0,
            ...change,
          },
        ],
      },
    }),
  ).rows[0];
}
function setup(change = {}, headers = {}) {
  const calls = [];
  const st = createStreaming(async (path, init) => {
    calls.push(path);
    assert.equal(init.redirect, 'error');
    if (
      path ===
      'https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=' + hash
    )
      return Response.json({
        hash,
        url,
        privilege: 0,
        pay_type: 0,
        '128privilege': 0,
        status: 1,
        errcode: 0,
        fail_process: 0,
        extName: 'mp3',
        timeLength: 244,
        bitRate: 128,
        fileSize: 3911884,
        singerName: '乐队',
        songName: '星河',
        fileName: '乐队 - 星河 (Live)',
        albumid: 32,
        album_img: 'http://imge.kugou.com/stdmusic/{size}/20260101/123.jpg',
        ...change,
      });
    assert.equal(path, url);
    assert.equal(init.headers.Range, 'bytes=0-511');
    return new Response(Buffer.from('ID3'), {
      status: 206,
      headers: {
        'content-type': 'audio/mpeg',
        'content-range': 'bytes 0-511/3911884',
        'access-control-allow-origin': '*',
        ...headers,
      },
    });
  });
  return { st, calls };
}
test('酷狗保留现场版名称，按文件标识播放和识别当前曲目，队列不含临时地址', async () => {
  const { st, calls } = setup(),
    t = search(),
    group = { ...t, items: [t] };
  const track = await resolvePlayback(group, async (path, b) => {
    assert.equal(path, '/online');
    assert.deepEqual(b, check);
    return st.command(b);
  });
  assert.equal(track.album, '星河');
  assert.equal(track.title, t.title);
  assert.equal(track.id, 'kg-' + hash);
  assert.equal(
    track.cover,
    'https://imge.kugou.com/stdmusic/400/20260101/123.jpg',
  );
  assert.ok(!JSON.stringify(track).includes(url));
  assert.equal(isCurrent(group, track, null), true);
  assert.equal(
    isCurrent(
      { ...group, items: [{ ...t, hash: 'B'.repeat(32) }] },
      track,
      null,
    ),
    false,
  );
  assert.deepEqual(await st.command({ ...check, op: 'play' }), { url });
  assert.equal(calls.length, 2);
});
test('酷狗不请求收费、权限不明、短片段或缺少有效文件标识的搜索结果', async () => {
  for (const delta of [
    { PayType: 1 },
    { Privilege: 8 },
    { Privilege: undefined },
    { Duration: 30 },
    { FileHash: '../test' },
  ]) {
    const t = search(delta);
    let calls = 0;
    await assert.rejects(
      resolveSource({ ...t, items: [t] }, 'kugou', () => {
        calls++;
      }),
    );
    assert.equal(calls, 0);
  }
});
test('酷狗服务校验权限、文件标识、长度、跨域和音源域名', async () => {
  for (const id of ['123', hash + '?x', null, 'https://example.org/']) {
    const { st, calls } = setup();
    await assert.rejects(st.command({ ...check, id }), { status: 400 });
    assert.equal(calls.length, 0);
  }
  for (const delta of [
    { pay_type: 3 },
    { privilege: 8 },
    { '128privilege': 1 },
    { fail_process: 1 },
    { hash: 'B'.repeat(32) },
    { timeLength: 30 },
    { fileSize: 512000 },
    { url: 'https://sharefs.kugou.com.example.org/a.mp3' },
    { url: 'https://admin@sharefs.kugou.com/a.mp3' },
    { url: 'http://sharefs.kugou.com/a.mp3' },
  ]) {
    const { st, calls } = setup(delta);
    await assert.rejects(st.command({ ...check, op: 'play' }), { status: 422 });
    assert.equal(calls.length, 1);
  }
  for (const headers of [
    { 'content-range': 'bytes 0-511/480000' },
    { 'access-control-allow-origin': '' },
    { 'content-type': 'text/html' },
  ]) {
    await assert.rejects(setup({}, headers).st.command(check), { status: 422 });
  }
});
test('QQ 搜索可以切到同一版本的酷狗免费音源', async () => {
  const t = search(),
    q = {
      title: t.title,
      artist: t.artist,
      album: '',
      key: 'qq',
      id: 'qq1',
      duration: 0,
      playerId: '314',
    };
  const { st } = setup();
  const result = await resolvePlayback(
    { ...q, items: [q] },
    async (path, b) => {
      if (path === '/qq-player') return { duration: 244 };
      if (path === '/music-search')
        return { rows: b.key === 'kugou' ? [t] : [] };
      return st.command(b);
    },
  );
  assert.equal(result.key, 'kugou');
  assert.equal(result.matchQQ, '314');
});
test('酷狗按文件标识查找在线 LRC，失败不影响听歌', async () => {
  const line = '[00:01.00]歌词测试';
  const st = createStreaming(async (path) =>
    path.includes('/search?')
      ? Response.json({
          status: 200,
          candidates: [{ id: '42', accesskey: 'test' }],
        })
      : Response.json({
          status: 200,
          fmt: 'lrc',
          charset: 'utf8',
          content: Buffer.from(line).toString('base64'),
        }),
  );
  assert.equal((await st.lyrics('kg-' + hash)).text, line);
  assert.equal(
    (await createStreaming(async () => Response.json({})).lyrics('kg-' + hash))
      .text,
    '',
  );
  await assert.rejects(st.lyrics('kg-../'), { status: 400 });
});
