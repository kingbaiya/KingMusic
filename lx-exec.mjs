import { Worker } from 'node:worker_threads';
import { pluginRequest, rejectLX } from './lx-request.mjs';
let active = 0;
export function runLX({
  script,
  meta,
  domains = [],
  request,
  signal,
  onInvoke,
  network = pluginRequest,
}) {
  signal?.throwIfAborted();
  if (active >= 6) rejectLX('插件正在处理其他请求，请稍后重试', 429);
  return new Promise((resolve, reject) => {
    const w = new Worker(new URL('./lx-worker.mjs', import.meta.url), {
      workerData: { script, meta, request },
      env: {},
      execArgv: [],
      resourceLimits: {
        maxOldGenerationSizeMb: 64,
        maxYoungGenerationSizeMb: 12,
      },
    });
    active++;
    const pending = new Map();
    let stopped = false,
      networkIssue;
    const abort = () => finish(Error('播放请求已取消'));
    const timer = setTimeout(
      () =>
        finish(
          Error(request ? '音源响应超时' : '初始化超时或缺少 LX 注册事件'),
        ),
      request ? 4400 : 2300,
    );
    function finish(err, res) {
      if (stopped) return;
      stopped = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', abort);
      for (const ctrl of pending.values()) ctrl.abort();
      active--;
      void w.terminate();
      if (err && networkIssue && err.message === '插件未返回播放链接')
        err.diagnosis = networkIssue;
      if (err) reject(Object.assign(err, { status: 422 }));
      else resolve(res);
    }
    signal?.addEventListener('abort', abort, { once: true });
    w.on('error', () => finish(Error('插件运行环境异常')));
    w.on('exit', () => finish(Error('插件已退出')));
    w.on('message', async (m) => {
      if (stopped) return;
      if (m.invoking) return onInvoke?.();
      if (m.error) return finish(Error(m.error));
      if (m.net) {
        const { id } = m.net;
        if (pending.has(id) || pending.size >= 5) {
          w.postMessage({ id, error: true });
          return;
        }
        const ctl = new AbortController();
        pending.set(id, ctl);
        try {
          const res = await network(m.net, ctl.signal, domains);
          if (res?.statusCode >= 400)
            networkIssue = '上游 HTTP ' + Number(res.statusCode);
          if (!stopped) w.postMessage({ id, res });
        } catch (err) {
          networkIssue =
            err?.code === 'DOMAIN_DENIED'
              ? '插件请求的域名未授权'
              : err?.name === 'TimeoutError'
                ? '上游请求超时'
                : '上游网络请求失败';
          if (!stopped) w.postMessage({ id, error: true });
        } finally {
          pending.delete(id);
        }
      } else if (m.abort) pending.get(m.abort)?.abort();
      else if (Object.hasOwn(m, 'result')) finish(null, m.result);
    });
  });
}
