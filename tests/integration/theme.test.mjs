import test from 'node:test';
import assert from 'node:assert/strict';
import { settings, defaults, accent, artworkURL } from '../../src/shared/theme.mjs';
import { coverSample } from '../../src/server/library/cover-sample.mjs';
import { decodeResults } from '../../src/server/sources/music-search.mjs';

test('外观恢复时丢弃未知字段并约束透明度与模糊强度', () => {
  assert.deepEqual(settings(null), defaults);
  assert.deepEqual(
    settings({
      mode: 'url',
      color: 'bad',
      blur: 200,
      opacity: -20,
      follow: 'false',
      extra: true,
    }),
    { ...defaults, blur: 60, opacity: 0 },
  );
  const user = { ...defaults, color: '#aaffff', mode: 'custom', follow: true };
  assert.deepEqual(settings(user), user);
});
test('保持浅色主题色，避免按钮在暗色背景下不可读', () => {
  assert.equal(accent('#7dc5ff'), '#7dc5ff');
  assert.equal(accent('#000000'), '#a3a3a3');
  assert.equal(accent('#ffffff'), '#ffffff');
});
const url = 'https://p2.music.126.net/a.jpg';
test('封面取色仅接受指定的音乐图片域名，拒绝凭据、端口和伪装地址', async () => {
  assert.equal(artworkURL(url), url);
  for (const raw of [
    'http://p2.music.126.net/a',
    'https://p2.music.126.net.example.org/a',
    'https://user@y.gtimg.cn/a',
    'https://y.gtimg.cn:8080/a',
    'https://localhost/',
    '/cover/foo',
    'data:text/plain,abc',
  ]) {
    let called = false;
    assert.deepEqual(
      await coverSample({ url: raw }, () => {
        called = true;
      }),
      {},
    );
    assert.equal(called, false);
  }
});
test('封面不跟随跳转并过滤非图片，下载有上限', async () => {
  let limit = 0;
  const read = async (u, o) => {
    limit = o.limit;
    return { statusCode: 200, raw: '/9j/AA==' };
  };
  assert.deepEqual(await coverSample({ url }, read), {
    image: 'data:image/jpeg;base64,/9j/AA==',
  });
  assert.equal(limit, 2097152);
  for (const result of [
    { statusCode: 302, raw: '/9j/AA==' },
    { statusCode: 200, raw: Buffer.from('<svg/>').toString('base64') },
  ]) {
    assert.deepEqual(await coverSample({ url }, async () => result), {});
  }
});
test('多平台搜索仅保留可信的专辑缩略图', () => {
  const raw = JSON.stringify({
    code: 200,
    result: {
      songs: [url, 'https://invalid.example/a'].map((picUrl, i) => ({
        id: 101 + i,
        name: '天后',
        artists: [{ name: '陈势安' }],
        album: { picUrl },
      })),
    },
  });
  const { rows } = decodeResults('netease', raw);
  assert.equal(rows[0].img, url);
  assert.equal(rows[1].img, undefined);
});

import { indexedDB } from 'fake-indexeddb';
import { readWallpaper, saveWallpaper, removeWallpaper } from '../../src/client/ui/wallpaper.mjs';
import { readFile } from 'node:fs/promises';
test('自选图片写入 IndexedDB 后可读回，异常图片不覆盖原图，移除后留空', async () => {
  const old = globalThis.indexedDB;
  globalThis.indexedDB = indexedDB;
  try {
    const image = await readFile(
      new URL('../../public/covers.png', import.meta.url),
    );
    const src = 'data:image/png;base64,' + image.toString('base64');
    await saveWallpaper(src, image.readUInt32BE(16), image.readUInt32BE(20));
    await assert.rejects(saveWallpaper('data:text/html;base64,AA==', 1, 1));
    await assert.rejects(saveWallpaper(src, 10000, 10000));
    assert.ok((await readWallpaper()) === src);
    await removeWallpaper();
    assert.equal(await readWallpaper(), '');
  } finally {
    if (old === undefined) delete globalThis.indexedDB;
    else globalThis.indexedDB = old;
  }
});
