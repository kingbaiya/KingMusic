import test from 'node:test';
import assert from 'node:assert/strict';
import { playbackMatch, neteaseEdition } from '../../src/shared/library/listening.mjs';
import { noteIssue, healthRows, issue } from '../../src/shared/playback/playback-health.mjs';
import { createAudioMemory } from '../../src/shared/playback/audio-memory.mjs';
import { mediaDevice } from '../../src/client/player/device-media.mjs';
import { request } from '../../src/client/state/client.mjs';
import { metric, diagnostics, clearReport } from '../../src/shared/runtime.mjs';
import { checkAudio } from '../../src/client/player/probe.mjs';
import { Deck } from '../../src/shared/playback/playback.mjs';

const song = {
  id: 'net-88',
  sourceId: '88',
  key: 'netease',
  online: true,
  accountChoice: true,
  title: '晴天',
  artist: '周杰伦',
  album: '叶惠美',
  duration: 269,
};
test('BU matching requires the same release, full credits and edition with traditional or romanized names', () => {
  const alt = { ...song, artist: 'Jay Chou', album: '葉惠美' };
  assert(playbackMatch(song, alt));
  for (const change of [
    { album: '现场版' },
    { title: '晴天 (Live)' },
    { title: '晴天 (cover)' },
    { artist: '周杰倫、其他人' },
    { duration: 160 },
    { album: '' },
  ])
    assert.equal(playbackMatch(song, { ...alt, ...change }), false);
  assert(
    playbackMatch(
      { ...song, title: '简单爱', artist: '甲、乙' },
      { ...song, title: '簡單愛', artist: '乙 ft. 甲' },
    ),
  );
});
test('BV separates missing evidence, recovery and a failed real probe', () => {
  const rows = [
    {
      key: 'a',
      starts: 4,
      played: 2,
      trend: [
        { ok: 0, n: 1 },
        { ok: 2, n: 3 },
      ],
    },
    { key: 'b', starts: 0, checks: 0 },
  ];
  const [a, b] = healthRows(
    rows,
    [{ key: 'a', error: '网络' }],
    [{ route: 'a', broken: 3 }],
  );
  assert.equal(a.ratio, '50%');
  assert.equal(a.broken, 3);
  assert(a.recovered);
  assert.equal(a.status, '实测失败');
  assert.equal(b.status, '待验证');
});
test('BW account interruption reopens once at confirmed position, replacement never auto-starts', async () => {
  const deck = new Deck(),
    sessions = [];
  deck.init = async () => {};
  deck.callbacks.member = async (opts) => {
    sessions.push(opts);
    return { duration: 269, currentTime: 40, close() {} };
  };
  await deck.play(song);
  sessions[0].failed(false, 33);
  await new Promise((r) => setImmediate(r));
  assert.equal(sessions.length, 2);
  assert.equal(sessions[1].from, 33);
  sessions[0].failed(false, 41);
  assert.equal(sessions.length, 2);
  sessions[1].failed(false, 40);
  assert.equal(deck.running, false);
  await deck.play(song, 40);
  sessions[2].failed(true, 40);
  assert.equal(sessions.length, 3);
  assert.equal(deck.running, false);
});
test('BX cache obeys cap and generation, blocks online audio and stale library objects', () => {
  const mem = createAudioMemory(32),
    a = { id: 'a' },
    b = { id: 'b' },
    buf = { length: 3000000, numberOfChannels: 2 };
  const save = (t) => mem.save(t, buf, mem.version);
  save(song);
  assert.equal(mem.state.getState().count, 0);
  save(a);
  assert.equal(mem.take({ ...a }), undefined);
  assert.equal(mem.take(a), buf);
  save(b);
  assert.equal(mem.take(a), undefined);
  assert.equal(mem.take(b), buf);
  const old = mem.version;
  mem.clear();
  mem.save(a, buf, old);
  assert.equal(mem.take(a), undefined);
  mem.configure(0);
  save(a);
  assert.equal(mem.state.getState().count, 0);
});
test('BY known errors get actionable labels and no server text leaks into exported reports', () => {
  clearReport();
  assert.match(issue('未授予完整播放权限'), /权限/);
  assert.match(issue('未找到同一歌手的相同版本'), /匹配/);
  assert.match(issue('音频解码失败'), /音频/);
  assert.match(issue('网络超时'), /网络/);
  noteIssue('登录失败 token=secret', 'account');
  metric('https://example.com/?cookie=secret', 3, 'secret');
  assert.doesNotMatch(JSON.stringify(diagnostics()), /secret|example|cookie/);
  clearReport();
});
test('DD transport rejects foreign targets before posting', async () => {
  for (const url of [
    'https://example.com/x',
    '//example.com/account',
    '/foo/../x',
  ])
    await assert.rejects(request(url, { op: 'check' }), /路径/);
});
test('DE media device limits active actions, drops foreign artwork and clears handlers', () => {
  const map = new Map(),
    session = { setActionHandler: (k, v) => map.set(k, v) };
  class Metadata {
    constructor(v) {
      Object.assign(this, v);
    }
  }
  const d = mediaDevice(session, Metadata);
  d.publish({ ...song, cover: 'https://example.org/private' }, true);
  assert.equal(session.playbackState, 'playing');
  assert.deepEqual(session.metadata.artwork, []);
  const clean = d.listen({ play() {}, upload() {} });
  assert.equal(typeof map.get('play'), 'function');
  assert(!map.has('upload'));
  clean();
  assert.equal(map.get('play'), null);
  d.publish(null);
  assert.equal(session.metadata, null);
});
test('BT real-time threshold, natural end, early preview, seeking and cancellation', async (t) => {
  let audio,
    time = 1;
  const prior = globalThis.Audio,
    location = globalThis.location;
  t.after(() => {
    if (prior) globalThis.Audio = prior;
    else delete globalThis.Audio;
    if (location) globalThis.location = location;
    else delete globalThis.location;
  });
  globalThis.location = { origin: 'http://localhost' };
  globalThis.Audio = class {
    constructor() {
      audio = this;
      this.duration = 32;
    }
    play() {
      return Promise.resolve();
    }
    removeAttribute() {}
    load() {}
    pause() {
      this.paused = true;
    }
  };
  t.mock.method(performance, 'now', () => time);
  const run = (mode, expected = 32) => {
    const ctl = new AbortController(),
      p = checkAudio('/test', ctl.signal, mode, expected);
    return { p, ctl };
  };
  function progress(n) {
    time += n * 1000;
    audio.currentTime = n;
    audio.ontimeupdate();
  }
  let task = run('steady');
  progress(30);
  assert.equal((await task.p).seconds, 30);
  task = run('full');
  progress(32);
  audio.onended();
  assert.equal((await task.p).seconds, 32);
  task = run('full', 222);
  progress(32);
  audio.onended();
  await assert.rejects(task.p, /提前结束/);
  task = run('full');
  time += 10;
  audio.currentTime = 32;
  audio.ontimeupdate();
  audio.onended();
  await assert.rejects(task.p, /提前结束/);
  task = run('full');
  task.ctl.abort();
  await assert.rejects(task.p, { name: 'AbortError' });
  assert(audio.paused);
});

test('BW account rights match only a unique same-version ID across catalog groups', () => {
  const t = {
    ...song,
    id: '88',
    title: '天后',
    artist: '陈势安',
    album: '再爱一遍‧天后',
  };
  const candidate = { ...t, album: t.album + t.artist };
  const group = { ...t, items: [{ ...t, key: 'qq' }] };
  assert.equal(neteaseEdition(group, [candidate]), candidate);
  assert.equal(neteaseEdition(group, [candidate], new Set()), undefined);
  assert.equal(
    neteaseEdition(group, [candidate, { ...candidate, id: '99' }]),
    undefined,
  );
  assert.equal(
    neteaseEdition(group, [{ ...candidate, title: '天后 (Live)' }]),
    undefined,
  );
});
