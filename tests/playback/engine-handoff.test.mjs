import test from 'node:test';
import assert from 'node:assert/strict';
import { Deck } from '../../src/shared/playback/playback.mjs';
import { engineFor } from '../../src/shared/playback/audio-engines.mjs';
import { StreamPreparation } from '../../src/shared/playback/stream-preparation.mjs';
import { continuity } from '../../src/shared/playback/continuity.mjs';
import { signalMap, routeCost, rankedChoices } from '../../src/shared/sources/routing-strategy.mjs';
import { bindings } from '../../src/client/state/bindings.mjs';
const song = {
  id: 'net-11',
  key: 'netease',
  sourceId: '11',
  online: true,
  duration: 120,
  title: '海风',
  artist: '灯塔',
};
const other = { ...song, key: 'kuwo', id: 'kw-77', sourceId: '77' };
const a = { id: 'a', duration: 100 },
  b = { id: 'b', duration: 110 };
function buffered() {
  const deck = new Deck();
  const node = () => ({
    connect() {},
    disconnect() {},
    start() {},
    stop() {
      this.stopped = true;
    },
  });
  deck.ctx = {
    currentTime: 10,
    async resume() {},
    createBufferSource: node,
    createGain: () => ({
      ...node(),
      gain: {
        setValueAtTime() {},
        linearRampToValueAtTime() {},
        cancelScheduledValues() {},
      },
    }),
  };
  deck.input = {};
  deck.buffer = async (t) => (t.online ? null : { duration: t.duration });
  return deck;
}
const fakeEl = () => ({
  readyState: 4,
  currentTime: 0,
  play: async () => {},
  pause() {},
  removeAttribute() {},
  load() {},
});
test('BN selects independent controls and preserves member session on pause, seek and resume', async () => {
  const d = buffered(),
    events = [];
  assert.equal(engineFor({ el: {} }).id, 'media');
  assert.equal(engineFor({ el: {}, direct: true }).id, 'direct');
  d.callbacks.member = async () => ({
    currentTime: 6,
    duration: 120,
    hold: (x) => events.push(x),
    close: () => events.push('close'),
  });
  await d.play(song);
  assert.equal(d.engine.id, 'member');
  d.pause();
  d.seek(9);
  assert.equal(d.time, 9);
  await d.play(song, d.time);
  assert.equal(d.engine.effects, false);
  d.stop();
  assert.deepEqual(events, [true, false, 'close']);
});
test('BN discards a late account session and never replaces the new local track', async () => {
  const d = buffered();
  let finish,
    closed = 0;
  d.callbacks.member = () => new Promise((ok) => (finish = ok));
  const old = d.play(song);
  await new Promise((r) => setImmediate(r));
  await d.play(a);
  finish({ close: () => closed++ });
  await old;
  assert.equal(closed, 1);
  assert.equal(d.engine.id, 'buffer');
  assert.equal(d.track.id, 'a');
});
test('AW schedules trimmed tracks on the audio clock with no overlap at zero fade', async () => {
  const d = buffered();
  d.tune({ intro: 3, outro: 4 });
  d.configure(b, 0);
  await d.play(a);
  assert.equal(d.upcoming.when, 103);
  const tail = d.current;
  d.ctx.currentTime = 103.2;
  d.tick();
  assert.equal(d.track.id, b.id);
  assert.ok(Math.abs(d.time - 3.2) < 0.00001);
  assert.equal(tail.node.stopped, true);
});
test('AW invalidates pending decoded audio for sleep, a loop and disabled preparation', async () => {
  const d = buffered();
  d.configure(b, 0);
  await d.play(a);
  const scheduled = d.upcoming;
  d.setOptions(false, false);
  assert.equal(scheduled.node.stopped, true);
  assert.equal(d.upcoming, null);
  d.setOptions(true, false);
  await Promise.resolve();
  assert(d.upcoming);
  d.setLoop({ id: 'a', a: 15, b: 20 });
  assert.equal(d.upcoming, null);
  d.setLoop(null);
  d.configure(null, 0);
  await Promise.resolve();
  assert.equal(d.upcoming, null);
});
test('AW media buffer survives an end event followed by a queue re-render', async () => {
  const d = buffered(),
    el = fakeEl();
  let resolves = 0;
  d.prefetch = new StreamPreparation(
    async () => {
      resolves++;
      return 'public';
    },
    () => el,
  );
  d.configure(other, 0);
  await d.play(a);
  d.ctx.currentTime = 95;
  d.tick();
  await Promise.resolve();
  assert.equal(el.preload, 'metadata');
  d.ctx.currentTime = 106;
  d.tick();
  assert.equal(el.preload, 'auto');
  d.ctx.currentTime = 110;
  let pending;
  d.callbacks.ended = () => {
    pending = d.play(other);
    d.configure(song, 0);
  };
  d.current.node.onended();
  await pending;
  assert.equal(d.current.el, el);
  assert.equal(resolves, 1);
  assert.equal(d.engine.id, 'direct');
  d.stop();
});
test('AW manual skip during pre-resolution cancels stale samples; a matching handoff shares its request', async () => {
  const d = buffered();
  let done, signal;
  d.prefetch = new StreamPreparation(
    (t, s) =>
      new Promise((r) => {
        signal = s;
        done = r;
      }),
    fakeEl,
  );
  const ready = d.prefetch.plan(other, 5, true, { advance: true });
  const play = d.play(other);
  d.configure(song, 0);
  assert.equal(signal.aborted, false);
  done('media');
  await ready;
  await play;
  assert.equal(d.current.el.src, 'media');
  const late = d.prefetch.plan(song, 4);
  const stale = d.play(song);
  await d.play(a);
  assert(signal.aborted);
  done('stale');
  await late;
  await stale;
  assert.equal(d.track.id, 'a');
});
test('AW loops, explicit account choices and a stopped queue do not pre-open an online URL', async () => {
  const d = buffered();
  let calls = 0;
  d.prefetch = new StreamPreparation(async () => {
    calls++;
    return 'media';
  }, fakeEl);
  d.configure({ ...song, accountChoice: true }, 0);
  await d.play(a, 97);
  d.tick();
  d.setLoop({ id: 'a', a: 93, b: 99 });
  d.configure(song, 2);
  d.tick();
  d.configure(null, 0);
  d.setLoop(null);
  d.tick();
  assert.equal(calls, 0);
});
test('AR recent speed, quality and genuine interruptions adjust ranking without punishing user skips', () => {
  const rows = [
    { route: 'netease', ms: 3000, steady: true, high: true },
    { route: 'kuwo', ms: 130 },
    { route: 'netease', ms: 2400, high: true },
    { route: 'kuwo', ms: 150, finished: true },
  ].map((x) => ({ ...x, at: 10 }));
  const signals = signalMap(rows, 200);
  assert.equal(signals.get('kuwo').decisive, 1);
  assert.equal(
    rankedChoices([song, other], null, { mode: 'fast', signals })[0],
    other,
  );
  assert.equal(
    rankedChoices([other, song], null, { mode: 'quality', signals })[0],
    song,
  );
  rows.push({ at: 11, route: 'kuwo', broken: true });
  const ctx = { signals: signalMap(rows, 200), mode: 'stable' };
  assert(routeCost('kuwo', ctx) > routeCost('netease', ctx));
  assert.equal(rankedChoices([song, other], other.id, ctx)[0], other);
  assert.equal(signalMap(rows, 8 * 86400000).size, 0);
});
test('AR a learned backup cannot overwrite an explicit recording preference', () => {
  let data;
  const b = bindings({ getItem: () => data, setItem: (k, v) => (data = v) });
  assert(b.prefer(song, song));
  assert(b.prefer(song, other, false));
  assert.equal(b.choices(song)[0].id, song.id);
  b.reject(song, song, '版本错误');
  assert.equal(b.choices(song)[0].id, other.id);
});
test('AR playback samples do not persist track names, addresses or account credentials', () => {
  let data;
  const c = continuity({
    store: { getItem: () => data, setItem: (k, v) => (data = v) },
  });
  c.start('netease', 0, {
    ms: 190,
    high: true,
    title: 'private',
    url: 'private',
    token: 'private',
  });
  c.finish();
  assert.doesNotMatch(data, /private/);
  assert.equal(signalMap(c.read()).get('netease').median, 190);
});
