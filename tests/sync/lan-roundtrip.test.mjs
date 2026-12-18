import { testAudio } from '../helpers/qa-audio.mjs';
import { spawn } from 'node:child_process';
import { transferService } from '../../src/server/sync/lan-sync.mjs';
import { promises as files } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
if (process.env.KM_JSON) {
  const root = await files.realpath(
    await files.mkdtemp(path.join(os.tmpdir(), 'king-roundtrip-')),
  );
  const file = path.join(root, 'a.mp3');
  await files.writeFile(file, testAudio());
  await files.writeFile(path.join(root, 'b.mp3'), testAudio(1));
  const library = new Map([
    ['x', { file, track: { id: 'x', title: '同名', artist: '歌手' } }],
  ]);
  const server = transferService({
    root,
    library,
    interfaces: () => [{ address: '127.0.0.1', netmask: '255.0.0.0' }],
    listenPort: 0,
    audioTypes: { '.mp3': true },
    lyrics: async () => ({ text: '[00:00]Hello' }),
    install: async (temp, file) => {
      await files.link(temp, file);
      const e = { file, track: { id: 'y', title: 'copy' } };
      library.set('y', e);
      return e;
    },
  });
  try {
    const { port } = await server.command({
      op: 'start',
      address: '127.0.0.1',
    });
    const child = spawn(
      'java',
      [
        '-Dfile.encoding=UTF-8',
        '-cp',
        'package-build/jvm;' + process.env.KM_JSON,
        'app.kingmusic.player.TransferCheck',
        String(port),
        root,
      ],
      { stdio: ['ignore', 'pipe', 'inherit'], windowsHide: true },
    );
    child.stdout.once('data', async (b) => {
      const code = b.toString().trim();
      assert.equal(code, (await server.command({ op: 'status' })).code);
      await server.command({ op: 'approve', write: true, code });
    });
    assert.equal(await new Promise((r) => child.once('exit', r)), 0);
    const mobile = library.get('y').file;
    assert.deepEqual(await files.readFile(mobile), testAudio(1));
    assert.equal(
      await files.readFile(mobile.replace(/\.mp3$/, '.lrc'), 'utf8'),
      '[00:01.50]同步',
    );
    console.log('Two-way HTTPS with Java client: OK');
  } finally {
    server.stop();
    await files.rm(root, { recursive: true, force: true });
  }
}
