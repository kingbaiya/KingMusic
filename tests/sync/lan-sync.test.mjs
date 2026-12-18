import { testAudio } from '../helpers/qa-audio.mjs';
import { duet, mergeProfile } from '../../src/server/sync/duet.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { transferService, privateV4 } from '../../src/server/sync/lan-sync.mjs';
import { promises as fs } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { request } from 'node:https';
import os from 'node:os';
import path from 'node:path';
test('LAN: approval, restricted manifest, checksums, uploads, shutdown', async (t) => {
  const tmp = await fs.realpath(
    await fs.mkdtemp(path.join(os.tmpdir(), 'king-sync-')),
  );
  const root = path.join(tmp, 'Music'),
    outside = path.join(tmp, 'outside.mp3');
  await fs.mkdir(root);
  await fs.writeFile(outside, testAudio(1));
  const file = path.join(root, 'local.mp3');
  await fs.writeFile(file, testAudio());
  const library = new Map([
    ['x', { file, track: { id: 'x', title: '测试' } }],
    ['demo', { file, track: { demo: 0 } }],
    ['bad', { file: outside, track: { id: 'bad' } }],
  ]);
  let now = Date.now();
  const state = { likes: [], history: [], lists: [] };
  const server = transferService({
    bridge: duet({
      state,
      get: () => [],
      put: () => {},
      queueChange: (f) => f(),
    }),
    root,
    library,
    interfaces: () => [{ address: '127.0.0.1', netmask: '255.0.0.0' }],
    listenPort: 0,
    now: () => now,
    audioTypes: { '.mp3': true },
    lyrics: async () => ({ text: '[00:00]好' }),
    install: async (temp, file) => {
      await fs.link(temp, file);
      const e = { file, track: { id: 'y', title: 'copy' } };
      library.set('y', e);
      return e;
    },
  });
  t.after(async () => {
    server.stop();
    await fs.rm(tmp, { recursive: true, force: true });
  });
  const token = randomBytes(32).toString('hex');
  const cmd = (op, opts) => server.command({ op, ...opts });
  assert(
    !privateV4('8.8.8.8') &&
      privateV4('172.16.5.3') &&
      !privateV4('172.32.1.1'),
  );
  assert.equal((await cmd('status')).open, false);
  let { port } = await cmd('start', { address: '127.0.0.1' });
  const rpc = (b) =>
    run('/companion', 'POST', token, Buffer.from(JSON.stringify(b)));
  const run = (route, method = 'GET', key = token, data = Buffer.alloc(0)) =>
    new Promise((resolve, reject) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          path: route,
          method,
          agent: false,
          rejectUnauthorized: false,
          headers: {
            authorization: 'Bearer ' + key,
            'Content-Length': data.length,
            'x-track-name': Buffer.from('同名').toString('base64'),
          },
        },
        (res) => {
          const chunks = [];
          res.on('data', (b) => chunks.push(b));
          res.on('end', () =>
            resolve({ code: res.statusCode, data: Buffer.concat(chunks) }),
          );
        },
      );
      req.on('error', reject);
      req.end(data);
    });
  assert.equal((await run('/list/0')).code, 403);
  await run('/pair', 'POST');
  assert.equal((await run('/list/0')).code, 403);
  await assert.rejects(cmd('approve', { code: 'wrong' }));
  const wait = async () => {
    for (let n = 0; n < 200 && (await cmd('status')).reading; n++)
      await new Promise((r) => setTimeout(r, 20));
  };
  await cmd('approve', { code: (await cmd('status')).code, write: false });
  await wait();
  assert.equal(
    (
      await run(
        '/push/' + 'a'.repeat(64) + '.mp3',
        'PUT',
        token,
        Buffer.from('x'),
      )
    ).code,
    403,
  );
  assert.equal((await run('/list/0', 'GET', 'f'.repeat(64))).code, 403);
  assert.equal((await run('/library')).code, 404);
  const a = JSON.parse((await run('/list/0')).data).items;
  assert.equal(a.length, 1);
  assert.ok(!('file' in a[0]));
  assert.deepEqual(
    (await run('/audio/' + a[0].hash)).data,
    await fs.readFile(file),
  );
  assert.equal((await rpc({ kind: 'status' })).code, 403);
  await cmd('stop');
  await assert.rejects(run('/list/0'));
  port = (await cmd('start', { address: '127.0.0.1' })).port;
  await run('/pair', 'POST');
  await cmd('approve', {
    code: (await cmd('status')).code,
    write: true,
    extra: true,
  });
  await wait();
  const data = testAudio(1),
    hash = createHash('sha256').update(data).digest('hex');
  const push = (ext, b) => run('/push/' + hash + '.' + ext, 'PUT', token, b);
  assert.equal((await push('mp3', Buffer.from('bad'))).code, 422);
  assert.equal((await push('mp3', data)).code, 200);
  assert.equal((await push('mp3', data)).code, 409);
  assert.equal((await push('lrc', Buffer.from('[00:01]hello'))).code, 200);
  assert.equal((await push('lrc', Buffer.from('overwrite'))).code, 409);
  assert.deepEqual((await run('/audio/' + hash)).data, data);
  const body = {
    kind: 'profile',
    merge: true,
    likes: [hash, hash, 'missing'],
    history: [hash],
    lists: [{ name: '试听', ids: [hash] }],
  };
  for (let i = 0; i < 2; i++) assert.equal((await rpc(body)).code, 200);
  assert.deepEqual(state.likes, ['y']);
  assert.deepEqual(state.history, ['y']);
  assert.equal(state.lists.length, 1);
  assert.equal((await rpc({ kind: 'member' })).code >= 400, true);
  server.deck({ id: 'y', tab: 'main', queue: ['y'], position: 7 });
  assert.equal(JSON.parse((await rpc({ kind: 'status' })).data).hash, hash);
  assert.equal((await rpc({ kind: 'handoff', hash, seconds: 15 })).code, 200);
  assert.equal(server.deck({ tab: 'main' }).commands[0].seconds, 15);
  assert.equal(server.deck({ tab: 'main' }).commands.length, 0);
  assert.deepEqual(await fs.readFile(file), testAudio());
  await cmd('stop');
  const duplicate = path.join(root, 'renamed.mp3');
  await fs.copyFile(file, duplicate);
  library.set('z', { file: duplicate, track: { id: 'z', title: '新文件名' } });
  port = (await cmd('start', { address: '127.0.0.1' })).port;
  await run('/pair', 'POST');
  await cmd('approve', { code: (await cmd('status')).code, write: true });
  await wait();
  const resumed = JSON.parse((await run('/list/0')).data).items;
  assert.deepEqual(resumed.map((x) => x.hash).sort(), [a[0].hash, hash].sort());
  assert.equal((await push('mp3', data)).code, 409);
  now += 600001;
  assert.equal((await cmd('status')).open, false);
});
test('合并时保留独有曲目，并按指定端排序', () => {
  const a = {
    lists: [{ name: 'X', ids: ['a', 'b'] }],
    likes: ['a'],
    history: ['a'],
  };
  const b = {
    lists: [{ name: 'X', ids: ['b', 'c'] }],
    likes: ['b'],
    history: ['b'],
  };
  assert.deepEqual(mergeProfile(a, b, true).lists[0].ids, ['b', 'c', 'a']);
  assert.deepEqual(mergeProfile(a, b).lists[0].ids, ['a', 'b', 'c']);
  assert.deepEqual(a.likes, ['a']);
});
