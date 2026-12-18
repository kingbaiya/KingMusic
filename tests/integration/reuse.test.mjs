import test from 'node:test';
import assert from 'node:assert/strict';
import { createClock, lyricTimeline } from '../../src/shared/playback/player-state.mjs';
import { lyricsQuery, queryClient, searchQuery } from '../../src/client/state/queries.mjs';
import { sources } from '../../src/shared/library/discovery.mjs';
import { InfiniteQueryObserver } from '@tanstack/react-query';
import { displayLines } from '../../src/shared/lyrics/verses.mjs';

test('clocks are per deck and repeated ticks do not notify subscribers', () => {
  const clock = createClock(56);
  const secondary = createClock();
  const positions = [];
  const stop = clock.subscribe((s) => positions.push(s.position));
  const { setPos } = clock.getState();
  setPos(56);
  setPos(56.15);
  setPos(0);
  stop();
  setPos(12);
  assert.deepEqual(positions, [56.15, 0]);
  assert.equal(secondary.getState().position, 0);
});

test('AMLL receives milliseconds, file offset, repeated stamps and optional translations', () => {
  const lines = displayLines(
    '[offset:500]\n[00:02.15][00:09:250]主句\n[00:02.15]translation',
  );
  const timeline = lyricTimeline(lines, 30, true);
  assert.equal(timeline[0].startTime, 1650);
  assert.equal(timeline[0].translatedLyric, 'translation');
  assert.equal(timeline[0].endTime, timeline[1].startTime);
  assert.equal(timeline[1].startTime, 8750);
  assert.equal(timeline[1].words[0].word, '主句');
  assert.equal(timeline[1].endTime, 30000);
  assert.equal(lyricTimeline(lines, 0, false)[0].translatedLyric, '');
  assert.equal(lyricTimeline(lines, 0, false)[1].endTime, 38750);
});
test('negative first timestamps and a short audio duration produce valid intervals', () => {
  const lines = displayLines('[offset:+500]\n[00:00.100]first\n[00:03.00]last');
  const timeline = lyricTimeline(lines, 1, true);
  assert.equal(timeline[0].startTime, 0);
  assert.ok(timeline.every((l) => l.endTime > l.startTime));
});

test('stage, floating and reopened lyrics share reads while edits and changes to online mode invalidate them', async (t) => {
  t.after(() => queryClient.clear());
  let reads = 0;
  const request = async (path, body, signal) => {
    assert.equal(path, '/lyrics/test');
    assert.ok(signal instanceof AbortSignal);
    return { text: '[00:01.00]line' + ++reads };
  };
  const read = (online = false, rev = 1) =>
    queryClient.fetchQuery(lyricsQuery(request, 'test', online, rev));
  const [stage, pip] = await Promise.all([read(), read()]);
  assert.equal(stage, pip);
  assert.equal((await read()).lines[0].text, 'line1');
  assert.equal((await read(false, 2)).lines[0].text, 'line2');
  assert.equal((await read(true, 2)).lines[0].text, 'line3');
});
test('a failed lyric request is not retried in background and can be reopened', async (t) => {
  t.after(() => queryClient.clear());
  let count = 0;
  const opts = lyricsQuery(
    async () => {
      if (++count === 1) throw Error('offline');
      return { text: 'plain text' };
    },
    'failure',
    false,
    1,
  );
  await assert.rejects(queryClient.fetchQuery(opts), /offline/);
  assert.equal(
    (await queryClient.fetchQuery(opts)).lines[0].text,
    'plain text',
  );
  assert.equal(count, 2);
});

