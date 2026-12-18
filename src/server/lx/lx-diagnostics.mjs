// Only fixed labels are sent to the UI. Never log response bodies, signed URLs or secrets.
export function catalogBlock(reason, trackTitle) {
  throw Object.assign(new Error(reason), {
    status: 422,
    catalogBlock: true,
    trackTitle,
  });
}
export function pluginProblem(error, phase) {
  if (error?.catalogBlock) return error.message;
  if (error?.status === 429) return '请求过于频繁';
  if (error?.name === 'TimeoutError' || /超时/.test(error?.message))
    return '响应超时';
  if (phase === 'catalog')
    return error?.status === 422
      ? '未确认公开播放权限或音频规格'
      : '平台曲目信息请求失败';
  if (phase === 'verify') return '返回地址或音频未通过同版与完整性校验';
  if (error?.diagnosis) return error.diagnosis;
  if (error?.message === '插件未返回播放链接') return '插件未返回播放链接';
  if (phase === 'prepare') return '插件未能初始化或没有可用音质';
  return '插件执行失败';
}
export function createDiagnostics(clock = Date.now) {
  const log = [];
  function start(route, items, sample) {
    const at = clock();
    const rows = items.map((p) => ({
      name: p.name,
      state: 'queued',
      called: false,
      ms: 0,
    }));
    const entry = {
      at,
      route,
      sample: !!sample,
      rows,
      reason: '正在检查',
      state: 'running',
    };
    log.unshift(entry);
    if (log.length > 40) log.pop();
    return {
      title(text) {
        if (typeof text === 'string' && !/https?:|[?&=]/i.test(text))
          entry.title = text.slice(0, 70);
      },
      row(p) {
        return rows[items.indexOf(p)];
      },
      finish(success, timedOut) {
        const called = rows.filter((r) => r.called);
        const blocked = rows.find((r) => r.state === 'blocked');
        const summary = success
          ? '完整音频校验通过'
          : called.length
            ? timedOut
              ? '插件响应超时'
              : called.length +
                ' 个插件已调用 · ' +
                (called.find((r) => r.reason)?.reason || '未返回可用音频')
            : '未调用插件 · ' +
              (timedOut
                ? '等待超时'
                : blocked?.reason ||
                  rows.find((r) => r.reason)?.reason ||
                  '没有可用插件');
        for (const r of rows) {
          if (r.state === 'running' || r.state === 'queued') {
            r.state = success ? 'cancelled' : timedOut ? 'timeout' : 'skipped';
            r.reason = success
              ? '其他插件已通过'
              : timedOut
                ? '超过总时限'
                : '未调用';
            if (r.called) r.ms = clock() - at;
          }
        }
        Object.assign(entry, {
          ms: clock() - at,
          reason: summary,
          state: success ? 'ok' : called.length ? 'failed' : 'skipped',
          called: called.length,
        });
        return summary;
      },
    };
  }
  return {
    start,
    recent: () => structuredClone(log),
    clear: () => {
      log.length = 0;
    },
  };
}
