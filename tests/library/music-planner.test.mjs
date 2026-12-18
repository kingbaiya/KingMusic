import { testAudio } from '../helpers/qa-audio.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  sessionMix,
  planAccountMerge,
  favoriteFilter,
  failureGroup,
} from '../../src/client/library/music-planner.mjs';
import { timingScore, suitableTiming } from '../../src/client/lyrics/lyric-check.mjs';
import { levelFor } from '../../src/shared/playback/engine-options.mjs';
import { libraryTools } from '../../src/server/library/library-tools.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
const a = { id: 'a', artist: '甲', title: '春', duration: 120, album: '季节' },
  b = { ...a, id: 'b', artist: '乙', title: '夏' };
test('CH verifies year and genre destinations and detects collisions without writing', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'km-plan-'));
  t.after(() => fs.rmdirSync(root));
  const lib = new Map(
    ['a', 'b'].map((id) => [
      id,
      { track: { ...a, id, year: 2024, genre: '流行' } },
    ]),
  );
  const run = libraryTools({ root, library: lib, get: () => null });
  for (const group of ['year', 'genre']) {
    const { rows } = await run({
      op: 'previewCopy',
      ids: ['a', 'b'],
      format: 'flac',
      group,
    });
    assert(rows[0].text.includes(group === 'year' ? '2024' : '流行'));
    assert(rows[1].conflict);
  }
  assert.deepEqual(fs.readdirSync(root), []);
});
const ffmpeg = 'node_modules/@seydx/node-av-ffmpeg-win32-x64/ffmpeg.exe';
test(
  'CI CJ Chromaprint matches transcoded FLAC against MP3 but rejects unrelated music',
  { skip: !fs.existsSync(ffmpeg) },
  async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'km-chroma-'));
    const copy = path.join(root, 'same.flac');
    t.after(() => fs.rmSync(root, { recursive: true, force: true }));
    const a = path.join(root, 'a.mp3'),
      c = path.join(root, 'c.mp3');
    fs.writeFileSync(a, testAudio());
    fs.writeFileSync(c, testAudio(1));
    execFileSync(ffmpeg, ['-v', 'error', '-i', a, copy], {
      windowsHide: true,
    });
    const lib = new Map();
    for (const [id, file] of [
      ['a', a],
      ['b', copy],
      ['c', c],
    ]) {
      lib.set(id, {
        track: { id, duration: 71 },
        file,
      });
    }
    const run = libraryTools({ root, library: lib, get: () => null });
    const result = await run({ op: 'prints', ids: ['a'] });
    assert.deepEqual(
      result.matches.map((m) => m.other),
      ['b'],
    );
    assert.equal(result.failed, 0);
  },
);
test('CN CQ adjusts familiarity without duplicating songs', () => {
  const pool = [a, b, { ...b, id: 'c' }];
  assert.deepEqual(sessionMix(pool, { likes: [a], mode: '熟悉' }), [a, b]);
  assert.deepEqual(sessionMix(pool, { likes: [a], mode: '探索' }), [b, a]);
});
test('CP same genre with shared tag strengthens similarity', () => {
  assert.equal(
    sessionMix([a, { ...b, genre: '爵士' }], {
      anchor: { genre: '爵士', id: 'd' },
      tags: { b: ['通勤'], d: ['通勤'] },
    })[0].id,
    'b',
  );
});
test('CR favorite tags filter only existing items', () => {
  assert.deepEqual(favoriteFilter([a, b], '乙', '#通勤', { b: ['通勤'] }), [b]);
  assert.equal(favoriteFilter([a, b], '', '在线', {}).length, 0);
});
test('CS account merge is idempotent and preserves ordering and conflict base', () => {
  const list = { id: 'L', ids: ['a'] },
    index = new Map([
      ['a', a],
      ['b', b],
    ]);
  const r = planAccountMerge(list, index, [a, b, b]);
  assert.deepEqual(r.payload.items, ['a', 'b']);
  assert.deepEqual(r.payload.base, ['a']);
  assert.equal(
    planAccountMerge({ ...list, ids: r.payload.items }, index, [a, b]).added,
    0,
  );
  assert.throws(() => planAccountMerge(list, new Map(), [b]));
});
test('CL distinguishes rights and network failures', () => {
  assert.equal(
    failureGroup({ state: 'failed', error: '下载权限不足' }),
    '授权限制',
  );
  assert.equal(failureGroup({ state: 'failed', error: '连接超时' }), '网络');
});
test('CV rejects truncated timeline candidates and prefers known release', () => {
  const valid = [{ time: 1, text: '歌词' }];
  assert(suitableTiming(valid, 120));
  assert(!suitableTiming([...valid, { time: 129, text: '过长' }], 120));
  assert(!suitableTiming([...valid, { time: 0, text: '倒序' }], 120));
  assert(
    !suitableTiming(
      [{ time: 1, words: [{ word: '歌', endTime: 140000 }] }],
      120,
    ),
  );
  assert(timingScore(a, a, 1) > timingScore(a, { ...b, album: '其他' }, 1));
});
test('CX local loudness respects user target, peak protection and embedded gain', () => {
  const old = globalThis.localStorage;
  try {
    globalThis.localStorage = {
      getItem: (key) =>
        key === 'km.loudTarget'
          ? '-20'
          : JSON.stringify({ lufs: -16, version: 2, peak: 0.5 }),
    };
    assert(
      Math.abs(levelFor({ ...a, date: 2 }, true) - 10 ** (-4 / 20)) < 1e-6,
    );
    assert.equal(levelFor({ ...a, replayGain: 6, peak: 1 }, true), 1);
    assert.equal(levelFor({ ...a, date: 2 }, false), 1);
  } finally {
    if (old === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = old;
  }
});
