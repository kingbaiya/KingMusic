import { routeMode, strategies, signalMap } from '../../shared/sources/routing-strategy.mjs';
import { continuity } from '../../shared/playback/continuity.mjs';
import React, { useState, useEffect, useRef } from 'react';
import { useStore } from 'zustand';
import { healthRows, issue, healthStore } from '../../shared/playback/playback-health.mjs';
import { probeSong, probeModes } from './probe.mjs';
import { routeLabel } from '../../shared/library/discovery.mjs';
import { request } from '../state/client.mjs';
import { readPref, remember } from '../../shared/playback/playback.mjs';
export function PlaybackTest() {
  const [rights, checkRights] = useState(false);
  const [mode, chooseMode] = useState('start'),
    [issues, filter] = useState(false);
  const events = useStore(healthStore, (s) => s.events);
  const consistency = continuity().summary();
  const signals = signalMap(continuity().read());
  const [terms, edit] = useState('天后\n坏女孩\n晴天 周杰伦'),
    [running, set] = useState(''),
    [rows, show] = useState(() => readPref('lastProbe', [])),
    [stats, update] = useState([]);
  const ref = useRef(null);
  const reload = () =>
    request('/route-pool', { op: 'trends' })
      .then((v) => update(v.rows || []))
      .catch(() => {});
  useEffect(() => {
    reload();
    return () => ref.current?.abort();
  }, []);
  const inputs = [
    ...new Set(
      terms
        .split('\n')
        .map((x) => x.trim())
        .filter(Boolean),
    ),
  ].slice(0, 10);
  async function start() {
    if (ref.current) return;
    const controller = new AbortController();
    ref.current = controller;
    const results = [];
    show([]);
    for (const term of inputs) {
      set(term);
      try {
        results.push(
          await probeSong(
            term,
            request,
            AbortSignal.any([
              controller.signal,
              AbortSignal.timeout(
                mode === 'full' ? 3600000 : mode === 'steady' ? 100000 : 50000,
              ),
            ]),
            undefined,
            mode,
            rights,
          ),
        );
      } catch {
        if (controller.signal.aborted) break;
        results.push({ term, error: '检查超时或服务不可用' });
      }
      if (controller.signal.aborted) break;
      const item = results.at(-1);
      item.at = Date.now();
      item.mode = mode;
      if (item.error) item.error = issue(item.error);
      show([...results]);
      remember('lastProbe', results);
    }
    ref.current = null;
    set('');
    reload();
  }
  const lines = healthRows(
    stats,
    rows.filter((x) => Date.now() - x.at < 86400000).reverse(),
    consistency,
  );
  const faulty = lines.filter(
    (r) =>
      r.broken || ['冷却中', '实测失败', '未通过', '有波动'].includes(r.status),
  );
  const starts = stats.reduce((n, r) => n + r.starts, 0),
    played = stats.reduce((n, r) => n + r.played, 0);
  return (
    <>
      <section className="kmDeep">
        <h2>播放实测</h2>
        <p>
          自动选源 · {strategies[routeMode()]}。起播耗时取最近 7 天每条线路最多
          40 次实播样本的中位数。
        </p>
        <p>
          {starts
            ? '近期实际播放 ' + played + ' / ' + starts + ' 次起播成功'
            : '暂无实际播放记录'}
          {starts ? ' · ' + Math.round((100 * played) / starts) + '%' : ''}
          。下方实测单独统计，不影响播放队列和听歌报告。
        </p>
        <details>
          <summary>持续播放与中断记录 · 近 30 天</summary>
          <p>
            本机最近 500 次在线起播。持续播放按进度实际推进至少 30
            秒计算，拖动进度不会累加，主动切歌不算异常。
          </p>
          {!consistency.length && <p>暂无在线播放样本</p>}
          {consistency.map((r) => (
            <div className="kmMetric" key={r.route}>
              <strong>
                {r.route === 'account' ? '网易云账号' : routeLabel(r.route)}
              </strong>
              <small>
                起播 {r.count} · 持续播放 {r.steady}
                {signals.get(r.route)?.median != null
                  ? ' · 起播 ' + signals.get(r.route).median + ' ms'
                  : ''}
              </small>
              <span>
                播至结尾 {r.finished} · 异常中断 {r.broken}
              </span>
            </div>
          ))}
        </details>
        <label className="kmTools">
          验证深度
          <select
            value={mode}
            disabled={!!running}
            onChange={(e) => chooseMode(e.target.value)}
          >
            {Object.entries(probeModes).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </label>
        <label className="kmTools">
          <input
            type="checkbox"
            disabled={!!running}
            checked={rights}
            onChange={(e) => checkRights(e.target.checked)}
          />
          同时核对网易云账号整曲权限
        </label>
        <textarea
          aria-label="实测歌曲"
          rows={3}
          maxLength={1200}
          value={terms}
          disabled={!!running}
          onChange={(e) => edit(e.target.value)}
        />
        <div className="kmTools">
          <button
            className="primary"
            disabled={!running && !inputs.length}
            onClick={() => (running ? ref.current.abort() : start())}
          >
            {running ? '停止实测' : '开始实测'}
          </button>
          <span role="status">
            {running
              ? '正在检查 ' + running
              : rows.length
                ? '本轮验证通过 ' +
                  rows.filter((r) => !r.error).length +
                  ' / ' +
                  rows.length
                : '每行一个歌名，可加歌手，最多 10 首'}
          </span>
          {!!rows.length && !running && (
            <button
              className="soft"
              onClick={() => {
                show([]);
                remember('lastProbe', []);
              }}
            >
              清除结果
            </button>
          )}
        </div>
        <p>
          按五个平台的首条匹配结果静音实播公开线路。账号授权单独检查，不启动账号播放器。整曲模式需自然播完，每首最多
          60 分钟，请保持本页打开。可能产生流量，结果仅保存在本机。
        </p>
        {rows.map((r) => (
          <div className="kmMetric" key={r.term}>
            <strong>
              {r.title || r.term} {r.artist && ' · ' + r.artist}
            </strong>
            <small>
              {r.rights && (
                <>
                  网易云 · {r.rights}
                  <br />
                </>
              )}
              {r.count != null &&
                r.answered + ' 个平台响应 · ' + r.count + ' 条结果'}
            </small>
            <span data-probe-failed={!!r.error}>
              {r.error ||
                [
                  routeLabel(r.key),
                  probeModes[r.mode] || '快速起播',
                  '起播 ' + r.ms + ' ms',
                  r.seconds ? r.seconds + ' 秒' : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
            </span>
          </div>
        ))}
      </section>
      <section className="kmDeep kmHealth">
        <h2>音源健康中心</h2>
        <div className="kmSignalCounts">
          <span>
            全部线路 <b>{lines.length}</b>
          </span>
          <span>
            待验证 <b>{lines.filter((r) => r.status === '待验证').length}</b>
          </span>
          <span>
            异常或曾中断 <b>{faulty.length}</b>
          </span>
        </div>
        <p>
          近 7
          天优先显示起播成功率，无起播记录时显示校验率。耗时为线路校验均值。恢复按最近两个有记录的日期判断。
        </p>
        <div className="kmTools">
          <button className="soft" onClick={reload}>
            更新线路状态
          </button>
          <button
            className="soft"
            aria-pressed={issues}
            onClick={() => filter(!issues)}
          >
            {issues ? '全部线路' : '只看异常'}
          </button>
        </div>
        {events.length > 0 && (
          <details>
            <summary>本页播放异常 · {events.length}</summary>
            {events.map((x, i) => (
              <p key={i}>
                {new Date(x.at).toLocaleTimeString()} ·{' '}
                {x.route === 'account' ? '网易云账号' : routeLabel(x.route)} ·{' '}
                {x.label}
              </p>
            ))}
          </details>
        )}
        {!stats.length && <p>暂时没有可用统计，可稍后更新。</p>}
        {issues && stats.length > 0 && !faulty.length && (
          <p>近期没有异常记录</p>
        )}
        {(issues ? faulty : lines).map((r) => (
          <div className="kmMetric" key={r.key}>
            <strong>
              {routeLabel(r.key)} · <em data-state={r.status}>{r.status}</em>
            </strong>
            <small>
              {r.kind} {r.ratio} · {r.ms == null ? '暂无耗时' : r.ms + ' ms'}
            </small>
            <span>
              {r.recovered ? '近期已有恢复 · ' : ''}30 天中断 {r.broken} 次
            </span>
          </div>
        ))}
      </section>
    </>
  );
}
