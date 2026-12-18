import test from 'node:test';
import assert from 'node:assert/strict';
import { stageLines, estimatedWords } from '../../src/shared/lyrics/stage-lyrics.mjs';
import { lyricTimeline } from '../../src/shared/playback/player-state.mjs';
test('增强 LRC 保留逐字起止、文件偏移、翻译和首个隐含时间戳', () => {
  const lines = stageLines(
    '[offset:500]\n[00:02.10]风<00:03.50>起<00:04.00>\n[00:02.10]Wind\n[00:05.00]下一行',
  );
  assert.equal(lines[0].text, '风起');
  assert.equal(lines[0].translation, 'Wind');
  for (const mode of ['auto', 'sweep']) {
    const result = lyricTimeline(lines, 10, true, mode);
    assert.deepEqual(
      result[0].words.map((w) => [w.startTime, w.endTime]),
      [
        [1600, 3000],
        [3000, 3500],
      ],
    );
    assert.equal(result[0].endTime, 3500);
    assert.equal(result[0].translatedLyric, 'Wind');
  }
  assert.equal(lyricTimeline(lines, 10, false, 'line')[0].words.length, 1);
  assert.equal(lyricTimeline(lines, 10, false, 'line')[0].translatedLyric, '');
});
test('逐字时间在原始模式保持，切换逐行不会破坏原始数据', () => {
  const lines = stageLines('[00:01.00]<00:01.00>One <00:02.00>two<00:03.00>');
  assert.equal(lyricTimeline(lines, 6, true, 'line')[0].words.length, 1);
  assert.equal(lyricTimeline(lines, 6, true, 'auto')[0].words.length, 2);
  assert.equal(lines[0].words[1].startTime, 2000);
});
test('逐字估算保留混合语言、空格和标点且不超出下一行', () => {
  const input = '今晚 Hello, world!';
  const words = estimatedWords(input, 1200, 3600);
  assert.equal(words.map((w) => w.word).join(''), input);
  assert.ok(
    words.every(
      (w, i) =>
        w.startTime >= 1200 &&
        w.endTime <= 3600 &&
        w.endTime > w.startTime &&
        (!i || w.startTime === words[i - 1].endTime),
    ),
  );
  const lines = stageLines('[00:01.00]第一行\n[00:03.00]第二行');
  assert.equal(lyricTimeline(lines, 12, true, 'sweep')[0].words.length, 3);
  assert.equal(lyricTimeline(lines, 12, true, 'auto')[0].words.length, 1);
});
test('单字、超短时间和异常长度安全退回逐行', () => {
  assert.equal(estimatedWords('风', 0, 1000), null);
  assert.equal(estimatedWords('时光', 100, 120), null);
  assert.equal(estimatedWords('云'.repeat(1000), 0, 999999), null);
});
test('无时间戳、重复时间戳和缺失翻译仍可读取', () => {
  assert.deepEqual(stageLines('One // 一')[0], {
    text: 'One',
    translation: '一',
  });
  const lines = stageLines('[00:01.20][00:05.20]再见\n[00:01.20]Goodbye');
  assert.equal(lines[0].translation, 'Goodbye');
  assert.equal(lines[1].time, 5.2);
  assert.equal(lines[1].translation, '');
  assert.deepEqual(stageLines(''), []);
});
