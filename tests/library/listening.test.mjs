import test from 'node:test';
import assert from 'node:assert/strict';
import { createQQPlayer } from '../../src/server/sources/qq-player.mjs';
import { decodeResults } from '../../src/server/sources/music-search.mjs';
import { artistParts, playbackLabel } from '../../src/shared/library/discovery.mjs';
import { isCommunityRoute, lxKeys, backups, platformOf } from '../../src/shared/sources/lx-routes.mjs';
import {
  playbackMatch,
  resolvePlayback,
  resolveSource,
  otherEdition,
  alternateStreams,
  isCurrent,
  qqFrame,
} from '../../src/shared/library/listening.mjs';
const song = { title: '风', artist: '李', duration: 313, album: '天空' };
const n = { ...song, key: 'netease', id: '37' },
  q = {
    title: '风',
    artist: '李',
    album: '',
    duration: 0,
    key: 'qq',
    playerId: '321',
    id: 'xyz',
  };
const group = { ...song, items: [n, q] };
test('五个官方来源和本地不合并，所有第三方线路统一显示为社区音源', () => {
  for (const key of ['netease', 'kuwo', 'kugou', 'migu', 'qq']) {
    assert.equal(isCommunityRoute(key), false);
    assert.notEqual(playbackLabel({ key, online: key !== 'qq' }), '社区音源');
  }
  for (const via of [...lxKeys, ...backups, 'qqDirect']) {
    assert.ok(isCommunityRoute(via));
    assert.equal(
      playbackLabel({
        key: platformOf(via),
        online: true,
        via: via === 'qqDirect' ? undefined : via,
      }),
      '社区音源',
    );
  }
});
test('社区音源自动选择跳过官方和本地，插件无同版后沿用备用线路', async () => {
  const calls = [];
  const result = await resolvePlayback(
    { ...group, local: song },
    async (path, b) => {
      if (path === '/route-pool')
        return { order: ['netease', 'lxwy', 'gd', 'ql'] };
      calls.push(b.key);
      if (b.key === 'lxwy') throw Error('未找到同版');
      return {
        track: {
          ...n,
          online: true,
          via: 'gd',
          sourceId: n.id,
          id: 'gd-' + n.id,
        },
      };
    },
    null,
    { communityOnly: true },
  );
  assert.equal(result.via, 'gd');
  assert.deepEqual(calls, ['lxwy', 'gd']);
});
test('社区全部失败时只返回社区错误，未启用插件不参与', async () => {
  const tried = [];
  await assert.rejects(
    resolvePlayback(
      group,
      async (path, b) => {
        if (path === '/route-pool')
          return { order: ['kuwo', 'netease', 'migu', 'kugou', 'qqDirect'] };
        if (path === '/music-search') return { rows: [] };
        tried.push(b.key);
        throw Error('不可用');
      },
      null,
      { communityOnly: true },
    ),
    (e) =>
      Object.keys(e.errors).sort().join() ===
      ['qqDirect', ...backups].sort().join(),
  );
  assert.deepEqual(tried.sort(), ['gd', 'ql', 'qq']);
});
test('凉凉：同剧原声带和原声专辑可以互认，其他剧集、伴奏和短片段不能替代', () => {
  const a = {
    title: '凉凉',
    artist: '杨宗纬/张碧晨',
    duration: 333,
    album: '三生三世十里桃花 电视剧原声带',
  };
  const b = {
    ...a,
    artist: '张碧晨|杨宗纬',
    album: '三生三世十里桃花 电视剧原声专辑',
  };
  assert.ok(playbackMatch(a, b));
  for (const delta of [
    { album: '另一部剧 电视剧原声专辑' },
    { album: b.album + ' 2' },
    { title: '凉凉（伴奏）' },
    { duration: 60 },
  ])
    assert.equal(playbackMatch(a, { ...b, ...delta }), false);
});
test('孤勇者：动画剧集副标题不影响识别，现场、翻唱不能混入', () => {
  const a = {
    title: '孤勇者',
    artist: '陈奕迅',
    duration: 256,
    album: '孤勇者',
  };
  const title = '孤勇者(《英雄联盟：双城之战》动画剧集中文主题曲)';
  assert.ok(playbackMatch(a, { ...a, title }));
  assert.ok(playbackMatch(a, { ...a, title: '孤勇者(电影 片名 插曲)' }));
  for (const alt of [
    title + ' (Live)',
    '孤勇者(电影 现场版 主题曲)',
    '孤勇者(《某剧》翻唱主题曲)',
  ])
    assert.equal(playbackMatch(a, { ...a, title: alt }), false);
});
test('珊瑚海：共同署名的艺名仅在专辑、时长和歌手一致时生效', () => {
  const a = {
    title: '珊瑚海',
    artist: '周杰伦/Lara梁心颐',
    album: '十一月的萧邦',
    duration: 255,
  };
  const b = { ...a, artist: '梁心颐、周杰伦', duration: 256 };
  assert.ok(playbackMatch(a, b));
  for (const delta of [
    { artist: '梁心颐' },
    { artist: '周杰伦、其他人' },
    { album: '' },
    { duration: 0 },
    { duration: 290 },
  ])
    assert.equal(playbackMatch(a, { ...b, ...delta }), false);
});
test('客官不可以和起风了：接近的另版只建议手动选择，优先原专辑，排除短版', async () => {
  for (const [title, artist, album, duration, other] of [
    ['客官不可以', '徐良、小凌', '犯贱', 231, 225],
    ['起风了', '买辣椒也用券', '起风了 (旧版)', 312, 325],
  ]) {
    const hit = { title, artist, album, duration, uid: 'a' };
    const make = (name, id, seconds = other) => {
      const row = {
        title,
        artist,
        album: name,
        duration: seconds,
        id,
        key: 'migu',
      };
      return { ...row, uid: id, items: [row] };
    };
    const right = make(title === '起风了' ? title : album, 'm1');
    const wrong = make('另一张专辑', 'm2');
    assert.ok(!playbackMatch(hit, right));
    const result = await otherEdition(
      hit,
      [make(album, 'm3', 60), ...(title === '起风了' ? [] : [wrong]), right],
      async (path, b) => {
        assert.equal(b.id, 'm1');
        return { track: { ...right, online: true, sourceId: b.id } };
      },
    );
    assert.equal(result.duration, other);
  }
});
const pooledOptions = { usePool: true, nativeOnly: true };
test('QQ 时长查询失败，仍可用同编号插件，拒绝不符的 playerId 和跨平台猜测', async () => {
  const hits = [];
  const req = async (path, b) => {
    if (path === '/route-pool') return { order: ['lxtx', 'qqDirect'] };
    hits.push([path, b.key]);
    if (b.op === 'timing') throw Error('暂不可用');
    return {
      track: {
        ...q,
        online: true,
        sourceId: q.id,
        duration: 313,
        via: 'lxtx',
        playerId: b.key === 'lxtx' ? q.playerId : '999',
      },
    };
  };
  const g = { ...q, items: [q] };
  assert.equal(
    (await resolvePlayback(g, req, null, pooledOptions)).via,
    'lxtx',
  );
  assert.deepEqual(hits, [
    ['/online', 'qq'],
    ['/online', 'lxtx'],
  ]);
  await assert.rejects(
    resolvePlayback(
      g,
      async (path, b) => {
        if (path === '/music-search') throw Error('不应跨平台');
        const r = await req(path, b);
        if (r.track) r.track.playerId = '999';
        return r;
      },
      null,
      pooledOptions,
    ),
    (e) => !!e.errors.lxtx && Object.keys(e.errors).length === 2,
  );
});
test('酷狗中途断流可按原 hash 换到插件，搜索中未标免费仍不尝试', async () => {
  const hash = 'A'.repeat(32);
  const track = {
    ...song,
    online: true,
    key: 'kugou',
    id: 'kg-' + hash,
    sourceId: hash,
  };
  const alternate = await alternateStreams(
    track,
    async (path, b) => {
      if (path === '/route-pool') return { order: ['lxkg'] };
      assert.equal(b.id, hash);
      return { track: { ...track, id: 'lxkg-' + hash, via: 'lxkg' } };
    },
    null,
    true,
  ).next();
  assert.equal(alternate.value.via, 'lxkg');
  const row = { ...song, key: 'kugou', id: '3', hash, free: false };
  await assert.rejects(
    resolveSource({ ...row, items: [row] }, 'lxkg', () => assert.fail()),
    /免费/,
  );
});
test('合唱组合关键词无匹配时按歌名补搜，保留全体歌手并优先有专辑、时长的条目', async () => {
  const a = { ...n, artist: '甲、乙' };
  const target = { ...a, key: 'migu', id: '2', artist: '乙|甲' };
  const terms = [];
  const result = await resolvePlayback(
    { ...a, items: [a] },
    async (path, b) => {
      if (path === '/route-pool') return { order: ['migu'] };
      if (path === '/music-search') {
        terms.push(b.term);
        return {
          rows:
            b.term === a.title
              ? [
                  { ...target, id: '3', artist: '甲' },
                  { ...target, id: '4', album: '', duration: 0 },
                  target,
                ]
              : [],
        };
      }
      if (b.key !== 'migu') throw Error('不可用');
      return { track: { ...target, sourceId: b.id } };
    },
    null,
    pooledOptions,
  );
  assert.equal(result.sourceId, '2');
  assert.deepEqual(terms, ['风 甲、乙', '风']);
});
test('坏女孩：咪咕播放信息用竖线分隔合唱歌手，仍须校验完整阵容、专辑和版本', async () => {
  const hit = {
    title: '坏女孩',
    artist: '徐良、小凌',
    album: '不良少年',
    duration: 246,
    key: 'kuwo',
    id: '22837479',
  };
  const row = { ...hit, key: 'migu', id: '600902000008857091', duration: 244 };
  const track = { ...row, sourceId: row.id, online: true, artist: '徐良|小凌' };
  const request = async (url) =>
    url === '/music-search' ? { rows: [row] } : { track };
  const result = await resolveSource({ ...hit, items: [hit] }, 'migu', request);
  assert.equal(result, track);
  assert.deepEqual(artistParts(result.artist), [
    { name: '徐良' },
    { text: '|' },
    { name: '小凌' },
  ]);
  assert.ok(
    playbackMatch(
      { ...hit, duration: 242 },
      { ...track, artist: '小凌｜徐良' },
    ),
  );
  for (const delta of [
    { artist: '徐良' },
    { artist: '徐良|别人' },
    { title: '坏女孩 (DJ版)' },
    { album: '徐良原创合集' },
    { duration: 183 },
  ])
    assert.equal(playbackMatch(hit, { ...track, ...delta }), false);
});
test('优先本地，且不向外部平台发送曲目信息', async () => {
  const local = { ...song, id: 'local' };
  let calls = 0;
  assert.equal(
    await resolvePlayback({ ...group, local }, () => {
      calls++;
    }),
    local,
  );
  assert.equal(calls, 0);
});
test('网易云不可用时可改用匹配的 QQ 播放器，手动选择时不静默换源', async () => {
  const calls = [];
  const req = async (url) => {
    calls.push(url);
    if (url === '/online') throw Error('受限');
    if (url === '/music-search') return { rows: [] };
    return { duration: 312 };
  };
  const found = await resolvePlayback(group, req);
  assert.equal(found.playerId, q.playerId);
  assert.deepEqual(calls, [
    '/online',
    '/music-search',
    '/music-search',
    '/music-search',
    '/qq-player',
  ]);
  assert.ok(isCurrent(group, n, found));
  await assert.rejects(resolveSource(group, 'netease', req), /受限/);
});
test('其他平台结果可匹配相同版本并播放，不接受错误歌曲、专辑或时长', async () => {
  const item = { ...song, key: 'migu', id: '1' },
    other = { ...item, items: [item] };
  const play = async (url, body) =>
    url === '/music-search'
      ? { rows: body.key === 'netease' ? [n] : [q] }
      : { track: { ...n, sourceId: n.id, online: true }, duration: 325 };
  assert.equal((await resolvePlayback(other, play)).sourceId, n.id);
  await assert.rejects(resolveSource(other, 'qq', play), /时长/);
  for (const changed of [
    { artist: '另一人' },
    { title: '风 (Live)' },
    { album: '旧版' },
    { duration: 350 },
  ]) {
    await assert.rejects(
      resolveSource({ ...other, ...changed }, 'netease', play),
    );
  }
  await assert.rejects(
    resolveSource(other, 'netease', async () => ({
      rows: [n, { ...n, id: '40' }],
    })),
    /多个版本/,
  );
});
test('快切或取消时不再尝试其他平台，不让旧请求抢播', async () => {
  const controller = new AbortController();
  let calls = 0;
  const req = async () => {
    calls++;
    controller.abort();
    return { track: { ...n, sourceId: n.id } };
  };
  await assert.rejects(resolvePlayback(group, req, controller.signal), {
    name: 'AbortError',
  });
  assert.equal(calls, 1);
});
test('仅数字歌曲编号可以嵌入 QQ 官方页面，验证时长并合并重复请求', async () => {
  const raw = (id) =>
    JSON.stringify({
      code: 0,
      data: {
        song: { itemlist: [{ id, mid: 'xyz', name: '风', singer: '李' }] },
      },
    });
  assert.equal(decodeResults('qq', raw(321)).rows[0].playerId, '321');
  assert.equal(
    decodeResults('qq', raw('1&url=evil')).rows[0].playerId,
    undefined,
  );
  let calls = 0;
  const read = createQQPlayer(async (url, init) => {
    calls++;
    assert.equal(
      url,
      'https://i.y.qq.com/n2/m/outchain/player/index.html?songid=321&songtype=0',
    );
    assert.equal(init.redirect, 'error');
    return new Response('<span class="time total">05:12</span>', {
      headers: { 'Content-Type': 'text/html' },
    });
  });
  for (const id of ['0', 'https://test/', '1&y=3', null, 3]) {
    assert.equal(qqFrame(id), null);
    await assert.rejects(read({ id }), { status: 400 });
  }
  const results = await Promise.all([read({ id: '321' }), read({ id: '321' })]);
  assert.deepEqual(results, [{ duration: 312 }, { duration: 312 }]);
  assert.equal(calls, 1);
  const bad = createQQPlayer(
    async () =>
      new Response('<span class="time total">00:00</span>', {
        headers: { 'Content-Type': 'text/html' },
      }),
  );
  await assert.rejects(bad({ id: '321' }), { status: 502 });
});

