// Keep only route names, status codes and timings, never URLs, queries or bodies.
const entries = [];
export function metric(kind, elapsed, status) {
  kind = /^(?:\/[a-z-]{1,36}|页面错误|异步任务|本地请求|播放异常)$/.test(kind)
    ? kind
    : '本地请求';
  status =
    Number.isInteger(status) && status >= 100 && status < 600
      ? status
      : [
            '异常',
            '连接失败',
            '整曲未验证',
            '曲目过短',
            '登录失效',
            '播放权限受限',
            '浏览器限制',
            '匹配失败',
            '网络异常',
            '音频异常',
            '请求频繁',
            '音源不可用',
          ].includes(status)
        ? status
        : '异常';
  entries.unshift({
    kind,
    elapsed: Math.round(elapsed),
    status,
    time: Date.now(),
  });
  entries.length = Math.min(entries.length, 80);
}
export function report() {
  return entries.slice();
}
export function observeRuntime() {
  window.addEventListener('error', () => metric('页面错误', 0, '异常'));
  window.addEventListener('unhandledrejection', (e) => {
    if (e.reason?.name !== 'AbortError') metric('异步任务', 0, '异常');
  });
}
export async function transport(url, config) {
  const started = performance.now();
  const name = /^\/[a-z-]+/.exec(url)?.[0] || '本地请求';
  try {
    const res = await fetch(url, config);
    metric(name, performance.now() - started, res.status);
    return res;
  } catch (error) {
    if (error.name !== 'AbortError')
      metric(name, performance.now() - started, '连接失败');
    throw error;
  }
}

export function clearReport() {
  entries.length = 0;
}
export function diagnostics() {
  return {
    version: 1,
    created: new Date().toISOString(),
    entries: report().map(({ kind, status, elapsed, time }) => ({
      kind,
      status,
      elapsed,
      time,
    })),
  };
}
