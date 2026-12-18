import test from 'node:test';
import assert from 'node:assert/strict';
import { createSearch, decodeResults } from '../../src/server/sources/music-search.mjs';
import {
  aggregate,
  artistParts,
  searchLink,
  trackLink,
  sources,
} from '../../src/shared/library/discovery.mjs';

test('快捷搜索保留合唱分隔符，各自按歌手查询', () => {
  const credit = '甲、乙 / 丙&丁 feat. 戊/己';
  const parts = artistParts(credit);
  assert.deepEqual(
    parts.flatMap((p) => p.name || []),
    [...'甲乙丙丁戊己'],
  );
  assert.equal(parts.map((p) => p.name || p.text).join(''), credit);
  assert.deepEqual(artistParts('AC/DC'), [{ name: 'AC/DC' }]);
  assert.deepEqual(artistParts('未知歌手'), [{ text: '未知歌手' }]);
  assert.ok(!artistParts('a'.repeat(121))[0].name);
});

test('五个平台提取统一信息，不返回原始媒体字段', () => {
  const example = {
    netease: {
      code: 200,
      result: {
        songs: [
          {
            id: 42,
            name: '晴天',
            artists: [{ name: '周杰伦' }],
            album: { name: '叶惠美' },
            duration: 269000,
          },
        ],
      },
    },
    qq: {
      code: 0,
      data: {
        song: {
          count: 1,
          itemlist: [{ mid: 'a123', name: '晴天', singer: '周杰伦' }],
        },
      },
    },
    kugou: {
      status: 1,
      data: {
        lists: [
          {
            ID: 42,
            SongName: '<em>晴</em>天',
            SingerName: '周杰伦',
            AlbumName: '叶惠美',
            Duration: 269,
            AlbumID: '1',
            FileHash: 'a'.repeat(32),
          },
        ],
      },
    },
    kuwo: {
      abslist: [
        {
          MUSICRID: 'MUSIC_42',
          NAME: '晴天',
          ARTIST: '周杰伦',
          DURATION: '269',
          ALBUM: '叶惠美',
          TAG: 'hidden',
        },
      ],
    },
    migu: [
      {
        contentId: '1234',
        songName: '晴天',
        singerList: [{ name: '周杰伦' }],
        album: '叶惠美',
        duration: 269,
        audioFormats: ['hidden'],
      },
    ],
  };
  assert.equal(sources.length, 5);
  const results = {};
  for (const { key } of sources) {
    const { rows } = decodeResults(key, JSON.stringify(example[key]));
    assert.equal(rows[0].title, '晴天');
    assert.equal(rows[0].artist, '周杰伦');
    assert.ok(!JSON.stringify(rows).includes('hidden'));
    assert.ok(trackLink(rows[0]).startsWith('https://'));
    assert.ok(searchLink(key, 'a&b').includes('a%26b'));
    results[key] = rows;
  }
  const groups = aggregate(results, [], '晴天');
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 5);
  assert.equal(groups[0].duration, 269);
});
test('酷我单引号响应兼容英文撇号、转义字符和空格，不执行脚本', () => {
  const row = decodeResults(
    'kuwo',
    "{'abslist':[{'MUSICRID':'MUSIC_42','NAME':'Don\\'t&nbsp;Stop','ARTIST':'A&amp;B'}]}",
  ).rows[0];
  assert.equal(row.title, "Don't Stop");
  assert.equal(row.artist, 'A&B');
  assert.throws(() => decodeResults('kuwo', "{'abslist':eval('[]')}"));
  assert.throws(() => decodeResults('migu', '<html>'));
  assert.throws(() => decodeResults('qq', '{"code":500}'));
  assert.deepEqual(
    decodeResults('netease', '{"code":200,"result":{"songCount":0}}').rows,
    [],
  );
});
test('区分现场版、翻唱、时长与专辑冲突，避免误播和多首本地候选', () => {
  const local = {
    title: 'Song',
    artist: 'A、B',
    duration: 240,
    album: 'Album',
    id: 'local',
  };
  const item = { ...local, key: 'kuwo', id: 'one', artist: 'B & A' };
  const results = {
    kuwo: [
      item,
      item,
      { ...item, id: 'two', title: 'Song (Live)' },
      { ...item, id: 'three', artist: 'C' },
      { ...item, id: 'four', duration: 180 },
      { ...item, id: 'five', album: 'Live' },
    ],
    migu: [{ ...item, key: 'migu', id: '6', duration: 243 }],
  };
  const groups = aggregate(results, [local], 'Song');
  assert.equal(groups.length, 5);
  assert.equal(groups.filter((g) => g.local).length, 1);
  assert.equal(groups[0].items.length, 2);
  assert.equal(
    aggregate(results, [local, { ...local, id: 'other' }], 'Song').filter(
      (g) => g.local,
    ).length,
    0,
  );
  assert.equal(
    aggregate(results, [{ ...local, demo: 0 }], 'Song').filter((g) => g.local)
      .length,
    0,
  );
});
test('只请求指定源和关键词，重复查询共用请求与短时缓存', async () => {
  let calls = 0;
  const search = createSearch(async (url, init) => {
    calls++;
    assert.equal(new URL(url).hostname, 'music.163.com');
    assert.equal(new URL(url).searchParams.get('s'), '晴天&周杰伦');
    assert.equal(new URL(url).searchParams.get('offset'), '20');
    assert.equal(init.redirect, 'error');
    assert.ok(!url.includes('privateFile'));
    return Response.json({ code: 200, result: { songCount: 0 } });
  });
  const q = {
    term: '晴天&周杰伦',
    key: 'netease',
    page: 2,
    privateFile: 'privateFile',
  };
  await Promise.all([search(q), search(q)]);
  await search(q);
  assert.equal(calls, 1);
  for (const invalid of [
    { key: 'https://example.org' },
    { page: 21 },
    { term: ' ' },
    { term: 'a'.repeat(121) },
    { key: 'qq', page: 2 },
  ])
    await assert.rejects(search({ ...q, ...invalid }), { status: 400 });
  assert.equal(calls, 1);
});
test('超时、限流与超大响应只影响各自平台', async () => {
  const search = createSearch(async (url) => {
    if (url.includes('kugou.com')) return new Response('', { status: 429 });
    if (url.includes('kuwo.cn'))
      throw new DOMException('timeout', 'TimeoutError');
    if (url.includes('qq.com'))
      return new Response('bad', { headers: { 'Content-Length': '5000000' } });
    return Response.json([]);
  });
  await assert.rejects(search({ key: 'kugou', term: 'Song' }), /繁忙/);
  await assert.rejects(search({ key: 'kuwo', term: 'Song' }), /超时/);
  await assert.rejects(search({ key: 'qq', term: 'Song' }), /暂时/);
  assert.deepEqual((await search({ key: 'migu', term: 'Song' })).rows, []);
});
