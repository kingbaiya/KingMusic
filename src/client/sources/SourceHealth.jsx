import { PluginCenter } from './PluginManager.jsx';
import { routeLabel } from '../../shared/library/discovery.mjs';

import { communitySources, sourceLabel } from '../../shared/library/discovery.mjs';
import React, { useState, useEffect, useRef } from 'react';
import { RefreshCw, ArrowUpRight } from 'lucide-react';
const date = (ms) =>
  new Date(ms + 8 * 3600000).toISOString().slice(0, 16).replace('T', ' ');

const ratio = (ok, total) => (total ? ok + '/' + total : '—');
const tone = (s) =>
  ['可读', '可用'].includes(s)
    ? 'ok'
    : s === '未收录' || s === '无法探测'
      ? 'unknown'
      : s === '失效'
        ? 'bad'
        : 'warn';
export function SourceHealth({ request }) {
  return <PluginCenter request={request} Health={Health} />;
}
function Health({ request }) {
  const [data, show] = useState(null),
    [error, warn] = useState(''),
    [working, work] = useState(false);
  const [issues, filter] = useState(false);
  const active = useRef(null);
  async function run(op = 'status', enabled) {
    active.current?.abort();
    const task = (active.current = new AbortController());
    if (op !== 'status') work(true);
    try {
      const result = await request(
        '/source-health',
        { op, enabled },
        task.signal,
      );
      if (!task.signal.aborted) {
        show(result);
        warn('');
      }
    } catch (e) {
      if (!task.signal.aborted) warn(e.message);
    } finally {
      if (!task.signal.aborted) work(false);
    }
  }
  useEffect(() => {
    run();
    return () => active.current?.abort();
  }, []);
  useEffect(() => {
    if (!data || working) return;
    const timer = setTimeout(() => run(), data.busy ? 1500 : 30000);
    return () => clearTimeout(timer);
  }, [data, working]);
  const r = data?.report;
  const rows = r?.rows || [];
  const links = rows.reduce(
    (a, b) => a + Number(b.raw === '可读') + Number(b.proxy === '可读'),
    0,
  );
  const flagged = rows.filter(
    (x) => x.raw !== '可读' || x.proxy !== '可读' || x.upstream !== '可用',
  );
  const cooling = r && Date.now() - r.at < 60000;
  return (
    <div className="lxHealth">
      <div className="lxTools">
        <label>
          <input
            type="checkbox"
            disabled={!data || working}
            checked={!!data?.auto}
            onChange={(e) => run('auto', e.target.checked)}
          />
          每日自动检测
        </label>
        <button
          className="soft"
          disabled={working || data?.busy || (cooling && !error)}
          onClick={() => run('check')}
        >
          <RefreshCw size={15} className={data?.busy ? 'discSpin' : ''} />
          {data?.busy ? '检测中…' : cooling && !error ? '刚刚检测' : '立即检测'}
        </button>
      </div>
      <p role="status">
        {r
          ? '上次检测 ' + date(r.at)
          : data?.busy
            ? '正在核对搜索、链接和音频样本…'
            : '暂无本机检测记录'}
        {data?.next ? ' · 下次 ' + date(data.next) : ''}
      </p>
      <p>
        北京时间每天 02:00 检测，服务关闭时会在下次启动补检。手动检测间隔 1
        分钟。
      </p>
      {(error || data?.problem || r?.warnings?.length > 0) && (
        <p role="alert">{error || data?.problem || r?.warnings.join(' · ')}</p>
      )}
      <h4>社区搜索 · OIAPI</h4>
      <div className="lxChecks">
        {communitySources.map(({ key, platform }) => {
          const result = r?.search?.[key];
          return (
            <div key={key}>
              <strong>{sourceLabel(platform)}</strong>
              <span data-tone={!result ? 'unknown' : result.ok ? 'ok' : 'warn'}>
                {!result
                  ? '待检测'
                  : (result.ok ? result.count + ' 条' : '未命中样本') +
                    ' · ' +
                    result.ms +
                    ' ms'}
              </span>
            </div>
          );
        })}
      </div>
      <p>搜索「天后」并核对陈势安的版本。搜索命中与音频可播分开检测。</p>
      <h4>自动选源 · {data?.pool?.rows.length || 0} 条播放线路</h4>
      <p>
        先匹配同版歌曲，再参考下表顺序。近 7 天每条线路各保留最近 24
        次校验和起播记录，仅保存在本机。连续失败 3 次会降低优先级 2 分钟。
      </p>
      <div className="lxGrid lxPool">
        <table>
          <thead>
            <tr>
              <th>线路</th>
              <th>每日样本</th>
              <th>校验通过</th>
              <th>起播成功</th>
              <th>校验耗时</th>
            </tr>
          </thead>
          <tbody>
            {data?.pool?.rows.map((row, i) => {
              const sample = r?.samples?.[row.key];
              return (
                <tr key={row.key}>
                  <td>
                    <small>{i + 1}</small>
                    {routeLabel(row.key)}
                    {row.cooling && <span data-tone="warn"> · 降权</span>}
                  </td>
                  <td
                    data-tone={!sample ? 'unknown' : sample.ok ? 'ok' : 'warn'}
                  >
                    {!sample
                      ? '待检测'
                      : sample.total
                        ? sample.passed + '/' + sample.total
                        : sample.ok
                          ? '通过'
                          : '未通过'}
                  </td>
                  <td>{ratio(row.passed, row.checks)}</td>
                  <td>{ratio(row.played, row.starts)}</td>
                  <td>{row.ms == null ? '—' : row.ms + ' ms'}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p>
        耗时取成功校验的平均值，没有记录时显示每日样本耗时。样本未通过的线路仍可在「播放来源」手动尝试。
      </p>
      <div className="lxTools lxTitle">
        <h4>音源目录 · {rows.length} 个</h4>
        <button aria-pressed={issues} onClick={() => filter((v) => !v)}>
          {issues ? '查看全部' : '仅看异常及未知 · ' + flagged.length}
        </button>
      </div>
      <p>
        {links} / {rows.length * 2} 个链接可读 · 仓库状态更新于{' '}
        {r?.upstreamAt || '未知'}
      </p>
      {r?.revisions && (
        <p>
          本次目录更新 · 新增 {r.added.length} · 移除 {r.removed.length} ·
          脚本变化 {r.changes.length}
          {r.changes.length > 0 ? '（' + r.changes.join('、') + '）' : ''}
        </p>
      )}
      <div className="lxGrid">
        <table>
          <thead>
            <tr>
              <th>音源</th>
              <th>原始链接</th>
              <th>加速链接</th>
              <th>仓库报告</th>
            </tr>
          </thead>
          <tbody>
            {(issues ? flagged : rows).map((row) => (
              <tr key={row.key}>
                <td>
                  <a
                    href={
                      'https://github.com/pdone/lx-music-source/tree/main/' +
                      row.key
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    {row.key}
                    <ArrowUpRight size={12} />
                  </a>
                </td>
                {[row.raw, row.proxy, row.upstream].map((v, i) => (
                  <td key={i} data-tone={tone(v)}>
                    {v}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {issues && !flagged.length && <p>当前没有异常或未知项</p>}
      </div>
      <p>
        每日检查目录和在线插件版本。只运行已启用或手动检测的插件，不自动安装更新。
      </p>
      <a
        className="lxRepo"
        href="https://github.com/pdone/lx-music-source"
        rel="noreferrer"
        target="_blank"
      >
        pdone / lx-music-source <ArrowUpRight size={13} />
      </a>
    </div>
  );
}
