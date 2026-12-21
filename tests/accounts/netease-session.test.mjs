import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession } from '../../src/server/netease-session.mjs';
import { openNative } from '../../src/client/accounts/member-client.mjs';

const url = 'https://m7.music.126.net/music/test.mp3';
const fake = 'MUSIC_U=test-session-marker';
const run = (overrides = {}, vault) =>
  createSession(
    {
      login_qr_key: async () => ({ body: { data: { unikey: 'private-key' } } }),
      login_qr_create: async () => ({
        body: { data: { qrimg: 'data:image/png;base64,AAAA' } },
      }),
      login_qr_check: async () => ({ body: { code: 803, cookie: fake } }),
      login_status: async ({ cookie }) => {
        assert.equal(cookie, fake);
        return {
          body: {
            data: { profile: { nickname: '听众', vipType: 10, userId: 123 } },
          },
        };
      },
      register_xeapikey: async () => ({
        status: 200,
        body: {
          publicKey: Buffer.alloc(32, 1).toString('base64'),
          version: '1',
          nextUpdateTime: Date.now() + 60000,
        },
      }),
      setPublicKey() {},
      ...overrides,
    },
    vault,
  );
const play = { op: 'play', id: '123', quality: 128 };
function song(data = {}) {
  return {
    status: 200,
    body: {
      code: 200,
      data: [{ id: 123, code: 200, url, freeTrialInfo: null, ...data }],
    },
  };
}
async function login(call) {
  const q = await call({ op: 'start' });
  assert.ok(q.ticket);
  assert.doesNotMatch(JSON.stringify(q), /private-key/);
  const result = await call({ op: 'poll', ticket: q.ticket });
  assert.deepEqual(result, {
    profile: { nickname: '听众', member: true, native: true },
  });
}
test('扫码成功后仅用本机凭据请求同一首完整版，退出后不再提供音频', async (t) => {
  let count = 0;
  t.mock.method(globalThis, 'fetch', async (u, opts) => {
    assert.equal(u, url);
    assert.equal(opts.redirect, 'manual');
    assert.equal(opts.headers.Cookie, undefined);
    return new Response(Buffer.from('fLaC0123456789012345'), { status: 206 });
  });
  const call = run({
    song_url_v1: async (args) => {
      count++;
      assert.equal(args.cookie, fake);
      assert.equal(args.unblock, false);
      assert.equal(args.id, '123');
      return song();
    },
  });
  assert.ok((await call({ ...play, cookie: fake })).expired);
  await login(call);
  assert.deepEqual(await call(play), { url });
  assert.equal(count, 1);
  await call({ op: 'logout' });
  assert.ok((await call(play)).expired);
  assert.deepEqual(await call({ op: 'status' }), { profile: null });
});
test('无效扫码确认、失效票据与退出后才完成的登录不能创建会话', async () => {
  const invalid = run({
    login_qr_check: async () => ({ body: { code: 803, cookie: 'other=abc' } }),
  });
  assert.ok(
    (
      await invalid({
        op: 'poll',
        ticket: (await invalid({ op: 'start' })).ticket,
      })
    ).expired,
  );
  const deferred = Promise.withResolvers();
  const call = run({ login_qr_check: () => deferred.promise });
  const old = await call({ op: 'start' }),
    q = await call({ op: 'start' });
  assert.ok((await call({ op: 'poll', ticket: old.ticket })).expired);
  const login = call({ op: 'poll', ticket: q.ticket });
  await call({ op: 'logout' });
  deferred.resolve({ body: { code: 803, cookie: fake } });
  assert.ok((await login).expired);
  assert.equal((await call({ op: 'status' })).profile, null);
});
test('会员也拒绝试听、错版、无权和外部地址，过期会话清空', async (t) => {
  let row = {},
    count = 0,
    valid = true;
  t.mock.method(globalThis, 'fetch', async () => {
    count++;
    throw Error();
  });
  const call = run({
    song_url_v1: async () => song(row),
    login_status: async () => ({
      body: {
        data: { profile: valid ? { nickname: '听众', vipType: 1 } : null },
      },
    }),
  });
  await login(call);
  for (row of [
    { freeTrialInfo: { end: 30 } },
    { id: 124 },
    { code: 403 },
    { url: 'https://music.126.net.invalid/a' },
    { url: null },
  ]) {
    assert.ok((await call(play)).error);
  }
  assert.equal(count, 0);
  valid = false;
  assert.ok((await call(play)).expired);
  assert.equal((await call({ op: 'status' })).profile, null);
});
test('播放请求在退出后才完成，授权地址不再返回', async (t) => {
  const wait = Promise.withResolvers(),
    started = Promise.withResolvers();
  t.mock.method(globalThis, 'fetch', async () => {
    started.resolve();
    await wait.promise;
    return new Response(Buffer.from('fLaC0123456789012345'));
  });
  const call = run({ song_url_v1: async () => song() });
  await login(call);
  const pending = call(play);
  await started.promise;
  await call({ op: 'logout' });
  wait.resolve();
  assert.ok((await pending).expired);
});
test('原生音频支持暂停、定位、音量、清理和切歌取消', async () => {
  let el;
  class Audio {
    constructor() {
      el = this;
      this.duration = 240;
    }
    async play() {
      this.paused = false;
    }
    pause() {
      this.paused = true;
    }
    removeAttribute() {
      delete this.src;
    }
    load() {}
  }
  const c = new AbortController();
  const options = {
    track: { sourceId: 123 },
    from: 15,
    volume: 0.5,
    signal: c.signal,
    valid: () => true,
  };
  const out = await openNative(options, async () => ({ url }), Audio);
  assert.equal(el.src, url);
  assert.equal(out.currentTime, 15);
  out.hold(true);
  assert.ok(out.paused);
  out.currentTime = 42;
  assert.equal(el.currentTime, 42);
  out.volume = 0.1;
  assert.equal(el.volume, 0.1);
  out.hold(false);
  assert.equal(el.paused, false);
  out.close();
  assert.equal(el.src, undefined);
  const stale = await openNative(
    options,
    async () => {
      c.abort();
      return { url };
    },
    Audio,
  );
  assert.equal(stale, undefined);
});

