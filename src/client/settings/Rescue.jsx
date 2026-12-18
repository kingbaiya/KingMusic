import { PlaybackTest } from '../player/PlaybackTest.jsx';
import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import React, { useEffect, useState, useRef } from 'react';
import { bindings, diagnosis } from '../state/bindings.mjs';
import { alternateStreams, playbackMatch } from '../../shared/library/listening.mjs';
import { routeOf } from '../../shared/sources/lx-routes.mjs';
import { routeLabel, playbackLabel } from '../../shared/library/discovery.mjs';
import { request } from '../state/client.mjs';
export function Rescue({ p, db, byId, say, open }) {
  const now = useNowPlaying();
  const [status, report] = useState({}),
    [busy, run] = useState(false),
    task = useRef(null),
    [days, range] = useState(7),
    [routes, update] = useState([]),
    [q, filter] = useState(''),
    [limit, more] = useState(40),
    [mode, select] = useState('');
  const b = bindings();
  const all = [
    ...new Set([
      p.current.id,
      ...db.likes,
      ...db.lists.flatMap((l) => l.ids),
      ...p.queue,
    ]),
  ]
    .map((id) => byId.get(id))
    .filter((t) => t?.online && t.key !== 'webdav');
  const refresh = () =>
    request('/route-pool', { op: 'trends' })
      .then((r) => update(r.rows))
      .catch(() => say('读取统计失败'));
  useEffect(() => {
    refresh();
    return () => task.current?.abort();
  }, []);
  function note(t, msg, v) {
    report((prev) => ({ ...prev, [t.id]: { msg, v } }));
  }
  async function check(items) {
    if (task.current) return;
    const c = (task.current = new AbortController());
    run(true);
    try {
      for (const t of items) {
        if (c.signal.aborted) break;
        note(t, '检查中…');
        let reason, passed;
        for (const a of b.choices(t)) {
          try {
            const r = await request(
              '/online',
              { op: 'check', key: a.via || a.key, id: a.sourceId },
              AbortSignal.any([c.signal, AbortSignal.timeout(9000)]),
            );
            if (
              !r.track ||
              routeOf(r.track) !== routeOf(a) ||
              r.track.sourceId !== a.sourceId ||
              !playbackMatch(t, r.track)
            )
              throw Error('版本不符');
            passed = a;
            break;
          } catch (e) {
            reason = diagnosis(e);
          }
        }
        if (c.signal.aborted) break;
        if (passed) {
          note(t, reason || '可用', reason ? passed : undefined);
          continue;
        }
        try {
          let next;
          for await (const v of alternateStreams(
            t,
            request,
            AbortSignal.any([c.signal, AbortSignal.timeout(17000)]),
            true,
          )) {
            if (!b.get(t).bad?.[v.id] && playbackMatch(t, v)) {
              next = v;
              break;
            }
          }
          if (!c.signal.aborted) note(t, reason || '原版已排除', next);
        } catch (e) {
          if (!c.signal.aborted) note(t, reason || diagnosis(e));
        }
      }
    } finally {
      task.current = null;
      run(false);
      refresh();
    }
  }
  const fixes = all.filter((t) => status[t.id]?.v);
  const apply = (t) => {
    const v = status[t.id]?.v;
    if (v && b.prefer(t, v)) note(t, '已修复');
    else say('无法保存匹配');
  };
  const shown = all.filter(
    (t) =>
      [t.title, t.artist].join(' ').toLowerCase().includes(q.toLowerCase()) &&
      (!mode ||
        (mode === 'fix'
          ? status[t.id]?.v
          : status[t.id]?.msg !== '可用' &&
            status[t.id]?.msg !== '已修复' &&
            (status[t.id] || b.get(t).error))),
  );
  return (
    <>
      <PlaybackTest />
      <section>
        <h2>
          失效歌曲修复 <small>共 {all.length} 首</small>
        </h2>
        <p>
          检查正在播放、队列、喜欢和全部歌单中的在线歌曲。首选线路保存在本机，保留原歌单。校验会向各平台查询歌曲信息。
        </p>
        <div className="kmTools">
          <button
            className="primary"
            disabled={!all.length}
            onClick={() => (busy ? task.current?.abort() : check(all))}
          >
            {busy ? '停止检查' : '检查全部'}
          </button>
          <button
            disabled={busy || !fixes.length}
            onClick={() => fixes.forEach(apply)}
          >
            应用全部同版替代 · {fixes.length}
          </button>
          <input
            aria-label="筛选待修复歌曲"
            placeholder="歌名或歌手"
            value={q}
            onChange={(e) => filter(e.target.value)}
          />
          <select value={mode} onChange={(e) => select(e.target.value)}>
            <option value="">全部歌曲</option>
            <option value="fail">异常与待修复</option>
            <option value="fix">已有替代</option>
          </select>
        </div>
        {shown.slice(0, limit).map((t) => {
          const row = b.get(t),
            state = status[t.id],
            choices = b.choices(t);
          return (
            <div className="plusRow" key={t.id} {...now.props(t)}>
              <div className="plusGrow">
                <b>
                  {!!now.match(t) && <PlaybackMark compact />}
                  {t.title} · {t.artist}
                </b>
                <small>
                  {state?.msg || row.error || '未检查'}　
                  {choices.map(playbackLabel).join(' → ') || '已排除全部'}{' '}
                  {Object.values(row.bad || {}).join('、')}
                </small>
              </div>
              {state?.v && (
                <button onClick={() => apply(t)}>
                  改用 {playbackLabel(state.v)}
                </button>
              )}
              <button disabled={busy} onClick={() => check([t])}>
                检查
              </button>
              <button onClick={() => open(t)}>指定来源</button>
              <select
                aria-label={'报告错误 ' + t.title}
                value=""
                onChange={(e) => {
                  if (e.target.value === 'reset') {
                    b.forget(t);
                    note(t, '已重置');
                  } else if (
                    choices[0] &&
                    b.reject(t, choices[0], e.target.value)
                  )
                    note(t, '已排除首选');
                }}
              >
                <option value="">纠错</option>
                {['错误歌手', '翻唱', '伴奏', '版本不符'].map((x) => (
                  <option key={x}>{x}</option>
                ))}
                <option value="reset">恢复默认</option>
              </select>
            </div>
          );
        })}
        {shown.length > limit && (
          <button onClick={() => more(limit + 50)}>继续加载</button>
        )}
        {!shown.length && <p>没有符合条件的在线歌曲。</p>}
      </section>
      <section>
        <h2>线路趋势</h2>
        <div className="kmTools">
          {[7, 30].map((n) => (
            <button key={n} aria-pressed={n === days} onClick={() => range(n)}>
              近 {n} 天
            </button>
          ))}
          <button onClick={refresh}>刷新统计</button>
        </div>
        <p>
          从左到右按天展示校验及起播成功率。灰色表示暂无记录。评分同时考虑起播、延迟、近期稳定性与实际音质。
        </p>
        {routes.map((r) => {
          const slice = r.trend.slice(-days),
            n = slice.reduce((n, x) => n + x.n, 0),
            ok = slice.reduce((n, x) => n + x.ok, 0);
          return (
            <div className="plusRow" key={r.key}>
              <b style={{ minWidth: 105 }}>{routeLabel(r.key)}</b>
              <div className="plusBars">
                {slice.map((x) => (
                  <i
                    key={x.day}
                    title={x.day + ' · ' + x.ok + '/' + x.n}
                    style={{
                      background: x.n
                        ? 'color-mix(in srgb,var(--mint) ' +
                          (x.ok / x.n) * 100 +
                          '%,#ec776d)'
                        : '#ffffff18',
                    }}
                  />
                ))}
              </div>
              <small>
                {n ? Math.round((ok / n) * 100) + '% · ' + n + ' 次' : '待检测'}
                　{r.ms || '—'} ms
              </small>
            </div>
          );
        })}
      </section>
    </>
  );
}
