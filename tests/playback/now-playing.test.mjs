import test from 'node:test';
import assert from 'node:assert/strict';
import { nowPlaying } from '../../src/client/player/now-playing.mjs';
const local = {
  id: 'file',
  title: '晚潮',
  artist: '岛屿',
  album: '夜航',
  duration: 201,
};
const current = {
  ...local,
  id: 'net-123',
  online: true,
  key: 'netease',
  sourceId: '123',
};
const route = { ...current, id: 'kw-17', key: 'kuwo', sourceId: '17' };
const group = (t) => ({
  ...t,
  uid: t.id,
  items: [{ ...t, id: t.sourceId, sourceId: undefined }],
});
test('playback mark distinguishes selection, play, pause and switching', () => {
  for (const [info, state] of [
    [{}, 'ready'],
    [{ playing: true }, 'playing'],
    [{ hasStarted: true }, 'paused'],
    [{ playing: true, switching: true }, 'switching'],
  ]) {
    const now = nowPlaying({ current, ...info });
    assert.equal(now.state, state);
    assert.deepEqual(now.props(current), {
      'data-now': state,
      'aria-current': 'true',
    });
    assert.equal(now.props(local), undefined);
  }
});
test('prefer original queue entry to audible fallback and a metadata-only equivalent', () => {
  const now = nowPlaying({ current, route });
  assert.equal(now.find([local, route, current]), 2);
  assert.equal(now.find([local, route]), 1);
  assert.equal(now.find([route], [current]), 0);
  assert.equal(now.search([group(route), group(current)]), 1);
  assert.equal(now.search([group(route)]), 0);
  assert.equal(now.match({ ...current, key: 'qq' }), 0);
  assert.equal(now.match({ key: 'kuwo', id: '123' }), 0);
});
test('only infer one unambiguous cross-platform recording', () => {
  const now = nowPlaying({ current });
  assert.equal(now.find([local]), 0);
  assert.equal(now.find([local, { ...local, id: 'other' }]), -1);
  for (const change of [
    { artist: '其他歌手' },
    { title: '晚潮 (Live)' },
    { duration: 222 },
    { duration: 0 },
    { album: '演唱会' },
    { demo: 0 },
    { key: 'webdav' },
  ])
    assert.equal(now.find([{ ...local, ...change }]), -1);
  const own = nowPlaying({ current: local });
  assert.equal(own.find([{ ...local, id: 'copy' }]), -1);
  assert.equal(own.find([route], [local]), 0);
});
test('merged search recognizes local, secondary and verified sources', () => {
  const now = nowPlaying({ current });
  const g = group({ ...route, title: '新歌', artist: '另一位' });
  assert.equal(now.search([g]), -1);
  assert.equal(now.search([g], new Map([[g.uid, current]])), 0);
  assert.equal(now.search([{ ...g, backups: group(current).items }]), 0);
  assert.equal(nowPlaying({ current: local }).search([{ ...g, local }]), 0);
});
test('QQ web player does not keep marking the previous song as playing', () => {
  const qq = { ...local, key: 'qq', id: 'x', playerId: '71' };
  const now = nowPlaying({ current, playing: true }, qq);
  assert.equal(now.state, 'external');
  assert.equal(now.find([current, local]), -1);
  assert.equal(now.find([current, { ...qq, id: 'qq-x', sourceId: 'x' }]), 1);
  assert.equal(
    now.search([{ items: [{ key: 'qq', playerId: '72' }] }, { items: [qq] }]),
    1,
  );
});
