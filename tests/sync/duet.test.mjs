import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duet } from '../../src/server/sync/duet.mjs';
function newPair() {
  const state = {
    likes: ['hidden', 'a'],
    history: ['outside', 'b'],
    lists: [{ id: 'one', name: '夜晚', ids: ['hidden', 'a'] }],
  };
  const records = new Map();
  const api = duet({
    state,
    get: (key) => records.get(key),
    put: (key, v) => records.set(key, v),
    queueChange: (f) => f(),
    art: async () => ({ bytes: 'test' }),
    member: async () => ({
      songs: [
        {
          sourceId: '77',
          title: '歌',
          artist: '歌手',
          duration: 130,
          cover: 'unshared',
        },
      ],
    }),
  });
  const session = {
    extra: true,
    approved: true,
    files: new Map(
      ['a', 'b'].map((id) => [
        'hash' + id,
        { entry: { track: { id, artist: '歌手', album: '专辑' } } },
      ]),
    ),
  };
  const send = (b) => api.phone(session, b);
  const tick = (v = {}) =>
    api.deck(session, {
      id: 'a',
      tab: 'main',
      queue: ['a', 'outside', 'b'],
      ...v,
    });
  return { tick, send, session, state, records };
}
test('资料只读不写入，遮蔽未共享歌曲，歌单修改保留上一版', async () => {
  const { send, state, session, records } = newPair();
  const body = {
    kind: 'profile',
    merge: true,
    phoneFirst: true,
    likes: ['hashb'],
    lists: [{ name: '夜晚', ids: ['hashb', 'outside'] }],
  };
  const r = await send(body);
  assert.deepEqual(r.likes, ['hasha']);
  assert.deepEqual(r.history, ['hashb']);
  assert.equal(r.merged, false);
  assert.equal(records.size, 0);
  session.write = true;
  await send(body);
  await send(body);
  assert.deepEqual(state.lists[0].ids, ['b', 'hidden', 'a']);
  assert.deepEqual(
    records.get('versions:one').map((x) => x.items),
    [['hidden', 'a']],
  );
});
test('会员推荐需要额外授权，电脑端只接受当前推荐内的歌曲编号', async () => {
  const { send, tick, session } = newPair();
  tick();
  await assert.rejects(send({ kind: 'member' }));
  session.member = true;
  const r = await send({ kind: 'member' });
  assert.equal(r.songs[0].cover, undefined);
  await assert.rejects(send({ kind: 'daily', id: '12' }));
  await send({ kind: 'daily', id: '77' });
  assert.equal(tick().commands[0].song.title, '歌');
});
test('遥控队列只接受本次共享歌曲，断开后不再下发命令', async () => {
  const { send, tick, session } = newPair();
  await assert.rejects(send({ kind: 'toggle' }));
  tick();
  assert.deepEqual((await send({ kind: 'status' })).queue, ['hasha', 'hashb']);
  await send({ kind: 'queue', queue: ['hashb', 'hashb', 'other', 'hasha'] });
  await send({ kind: 'volume', value: 10 });
  const commands = tick().commands;
  assert.deepEqual(commands[0].ids, ['b', 'a']);
  assert.equal(commands[1].value, 1);
  await send({ kind: 'toggle' });
  session.closed = true;
  assert.deepEqual(tick(), { active: false });
});
test('已有封面的手机可以只拉取歌手和专辑', async () => {
  const { send } = newPair();
  const req = { kind: 'art', hash: 'hasha' };
  assert.deepEqual(await send({ ...req, skip: true }), {
    artist: '歌手',
    album: '专辑',
  });
  assert.equal((await send(req)).bytes, 'test');
  await assert.rejects(send({ ...req, hash: 'hidden' }));
});
