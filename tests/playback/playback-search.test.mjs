import test from 'node:test';
import assert from 'node:assert/strict';
import { aggregate } from '../../src/shared/library/discovery.mjs';
import {
  resolvePlayback,
  resolveSource,
  otherEdition,
  duplicateChecks,
  isCurrent,
} from '../../src/shared/library/listening.mjs';
const base = {
  key: 'kuwo',
  title: '天后',
  artist: '陈势安',
  album: '天后',
  duration: 285,
};
const a = { ...base, id: '1' },
  b = { ...base, id: '2' };
const original = { ...base, album: '再爱一遍', duration: 289, id: '3' };
const tracks = aggregate({ kuwo: [original, a, b] }, [], '天后');
const main = tracks.find((g) => g.duration === 285);
const other = tracks.find((g) => g.duration === 289);
function fake(calls) {
  return async (path, body) => {
    if (path === '/music-search') return { rows: [] };
    assert.equal(path, '/online');
    calls.push(body.id);
    if (body.id !== '2') throw Object.assign(Error('不可用'), { status: 422 });
    return { track: { ...b, id: 'kw-2', online: true, sourceId: '2' } };
  };
}

test('同平台两编号合为一行，首条不可用后可直接播放第二条，并正确识别选中状态', async () => {
  assert.equal(tracks.length, 2);
  assert.equal(main.items.length, 1);
  assert.equal(main.backups[0].id, '2');
  assert.deepEqual(duplicateChecks(tracks), [{ key: 'kuwo', group: main }]);
  const calls = [];
  const t = await resolvePlayback(main, fake(calls), null, {
    nativeOnly: true,
  });
  assert.equal(t.id, 'kw-2');
  assert.deepEqual(calls, ['1', '2']);
  assert.ok(isCurrent(main, t, null));
  assert.ok(!isCurrent(other, t, null));
  const explicit = await resolveSource(main, 'kuwo', fake([]));
  assert.equal(explicit.id, 'kw-2');
});
test('首条可播时不请求备用编号，取消或被限流时不继续请求', async () => {
  let calls = 0;
  const ctl = new AbortController();
  await resolveSource(main, 'kuwo', async () => {
    calls++;
    return { track: { ...a, online: true, sourceId: '1' } };
  });
  assert.equal(calls, 1);
  await assert.rejects(
    resolveSource(
      main,
      'kuwo',
      async () => {
        calls++;
        ctl.abort();
        throw Error('timeout');
      },
      ctl.signal,
    ),
    { name: 'AbortError' },
  );
  assert.equal(calls, 2);
  await assert.rejects(
    resolveSource(main, 'kuwo', async () => {
      calls++;
      throw Object.assign(Error('busy'), { status: 429 });
    }),
    /busy/,
  );
  assert.equal(calls, 3);
});
test('跨平台二次搜索允许相同专辑相同时长的重复编号，仍需逐一验证音源', async () => {
  const src = { ...a, key: 'migu', id: '7' };
  const calls = [];
  const result = await resolveSource(
    { ...src, items: [src] },
    'kuwo',
    (path, body) =>
      path === '/music-search' ? { rows: [a, b] } : fake(calls)(path, body),
  );
  assert.deepEqual(calls, ['1', '2']);
  assert.equal(result.id, 'kw-2');
});
test('不同发行版本只提供明确选择，不自动替换，不推荐其他歌手、现场版或时长不符的版本', async () => {
  await assert.rejects(
    resolvePlayback(other, fake([]), null, { nativeOnly: true }),
    /同版/,
  );
  const suggestion = await otherEdition(other, tracks, fake([]));
  assert.equal(suggestion.id, 'kw-2');
  assert.equal(suggestion.duration, 285);
  for (const delta of [
    { title: '天后 (Live)' },
    { artist: '另一位' },
    { duration: 249 },
    { title: '天后 (伴奏)' },
  ]) {
    const calls = [];
    assert.equal(
      await otherEdition(other, [{ ...main, ...delta }], fake(calls)),
      null,
    );
    assert.deepEqual(calls, []);
  }
});
test('QQ 网页播放器有时长不能视为已验证的直连音源', async () => {
  const item = {
    ...a,
    key: 'qq',
    id: '12345678901234',
    duration: 0,
    playerId: '123',
  };
  const req = async (path) => {
    if (path === '/qq-player') return { duration: 285 };
    if (path === '/music-search') return { rows: [] };
    throw Error('受限');
  };
  await assert.rejects(
    resolvePlayback({ ...item, items: [item] }, req, null, {
      nativeOnly: true,
    }),
    /同版/,
  );
  assert.equal(
    (await resolveSource({ ...item, items: [item] }, 'qq', req)).playerId,
    '123',
  );
});
