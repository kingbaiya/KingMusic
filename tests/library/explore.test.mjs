import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createRemote, directory } from '../../src/server/sync/remote-library.mjs';
import { createExplore, chartTracks } from '../../src/server/sources/explore.mjs';
import { createBuiltinSearch } from '../../src/server/sources/music-search.mjs';
import { onlineRecord } from '../../src/shared/library/collections.mjs';
import { alternateStreams } from '../../src/shared/library/listening.mjs';
import { selectRecording } from '../../vendor/any-listen/selectRecording.mjs';
const xml = (...names) =>
  '<?xml version="1.0"?><D:multistatus xmlns:D="DAV:">' +
  names
    .map(
      (href) =>
        '<D:response><D:href>' +
        href +
        '</D:href><D:propstat><D:prop><D:resourcetype>' +
        (href.endsWith('/') ? '<D:collection/>' : '') +
        '</D:resourcetype><D:getcontentlength>6</D:getcontentlength></D:prop><D:status>HTTP/1.1 200 OK</D:status></D:propstat></D:response>',
    )
    .join('') +
  '</D:multistatus>';
test('远程目录只读当前层，排除跨站、相对跳转、编码分隔符和 DTD', () => {
  const base = 'https://nas.example/Music/';
  const list = directory(
    xml(
      base,
      '/Music/',
      '/Music/中文/',
      '/Music/%E6%AD%8C.mp3',
      'https://evil.example/Music/a.mp3',
      '../a.mp3',
      '/Music/foo%2fbar.mp3',
      '/Music/%252e%252e',
      '/Music/folder/b.mp3',
    ),
    base,
  );
  assert.deepEqual(list.map((x) => x.name).sort(), ['中文', '歌.mp3']);
  assert.throws(() => directory('<!DOCTYPE x><x/>', base));
});
test('WebDAV 连接不接受公网上的明文口令和重定向', async () => {
  let calls = 0;
  const r = createRemote(async (u, o) => {
    calls++;
    assert.equal(o.redirect, 'manual');
    return new Response(null, { status: 302 });
  });
  for (const url of [
    'http://example.com/',
    'file:///c:/',
    'https://x:y@nas.example',
    'https://nas.example/?key=1',
  ])
    await assert.rejects(r.command({ op: 'connect', url }));
  assert.equal(calls, 0);
  await assert.rejects(
    r.command({ op: 'connect', url: 'https://nas.example/' }),
    /重定向/,
  );
  assert.equal(calls, 1);
});
async function serve(t, fn) {
  const server = http.createServer(fn);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.closeAllConnections();
    server.close();
  });
  return 'http://127.0.0.1:' + server.address().port;
}
test('真实 HTTP 验证只读目录、中文文件、Range、LRC、刷新、断开与账号隔离', async (t) => {
  const remote = createRemote(),
    requests = [];
  const base = await serve(t, (req, res) => {
    requests.push(req.method);
    if (
      req.headers.authorization !==
      'Basic ' + Buffer.from('reader:test-secret').toString('base64')
    ) {
      res.writeHead(401);
      return res.end();
    }
    if (req.method === 'PROPFIND') {
      res.writeHead(207);
      return res.end(
        req.url === '/dav/'
          ? xml('/dav/', '/dav/Pop/')
          : xml(
              '/dav/Pop/',
              '/dav/Pop/歌手%20-%20歌.mp3',
              '/dav/Pop/歌手%20-%20歌.lrc',
              '/dav/Pop/a.txt',
            ),
      );
    }
    if (req.url.endsWith('.lrc')) return res.end('[00:01.00]歌词测试');
    assert.equal(decodeURIComponent(req.url), '/dav/Pop/歌手 - 歌.mp3');
    assert.equal(req.headers.range, 'bytes=1-3');
    res.writeHead(206, { 'Content-Range': 'bytes 1-3/6', 'Content-Length': 3 });
    res.end('bcd');
  });
  const view = await remote.command({
    op: 'connect',
    url: base + '/dav',
    username: 'reader',
    password: 'test-secret',
  });
  assert.ok(!JSON.stringify(view).includes('test-secret'));
  assert.equal(view.folders.length, 1);
  const list = await remote.command({ op: 'open', id: view.folders[0].id });
  assert.equal(list.songs.length, 1);
  const song = list.songs[0],
    id = song.sourceId;
  assert.equal(song.artist, '歌手');
  assert.equal(song.title, '歌');
  assert.equal(onlineRecord(song).id, song.id);
  assert.match((await remote.lyrics(id)).text, /歌词测试/);
  const proxy = await serve(t, (req, res) =>
    remote.serve(req, res, id).catch((e) => {
      res.writeHead(e.status || 500);
      res.end();
    }),
  );
  const r = await fetch(proxy, { headers: { Range: 'bytes=1-3' } });
  assert.equal(r.status, 206);
  assert.equal(r.headers.get('content-range'), 'bytes 1-3/6');
  assert.equal(await r.text(), 'bcd');
  assert.equal((await remote.command({ op: 'refresh' })).songs[0].sourceId, id);
  await remote.command({ op: 'disconnect' });
  assert.throws(() => remote.resolve(id));
  assert.deepEqual(requests, [
    'PROPFIND',
    'PROPFIND',
    'GET',
    'GET',
    'PROPFIND',
  ]);
  assert.equal(
    (
      await alternateStreams({ ...song, duration: 180 }, () =>
        assert.fail('不可外发文件信息'),
      ).next()
    ).done,
    true,
  );
});
test('内置双目录并发查找、去重、缓存及单路失败回退', async () => {
  let calls = 0;
  const run = createBuiltinSearch(async (url) => {
    calls++;
    const extra = url.includes('/cloudsearch/');
    if (!extra && url.includes('fail')) throw Error('network');
    return Response.json({
      code: 200,
      result: {
        songs: (extra ? [1, 2] : [1]).map((id) => ({
          id,
          name: '歌',
          ar: [{ name: '歌手' }],
          al: { name: '专辑' },
          dt: 111000,
        })),
      },
    });
  });
  const req = { key: 'netease', term: '歌' };
  assert.equal((await run(req)).rows.length, 2);
  assert.equal((await run(req)).rows[0].duration, 111);
  assert.equal(calls, 2);
  const fallback = createBuiltinSearch(async (url) => {
    if (!url.includes('/cloudsearch/')) throw Error();
    return Response.json({
      code: 200,
      result: {
        songs: [{ id: 1, name: '天后', ar: [{ name: '陈势安' }], dt: 200000 }],
      },
    });
  });
  assert.equal(
    (await fallback({ ...req, term: 'fail' })).rows[0].artist,
    '陈势安',
  );
});
test('榜单只允许登记的平台和榜单编号，数据缓存同请求', async () => {
  let n = 0;
  const api = createExplore(null, async (url) => {
    n++;
    assert.match(url, /id=16&/);
    return Response.json({
      musiclist: [
        {
          id: '1',
          name: '测试',
          artist: '合唱',
          duration: 31,
          song_duration: 241,
        },
      ],
    });
  });
  const q = { op: 'chart', key: 'kuwo', id: '16' };
  for (const id of ['99', 'x', '1&other=xxx'])
    await assert.rejects(api({ ...q, id }));
  const [a, b] = await Promise.all([api(q), api(q)]);
  assert.equal(n, 1);
  assert.equal(a, b);
  assert.equal(a.songs[0].duration, 241);
});
test('酷狗榜单仅解析 JSON 数据，不执行网页脚本', () => {
  const hash = 'A'.repeat(32);
  const [kg] = chartTracks(
    'kugou',
    'global.features = ' +
      JSON.stringify([
        { Hash: hash, FileName: '歌手 - 歌', timeLen: 246, album_id: 3 },
      ]) +
      ';\nthrow Error()',
  );
  assert.equal(kg.sourceId, hash);
  assert.equal(kg.artist, '歌手');
});
test('Any Listen 候选排序排除现场版、时长错误', () => {
  const target = {
    name: '天后',
    singer: '陈势安',
    albumName: '天后',
    interval: '4:00',
  };
  const item = { ...target, meta: { albumName: '天后' } };
  assert.equal(
    selectRecording(target, {
      list: [
        { ...item, interval: '4:18' },
        { ...item, name: '天后 Live' },
        item,
      ],
    }),
    item,
  );
});

