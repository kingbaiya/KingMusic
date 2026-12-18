import test from 'node:test';
import assert from 'node:assert/strict';
import {
  Deck,
  insertNext,
  queueForSong,
  nextId,
  overlap,
  reorder,
  presets,
} from '../../src/shared/playback/playback.mjs';

test('拖动和插队保持唯一，指定的下一首优先于随机和循环', () => {
  const q = ['a', 'b', 'c', 'd'];
  assert.deepEqual(reorder(q, 'a', 'c'), ['b', 'c', 'a', 'd']);
  assert.deepEqual(reorder(q, 'd', 'a'), ['d', 'a', 'b', 'c']);
  const updated = insertNext(q, 'b', 'a');
  assert.deepEqual(updated, ['b', 'a', 'c', 'd']);
  assert.equal(
    nextId(updated, 'b', { forced: 'a', random: true, mode: 2 }),
    'a',
  );
  assert.deepEqual(q, ['a', 'b', 'c', 'd']);
});
test('点播插在当前歌曲后，原顺序保留且能接回下一首', () => {
  const queue = ['a', 'b', 'c'];
  const next = queueForSong(queue, 'b', 'x', 'after');
  assert.deepEqual(next, ['a', 'b', 'x', 'c']);
  assert.equal(nextId(next, 'x'), 'c');
  assert.deepEqual(queue, ['a', 'b', 'c']);
  assert.equal(nextId(next, 'x', { forced: 'a' }), 'a');
});
test('点播队尾模式、空队列和已移出队列的当前歌曲', () => {
  assert.deepEqual(queueForSong(['a', 'b'], 'a', 'x', 'tail'), ['a', 'b', 'x']);
  assert.deepEqual(queueForSong([], 'x', 'x', 'after'), ['x']);
  assert.deepEqual(queueForSong(['a', 'b'], 'removed', 'x', 'after'), [
    'a',
    'b',
    'x',
  ]);
  assert.deepEqual(queueForSong(['a', 'b'], 'a', 'x', 'list'), ['a', 'x', 'b']);
});
test('重复点播只跳转，原来的位置和手动排序保持不变', () => {
  const q = ['track-2', 'track-1', 'track-3'];
  for (const mode of ['after', 'tail', 'list'])
    for (const id of q) assert.equal(queueForSong(q, 'track-1', id, mode), q);
});
test('空队列不回填，末尾按播放模式处理', () => {
  const q = ['a', 'b'];
  assert.equal(nextId([], 'b'), null);
  assert.equal(nextId(q, 'b'), null);
  assert.equal(nextId(q, 'b', { mode: 1 }), 'a');
  assert.equal(nextId(q, 'b', { mode: 2 }), 'b');
  assert.equal(nextId(q, 'a', { auto: false, delta: -1 }), 'b');
  assert.equal(nextId(q, 'b', { random: true }), 'a');
  assert.equal(nextId(q, 'removed'), 'a');
});
test('极短歌曲淡化不超过两首中较短时长的一半', () => {
  assert.equal(overlap(5, 120, 6), 3);
  assert.equal(overlap(8, 1, 120), 0.5);
  assert.equal(overlap(0, 5, 5), 0);
  assert.ok(Object.values(presets).every((x) => x.length === 10));
});
function fake() {
  const d = new Deck(),
    marks = [];
  const node = () => ({
    connect() {},
    disconnect() {},
    start(when, from) {
      marks.push([when, from]);
    },
    stop() {
      this.stopped = true;
    },
  });
  const param = () => ({
    setValueAtTime() {},
    linearRampToValueAtTime() {},
    cancelScheduledValues() {},
    setTargetAtTime() {},
  });
  d.ctx = {
    currentTime: 50,
    resume: async () => {},
    createBufferSource: node,
    createGain: () => ({ ...node(), gain: param() }),
  };
  d.buffer = async (t) => ({ duration: t.duration });
  d.input = {};
  return { d, marks };
}
const a = { id: '1', duration: 120 },
  b = { id: '2', duration: 180 };
test('无缝模式在上一首的结束时刻启动下一首，交接不重播', async () => {
  const { d, marks } = fake();
  const tracks = [];
  d.callbacks.started = (t) => tracks.push(t.id);
  d.configure(b, 0);
  await d.play(a, 95);
  assert.deepEqual(marks, [
    [50, 95],
    [75, 0],
  ]);
  const old = d.current;
  d.ctx.currentTime = 75.25;
  old.node.onended();
  assert.equal(d.track.id, b.id);
  assert.equal(d.time, 0.25);
  assert.deepEqual(tracks, ['1', '2']);
});
test('交叉淡化按音频时钟提前切换，暂停阻止旧音频继续', async () => {
  const { d, marks } = fake();
  d.configure(b, 3);
  await d.play(a, 100);
  assert.deepEqual(marks, [
    [50, 100],
    [67, 0],
  ]);
  const old = d.current,
    next = d.upcoming;
  d.ctx.currentTime = 67.7;
  d.tick();
  assert.equal(d.current, next);
  d.pause();
  assert.equal(old.node.stopped, true);
  assert.equal(next.node.stopped, true);
  assert.ok(Math.abs(d.time - 0.7) < 0.00001);
  assert.equal(d.running, false);
});
test('清空队列或设置播完暂停会撤销预定的下一首', async () => {
  const { d } = fake();
  d.configure(b, 2);
  await d.play(a);
  const pending = d.upcoming;
  d.configure(null, 2);
  assert.equal(d.upcoming, null);
  assert.equal(pending.node.stopped, true);
  let ended = 0;
  d.callbacks.ended = () => ended++;
  d.ctx.currentTime = 170;
  d.current.node.onended();
  assert.equal(ended, 1);
  assert.equal(d.running, false);
});
test('快速切歌时，迟到的解码结果不替换当前音频', async () => {
  const { d } = fake();
  let ready;
  d.buffer = (t) =>
    t.id === a.id
      ? new Promise((resolve) => (ready = resolve))
      : Promise.resolve({ duration: 180 });
  const first = d.play(a);
  await Promise.resolve();
  await d.play(b);
  ready({ duration: 120 });
  await first;
  assert.equal(d.current.track.id, b.id);
  assert.equal(d.duration, 180);
});
