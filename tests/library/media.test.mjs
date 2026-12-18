import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { promises as fs } from 'node:fs';
import { createMedia } from '../../src/server/library/media.mjs';
import { confidence } from '../../src/server/sources/providers.mjs';
import { alignTranslation, displayLines } from '../../src/shared/lyrics/verses.mjs';
const original = '[00:01.00]one\n[00:02.00]two',
  zh = '[00:01.02]一\n[00:02.02]二';
const song = {
  id: 'test',
  title: '晴天',
  artist: '张三',
  duration: 180,
  album: '示例',
};
async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'km-test-'));
  t.after(async () => {
    if (
      path.dirname(root) === path.resolve(os.tmpdir()) &&
      path.basename(root).startsWith('km-test-')
    )
      await fs.rm(root, { recursive: true });
  });
  const stem = path.join(root, 'test');
  const db = new Map(),
    entry = { file: stem + '.mp3', track: song };
  await fs.writeFile(entry.file, 'audio');
  const init = () =>
    createMedia({
      root,
      get: (k) => db.get(k),
      put: (k, v) => db.set(k, v),
      library: new Map([[song.id, entry]]),
    });
  const media = init(),
    cmd = (body) => media.command(entry, body);
  const putFile = (kind, bytes, translation = false) =>
    cmd({
      op: 'file',
      kind,
      translation,
      data: Buffer.from(bytes).toString('base64'),
    });
  return { entry, media, init, cmd, db, stem, putFile };
}
test('双语同步保留偏移，错位译文不合并', () => {
  const lines = displayLines(alignTranslation('[offset:100]\n' + original, zh));
  assert.equal(lines[0].time, 0.9);
  assert.equal(lines[1].translation, '二');
  assert.equal(alignTranslation(original, '[00:17]错误'), null);
  assert.equal(
    displayLines(alignTranslation('one\ntwo', '一\n二'))[0].translation,
    '一',
  );
});
test('曲名、版本和时长校验，优先同专辑', () => {
  assert.ok(
    confidence(song, song) > confidence(song, { ...song, album: '精选' }),
  );
  for (const patch of [
    { artist: '其他' },
    { title: '晴天(Live)' },
    { duration: 184 },
    { alternate: true },
  ])
    assert.equal(confidence(song, { ...song, ...patch }), 0);
});
test('原文件与占位 LRC 保留，重复导出与恢复默认', async (t) => {
  const { entry, stem, cmd, media, putFile, init } = await setup(t);
  await fs.writeFile(stem + '.lrc', '暂无歌词');
  const r = await putFile('lyrics', original);
  assert.equal(r.filename, 'test.KingMusic.lrc');
  assert.equal((await putFile('lyrics', original)).filename, r.filename);
  assert.equal(
    (await cmd({ op: 'export', lyrics: true })).outcome.lyrics,
    'skip',
  );
  assert.equal(
    (await cmd({ op: 'fill', lyrics: true })).outcome.lyrics,
    'skip',
  );
  await putFile('lyrics', zh, true);
  assert.equal((await init().lyrics(entry, false)).bilingual, true);
  assert.equal(await fs.readFile(stem + '.lrc', 'utf8'), '暂无歌词');
  assert.equal(await fs.readFile(stem + '.KingMusic.lrc', 'utf8'), original);
  await cmd({ op: 'reset', kind: 'lyrics' });
  assert.equal((await media.lyrics(entry, false)).text, '');
  assert.equal(await fs.readFile(stem + '.mp3', 'utf8'), 'audio');
});
test('旧版缓存可导出，保护同名封面，重启仍可读', async (t) => {
  const { entry, stem, cmd, media, db, init } = await setup(t);
  const img = Buffer.from([255, 216, 255, ...Array(60).fill(0)]);
  await fs.writeFile(stem + '.jpg', 'keep');
  db.set('lyrics:test', { source: 'LRCLIB', text: original });
  db.set('artData:test', { type: 'image/jpeg', data: img.toString('base64') });
  db.set('artInfo:test', { source: 'Deezer', version: 'v1' });
  assert.equal((await media.gaps())[0].exports.length, 2);
  const result = await cmd({ op: 'export', cover: true, lyrics: true });
  assert.deepEqual(result.gap.exports, []);
  assert.deepEqual(await fs.readFile(stem + '.KingMusic.jpg'), img);
  assert.equal(await fs.readFile(stem + '.jpg', 'utf8'), 'keep');
  assert.equal((await init().lyrics(entry, false)).text, original);
  await cmd({ op: 'reset', kind: 'lyrics' });
  assert.equal((await init().lyrics(entry, false)).text, '');
  await fs.writeFile(stem + '.lrc', 'user edit');
  assert.equal((await init().lyrics(entry, false)).text, 'user edit');
});
test('独立翻译时间匹配且保持原文不变', async (t) => {
  const { stem, media, entry } = await setup(t);
  await fs.writeFile(stem + '.lrc', original);
  await fs.writeFile(stem + '.zh.lrc', zh);
  assert.equal(
    displayLines((await media.lyrics(entry, false)).text)[0].translation,
    '一',
  );
  assert.equal(await fs.readFile(stem + '.lrc', 'utf8'), original);
});
