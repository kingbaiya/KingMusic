import test from 'node:test';
import assert from 'node:assert/strict';
import { accountAccess, validQQKey } from '../../src/shared/account-access.mjs';
import { albumArt } from '../../src/server/library/album-art.mjs';

test('unknown or pending status does not grant account reads', () => {
  for (const netease of [
    undefined,
    'unknown',
    'unconfigured',
    'authorizing',
    'unavailable',
    'signedOut',
  ]) {
    const access = accountAccess({ netease });
    for (const action of [
      'favorite',
      'daily',
      'created',
      'collected',
      'logout',
    ])
      assert.ok(access.cannot(action, 'netease'));
    assert.ok(access.cannot('daily', 'qq'));
  }
  assert.ok(
    accountAccess({ netease: 'authorizing' }).cannot('login', 'netease'),
  );
  assert.ok(accountAccess({ netease: 'signedOut' }).can('login', 'netease'));
  assert.ok(
    accountAccess({ netease: 'unconfigured' }).can('configure', 'netease'),
  );
});
test('capabilities are isolated and grant no rights to modify music or listen to VIP tracks', () => {
  const net = accountAccess({ netease: 'connected', qq: false });
  assert.ok(net.can('daily', 'netease') && net.can('favorite', 'netease'));
  assert.ok(net.cannot('playlist', 'qq') && net.can('connect', 'qq'));
  const qq = accountAccess({ qq: true });
  assert.ok(qq.can('daily', 'qq') && qq.can('playlist', 'qq'));
  assert.ok(qq.cannot('daily', 'netease') && qq.cannot('connect', 'qq'));
  for (const action of ['vip', 'upload', 'delete', 'modify']) {
    assert.ok(net.cannot(action, 'netease') && qq.cannot(action, 'qq'));
  }
});
test('QQ client and service validate the same key format', () => {
  assert.ok(validQQKey(' qmk-example-test-only '));
  for (const input of [
    null,
    'no-key',
    'qmk-short',
    'qmk-bad key here',
    'qmk-' + 'x'.repeat(1025),
  ])
    assert.ok(!validQQKey(input));
});
test('Meting only constructs HTTPS album URLs for known providers, without network', async (t) => {
  const calls = t.mock.method(globalThis, 'fetch', async () => {
    throw Error('unexpected network');
  });
  const qq = await albumArt('qq', { mid: '003w8lu30dpi68' });
  assert.equal(new URL(qq).origin, 'https://y.gtimg.cn');
  assert.match(qq, /T002R500x500M000003w8lu30dpi68\.jpg/);
  const net = await albumArt('netease', {
    picId_str: '109951163502476119',
    picId: 1,
  });
  assert.equal(new URL(net).origin, 'https://p3.music.126.net');
  assert.match(net, /109951163502476119\.jpg\?param=500y500$/);
  assert.equal(calls.mock.callCount(), 0);
});
test('invalid artwork ids and unsupported providers do not produce URLs', async () => {
  for (const mid of ['../../12345678', 14, 'https://bad.test', '', null])
    assert.equal(await albumArt('qq', { mid }), null);
  for (const picId of [Number.MAX_SAFE_INTEGER + 1, 0, '1?param=1', {}, [1]])
    assert.equal(await albumArt('netease', { picId }), null);
  assert.equal(await albumArt('kuwo', { picId: 1 }), null);
});
