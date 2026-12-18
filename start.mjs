import { supervise } from './src/server/supervisor.mjs';
import { spawn } from 'node:child_process';
const url = 'http://127.0.0.1:17322/';
function openBrowser() {
  if (!process.argv.includes('--check'))
    spawn('cmd.exe', ['/d', '/c', 'start', '', url], {
      windowsHide: true,
      stdio: 'ignore',
    });
}
async function running() {
  try {
    const r = await fetch(url, { signal: AbortSignal.timeout(1800) });
    return r.ok && (await r.text()).includes('<title>KingMusic');
  } catch {
    return false;
  }
}
if (await running()) {
  console.log('KingMusic is running.');
  openBrowser();
} else {
  console.log('KingMusic is loading your music...');
  process.env.KING_PORT = '17322';
  const stop = supervise({ ready: openBrowser });
  process.once('SIGINT', stop);
  process.once('SIGTERM', stop);
}
