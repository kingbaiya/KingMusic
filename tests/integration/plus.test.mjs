import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { bindings, diagnosis } from '../../src/client/state/bindings.mjs';
import { createRoutePool } from '../../src/server/sources/route-pool.mjs';
import { historyApi } from '../../src/server/storage/history-api.mjs';
import { summary, timer } from '../../src/client/state/journal.mjs';
import {
  changeWord,
  splitWords,
  validDraft,
  convertLyrics,
} from '../../src/shared/lyrics/word-studio.mjs';
import { parseTiming } from '../../src/server/library/word-lyrics.mjs';
import { parseFeed, publicUrl } from '../../src/server/sources/discovery-extra.mjs';
import { tone, gains } from '../../src/shared/playback/pro-tone.mjs';
import { scoreAutoMatchCandidate } from '../../vendor/otter-music/score.mjs';
const song = {
  id: 'net-12',
  online: true,
  key: 'netease',
  sourceId: '12',
  title: '天后',
  artist: '陈势安',
  album: '天后',
  duration: 240,
};
const alt = {
  ...song,
  id: 'kw-17',
  key: 'kuwo',
  sourceId: '17',
  url: 'https://example.com/secret',
  token: 'secret',
};
test('preferred sources share a stable recording across views without credentials', () => {
  let data;
  const store = {
    getItem: () => data,
    setItem: (k, v) => {
      data = v;
    },
  };
  const a = bindings(store),
    b = bindings(store);
  assert.equal(a.prefer(song, { ...alt, artist: '其他歌手' }), false);
  assert.equal(a.prefer(song, alt), true);
  assert.doesNotMatch(data, /secret/);
  assert.deepEqual(
    b.choices(song).map((x) => x.id),
    ['kw-17', 'net-12'],
  );
  b.reject(song, alt, '伴奏');
  assert.deepEqual(a.choices(song), [song]);
  a.reject(song, song, '翻唱');
  assert.equal(a.choices(song).length, 0);
  b.forget(song);
  assert.deepEqual(a.choices(song), [song]);
});
test('failed bindings lose priority and remember an actionable reason', () => {
  let data;
  const b = bindings({
    getItem: () => data,
    setItem: (k, v) => {
      data = v;
    },
  });
  b.prefer(song, alt);
  b.fail(song, alt, Error('连接超时'));
  assert.equal(b.get(song).error, '网络或超时');
  assert.deepEqual(b.choices(song), [song]);
  assert.equal(diagnosis('平台限制'), '授权或平台限制');
});
test('route scores favor higher quality with equal success and preserve 30 daily totals', () => {
  let now = Date.UTC(2026, 1, 1, 15, 59);
  const pool = createRoutePool({
    get: () => null,
    put: () => {},
    report: () => null,
    clock: () => now,
  });
  const rows = () => pool.command({ op: 'trends' }).rows;
  const trend = () => rows().find((r) => r.key === 'netease').trend;
  for (const key of ['kuwo', 'netease'])
    pool.command({
      op: 'start',
      key,
      ok: true,
      ms: 80,
      quality: key === 'kuwo' ? '128' : 'FLAC',
    });
  assert.ok(
    rows().find((r) => r.key === 'netease').score >
      rows().find((r) => r.key === 'kuwo').score,
  );
  pool.observe('netease', false, 50, false);
  now += 61000;
  assert.deepEqual(trend().at(-2), { day: '2026-02-01', n: 1, ok: 1 });
  assert.equal(trend().length, 30);
  now += 8 * 86400000;
  assert.equal(
    trend()
      .slice(-7)
      .some((r) => r.n),
    false,
  );
  assert.equal(
    trend().some((r) => r.n),
    true,
  );
  now += 22 * 86400000;
  assert.equal(
    trend().some((r) => r.n),
    false,
  );
});
test('lyric splitting preserves graphemes and independent word boundaries', () => {
  const line = { text: '我爱🎧', time: 1 };
  const words = splitWords(line, 4);
  assert.equal(words.length, 3);
  const joined = changeWord(words, 0, 'join');
  assert.deepEqual(changeWord(joined, 0, 'split'), words);
  assert.equal(changeWord(words, 1, 'start', 2400)[0].endTime, 2400);
  assert.throws(() => changeWord(words, 0, 'end', 3200));
  assert.throws(() =>
    validDraft(
      [{ ...line, time: null, words: splitWords({ ...line, time: 0 }, 3) }],
      5,
    ),
  );
  assert.throws(() => validDraft([{ ...line, words }], 1));
  assert.throws(() => validDraft([{ ...line, text: '错误', words }], 6));
});
test('clear QRC can round trip via TTML, enhanced LRC, LRC and subtitles', async () => {
  const data = await parseTiming(
    'qrc',
    Buffer.from('[0,2000]天(0,1000)后(1000,1000)'),
  );
  const output = convertLyrics(data.lines, 'ttml', 5);
  const again = await parseTiming('ttml', Buffer.from(output));
  assert.equal(again.lines[0].words[1].startTime, 1000);
  for (const fmt of ['elrc', 'srt', 'lrc'])
    assert.match(convertLyrics(data.lines, fmt, 5), /天.*后/);
});
test('Otter candidate ordering prefers matching credits', () => {
  const t = { name: '天后', artist: ['陈势安'] };
  assert.ok(
    scoreAutoMatchCandidate(t, { name: '天后', artist: ['陳勢安'] }, 4) >
      scoreAutoMatchCandidate(t, { name: '天后', artist: ['其他歌手'] }, 0),
  );
});
test('journal excludes seeks, pauses and duplicate flushes, counts elapsed playback', () => {
  let now = 0,
    stored;
  const j = timer(
    (r) => (stored = r),
    () => now,
  );
  j.start(song, 0);
  now += 2000;
  j.tick(song, 2);
  now += 1000;
  j.tick(song, 200);
  j.tick(song, 200, false);
  now += 5000;
  j.start(song, 200);
  now += 1000;
  j.tick(song, 202, true, 2);
  j.flush();
  const uid = stored.uid;
  j.start(alt, 0);
  assert.equal(stored.seconds, 3);
  assert.equal(stored.skipped, true);
  assert.equal(stored.uid, uid);
});
test('calendar reports use local boundaries and historical anniversaries', () => {
  const today = new Date(2026, 11, 16, 10);
  const r = { ...song, at: +today, seconds: 220, skipped: true };
  const v = summary(
    [r, { ...r, seconds: 3 }, { ...r, at: +new Date(2025, 11, 16) }],
    '周',
    today,
    { [r.id]: ['流行'] },
  );
  assert.equal(v.full, 1);
  assert.equal(v.skips, 1);
  assert.equal(v.total, 223);
  assert.equal(v.ranks[3][0].n, 2);
  assert.equal(v.anniversary.length, 1);
});
test('history rejects old flushes and signs only eligible manual scrobbles', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    const uid = crypto.randomUUID(),
      event = { ...song, uid, at: Date.now(), seconds: 3 };
    let called = 0;
    const api = historyApi(db, async (url, init) => {
      called++;
      assert.equal(url, 'https://ws.audioscrobbler.com/2.0/');
      assert.ok(init.body.has('api_sig'));
      assert.equal(init.body.has('secret'), false);
      return Response.json({ scrobbles: { '@attr': { accepted: 1 } } });
    });
    const send = {
      op: 'scrobble',
      uid,
      api: 'test-api-key',
      secret: 'test-secret-key',
      session: 'test-session',
    };
    await api({ op: 'record', event });
    await assert.rejects(api(send));
    await api({ op: 'record', event: { ...event, seconds: 145 } });
    await api({ op: 'record', event });
    const list = await api({ op: 'list' });
    assert.equal(list.length, 1);
    assert.equal(list[0].seconds, 145);
    assert.equal(called, 0);
    assert.deepEqual(await api(send), { accepted: true });
    assert.equal(called, 1);
  } finally {
    db.close();
  }
});
test('RSS only exposes opaque handles for HTTPS audio, rejects unsafe XML', () => {
  for (const s of [
    'http://example.org',
    'https://localhost',
    'https://127.0.0.1',
    'https://[::1]',
    'https://a:b@example.org',
  ])
    assert.throws(() => publicUrl(s));
  assert.throws(() => parseFeed('<!DOCTYPE rss><rss/>'));
  const r = parseFeed(
    '<rss><channel><title>播客</title><item><title>一期</title><enclosure url="https://example.org/a.mp3"/></item><item><enclosure url="http://localhost/b.mp3"/></item></channel></rss>',
  );
  assert.equal(r.rows.length, 1);
  assert.equal(r.rows[0].title, '一期');
  assert.doesNotMatch(JSON.stringify(r), /mp3/);
});
test('device sound profiles clamp bands and boosted levels', () => {
  const t = tone({ frequency: [0, 99999], q: [NaN, -1], bass: 999, voice: 7 });
  assert.deepEqual(t.frequency.slice(0, 2), [20, 20000]);
  assert.deepEqual(t.q.slice(0, 2), [0.85, 0.1]);
  const levels = gains(Array(10).fill(9), t);
  assert.equal(levels[0], 12);
  assert.equal(levels[6], 12);
  assert.equal(levels[3], 9);
});
