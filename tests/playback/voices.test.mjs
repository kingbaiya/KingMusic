import test from 'node:test';
import assert from 'node:assert/strict';
import {
  voiceEnds,
  voiceGroups,
  assignVoices,
  posterRows,
  progressAt,
} from '../../src/shared/lyrics/voices.mjs';
import { lyricTimeline } from '../../src/shared/playback/player-state.mjs';
import { validDraft } from '../../src/shared/lyrics/word-studio.mjs';
const score = [
  { text: 'A:一', time: 1 },
  { text: '【女声】二', time: 1 },
  { text: '和声：三', time: 2 },
  { text: '无标记', time: 4 },
];
const marked = assignVoices(score, 0, 3, 'mark');
test('同拍对唱共享主唱时间，插入和声不会截断上一行', () => {
  const parts = lyricTimeline(marked, 12, true, 'sweep');
  assert.deepEqual(
    parts.map((v) => v.endTime),
    [4000, 4000, 4000, 12000],
  );
  assert.deepEqual(voiceGroups(marked), [
    { indices: [0, 1, 2], time: 1 },
    { indices: [3], time: 4 },
  ]);
  assert.deepEqual(
    voiceEnds(
      [{ time: 2 }, { bg: true, time: 3 }, { bg: true, time: 4 }, { time: 5 }],
      0,
    ),
    [5, 4, 5, 35],
  );
  assert.ok(parts[1].isDuet && parts[2].isBG);
  assert.deepEqual(validDraft(marked, 12), marked);
});
test('声部只调整选择区间，原有逐字数据保留', () => {
  const words = [{ word: '无标记', startTime: 4000, endTime: 5100 }];
  const lines = [...score.slice(0, 3), { ...score[3], words }];
  const v = assignVoices(lines, 2, 3, 'alternate');
  assert.equal(v[0], lines[0]);
  assert.equal(v[2].duet, false);
  assert.equal(v[3].duet, true);
  assert.equal(v[3].words, words);
  assert.equal(lines[3].duet, undefined);
  assert.equal(assignVoices(v, 0, 3, 'mark')[3], v[3]);
});
test('双语按行时长高亮，尊重原有字时间、译文开关及注音', () => {
  const lines = [
    {
      time: 1,
      text: '你',
      translation: 'You',
      roman: 'nǐ',
      words: [{ word: '你', startTime: 1000, endTime: 2000 }],
    },
  ];
  const [first] = lyricTimeline(lines, 9, true);
  assert.equal(first.translatedLyric, 'You');
  assert.equal(first.romanLyric, 'nǐ');
  assert.deepEqual(
    [0, 1500, 3600].map((ms) => progressAt(first, ms)),
    [0, 0.5, 1],
  );
  assert.equal(lyricTimeline(lines, 9, false)[0].translatedLyric, '');
});
test('海报按起始行截取，最多六行，尾部不循环', () => {
  assert.deepEqual(posterRows(score, 3, 5), [score[3]]);
  assert.deepEqual(posterRows(score, -1, 5), []);
  assert.equal(posterRows(score.concat(score), 0, 8).length, 6);
  assert.deepEqual(posterRows(score, 1, 0), [score[1]]);
});

test('同一时刻先写和声再写主唱也显示为一组', () => {
  assert.deepEqual(
    voiceGroups([{ time: 0 }, { time: 2, bg: true }, { time: 2 }]),
    [
      { time: 0, indices: [0] },
      { time: 2, indices: [1, 2] },
    ],
  );
});
