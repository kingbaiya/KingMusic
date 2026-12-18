import { fork } from 'node:child_process';
import { unlink } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';

export function restartDelay(attempts, now) {
  while (attempts.length && now - attempts[0] >= 120000) attempts.shift();
  if (attempts.length >= 3) return null;
  attempts.push(now);
  return 1000 * 2 ** (attempts.length - 1);
}
export function supervise({
  entry = new URL('../../server.mjs', import.meta.url),
  ready = () => {},
  env = process.env,
} = {}) {
  const attempts = [];
  let stopping = false,
    worker,
    timer,
    restarts = 0,
    started = false;
  function stop() {
    stopping = true;
    clearTimeout(timer);
    if (worker?.connected) worker.send('stop', () => {});
  }
  async function launch() {
    if (stopping) return;
    const child = fork(fileURLToPath(entry), [], {
      env: { ...env, KING_RESTARTS: String(restarts), KING_SUPERVISED: '1' },
      windowsHide: true,
      execArgv: [],
    });
    worker = child;
    child.on('message', (m) => {
      if (m !== 'ready') return;
      if (!started) {
        started = true;
        ready();
      }
    });
    child.on('error', () => console.error('KingMusic 子进程启动异常'));
    child.once('close', async (code, signal) => {
      worker = null;
      if (stopping || code === 0 || signal === 'SIGINT' || signal === 'SIGTERM')
        return;
      const intentional = await unlink(
        new URL('../../data/stop-' + child.pid + '.flag', import.meta.url),
      ).then(
        () => true,
        () => false,
      );
      if (intentional || stopping) return;
      const wait = started ? restartDelay(attempts, Date.now()) : null;
      if (wait === null) {
        console.error(
          'KingMusic 无法启动或短时间内多次异常退出，已停止自动重试。',
        );
        process.exitCode = 1;
        return;
      }
      restarts++;
      console.error('KingMusic 服务异常退出，' + wait / 1000 + ' 秒后重试。');
      timer = setTimeout(launch, wait);
    });
  }
  launch();
  return stop;
}