function memoryVault() {
  return {
    saved: null,
    reads: 0,
    async read() {
      this.reads++;
      return this.saved;
    },
    async write(value) {
      this.saved = value;
    },
    async clear() {
      this.saved = null;
    },
  };
}
test('登录后重启恢复账号并重新核验会员，退出清除，状态不含凭据', async () => {
  const vault = memoryVault();
  await login(run({}, vault));
  assert.equal(vault.saved, fake);
  let checks = 0;
  const reboot = run(
    {
      login_status: async ({ cookie }) => {
        checks++;
        assert.equal(cookie, fake);
        return {
          body: { data: { profile: { nickname: '新昵称', vipType: 0 } } },
        };
      },
    },
    vault,
  );
  const responses = await Promise.all([
    reboot({ op: 'status' }),
    reboot({ op: 'status' }),
  ]);
  assert.equal(checks, 1);
  for (const response of responses)
    assert.deepEqual(response, {
      profile: { nickname: '新昵称', member: false, native: true },
    });
  await reboot({ op: 'logout' });
  assert.equal(vault.saved, null);
  assert.deepEqual(await run({}, vault)({ op: 'status' }), { profile: null });
});
test('重启未打开设置即可播放已授权歌曲', async (t) => {
  const vault = memoryVault();
  await login(run({}, vault));
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(Buffer.from('fLaC0123456789012345')),
  );
  const reboot = run(
    {
      song_url_v1: async (args) => {
        assert.equal(args.cookie, fake);
        return song();
      },
    },
    vault,
  );
  assert.deepEqual(await reboot(play), { url });
});
test('离线和异常响应保留凭据，重试成功后恢复，明确失效时删除', async () => {
  const vault = memoryVault();
  await login(run({}, vault));
  let checks = 0;
  const reboot = run(
    {
      login_status: async () => {
        if (++checks === 1) throw Error('offline');
        if (checks === 2) return { body: { code: 503 } };
        return {
          body: { data: { profile: { nickname: '听众', vipType: 1 } } },
        };
      },
    },
    vault,
  );
  for (let i = 0; i < 2; i++) {
    const r = await reboot({ op: 'status' });
    assert.ok(r.profile.unverified);
    assert.equal(r.profile.member, false);
    assert.equal(vault.saved, fake);
  }
  assert.equal((await reboot({ op: 'status' })).profile.member, true);
  const expired = run(
    { login_status: async () => ({ body: { code: 301 } }) },
    vault,
  );
  assert.equal((await expired({ op: 'status' })).profile, null);
  assert.equal(vault.saved, null);
});
test('退出中断恢复和正在保存的确认请求，旧会话不会复活', async () => {
  const vault = memoryVault();
  await login(run({}, vault));
  const started = Promise.withResolvers(),
    wait = Promise.withResolvers();
  const reboot = run(
    {
      login_status: async () => {
        started.resolve();
        return wait.promise;
      },
    },
    vault,
  );
  const check = reboot({ op: 'status' });
  await started.promise;
  await reboot({ op: 'logout' });
  wait.resolve({ body: { data: { profile: { nickname: 'stale' } } } });
  assert.equal((await check).profile, null);
  const saving = Promise.withResolvers(),
    done = Promise.withResolvers();
  vault.write = async (value) => {
    saving.resolve();
    await done.promise;
    vault.saved = value;
  };
  const qr = await reboot({ op: 'start' });
  const poll = reboot({ op: 'poll', ticket: qr.ticket });
  await saving.promise;
  const logout = reboot({ op: 'logout' });
  done.resolve();
  assert.ok((await poll).expired);
  await logout;
  assert.equal(vault.saved, null);
});
test('设备加密不可用时提示仅本次登录，不回传原始错误或凭据', async () => {
  const vault = memoryVault();
  vault.write = async () => {
    throw Error(fake);
  };
  const call = run({}, vault);
  const qr = await call({ op: 'start' });
  const r = await call({ op: 'poll', ticket: qr.ticket });
  assert.match(r.warning, /本次/);
  assert.ok(!JSON.stringify(r).includes(fake));
  assert.equal(vault.saved, null);
});
