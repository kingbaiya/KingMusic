import { createHash } from 'node:crypto';
import { createLXPlugins, lxSamples } from './lx-plugins.mjs';
import { fetchScript, rejectLX } from './lx-request.mjs';
import { createStreaming } from '../sources/streaming.mjs';
import { lxKeys } from '../../shared/sources/lx-routes.mjs';

// Run an explicitly selected, pinned catalogue version in a disposable registry.
// No login, extra network grants, persistent installation or changes to route scores.
export function createAudit({
  report,
  get,
  put,
  load = fetchScript,
  request = fetch,
  execute,
}) {
  const store = 'lx:compatibility:1';
  let busy = '';
  const list = () => {
    const state = report(),
      old = get(store) || {};
    return {
      busy,
      rows: (state?.rows || []).map(({ key, raw, upstream }) => {
        const hash = state.revisions?.[key];
        const result = old[key];
        return {
          key,
          raw,
          upstream,
          hash,
          result: hash && result?.hash === hash ? result : null,
          changed: !!result && result.hash !== hash,
        };
      }),
    };
  };
  async function command({ op, key, hash }) {
    if (op === 'auditStatus') return list();
    if (
      op !== 'audit' ||
      typeof key !== 'string' ||
      !/^[a-z][a-z0-9_-]{0,35}$/.test(key) ||
      typeof hash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(hash) ||
      report()?.revisions?.[key] !== hash
    )
      rejectLX('社区目录版本已变动，请刷新后再检测', 409);
    if (busy) rejectLX('已有插件正在验证', 429);
    busy = key;
    try {
      const script = await load(
        'https://raw.githubusercontent.com/pdone/lx-music-source/main/' +
          key +
          '/latest.js',
      );
      if (createHash('sha256').update(script).digest('hex') !== hash)
        rejectLX('脚本版本已经变动，请先更新目录', 409);
      const mem = new Map();
      const temp = createLXPlugins({
        get: (k) => mem.get(k),
        put: (k, v) => mem.set(k, v),
        execute,
      });
      const result = { at: Date.now(), hash, samples: [] };
      let item;
      try {
        item = (await temp.command({ op: 'import', script })).list[0];
      } catch (e) {
        result.error = e.status === 422 ? e.message : '未通过注册校验';
      }
      if (item) {
        result.name = item.name;
        result.version = item.version;
        const stream = createStreaming(request, () => {}, temp);
        for (const route of lxKeys.filter((r) =>
          item.sources[r.slice(2)]?.includes('128k'),
        )) {
          const start = Date.now();
          let ok = false;
          try {
            const sample = await stream.pluginStream(
              route,
              lxSamples[route],
              item.id,
            );
            ok = sample.track.via === route;
          } catch {}
          const trace = (await temp.command({ op: 'diagnostics' })).recent[0];
          result.samples.push({
            route,
            ok,
            called: !!trace?.called,
            ms: Date.now() - start,
            reason: trace?.reason || '样本检查失败',
          });
        }
      }
      put(store, { ...get(store), [key]: result });
      return list();
    } finally {
      busy = '';
    }
  }
  return async (b) => {
    const result = await command(b);
    return { ...result, busy };
  };
}
