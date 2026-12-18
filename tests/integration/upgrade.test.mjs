import { testAudio } from '../helpers/qa-audio.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import fs from 'node:fs/promises';
import os from 'node:os';
import { existsSync } from 'node:fs';
import { createPublicCache } from '../../src/server/storage/public-cache.mjs';
import { noteRoute, priorRoute, historyOfRoutes } from '../../src/shared/sources/route-memory.mjs';
import { planRoutes } from '../../src/shared/library/listening.mjs';
import { settings, migrateEQ, levelFor } from '../../src/shared/playback/engine-options.mjs';
import { Deck } from '../../src/shared/playback/playback.mjs';
import { searchHints } from '../../src/client/search/search-hints.mjs';
import {
  libraryTools,
  similarPrints,
  audioPrint,
  convert,
  safeFolder,
} from '../../src/server/library/library-tools.mjs';
import { parseManifest, serialize, mergeTracks } from '../../src/client/library/playlist-files.mjs';
import { changeCollection } from '../../src/shared/library/collections.mjs';
import { createTransfers } from '../../src/shared/transfers.mjs';
import { parseFile } from 'music-metadata';
const song = {
  id: 'abc',
  artist: '周杰伦',
  title: '稻香',
  album: '摩杰座',
  duration: 71,
  relative: '目录\\稻香.mp3',
  filename: '稻香.mp3',
};
const online = {
  online: true,
  id: 'net-12',
  key: 'netease',
  sourceId: '12',
  title: '稻香',
  artist: song.artist,
  album: song.album,
  duration: 71,
};
test('A 拼音、首字母、繁体和模糊搜索建议', () => {
  for (const q of ['zhoujielun', 'zjl', '周傑倫', 'zhoujielu'])
    assert.ok(searchHints(q, [song]).includes(song.artist), q);
});
test('A 线路只保存已启动的编号，失败取消、冷却降权、超时清除', () => {
  let data;
  const store = { getItem: () => data, setItem: (k, d) => (data = d) };
  noteRoute({ ...online, url: 'SECRET', via: 'gd' }, true, store, 1);
  const rows = historyOfRoutes(store, 2);
  const items = [{ key: 'netease', id: '12' }];
  assert.equal(priorRoute(items, rows).route, 'gd');
  assert.ok(!data.includes('SECRET'));
  assert.equal(historyOfRoutes(store, 31 * 86400000).length, 0);
  noteRoute({ ...online, via: 'gd' }, false, store, 3);
  assert.equal(historyOfRoutes(store, 4).length, 0);
  const old = globalThis.localStorage;
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      value: store,
      configurable: true,
    });
    noteRoute({ ...online, via: 'gd' }, true, store);
    assert.equal(planRoutes({ items })[0], 'gd');
    assert.notEqual(
      planRoutes({ items }, { rows: [{ key: 'gd', cooling: true }] })[0],
      'gd',
    );
  } finally {
    if (old)
      Object.defineProperty(globalThis, 'localStorage', {
        value: old,
        configurable: true,
      });
    else delete globalThis.localStorage;
  }
});
test('B 音效参数迁移、限制增益与片尾跳过', () => {
  assert.equal(migrateEQ([1, 2, 3, 4, 5, 6]).length, 10);
  assert.equal(settings({ rate: 50 }).rate, 2);
  assert.equal(levelFor({ replayGain: 6, peak: 1 }, true), 1);
  const d = new Deck();
  let ends = 0;
  d.callbacks.ended = () => ends++;
  d.fx = settings({ outro: 5 });
  d.track = song;
  d.running = true;
  d.current = {
    track: song,
    duration: 71,
    ready: true,
    el: { currentTime: 67, pause() {}, removeAttribute() {}, load() {} },
  };
  d.tick();
  d.tick();
  assert.equal(ends, 1);
});
test('B 循环优先于片尾，切换后不复用其他歌曲的标记', () => {
  const d = new Deck();
  d.fx = settings({ outro: 8 });
  d.track = song;
  d.running = true;
  d.current = {
    track: song,
    duration: 71,
    ready: true,
    el: { currentTime: 69 },
  };
  d.loop = { a: 4, b: 68, id: song.id };
  d.tick();
  assert.equal(d.time, 4);
});
test('B 预热媒体开始播放后才让旧音源淡出', async () => {
  const d = new Deck(),
    events = [];
  const gain = {
    gain: {
      value: 1,
      setValueAtTime() {},
      cancelScheduledValues() {},
      linearRampToValueAtTime(v) {
        events.push(v);
      },
    },
    connect() {},
  };
  d.ctx = {
    currentTime: 5,
    createGain: () => gain,
    createMediaElementSource: () => ({ connect() {} }),
  };
  d.track = song;
  d.next = online;
  d.fade = 2;
  d.running = true;
  const old = (d.current = {
    gain,
    track: song,
    duration: 71,
    el: { currentTime: 69 },
  });
  let done;
  const ready = d.blend(online, old, {
    play: () => new Promise((r) => (done = r)),
  });
  assert.equal(d.current, old);
  done();
  await ready;
  assert.equal(d.current.track, online);
  assert.equal(d.tail, old);
  assert.deepEqual(events, [0, 1]);
});
test('C 缓存命中、过期、分类清理以及忽略凭据和临时地址', async () => {
  let now = 1000,
    i = 0;
  const c = createPublicCache(':memory:', () => now);
  const fn = () => ({ rows: [++i] });
  await c.load('search', 1, fn);
  await c.load('search', 1, fn);
  assert.equal(i, 1);
  now += 13 * 60000;
  await c.load('search', 1, fn);
  assert.equal(i, 2);
  await c.load('lyrics', 1, () => ({ text: 'ok' }));
  await c.load('search', 2, () => ({ rows: [{ url: 'token' }] }));
  const info = c.command({ op: 'clear', kind: 'lyrics' });
  assert.equal(info.rows.length, 1);
  assert.equal(info.rows[0].count, 1);
  assert.deepEqual(c.command({ op: 'limit', mb: 0 }).rows, []);
  await c.load('search', 1, fn);
  assert.equal(i, 3);
  c.close();
});
test('C 清空后仍在途的请求不能重新写入', async () => {
  const c = createPublicCache(':memory:');
  let commit;
  const wait = c.load('lyrics', 1, () => new Promise((r) => (commit = r)));
  c.command({ op: 'clear', kind: 'all' });
  commit({ text: 'abc' });
  await wait;
  assert.equal(c.command({ op: 'status' }).rows.length, 0);
  c.close();
});
test(
  'D FFmpeg 三格式、副本封面、Chromaprint 匹配、重名保护及回收恢复',
  {
    skip: !existsSync(
      'node_modules/@seydx/node-av-ffmpeg-win32-x64/ffmpeg.exe',
    ),
  },
  async (t) => {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'king-tools-'));
    t.after(() => fs.rm(tmp, { recursive: true, force: true }));
    const root = await safeFolder(tmp, ['Music']),
      data = await safeFolder(tmp, ['data']),
      file = path.join(root, 'source.mp3');
    await fs.writeFile(file, testAudio());
    const image = path.join(data, 'pic.png');
    await fs.copyFile('public/covers.png', image);
    const before = await fs.readFile(file),
      entry = { track: song, file, artwork: { path: image } };
    const a = await audioPrint(file);
    for (const format of ['flac', 'mp3', 'wav']) {
      const options = { format, group: 'artist', embed: true };
      const target = path.join(root, await convert(root, data, entry, options));
      const info = await parseFile(target);
      assert.ok(Math.abs(info.format.duration - 71) < 3);
      if (format !== 'wav') assert.ok(info.common.picture?.length);
      assert.ok((await similarPrints(a, await audioPrint(target))) > 45);
      await assert.rejects(convert(root, data, entry, options), {
        code: 'EEXIST',
      });
    }
    await assert.rejects(safeFolder(root, ['..']));
    const library = new Map([[song.id, entry]]),
      db = new Map();
    const tool = libraryTools({
      root,
      data,
      library,
      get: (k) => db.get(k),
      put: (k, v) => db.set(k, v),
      forget: (id) => library.delete(id),
      register: (f) => library.set(song.id, entry),
    });
    const audit = await tool({ op: 'audit', ids: [song.id] });
    assert.match(audit.rows[0].text, /通过/);
    const { bin } = await tool({ op: 'recycle', ids: [song.id] });
    assert.equal(library.size, 0);
    assert.equal(existsSync(file), false);
    await tool({ op: 'restore', key: bin[0].key });
    assert.deepEqual(await fs.readFile(file), before);
  },
);
test('E 文件清单双向转换并拒绝不明网络路径', () => {
  for (const format of ['json', 'csv', 'm3u', 'm3u8']) {
    const { songs } = parseManifest(serialize([song], format), format, [song]);
    assert.equal(songs[0].id, 'abc');
  }
  for (const format of ['json', 'csv', 'm3u8', 'm3u'])
    assert.equal(
      parseManifest(serialize([online], format), format, []).songs[0].id,
      online.id,
    );
  assert.equal(
    parseManifest('https://invalid.example/f.mp3', 'm3u', []).songs.length,
    0,
  );
  assert.equal(mergeTracks([online], [song], true)[0].id, 'abc');
});
test('E 歌单更新校验旧版本、置顶和稳定 ID 去重', () => {
  const state = { likes: [], lists: [{ id: 'x', name: 'new', ids: ['abc'] }] },
    lib = new Map([['abc', { track: song }]]);
  const change = {
    op: 'revise',
    listId: 'x',
    items: [online, 'abc', 'abc'],
    pinned: true,
    base: ['abc'],
  };
  const result = changeCollection(state, change, lib);
  assert.deepEqual(result.lists[0].ids, ['net-12', 'abc']);
  assert.equal(result.lists[0].pinned, true);
  assert.throws(() => changeCollection(result, change, lib), { status: 409 });
});
test('E 暂停正在下载的任务，继续后保留一次完成记录', async () => {
  let calls = 0;
  const m = createTransfers({
    auto: false,
    notify() {},
    onTrack() {},
    save: async (t, report, signal) =>
      ++calls === 1
        ? new Promise((_, reject) =>
            signal.addEventListener('abort', () => reject(Error())),
          )
        : { track: song },
  });
  const added = m.add([online]);
  await Promise.resolve();
  m.pause(1);
  await added;
  assert.equal(m.store.getState().jobs[0].state, 'paused');
  await m.resume(1);
  assert.equal(m.store.getState().history.length, 1);
});

import { reuseVerified } from '../../src/shared/library/listening.mjs';
test('A 两条目录相差四秒，共用匹配双方的实测时长，排除混音和不同专辑', () => {
  const t = {
    ...online,
    duration: 244,
    artist: '徐良|小凌',
    album: '不良少年',
    title: '坏女孩',
  };
  const candidate = { ...t, artist: '徐良、小凌', duration: 246 };
  const row = { ...candidate, items: [candidate], uid: 'a' };
  const shared = new Map([['b', t]]);
  assert.equal(reuseVerified([row], shared).get('a'), t);
  for (const delta of [
    { album: '新专辑' },
    { duration: 251 },
    { title: '坏女孩(Remix版)' },
    { artist: '徐良' },
  ])
    assert.ok(!reuseVerified([{ ...row, ...delta }], shared).has('a'));
});