import {
  lyricSources,
  rememberMatches,
  resolvePlayback,
} from '../../src/shared/library/listening.mjs';
import { lyricsQuery } from '../../src/client/state/queries.mjs';
test('只给已确认的同版候选补歌词，保留纯音乐标记，曲库文件不会发给平台', async () => {
  const track = {
    key: 'netease',
    sourceId: '771',
    id: 'net-771',
    title: '天后',
    artist: '陈势安',
    duration: 285,
    album: '天后',
    online: true,
  };
  const row = { ...track, key: 'kuwo', id: '429', online: false };
  rememberMatches(track, { ...track, items: [row] });
  const ids = lyricSources(track, track);
  assert.deepEqual(ids, ['kw-429']);
  assert.deepEqual(lyricSources({ ...track, key: 'webdav' }, track), []);
  assert.deepEqual(lyricSources({ ...track, duration: 292 }, track), []);
  const calls = [];
  const q = lyricsQuery(
    async (url) => {
      calls.push(url);
      return { text: url.endsWith('429') ? '[00:01.00]歌词' : '' };
    },
    track.id,
    false,
    1,
    ids,
  );
  const result = await q.queryFn({});
  assert.match(result.text, /歌词/);
  assert.deepEqual(calls, ['/lyrics/net-771', '/lyrics/kw-429']);
  const silent = await lyricsQuery(
    async (url) => {
      assert.equal(url, '/lyrics/net-771');
      return { text: '', instrumental: true };
    },
    track.id,
    false,
    1,
    ids,
  ).queryFn({});
  assert.equal(silent.instrumental, true);
});
test('单人歌曲带歌手检索到无关结果时按标题再查，回验歌手和时长', async () => {
  const group = {
    title: '测试',
    artist: '乙',
    duration: 210,
    album: '同名',
    items: [
      {
        title: '测试',
        artist: '乙',
        duration: 210,
        album: '同名',
        key: 'netease',
        id: '12',
      },
    ],
  };
  const calls = [];
  const r = await resolvePlayback(
    group,
    async (url, b) => {
      if (url === '/route-pool') return { order: ['netease', 'kuwo'] };
      if (url === '/music-search') {
        calls.push(b.term);
        return {
          rows: [
            {
              key: 'kuwo',
              id: '123',
              artist: b.term === '测试' ? '乙' : '甲',
              title: '测试',
              album: '同名',
              duration: 210,
            },
          ],
        };
      }
      if (b.key !== 'kuwo') throw Error('没有音频');
      return {
        track: {
          ...group.items[0],
          key: 'kuwo',
          online: true,
          id: 'kw-123',
          sourceId: '123',
        },
      };
    },
    null,
    { nativeOnly: true, usePool: true },
  );
  assert.equal(r.id, 'kw-123');
  assert.deepEqual(calls, ['测试 乙', '测试']);
});
