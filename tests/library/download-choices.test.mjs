import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  downloadChoice,
  downloadName,
  formatChoice,
} from '../../src/client/downloads/download-choices.mjs';
const row = {
  title: '海风来信',
  artist: '岛屿来信',
  album: '夜色',
  duration: 200,
  key: 'netease',
  id: '1234',
};
const group = { ...row, items: [row] };
const file = {
  ...row,
  sourceId: row.id,
  id: 'net-' + row.id,
  online: true,
  downloadBytes: 3200000,
};
const check = (track, signal) =>
  downloadChoice(
    group,
    'netease',
    async (url, b) => {
      assert.equal(url, '/online');
      assert.deepEqual(b, { op: 'check', key: row.key, id: row.id });
      return { track };
    },
    signal,
  );
test('a checked match with public download metadata shows estimated file bitrate and size', async () => {
  assert.equal(await check(file), file);
  assert.equal(formatChoice(file), 'MP3 · 约 128 kbps · 3.1 MB');
  assert.match(formatChoice({ ...file, key: 'qq' }), /^M4A/);
});
test('playback-only or indirect sources never become downloadable by selecting them', async () => {
  for (const change of [
    { downloadBytes: undefined },
    { via: 'gd' },
    { downloadBytes: -1 },
    { downloadBytes: NaN },
    { downloadBytes: 1.5 },
    { online: false },
    { downloadBytes: 200 * 1048576 },
  ])
    assert.equal(await check({ ...file, ...change }), null);
  await assert.rejects(downloadChoice(group, 'other', () => {}));
});
test('download choices reject a different recording, identifier and cancelled check', async () => {
  await assert.rejects(check({ ...file, artist: '别的歌手' }));
  await assert.rejects(check({ ...file, sourceId: '1235' }));
  await assert.rejects(check(file, AbortSignal.abort()), {
    name: 'AbortError',
  });
});
test('browser export names preserve unicode and remove Windows filename separators', () => {
  assert.equal(
    downloadName({ ...row, artist: '歌手/甲', title: '海:风?' }, 'FLAC'),
    '歌手_甲 - 海_风_.flac',
  );
});
