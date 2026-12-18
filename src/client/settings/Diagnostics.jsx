import React, { useState } from 'react';
import { Activity } from 'lucide-react';
import { report, clearReport, diagnostics } from '../../shared/runtime.mjs';
import { ServiceHealth } from '../analytics/Insights.jsx';
function save() {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(diagnostics(), null, 2)], {
      type: 'application/json',
    }),
  );
  const link = document.createElement('a');
  link.href = url;
  link.download = 'KingMusic-diagnostics.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
export function Diagnostics() {
  const [stats, refresh] = useState(report),
    [errorsOnly, filter] = useState(false);
  const rows = errorsOnly
    ? stats.filter((x) => typeof x.status !== 'number' || x.status >= 400)
    : stats;
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open) refresh(report());
      }}
    >
      <summary>
        <Activity size={17} />
        运行诊断
      </summary>
      <p>
        当前标签页最近 80
        条。仅记录接口类别、状态、时间与耗时。刷新后清空，导出文件保存在本机。
      </p>
      <div className="kmTools">
        <button className="soft" onClick={() => refresh(report())}>
          更新记录
        </button>
        <button
          className="soft"
          aria-pressed={errorsOnly}
          onClick={() => filter(!errorsOnly)}
        >
          {errorsOnly ? '查看全部' : '只看异常'}
        </button>
        <button className="soft" onClick={save}>
          导出诊断报告
        </button>
        <button
          className="soft"
          onClick={() => {
            clearReport();
            refresh([]);
          }}
        >
          清空记录
        </button>
      </div>
      <ServiceHealth stats={stats} />
      {!rows.length && <p>{errorsOnly ? '没有异常记录' : '暂无记录'}</p>}
      {rows.map((x, i) => (
        <div key={i} className="kmStat">
          <time>{new Date(x.time).toLocaleTimeString()}</time>
          <code>{x.kind}</code>
          <span>{x.status}</span>
          <span>{x.elapsed} ms</span>
        </div>
      ))}
    </details>
  );
}
