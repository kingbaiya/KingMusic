import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearch, decodeResults } from '../../src/server/sources/music-search.mjs';
import { aggregate, mergeSearch } from '../../src/shared/library/discovery.mjs';
import { inspect } from '../../src/server/sources/source-health.mjs';
import {
  duplicateChecks,
  prioritizePlayable,
  resolvePlayback,
} from '../../src/shared/library/listening.mjs';

const song = { title: '天后', artist: '陈势安', album: '天后', duration: 285 };
const kw = {
  song: song.title,
  singer: song.artist,
  rid: 'MUSIC_548062',
  album: song.album,
  time: '285',
  url: 'https://invalid.test',
  free: true,
};
const net = {
  id: 72394,
  name: '天后',
  singers: [{ name: song.artist }],
  pay: false,
  url: 'https://invalid.test',
};
const mg = {
  contentId: '600913000009188929',
  song: song.title,
  singer: song.artist,
};
const list = (code, ...items) => ({ code, data: { items } });
test('社区按关键词分页搜索，固定 HTTPS 主机、不透传媒体链接或认证、同请求复用', async () => {
  const term = '天后&n=1 #';
  let calls = 0;
  const search = createSearch(async (url, opts) => {
    calls++;
    const u = new URL(url);
    assert.equal(u.origin, 'https://oiapi.net');
    assert.equal(u.pathname, '/api/Music_163');
    assert.deepEqual(
      [...u.searchParams],
      [
        ['name', term],
        ['page', '2'],
      ],
    );
    assert.equal(opts.redirect, 'error');
    assert.deepEqual(Object.keys(opts.headers), ['Accept']);
    return Response.json(
      list(
        0,
        ...Array.from({ length: 30 }, (_, i) => ({ ...net, id: net.id + i })),
      ),
    );
  });
  const query = { term, key: 'lx-netease', page: 2 };
  const [a, b] = await Promise.all([search(query), search(query)]);
  assert.equal(calls, 1);
  assert.equal(a, b);
  assert.equal(a.more, true);
  assert.equal(a.rows.length, 30);
  assert.deepEqual(a.rows[0], {
    key: 'netease',
    community: true,
    id: '72394',
    title: '天后',
    artist: song.artist,
    album: '',
    duration: 0,
  });
  await assert.rejects(search({ ...query, key: 'lx-mock' }), { status: 400 });
});
test('兼容两种列表结构，咪咕长编号必须保真，酷我去重及过滤异常项', () => {
  const k = decodeResults(
    'lx-kuwo',
    JSON.stringify({ code: 1, data: [kw, kw, { ...kw, rid: 'bad' }] }),
  );
  assert.deepEqual(k.rows, [
    { key: 'kuwo', ...song, id: '548062', community: true },
  ]);
  const m = decodeResults(
    'lx-migu',
    JSON.stringify(list(1, mg, { ...mg, contentId: Number(mg.contentId) })),
  );
  assert.equal(m.rows.length, 1);
  assert.equal(m.rows[0].id, mg.contentId);
  assert.throws(() =>
    decodeResults('lx-netease', JSON.stringify(list(1, net))),
  );
  assert.throws(() =>
    decodeResults(
      'lx-migu',
      JSON.stringify(list(1, { ...mg, contentId: Number(mg.contentId) })),
    ),
  );
});
test('同平台相同编号沿用原始元数据，保留社区独有项和同版备用编号', () => {
  const direct = {
    ...song,
    key: 'kuwo',
    id: '548062',
    original: true,
    heat: 1,
  };
  const rows = mergeSearch({
    kuwo: [
      direct,
      { ...direct, id: '1' },
      { ...direct, id: '2', title: '其他' },
    ],
    'lx-kuwo': [
      { ...direct, title: '搜索副标题', original: false },
      { ...direct, id: '3', title: '天后 (R&B)' },
    ],
  });
  assert.equal(rows.kuwo.length, 4);
  assert.equal(rows.kuwo[0].title, '天后');
  assert.equal(direct.community, undefined);
  const groups = aggregate(rows, [], song.title, 'community');
  assert.equal(groups.length, 2);
  assert.equal(groups[0].backups[0].id, '1');
  assert.deepEqual(groups[0].originalSources, ['kuwo']);
  assert.equal(aggregate(rows, [], song.title).length, 3);
  assert.equal(aggregate(rows, [], song.title, 'qq').length, 0);
});
test('最多预检三组，同等匹配时可播原唱靠前，短片段不加权', () => {
  const groups = aggregate(
    {
      kuwo: Array.from({ length: 7 }, (_, i) => ({
        ...song,
        id: String(i + 1),
        key: 'kuwo',
        community: true,
        album: 'album' + i,
        original: i < 4,
      })),
    },
    [],
    song.title,
  );
  assert.equal(duplicateChecks(groups).length, 3);
  const ranked = prioritizePlayable(
    groups,
    new Map([
      [groups[0].uid, { duration: 11 }],
      [groups[2].uid, { duration: 285 }],
      [groups[4].uid, { duration: 285 }],
    ]),
  );
  assert.deepEqual(
    ranked.slice(0, 5).map((x) => x.uid),
    ['kuwo:3', 'kuwo:2', 'kuwo:4', 'kuwo:1', 'kuwo:5'],
  );
});
test('社区网易云条目失败后能选择已校验同一编号的轻量线路', async () => {
  const item = { ...song, key: 'netease', id: '72394', community: true };
  const calls = [];
  const t = await resolvePlayback(
    { ...item, items: [item] },
    async (path, { key, id }) => {
      assert.equal(path, '/online');
      calls.push(key);
      if (key !== 'ql') throw Error('not available');
      return {
        track: {
          ...item,
          id: 'ql-' + id,
          sourceId: id,
          online: true,
          via: 'ql',
        },
      };
    },
    null,
    { nativeOnly: true },
  );
  assert.equal(t.via, 'ql');
  assert.deepEqual(calls, ['netease', 'ql']);
});
test('社区单路故障与错误歌手不影响其余搜索和每日检测', async () => {
  const request = async (url) => {
    if (url.includes('/Kuwo?')) return Response.json(list(1, kw));
    if (url.includes('/MiGu_Music?'))
      return Response.json(list(1, { ...mg, singer: '别人' }));
    if (url.includes('music.163.com'))
      return Response.json({
        code: 200,
        result: { songs: [{ ...net, artists: net.singers }] },
      });
    if (url.endsWith('/README.md'))
      return new Response(
        'https://raw.githubusercontent.com/pdone/lx-music-source/main/qdy/latest.js',
      );
    return new Response(null, { status: 503 });
  };
  const search = createSearch(request);
  const [a, b, c] = await Promise.allSettled(
    ['lx-netease', 'lx-kuwo', 'netease'].map((key) =>
      search({ key, term: '天后' }),
    ),
  );
  assert.equal(a.status, 'rejected');
  assert.equal(b.value.rows.length, 1);
  assert.equal(c.value.rows.length, 1);
  const report = await inspect(request, null, async () => ({}));
  assert.equal(report.search['lx-kuwo'].ok, true);
  assert.equal(report.search['lx-migu'].ok, false);
  assert.equal(report.search['lx-netease'].ok, false);
  assert.equal(report.search['lx-kuwo'].count, 1);
});