test('快速切换搜索平台遇到冷却只重试一次，不把不同编号的同名歌曲标为正在播放', async () => {
  const target = { ...q, playerId: '91' };
  assert.equal(isCurrent(group, n, target), false);
  assert.equal(
    isCurrent(group, { ...n, online: true, sourceId: '808' }, null),
    false,
  );
  let calls = 0;
  const request = async (url) => {
    if (url === '/qq-player') return { duration: 312 };
    if (++calls === 1) throw Error('搜索过于频繁，请稍后重试');
    return { rows: [q] };
  };
  const item = { ...song, key: 'kuwo', id: '23' };
  assert.equal(
    (await resolveSource({ ...item, items: [item] }, 'qq', request)).playerId,
    q.playerId,
  );
  assert.equal(calls, 2);
});

test('艺名差异必须由歌名、专辑、时长共同确认，不把署名的原唱当作演唱者', async () => {
  const item = {
    key: 'migu',
    id: '21',
    artist: '艺名甲',
    title: '风',
    album: '风',
    duration: 325,
  };
  const row = {
    ...item,
    key: 'netease',
    id: '22',
    artist: '姓名乙（艺名甲）',
    duration: 326,
  };
  const result = await resolveSource(
    { ...item, items: [item] },
    'netease',
    async (url) =>
      url === '/music-search'
        ? { rows: [row] }
        : { track: { ...row, sourceId: '22', online: true } },
  );
  assert.equal(result.sourceId, '22');
  assert.ok(isCurrent({ ...item, items: [item] }, result, null));
  for (const delta of [
    { album: '' },
    { album: '旧版' },
    { duration: 0 },
    { duration: 312 },
    { artist: '翻唱者(原唱：艺名甲)' },
    { artist: '姓名乙、另一位(艺名甲)' },
    { title: '风 (Live)' },
    { title: '风 (伴奏)' },
  ])
    assert.equal(playbackMatch(item, { ...row, ...delta }), false);
});
test('影视主题曲说明只在匹配时忽略，QQ 播放器须有一致的真实时长', async () => {
  const item = {
    ...song,
    title: '风 (网络电影《山海》主题曲)',
    key: 'migu',
    id: '8',
  };
  const target = { ...item, items: [item] };
  const req = (duration) => async (url, body) => {
    if (url === '/music-search') {
      assert.equal(body.term, '风 李');
      return { rows: [q] };
    }
    return { duration };
  };
  assert.equal(
    (await resolveSource(target, 'qq', req(312))).playerId,
    q.playerId,
  );
  for (const duration of [0, 303])
    await assert.rejects(resolveSource(target, 'qq', req(duration)), /时长/);
  assert.equal(target.title, item.title);
  for (const title of [
    '风 (现场版)',
    '风 (Live)',
    '风 (翻唱)',
    '风 (旧版)',
    '风 (伴奏)',
    '风 (电影《山海》主题曲 Live)',
  ])
    assert.equal(playbackMatch({ ...item, title }, song), false);
});

