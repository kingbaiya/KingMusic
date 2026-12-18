import test from 'node:test';
import assert from 'node:assert/strict';
import { previewPlan, previewRecording } from '../../src/shared/library/listening.mjs';
import { StreamPreparation, bufferedUntil } from '../../src/shared/playback/stream-preparation.mjs';
import { deviceFeatures, playbackSnapshot } from '../../src/shared/device-contract.mjs';
import { metric, report } from '../../src/shared/runtime.mjs';
const item = {
  id: '928',
  key: 'netease',
  title: '天后',
  artist: '陈势安',
  duration: 261,
  album: '天后',
};
const group = { ...item, items: [item], uid: 'test' };
const track = { ...item, id: 'net-928', sourceId: item.id, online: true };
test('自动验证有上限并跳过本地和无权播放的酷狗版本', () => {
  const skip = [
    { ...group, local: {} },
    { ...group, items: [{ key: 'kugou', hash: 'X', free: false }] },
  ];
  assert.deepEqual(previewPlan(skip), []);
  assert.equal(previewPlan(Array(20).fill(group)).length, 6);
});
test('预检只用已知 ID 且拒绝错误版本', async () => {
  const check = async (updated) =>
    previewRecording(
      group,
      async (path, b) => {
        assert.equal(path, '/online');
        assert.equal(b.op, 'check');
        return { track: updated };
      },
      new AbortController().signal,
    );
  assert.equal((await check(track)).id, track.id);
  assert.equal(await check({ ...track, sourceId: '256' }), null);
});
test('准备下一首时换歌取消旧请求，过期结果无法抢占当前计划', async () => {
  let resume, aborted;
  const p = new StreamPreparation(
    (t, s) => {
      aborted = s;
      return new Promise((r) => (resume = r));
    },
    () => ({}),
  );
  const pending = p.plan(track, 10);
  p.clear();
  assert.equal(aborted.aborted, true);
  resume('audio');
  await pending;
  assert.equal(p.take(track), null);
});
test('预解析遵守时限、省流量与一次性复用', async () => {
  let calls = 0;
  const p = new StreamPreparation(
    async () => {
      calls++;
      return 'sample';
    },
    () => ({}),
  );
  await p.plan(track, 50);
  await p.plan(track, 5, false);
  assert.equal(calls, 0);
  await p.plan(track, 20);
  await p.plan(track, 4);
  assert.equal(calls, 1);
  assert.equal(p.take(track).preload, 'metadata');
  assert.equal(p.take(track), null);
});
test('已缓存进度不跨过未缓冲的空白区段', () => {
  const buffered = { length: 2, start: (i) => i * 20, end: (i) => i * 20 + 5 };
  assert.equal(bufferedUntil({ currentTime: 2, buffered }), 5);
  assert.equal(bufferedUntil({ currentTime: 12, buffered }), 0);
});
test('诊断记录有界且设备快照不包含曲名、URL 或路径', () => {
  for (let i = 0; i < 90; i++) metric('sample', i, 200);
  assert.equal(report().length, 80);
  assert.equal(deviceFeatures.sync, false);
  const snapshot = playbackSnapshot({
    current: track,
    queue: ['net-928', 'https://example.org/song'],
    position: -1,
  });
  assert.deepEqual(snapshot.queue, [track.id]);
  assert.equal(snapshot.position, 0);
  assert.equal(JSON.stringify(snapshot).includes(track.title), false);
});

test('预检保留同平台备用编号，第一条只有试听时继续校验同一录音', async () => {
  const backup = { ...item, id: '929' };
  const ids = [];
  const hit = await previewRecording(
    { ...group, backups: [backup] },
    async (p, b) => {
      ids.push(b.id);
      if (b.id === item.id) throw Error('片段试听');
      return { track: { ...track, id: 'net-929', sourceId: '929' } };
    },
    new AbortController().signal,
  );
  assert.deepEqual(ids, ['928', '929']);
  assert.equal(hit.sourceId, '929');
});
