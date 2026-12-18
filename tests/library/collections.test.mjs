import { test } from 'node:test';
import assert from 'node:assert/strict';
import { onlineRecord, changeCollection } from '../../src/shared/library/collections.mjs';
import { nextId } from '../../src/shared/playback/playback.mjs';
const a = {
  online: true,
  id: 'net-7',
  key: 'netease',
  sourceId: '7',
  title: '曲目',
  artist: '歌手',
  album: '唱片',
  duration: 211,
  cover: 'https://p1.music.126.net/a.jpg?extra=temporary',
};
const b = {
  ...a,
  key: 'kugou',
  sourceId: 'A'.repeat(32),
  id: 'kg-' + 'A'.repeat(32),
  albumId: '1234',
};
function context() {
  const state = { likes: [], lists: [] };
  const library = new Map([['local', { track: { id: 'local' } }]]);
  const run = (op, id, args = {}) =>
    Object.assign(
      state,
      changeCollection(state, { op, id, ...args }, library, () =>
        String(state.lists.length + 1),
      ),
    );
  return { run, state };
}
test('四个直连平台仅保留稳定字段，不保存 URL 参数、音源、账号和伪造字段', () => {
  for (const t of [
    a,
    b,
    { ...a, key: 'kuwo', sourceId: '7', id: 'kw-7' },
    {
      ...a,
      key: 'migu',
      sourceId: '600902000009525578',
      id: 'mg-600902000009525578',
    },
  ]) {
    const entry = onlineRecord({
      ...t,
      url: 'temporary',
      accesskey: 'temporary',
      demo: 1,
      filename: 'temporary',
    });
    assert.equal(entry.id, t.id);
    assert.equal(entry.demo, undefined);
    assert.ok(!JSON.stringify(entry).includes('temporary'));
  }
  assert.equal(onlineRecord(b).albumId, '1234');
  assert.equal(onlineRecord(b).cover, null);
  for (const patch of [
    { key: 'qq' },
    { key: 'constructor' },
    { sourceId: '8' },
    { title: '' },
    { duration: -1 },
    { id: 'local' },
    { online: false },
  ])
    assert.equal(onlineRecord({ ...a, ...patch }), null);
});
test('本地和两个平台歌曲可以顺序连播、调整顺序和去重', () => {
  const { run, state } = context();
  run('new', a.id, { name: '测试', song: a });
  for (const t of [{ id: 'local' }, b, a])
    run('add', t.id, { listId: '1', song: t });
  const ids = state.lists[0].ids;
  assert.deepEqual(ids, [a.id, 'local', b.id]);
  assert.equal(nextId(ids, a.id), 'local');
  assert.equal(nextId(ids, 'local'), b.id);
  run('move', b.id, { listId: '1', to: 'local' });
  assert.deepEqual(state.lists[0].ids, [a.id, b.id, 'local']);
  assert.equal(state.savedOnline.length, 2);
});
test('多个歌单共用收藏，只有删除最后一处引用时才释放记录', () => {
  const { run, state } = context();
  run('like', a.id, { song: a });
  run('new', a.id, { name: '一' });
  run('new', a.id, { name: '二' });
  run('like', a.id);
  run('remove', a.id, { listId: '1' });
  assert.equal(state.savedOnline.length, 1);
  run('delete', null, { listId: '2' });
  assert.deepEqual(state.savedOnline, []);
  run('like', 'local');
  run('new', null, { name: '三', ids: ['local', 'local'] });
  assert.deepEqual(state.lists.at(-1).ids, ['local']);
  assert.deepEqual(state.likes, ['local']);
});
test('错误歌单和无效歌曲不产生部分写入', () => {
  const { run, state } = context();
  run('new', null, { name: '一' });
  const before = JSON.stringify(state);
  for (const op of [
    () => run('new', a.id, { song: a, name: '一' }),
    () => run('add', b.id, { listId: '1', song: a }),
    () => run('like', a.id, { song: b }),
    () => run('add', a.id, { song: a, listId: '0' }),
    () => run('move', a.id, { to: b.id, listId: '1' }),
  ])
    assert.throws(op);
  assert.equal(JSON.stringify(state), before);
});
