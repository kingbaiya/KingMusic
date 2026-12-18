import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregate } from '../../src/shared/library/discovery.mjs';
import { decodeResults } from '../../src/server/sources/music-search.mjs';

const song = (id, artist, changes = {}) => ({
  key: 'kuwo',
  id,
  title: '歌',
  artist,
  duration: 234,
  album: '唱片',
  ...changes,
});
const list = [
  song('1', '翻唱甲', { heat: 0.18 }),
  song('2', '翻唱乙', { heat: 0.99 }),
  song('3', '原作者', { original: true, heat: 0.12 }),
  song('4', '翻唱丙', { original: true, title: '歌 (Live)', heat: 0.27 }),
  song('5', '其他', { original: true, title: '歌的故事', heat: 0.99 }),
];

test('同名歌曲优先平台标注原唱，其余按热度，不能用无关原唱压过准确结果', () => {
  const g = aggregate({ kuwo: list }, [], '歌');
  assert.equal(g[0].artist, '原作者');
  assert.deepEqual(g[0].originalSources, ['kuwo']);
  assert.equal(g[1].artist, '翻唱乙');
  assert.equal(g.at(-1).title, '歌的故事');
  assert.deepEqual(g.find((x) => x.artist === '翻唱丙').originalSources, []);
});
test('明确搜索歌手、歌名与版本时，关键词优先于原唱和热度', () => {
  for (const q of ['翻唱甲 歌', '歌-翻唱甲', '翻唱甲'])
    assert.equal(aggregate({ kuwo: list }, [], q)[0].artist, '翻唱甲');
  assert.equal(aggregate({ kuwo: list }, [], '歌 live')[0].artist, '翻唱丙');
});
test('平台筛选只复用同版原唱依据，不带入其他平台链接或误标同名曲', () => {
  const results = {
    kuwo: list,
    netease: [
      song('n1', '原作者', { key: 'netease' }),
      song('n2', '原作者', { key: 'netease', album: '再版', duration: 298 }),
    ],
  };
  const rows = aggregate(results, [], '歌', 'netease');
  assert.equal(rows.length, 2);
  assert.deepEqual(rows[0].originalSources, ['kuwo']);
  assert.deepEqual(rows[1].originalSources, []);
  assert.ok(
    rows.every((g) => g.items.length === 1 && g.items[0].key === 'netease'),
  );
});
test('重复曲目不重复计热度，没有平台标记不能凭排名或标题声称原唱', () => {
  const first = song('1', '歌手');
  const a = aggregate({ kuwo: [first] }, [], '歌')[0];
  const b = aggregate({ kuwo: [first, { ...first, id: '2' }] }, [], '歌')[0];
  assert.equal(a.score, b.score);
  assert.deepEqual(a.originalSources, []);
  const tagged = song('3', '另一人', { title: '歌 (原唱：歌手)' });
  assert.deepEqual(
    aggregate({ kuwo: [tagged] }, [], '歌')[0].originalSources,
    [],
  );
});
test('原唱、综合热度和播放量字段按平台解码，过滤异常值', () => {
  const kw = decodeResults(
    'kuwo',
    JSON.stringify({
      abslist: [
        {
          MUSICRID: 'MUSIC_22',
          NAME: '歌',
          ARTIST: '人',
          originalsongtype: '1',
          SCORE100: '73',
        },
      ],
    }),
  ).rows[0];
  assert.equal(kw.original, true);
  assert.equal(kw.heat, 0.73);
  const kg = decodeResults(
    'kugou',
    JSON.stringify({
      status: 1,
      data: {
        lists: [
          {
            ID: 1,
            SongName: '歌',
            SingerName: '人',
            IsOriginal: 1,
            HeatLevel: 6,
            OwnerCount: 450000,
          },
        ],
      },
    }),
  ).rows[0];
  assert.equal(kg.original, true);
  assert.ok(kg.heat > 0 && kg.heat <= 1);
  const mg = decodeResults(
    'migu',
    JSON.stringify(
      ['1.2亿', '89.4万', 'bad'].map((playNumDesc, i) => ({
        contentId: String(i + 1),
        songName: '歌',
        singer: '人',
        playNumDesc,
      })),
    ),
  ).rows;
  assert.ok(mg[0].heat > mg[1].heat);
  assert.equal(mg[2].heat, undefined);
});
