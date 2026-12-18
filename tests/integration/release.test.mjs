import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePlaylist, createImporter } from '../../src/server/library/playlist-import.mjs';
import { changeCollection } from '../../src/shared/library/collections.mjs';
import { Deck } from '../../src/shared/playback/playback.mjs';
import { alternateStreams } from '../../src/shared/library/listening.mjs';
const one = {
  name: '冬',
  id: 5511,
  artists: [{ name: '歌手' }],
  album: { name: '专辑' },
  duration: 241100,
};
const qq = {
  id: 'qq-001al98243E0Lx',
  online: true,
  sourceId: '001al98243E0Lx',
  key: 'qq',
  title: '冬',
  artist: '歌手',
  album: '未知专辑',
  duration: 0,
};
const row = {
  ...qq,
  id: 'net-5511',
  sourceId: '5511',
  key: 'netease',
  duration: 241,
};
test('识别公开链接、分享文字和排行榜，拒绝其他主机及非歌单 URL', () => {
  for (const raw of [
    '网易云 https://music.163.com/#/playlist?id=42&x=a',
    'https://y.music.163.com/m/playlist?id=42',
    'https://music.163.com/#/discover/toplist?id=42',
    '42',
  ])
    assert.deepEqual(parsePlaylist(raw), { key: 'netease', id: '42' });
  assert.deepEqual(parsePlaylist('https://y.qq.com/n/ryqq/playlist/42'), {
    key: 'qq',
    id: '42',
  });
  for (const raw of [
    'http://127.0.0.1/?id=42',
    'https://music.163.com.invalid/playlist?id=42',
    'https://music.163.com/song?id=42',
    'https://y.qq.com/n/ryqq/songDetail/42',
    'https://user@music.163.com/playlist?id=42',
    '-42',
  ])
    assert.throws(() => parsePlaylist(raw));
});
test('网易云公开歌单只访问固定地址，按原顺序去重，截断超大列表', async () => {
  const load = createImporter({
    fetcher: async (url, opts) => {
      assert.equal(url, 'https://music.163.com/api/playlist/detail?id=42');
      assert.equal(opts.redirect, 'error');
      return Response.json({
        code: 200,
        result: {
          id: 42,
          name: '歌单',
          trackCount: 600,
          tracks: [
            one,
            one,
            ...Array.from({ length: 598 }, (_, i) => ({
              ...one,
              id: one.id + i + 10,
            })),
          ],
        },
      });
    },
  });
  const x = await load({
    op: 'link',
    input: 'https://music.163.com/#/playlist?id=42&token=bad',
  });
  assert.equal(x.songs[0].duration, 241);
  assert.equal(x.songs[1].id, 'net-5521');
  assert.equal(x.total, 600);
  assert.equal(x.songs.length, 499);
});
test('账号歌单支持完整歌手字段，不向网页转交 CLI 加密标识', async () => {
  const ncm = async (op, id) =>
    op === 'created'
      ? {
          recordCount: 1,
          records: [
            { name: '歌单', id: 'internal', originalId: 31, trackCount: 1 },
          ],
        }
      : id === 'internal'
        ? [{ ...one, originalId: 3311, artists: [], fullArtists: one.artists }]
        : [];
  const load = createImporter({ ncm });
  await assert.rejects(load({ op: 'tracks', input: '31' }));
  const data = await load({ op: 'created' });
  assert.equal(JSON.stringify(data).includes('internal'), false);
  const x = await load({ op: 'tracks', input: '31' });
  assert.equal(x.songs[0].artist, '歌手');
  assert.equal(x.songs[0].id, 'net-3311');
});
test('QQ 歌单分页读取，重复页不会无限循环', async () => {
  let calls = 0;
  const load = createImporter({
    accounts: async (b) => {
      calls++;
      return {
        list: { name: 'QQ', more: true, songs: [{ ...qq, mid: qq.sourceId }] },
      };
    },
  });
  const list = await load({ op: 'link', key: 'qq', input: '42' });
  assert.equal(calls, 2);
  assert.equal(list.songs.length, 1);
  assert.equal(list.partial, true);
});
test('混合导入原子去重，非法项目不产生残留，不保存账号或临时 URL', () => {
  const state = { lists: [], likes: [] },
    db = new Map([['local', { track: { id: 'local' } }]]);
  const add = (items) =>
    changeCollection(
      state,
      { op: 'import', items, name: '我的歌单' },
      db,
      () => 1,
    );
  assert.throws(() => add([qq, 'missing']));
  assert.deepEqual(state.lists, []);
  const x = add([{ ...qq, url: 'sensitive' }, 'local', row, qq]);
  assert.deepEqual(x.lists[0].ids, [qq.id, 'local', row.id]);
  assert.equal(x.savedOnline.length, 2);
  assert.ok(!JSON.stringify(x).includes('sensitive'));
});
test('换源先确认 QQ 时长，不误播同名现场版、翻唱或错误时长', async () => {
  const calls = [];
  const query = async (path, b) => {
    calls.push(b.op || b.key);
    if (b.op === 'timing') return { duration: 241 };
    if (path === '/music-search')
      return {
        rows: [
          {
            ...row,
            key: b.key,
            id: '5511',
            ...(b.key === 'netease'
              ? { duration: 180 }
              : b.key === 'migu'
                ? { title: '冬 (Live)' }
                : {}),
          },
        ],
      };
    return { track: { ...row, key: b.key, id: 'kw-5511' } };
  };
  const result = await alternateStreams(
    qq,
    query,
    new AbortController().signal,
  ).next();
  assert.equal(result.value.key, 'kuwo');
  assert.deepEqual(calls, ['timing', 'netease', 'migu', 'kuwo', 'check']);
});
test('中途断流继续原进度，备用失败后再换源，保留歌单编号', async () => {
  const d = new Deck(),
    calls = [];
  d.init = async () => {};
  d.callbacks.alternates = async function* () {
    yield row;
    yield { ...row, key: 'migu', id: 'mg-1' };
  };
  d.stream = async (t, from) => {
    calls.push([t.key, from]);
    if (t.key === 'netease') throw Error();
    d.current = { ready: true, el: { currentTime: from }, track: t };
  };
  d.dispose = () => {};
  await d.play(qq);
  d.current.el.currentTime = 73;
  await d.failed();
  assert.deepEqual(calls, [
    ['qq', 0],
    ['netease', 73],
    ['migu', 73],
  ]);
  assert.equal(d.track.id, qq.id);
  assert.equal(d.running, true);
  assert.equal(d.time, 73);
});
test('换源时点击暂停或切歌会取消旧请求，迟到的结果不抢播放', async () => {
  for (const pause of [true, false]) {
    const d = new Deck(),
      calls = [];
    d.init = async () => {};
    let wake, signal;
    d.callbacks.alternates = async function* (t, s) {
      signal = s;
      await new Promise((resolve) => (wake = resolve));
      yield row;
    };
    d.stream = async (t) => {
      calls.push(t.id);
      if (t.id === qq.id) throw Error('failed');
    };
    const pending = d.play(qq);
    await new Promise((r) => setImmediate(r));
    if (pause) d.pause();
    else await d.play({ ...row, id: 'new' });
    wake();
    await pending;
    assert.ok(signal.aborted);
    assert.deepEqual(calls, pause ? [qq.id] : [qq.id, 'new']);
  }
});

test('QQ 时长未知时暂停再播放，直接沿用可用的同版音源和进度', async () => {
  const d = new Deck(),
    calls = [];
  d.init = async () => {};
  d.callbacks.alternates = async function* () {
    yield row;
  };
  d.stream = async (t, from) => {
    calls.push([t.key, from]);
    if (t.key === 'qq') throw Error();
    d.current = {
      ready: true,
      el: { currentTime: from },
      track: t,
      duration: 241,
    };
  };
  d.dispose = () => {};
  await d.play(qq);
  d.current.el.currentTime = 84;
  d.pause();
  assert.equal(d.duration, 241);
  assert.equal(d.time, 84);
  await d.play(qq, d.time);
  assert.deepEqual(calls, [
    ['qq', 0],
    ['netease', 0],
    ['netease', 84],
  ]);
  assert.equal(d.track.id, qq.id);
});
test('关闭自动换源后，原线路失败只提示一次', async () => {
  const d = new Deck();
  let errors = 0;
  d.init = async () => {};
  d.callbacks.error = () => errors++;
  d.stream = async () => {
    throw Error();
  };
  await d.play(qq);
  assert.equal(errors, 1);
  assert.equal(d.running, false);
});
