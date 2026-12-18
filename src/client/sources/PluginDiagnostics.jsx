import React, { useState, useEffect, useRef } from 'react';
import { RefreshCw, ChevronDown } from 'lucide-react';
import { sourceLabel } from '../../shared/library/discovery.mjs';
import { platformOf } from '../../shared/sources/lx-routes.mjs';
const routeTitle = (k) => sourceLabel(platformOf(k));
const time = (ms) =>
  new Date(ms).toLocaleTimeString('zh-CN', { hour12: false });
const date = (ms) => new Date(ms).toLocaleString('zh-CN', { hour12: false });
function useCommand(request, initial) {
  const [data, update] = useState(null),
    [busy, wait] = useState(''),
    [error, warn] = useState('');
  const active = useRef(null);
  async function run(body = { op: initial }) {
    if (active.current) return;
    const task = (active.current = new AbortController());
    wait(body.key || body.op);
    warn('');
    try {
      const r = await request('/lx-plugins', body, task.signal);
      if (!task.signal.aborted) update(r);
    } catch (e) {
      if (!task.signal.aborted) warn(e.message);
    } finally {
      if (active.current === task) {
        active.current = null;
        wait('');
      }
    }
  }
  useEffect(() => {
    run();
    return () => {
      active.current?.abort();
      active.current = null;
    };
  }, []);
  return { data, busy, run, error };
}
function Refresh({ busy, run }) {
  return (
    <button className="soft" disabled={!!busy} onClick={() => run()}>
      <RefreshCw size={13} className={busy ? 'discSpin' : ''} />
      刷新
    </button>
  );
}
export function Diagnostics({ request }) {
  const { data, busy, run, error } = useCommand(request, 'diagnostics');
  const history = data?.recent || [];
  const [filter, select] = useState('all');
  const visible = history.filter(
    (h) =>
      filter === 'all' ||
      (filter === 'called'
        ? h.rows.some((r) => r.called)
        : h.state === 'skipped'),
  );
  useEffect(() => {
    if (!history.some((x) => x.state === 'running') || busy) return;
    const t = setTimeout(() => run(), 1200);
    return () => clearTimeout(t);
  }, [data, busy]);
  return (
    <div className="plugManager kmDiagnostic">
      <div className="plugTools">
        <strong>最近 {history.length} 次检查</strong>
        <Refresh busy={busy} run={run} />
      </div>
      <p>
        仅保留最近 40 次 LX
        线路检查，重启清空。包含自动预检和样本检测。未调用的插件不计入失败率。
      </p>
      <div className="plugTools">
        <div className="dxFilters">
          {[
            ['all', '全部'],
            ['called', '已调用'],
            ['skip', '未调用'],
          ].map(([k, t]) => (
            <button
              key={k}
              aria-pressed={filter === k}
              onClick={() => select(k)}
            >
              {t}
            </button>
          ))}
        </div>
        <button
          disabled={!!busy || !history.length}
          onClick={() => run({ op: 'clearDiagnostics' })}
        >
          清空记录
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!visible.length && !busy && (
        <p>暂无对应记录。在搜索结果中展开播放来源，查找同版后刷新。</p>
      )}
      {visible.map((h, i) => (
        <details key={h.at + '-' + h.route + '-' + i}>
          <summary>
            <ChevronDown size={15} />
            <div>
              <b>
                {routeTitle(h.route)} {h.sample ? ' · 样本' : ''}
                {h.title && ' · ' + h.title}
              </b>
              <small data-tone={h.state}>{h.reason}</small>
            </div>
            <div className="dxStat">
              {time(h.at)}
              <small>
                {h.rows.filter((r) => r.called).length}/{h.rows.length} 已调用
              </small>
            </div>
          </summary>
          {h.rows.map((r, j) => (
            <div className="dxResult" key={j}>
              <span>
                {r.name}
                <small>
                  {r.called ? '已调用 ' + (r.quality || '') : '未调用'}{' '}
                  {r.ms > 0 ? ' · ' + r.ms + ' ms' : ''}
                </small>
              </span>
              <span data-tone={r.state}>
                {r.reason || (r.state === 'running' ? '处理中' : '等待')}
              </span>
            </div>
          ))}
        </details>
      ))}
    </div>
  );
}
export function Audit({ request }) {
  const { data, busy, run, error } = useCommand(request, 'auditStatus');
  const [pendingOnly, filter] = useState(true);
  const rows = data?.rows || [],
    pending = rows.filter((x) => !x.installed);
  useEffect(() => {
    if (!data?.busy || busy) return;
    const t = setTimeout(() => run(), 1500);
    return () => clearTimeout(t);
  }, [data, busy]);
  return (
    <div className="plugManager kmDiagnostic">
      <div className="plugTools">
        <strong>
          目录 {rows.length} · 未安装 {pending.length}
        </strong>
        <Refresh busy={busy} run={run} />
      </div>
      <p>
        按目录中的脚本版本，在隔离环境注册并逐个平台检查公开样本。使用默认域名权限，不会安装、启用插件或读取账号。样本通过仅代表该次检查成功。
      </p>
      <div className="dxFilters">
        <button aria-pressed={pendingOnly} onClick={() => filter(true)}>
          未安装
        </button>
        <button aria-pressed={!pendingOnly} onClick={() => filter(false)}>
          全部脚本
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {!rows.length && !busy && <p>请先前往「线路检测」完成社区目录检测。</p>}
      {(pendingOnly ? pending : rows).map(
        ({ key, raw, result, changed, installed, hash }) => {
          const tests = result?.samples || [],
            passed = tests.filter((t) => t.ok).length;
          const active = busy === key || data.busy === key;
          return (
            <details key={key}>
              <summary>
                <ChevronDown size={15} />
                <div>
                  <b>{result?.name || key}</b>
                  <small>
                    {key} · 脚本{raw}
                    {installed ? ' · 已安装' : ''}
                  </small>
                </div>
                <div className="dxStat" data-tone={passed ? 'ok' : ''}>
                  {active
                    ? '检测中…'
                    : result?.error
                      ? '注册失败'
                      : result
                        ? '注册通过 · 样本 ' + passed + '/' + tests.length
                        : changed
                          ? '版本已变更'
                          : '待检测'}
                </div>
              </summary>
              {tests.map((t) => (
                <div className="dxResult" key={t.route}>
                  <span>
                    {routeTitle(t.route)}
                    <small>{t.ms} ms</small>
                  </span>
                  <span data-tone={t.ok ? 'ok' : 'failed'}>{t.reason}</span>
                </div>
              ))}
              {result?.error && <p>{result.error}</p>}
              <div className="plugTools">
                <small>{result ? date(result.at) : '尚无本机样本记录'}</small>
                <button
                  className="soft"
                  disabled={!hash || !!busy || !!data.busy}
                  onClick={() => run({ op: 'audit', key, hash })}
                >
                  {active ? '检测中…' : result ? '重新检测' : '隔离检测'}
                </button>
              </div>
            </details>
          );
        },
      )}
    </div>
  );
}
