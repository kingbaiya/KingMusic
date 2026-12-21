import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, createConnection } from 'node:net';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { windowsVault } from '../../src/server/storage/windows-vault.mjs';
import { androidVault } from '../../android/device-vault.mjs';
const marker = 'MUSIC_U=synthetic-session';
test(
  'Windows DPAPI 密文跨实例读取、篡改拒绝和退出删除',
  { skip: process.platform !== 'win32' },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'kingmusic-vault-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const first = windowsVault(dir),
      second = windowsVault(dir);
    assert.equal(await first.read(), null);
    await first.write(marker);
    const [name] = await readdir(join(dir, 'private'));
    const path = join(dir, 'private', name);
    const encrypted = await readFile(path);
    assert.equal(encrypted.includes(marker), false);
    assert.equal(await second.read(), marker);
    encrypted[encrypted.length - 1] ^= 1;
    await writeFile(path, encrypted);
    await assert.rejects(second.read());
    await first.clear();
    assert.equal(await second.read(), null);
  },
);
test('Android 私有通道处理读写、清除和连接断开', async (t) => {
  let value;
  const server = createServer((client) => {
    createInterface({ input: client }).on('line', (line) => {
      const q = JSON.parse(line);
      if (q.op === 'clear') value = null;
      if (q.op === 'write') value = q.value;
      client.write(
        JSON.stringify({ ok: true, value: q.op === 'read' ? value : null }) +
          '\n',
      );
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const channel = createConnection(server.address().port, '127.0.0.1');
  t.after(() => {
    channel.destroy();
    server.close();
  });
  const vault = androidVault(channel);
  await vault.write(marker);
  assert.equal(await vault.read(), marker);
  await vault.clear();
  assert.equal(await vault.read(), null);
  channel.destroy();
  await assert.rejects(vault.read());
});
