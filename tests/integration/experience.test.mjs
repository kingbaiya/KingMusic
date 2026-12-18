import test from 'node:test';
import assert from 'node:assert/strict';
import {
  partners,
  creditedTo,
  parseCredits,
  timeline,
  releaseDelta,
} from '../../src/client/discovery/artist-data.mjs';
import { createExplore } from '../../src/server/sources/explore.mjs';
import { recordingKey } from '../../src/client/discovery/curation.mjs';
import {
  chooseStation,
  artistAffinity,
  station,
  artistPicks,
} from '../../src/client/discovery/radio-engine.mjs';
import {
  checkLines,
  changeLine,
  countdown,
  withTranslations,
  toText,
  activeLine,
} from '../../src/shared/lyrics/lyric-edit.mjs';
import { stageLines } from '../../src/shared/lyrics/stage-lyrics.mjs';
import { reading } from '../../src/client/lyrics/reading.mjs';
const song = (id, artist) => ({ id, title: '曲目' + id, artist });
const a = song('1', 'A'),
  b = song('2', 'B'),
  c = song('3', 'C'),
  duet = song('4', 'A / B'),
  a2 = song('5', 'A');
test('Artist lookup checks the complete credit and counts a duet only once', () => {
  assert.ok(creditedTo(duet, 'ａ'));
  assert.equal(creditedTo(song('x', 'AB'), 'A'), false);
  assert.deepEqual(partners([a, b, duet, duet], 'A'), [
    { name: 'B', songs: [duet] },
  ]);
});
test('Credit parsing ignores lyrics and strips Enhanced LRC cues', () => {
  assert.deepEqual(
    parseCredits(
      '[00:00.123]作词：某人\n[00:01]<00:01.200>编曲: 小王\n[00:03]一起唱：春天',
    ),
    [
      ['作词', '某人'],
      ['编曲', '小王'],
    ],
  );
});
test('Artist timeline deduplicates by platform, sorts full dates and keeps undated records', () => {
  const r = [
    { id: '1', date: '2021-01-03' },
    { id: '2', date: '2021-06-01' },
    { id: '3' },
    { id: '4', date: '2022' },
  ];
  assert.deepEqual(timeline([...r, r[0]]), [
    ['2022', [r[3]]],
    ['2021', [r[1], r[0]]],
    ['日期未知', [r[2]]],
  ]);
});
test('Album change tracking isolates services and avoids an empty baseline', () => {
  const star = { key: 'qq', id: '1' };
  assert.equal(releaseDelta(star, [], {}), null);
  assert.equal(releaseDelta(star, [a], { 'netease:1': ['1'] }).baseline, true);
  assert.deepEqual(releaseDelta(star, [b, a], { 'qq:1': ['1'] }).fresh, [b]);
});
test('Biography requests validate ids and reuse cached, bounded responses', async () => {
  let count = 0;
  const explore = createExplore(null, async (url) => {
    count++;
    assert.equal(new URL(url).search, '?id=2201');
    return Response.json({
      code: 200,
      briefDesc: '陈'.repeat(5000),
      introduction: [{ ti: '经历', txt: '简介' }, {}],
    });
  });
  const q = { op: 'biography', key: 'netease', id: '2201' };
  await assert.rejects(explore({ ...q, id: '2201&test=1' }));
  await assert.rejects(explore({ ...q, key: 'qq' }));
  const info = await explore(q);
  assert.equal(info.intro.length, 3600);
  assert.deepEqual(info.sections, [{ title: '经历', body: '简介' }]);
  await explore(q);
  assert.equal(count, 1);
});
test('Cosine compares co-occurrences, leaving unrelated artists out', () => {
  const vector = artistAffinity(a, [[a, b], [a, b], [c]]);
  assert.ok(vector.get('b') > 0.99);
  assert.equal(vector.has('c'), false);
});
test('Similar picks exclude seed and unrelated recordings, preserve tag matches', () => {
  const settings = {
    mode: 'similar',
    anchor: a,
    local: [a, b, c, a2],
    tags: { 1: ['夜'], 3: ['夜'] },
  };
  assert.deepEqual(chooseStation(settings).songs, [a2, c]);
  assert.deepEqual(chooseStation({ ...settings, blocked: ['a'] }).songs, []);
});
test('Heart and off-chart filters skip muted duets, demo tracks and repeats', () => {
  const feed = {
    local: [a, b, c, duet, a2, { ...a, id: 'demo', demo: 1 }],
    likes: [a],
    history: [c],
    chart: [b],
    blocked: ['Ｂ'],
  };
  assert.deepEqual(chooseStation({ ...feed, mode: 'rare' }).songs, [a2]);
  assert.deepEqual(
    chooseStation({ ...feed, mode: 'heart', hidden: [recordingKey(a2)] }).songs,
    [a],
  );
  assert.deepEqual(
    chooseStation({ ...feed, mode: 'heart', likes: [] }).songs,
    [],
  );
});
test('Theme playlist failure is isolated and song ids deduplicated', async () => {
  const source = async (_, q) => {
    if (q.op === 'directory') return { items: [a, b, c] };
    if (q.id === '2') throw Error();
    return { songs: [a, b] };
  };
  assert.deepEqual(await station(source, '治愈', 0), [a, b]);
  await assert.rejects(station(async () => ({ lists: [] }), '摇滚', 0));
});
test('Adjusting a word-timed line shifts words, editing text invalidates them', () => {
  const line = {
    time: 1,
    text: '天',
    words: [{ startTime: 1200, endTime: 1450 }],
  };
  const next = changeLine(line, { time: 1.25 });
  assert.deepEqual(next.words, [{ startTime: 1450, endTime: 1700 }]);
  assert.equal(changeLine(next, { text: '海' }).words, undefined);
  assert.equal(line.words[0].startTime, 1200);
});
test('Lyrics reject partial, out-of-range and reversed timing', () => {
  const line = { text: '风', time: 2 };
  for (const time of [1, null, 12, NaN])
    assert.throws(() => checkLines([line, { ...line, time }], 8));
  assert.equal(checkLines([{ text: '风' }], 5).length, 1);
});
test('Translation and timed LRC export round trip', () => {
  const lines = stageLines('[00:01.50]风\n[00:04.30]海');
  const both = withTranslations(lines, '[00:01.50]wind\n[00:04.30]sea');
  assert.equal(both[0].translation, 'wind');
  const out = stageLines(toText(both));
  assert.equal(out[1].translation, 'sea');
  assert.equal(out[1].time, 4.3);
});
test('Lead-in counts down to foreground lyrics only and tracks seeking', () => {
  const lines = [{ time: 2, bg: true }, { time: 6 }];
  assert.equal(countdown(lines, 1.3), 5);
  assert.equal(countdown(lines, 6), 0);
  assert.equal(activeLine(lines, 6), 1);
  assert.equal(activeLine(lines, 0), 0);
});
test('Native romanization wins, automatic readings handle Han, Kana and Hangul', () => {
  assert.equal(reading({ text: '天', roman: 'original' }), 'original');
  assert.match(reading({ text: '天空' }), /tiān/);
  assert.equal(reading({ text: 'かな' }), 'kana');
  assert.match(reading({ text: '안녕' }), /annyeong/i);
  assert.equal(reading({ text: 'hello' }), '');
});
test('Online song seeds use a unique artist identity and skip ambiguous names', async () => {
  const fetcher = async (_, q) =>
    q.op === 'directory'
      ? { items: [{ id: '2', name: 'A' }] }
      : { songs: [a, b, duet] };
  assert.deepEqual(await artistPicks(fetcher, 'a'), [a, duet]);
  assert.deepEqual(
    await artistPicks(
      async () => ({ items: [{ name: 'A' }, { name: 'a' }] }),
      'A',
    ),
    [],
  );
});
