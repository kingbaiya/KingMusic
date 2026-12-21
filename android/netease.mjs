import { createServer } from 'node:net';
import { unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { createSession } from '../src/server/netease-session.mjs';
import sdk from '../src/server/netease-sdk.cjs';

import { deviceVault } from './device-vault.mjs';
const session = createSession(sdk, deviceVault());
const endpoint = join(__dirname, 'account.sock');
try {
  unlinkSync(endpoint);
} catch (e) {
  if (e.code !== 'ENOENT') throw e;
}
createServer((socket) => {
  let text = '';
  socket.setTimeout(50000, () => socket.destroy());
  socket.on('error', () => socket.destroy());
  socket.on('data', async (chunk) => {
    text += chunk.toString();
    if (text.length > 2048) return socket.destroy();
    if (!text.includes('\n')) return;
    socket.pause();
    try {
      const response = await session(JSON.parse(text));
      socket.end(JSON.stringify(response) + '\n');
    } catch {
      socket.end('{"error":"网易云服务异常"}\n');
    }
  });
}).listen(endpoint);