test('从 QQ 搜索点播时先校验时长，能用原生播放器就不嵌入网页，手选 QQ 仍保留原来源', async () => {
  const group = { ...q, items: [q] };
  const calls = [];
  const request = async (url) => {
    calls.push(url);
    if (url === '/qq-player') return { duration: 312 };
    if (url === '/music-search') return { rows: [n] };
    return { track: { ...n, online: true, sourceId: n.id } };
  };
  const native = await resolvePlayback(group, request);
  assert.equal(native.key, 'netease');
  assert.ok(isCurrent(group, native, null));
  assert.equal(
    isCurrent({ ...group, items: [{ ...q, playerId: '123' }] }, native, null),
    false,
  );
  assert.deepEqual(calls, ['/qq-player', '/music-search', '/online']);
  assert.equal((await resolveSource(group, 'qq', request)).key, 'qq');
});
test('QQ 旧版时长不同或公开流不可用，保留已检查的原播放器', async () => {
  const group = { ...q, items: [q] };
  for (const duration of [313, 325]) {
    let checks = 0,
      native = 0;
    const request = async (url) => {
      if (url === '/qq-player') {
        checks++;
        return { duration };
      }
      if (url === '/music-search') return { rows: [n] };
      native++;
      throw Error('没有公开音源');
    };
    const track = await resolvePlayback(group, request);
    assert.equal(track.playerId, q.playerId);
    assert.equal(checks, 1);
    assert.equal(native, duration === 325 ? 0 : 1);
  }
});

test('从咪咕点播优先使用咪咕，其他平台没有公开来源时可切换同版咪咕', async () => {
  const m = { ...song, key: 'migu', id: '600902000009525578' };
  const calls = [];
  const req = async (url, body) => {
    calls.push(body.key);
    if (url === '/music-search') return { rows: [m] };
    if (body.key === 'netease') throw Error('不可用');
    return { track: { ...m, sourceId: m.id, online: true } };
  };
  assert.equal((await resolvePlayback({ ...m, items: [m] }, req)).key, 'migu');
  assert.deepEqual(calls, ['migu']);
  calls.length = 0;
  assert.equal((await resolvePlayback(group, req)).key, 'migu');
  assert.deepEqual(calls, ['netease', 'migu', 'migu']);
});