test('search paging deduplicates songs and stops on repeated results or QQ', () => {
  const first = { rows: [{ id: '1', title: 'first' }], more: true };
  const second = {
    rows: [{ id: '1', title: 'duplicate' }, { id: '2' }],
    more: true,
  };
  const options = searchQuery(() => {}, 'query', 'netease');
  assert.deepEqual(options.select({ pages: [first, second] }), [
    first.rows[0],
    second.rows[1],
  ]);
  assert.equal(options.getNextPageParam(first, [first], 1), 2);
  assert.equal(options.getNextPageParam(second, [first, second], 2), 3);
  assert.equal(
    options.getNextPageParam(second, [first, second, second], 3),
    undefined,
  );
  assert.equal(options.getNextPageParam(second, [second], 20), undefined);
  assert.equal(
    searchQuery(() => {}, 'query', 'qq').getNextPageParam(first, [first], 1),
    undefined,
  );
});

test('five parallel searches isolate failures, cache identical requests and retry only the failed platform', async (t) => {
  t.after(() => queryClient.clear());
  const calls = [];
  const request = async (path, { term, key, page }, signal) => {
    assert.equal(path, '/music-search');
    assert.equal(page, 1);
    assert.ok(signal instanceof AbortSignal);
    calls.push(key);
    if (key === 'kuwo' && calls.filter((k) => k === key).length === 1)
      throw Error('timeout');
    return { rows: [{ id: key + term }], more: false };
  };
  const read = (term) =>
    Promise.allSettled(
      sources.map(({ key }) =>
        queryClient.fetchInfiniteQuery(searchQuery(request, term, key)),
      ),
    );
  const first = await read('test');
  assert.equal(first.filter((r) => r.status === 'fulfilled').length, 4);
  assert.equal(calls.length, 5);
  const again = await read('test');
  assert.equal(again.filter((r) => r.status === 'fulfilled').length, 5);
  assert.equal(calls.length, 6);
  assert.equal(calls[5], 'kuwo');
  await read('different');
  assert.equal(calls.length, 11);
});

test('a failed next page keeps prior rows and retry requests the correct page', async (t) => {
  const pages = [];
  const search = new InfiniteQueryObserver(
    queryClient,
    searchQuery(
      async (path, body) => {
        pages.push(body.page);
        if (pages.length === 2) throw Error('busy');
        return { rows: [{ id: body.page }], more: true };
      },
      'song',
      'kugou',
    ),
  );
  t.after(() => {
    search.destroy();
    queryClient.clear();
  });
  await search.refetch();
  const error = await search.fetchNextPage();
  assert.ok(error.isFetchNextPageError);
  assert.deepEqual(error.data, [{ id: 1 }]);
  const success = await search.fetchNextPage();
  assert.deepEqual(success.data, [{ id: 1 }, { id: 2 }]);
  assert.deepEqual(pages, [1, 2, 2]);
});

test('typing stays idle until committed and a new term cancels pending platform requests', async (t) => {
  const calls = [];
  const request = (url, { term }, signal) => {
    calls.push({ term, signal });
    return new Promise((resolve, reject) =>
      signal.addEventListener('abort', () => reject(signal.reason), {
        once: true,
      }),
    );
  };
  const options = (term, enabled) => searchQuery(request, term, 'qq', enabled);
  const observer = new InfiniteQueryObserver(queryClient, options('q', false));
  const unsubscribe = observer.subscribe(() => {});
  t.after(() => {
    unsubscribe();
    queryClient.clear();
  });
  observer.setOptions(options('qing', false));
  assert.equal(calls.length, 0);
  assert.equal(
    queryClient.getQueryCache().findAll({ queryKey: ['music-search', 'qq'] })
      .length,
    1,
  );
  observer.setOptions(options('晴天', true));
  observer.setOptions(options('晴天', true));
  assert.deepEqual(
    calls.map((c) => c.term),
    ['晴天'],
  );
  observer.setOptions(options('晴天周', false));
  assert.ok(calls[0].signal.aborted);
  assert.equal(calls.length, 1);
  const { retry } = options('晴天', true);
  assert.ok(retry(0, { status: 429 }));
  assert.ok(!retry(1, { status: 429 }));
  assert.ok(!retry(0, { status: 500 }));
});
