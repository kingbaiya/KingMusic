import test from 'node:test';
import assert from 'node:assert/strict';
import { createAccounts, playlistId } from '../../src/server/accounts/accounts.mjs';
import { loginState } from '../../src/server/accounts/netease-account.mjs';
import { matchPlaylist } from '../../src/shared/library/discovery.mjs';
const key = 'qmk-example-test-only';
const connect = { op: 'connect', key };
const item = {
  songMid: 'A1',
  songName: '雨',
  singerName: '李',
  songH5Url: 'https://example.com/bad',
};
const ok = () => Response.json({ songlist: [item] });
const ncm = async () => 'unconfigured';
test('QQ authorization is verified, read only, and scoped to process', async () => {
  const calls = [];
  const command = createAccounts({
    ncm,
    fetcher: async (url, opts) => {
      calls.push({ url, opts });
      return calls.length === 1
        ? ok()
        : Response.json({
            dissId: 123,
            dissName: '收藏',
            trackList: [item],
            hasMore: true,
          });
    },
  });
  await assert.rejects(command({ op: 'daily' }), { status: 401 });
  await assert.rejects(command({ ...connect, key: 'invalid' }), {
    status: 400,
  });
  let out = await command(connect);
  assert.equal(calls[0].url, 'https://a.y.qq.com/discover/daily-mix');
  assert.equal(calls[0].opts.headers.Authorization, 'Bearer ' + key);
  assert.equal(calls[0].opts.redirect, 'error');
  assert.deepEqual(JSON.parse(calls[0].opts.body), {
    params: {},
    comm: { skill_version: '0.0.3' },
  });
  assert.equal(JSON.stringify(out).includes(key), false);
  assert.equal(out.list.songs[0].url, 'https://i2.y.qq.com/a/song/A1');
  assert.deepEqual(await command({ op: 'status' }), {
    qq: true,
    netease: 'unconfigured',
  });
  const p = await command({
    op: 'playlist',
    input: 'https://y.qq.com/n/ryqq/playlist/123',
    page: 2,
  });
  assert.equal(p.list.more, true);
  assert.equal(p.list.name, '收藏');
  assert.equal(calls[1].url, 'https://a.y.qq.com/playlists/detail');
  assert.deepEqual(JSON.parse(calls[1].opts.body).params, {
    dissId: 123,
    page: 2,
  });
  await command({ op: 'disconnect' });
  assert.equal((await command({ op: 'status' })).qq, false);
  await assert.rejects(command({ op: 'daily' }), { status: 401 });
  assert.equal(calls.length, 2);
});
test('invalid responses never grant access or leak credentials', async () => {
  for (const fetcher of [
    async () => Response.json({ ret: 1, msg: key, songlist: [] }),
    async () => Response.json({ sub_ret: 1, songlist: [] }),
    async () => Response.json({ songlist: [{ ...item, songName: key }] }),
    async () => new Response(key, { status: 401 }),
    async () => {
      throw Error(key);
    },
    async () => Response.json({}),
  ]) {
    const cmd = createAccounts({ fetcher, ncm });
    await assert.rejects(
      cmd(connect),
      (e) => !e.message.includes(key) && !!e.status,
    );
    assert.equal((await cmd({ op: 'status' })).qq, false);
  }
});
test('disconnect wins over late verification', async () => {
  let release;
  const cmd = createAccounts({
    fetcher: () =>
      new Promise((resolve) => {
        release = resolve;
      }),
    ncm,
  });
  const pending = cmd(connect);
  await cmd({ op: 'disconnect' });
  release(ok());
  await assert.rejects(pending, { status: 409 });
  assert.equal((await cmd({ op: 'status' })).qq, false);
});
test('QQ playlist ID parser never requests supplied links', () => {
  assert.equal(playlistId('https://i2.y.qq.com/a/playlist/456?abc=ok'), 456);
  assert.equal(playlistId('789'), 789);
  for (const x of [
    'https://y.qq.com.example.com/playlist/1',
    'http://127.0.0.1/?id=1',
    '-1',
    '1.1',
    '9999999999999999999',
    null,
  ])
    assert.throws(() => playlistId(x));
});
test('Windows CLI state is explicit and never derived from exit code alone', async () => {
  assert.equal(loginState('{"success":false,"message":"未登录"}'), 'signedOut');
  assert.equal(loginState('{"success":true}'), 'connected');
  assert.equal(loginState('network failure'), 'unknown');
  const cmd = createAccounts({
    ncm: async (op) => (op === 'login' ? 'authorizing' : 'signedOut'),
  });
  assert.deepEqual(await cmd({ op: 'netease', action: 'login' }), {
    netease: 'authorizing',
  });
  await assert.rejects(cmd({ op: 'netease', action: 'upload' }), {
    status: 400,
  });
});
test('playlist import skips ambiguous songs, variants and missing credits', () => {
  const t = { title: '雨', artist: '刘', id: '1' };
  assert.deepEqual(
    matchPlaylist([t, { ...t, artist: '' }, { ...t, title: '雨 Live' }], [t]),
    [t, null, null],
  );
  assert.deepEqual(matchPlaylist([t], [t, { ...t, id: '2' }]), [null]);
});
