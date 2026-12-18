import React, { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryClient } from '../state/queries.mjs';
import { request } from '../state/client.mjs';
import { listeningWindow } from './insights.mjs';
import { dateKey } from '../state/journal.mjs';
import { ResponsiveContainer, BarChart, Bar, Tooltip, XAxis } from 'recharts';
import { toBlob } from 'html-to-image';
const time = (s) =>
  s >= 3600
    ? Math.floor(s / 3600) + ' 小时 ' + Math.floor((s % 3600) / 60) + ' 分钟'
    : s >= 60
      ? Math.floor(s / 60) + ' 分钟'
      : s + ' 秒';
const rate = (a, n) => (n ? Math.round((a / n) * 100) + '%' : '—');
export function Report({ p, tags, say }) {
  const [offset, move] = useState(0),
    [selectedDay, inspect] = useState(''),
    [period, pick] = useState('周'),
    [rank, select] = useState(0),
    [sent, mark] = useState([]),
    card = useRef(null);
  const read = useQuery(
    {
      queryKey: ['history-report'],
      queryFn: async () => {
        await p.flushReport();
        return request('/plays', { op: 'list' });
      },
    },
    queryClient,
  );
  const rows = read.data || [],
    v = listeningWindow(rows, period, offset, new Date(), tags);
  async function photo() {
    try {
      const blob = await toBlob(card.current, {
        backgroundColor: '#101c24',
        pixelRatio: 2,
        skipFonts: true,
      });
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'KingMusic-' + dateKey(Date.now()) + '-' + period + '.png';
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    } catch {
      say('图片生成失败');
    }
  }
  return (
    <>
      <div className="kmTools">
        {['日', '周', '月', '年', '全部'].map((k) => (
          <button
            key={k}
            aria-pressed={period === k}
            onClick={() => {
              pick(k);
              move(0);
              inspect('');
            }}
          >
            {k === '全部' ? k : (offset && period === k ? '按' : '本') + k}
          </button>
        ))}
        {period !== '全部' && (
          <>
            <button
              onClick={() => {
                move((n) => n - 1);
                inspect('');
              }}
            >
              上一{period}
            </button>
            <button
              disabled={!offset}
              onClick={() => {
                move((n) => n + 1);
                inspect('');
              }}
            >
              下一{period}
            </button>
          </>
        )}
        <button onClick={() => read.refetch()}>刷新报告</button>
        <button onClick={photo}>保存报告图片</button>
      </div>
      <section ref={card} className="plusReport">
        <small>
          KINGMUSIC　/　{period === '全部' ? v.end : v.start + ' — ' + v.end}
        </small>
        <h2>
          {period === '全部'
            ? '全部'
            : offset
              ? period === '年'
                ? v.start.slice(0, 4) + ' 年'
                : period === '月'
                  ? v.start.slice(0, 7)
                  : v.start
              : '本' + period}
          听歌报告
        </h2>
        <p>
          听歌 {v.activeDays} 天 · {v.tracks} 首不同歌曲 · {v.artists} 位歌手{' '}
          {v.prior > 0 && period !== '全部'
            ? ' · 前一' + period + ' ' + time(v.prior)
            : ''}
        </p>
        {v.peak && (
          <p>
            听得最多的一天 · {v.peak[0]}，共 {time(v.peak[1])}
          </p>
        )}
        <div className="kmStats">
          {[
            [time(v.total), '累计聆听'],
            [v.count, '播放记录'],
            [rate(v.full, v.count), '听满九成'],
            [rate(v.skips, v.count), '提前切歌'],
          ].map(([n, k]) => (
            <div key={k}>
              <strong>{n}</strong>
              <small>{k}</small>
            </div>
          ))}
        </div>
        <h3>听歌时段</h3>
        <div style={{ height: 145, width: '100%' }}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={v.hours.map((秒, h) => ({ h, 秒 }))}>
              <XAxis dataKey="h" stroke="#98a9bc" fontSize={11} />
              <Tooltip contentStyle={{ background: '#172936', border: 0 }} />
              <Bar
                dataKey="秒"
                fill="#66d9c8"
                radius={[5, 5, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <h3>过去 365 天</h3>
        <div className="kmHeat">
          {Array.from({ length: 365 }, (_, i) => {
            const now = new Date(v.end + 'T12:00:00');
            now.setDate(now.getDate() - 364 + i);
            const key = dateKey(now),
              n = v.days[key] || 0;
            return (
              <i
                role="button"
                aria-label={key + ' ' + time(n)}
                tabIndex={n ? 0 : -1}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') inspect(key);
                }}
                onClick={() => inspect(key)}
                key={key}
                title={key + ' · ' + time(n)}
                style={{
                  background: n
                    ? 'rgba(94,220,183,' +
                      Math.min(1, 0.22 + Math.sqrt(n / 5400)) +
                      ')'
                    : '#ffffff0e',
                }}
              />
            );
          })}
        </div>
        <div className="kmTools">
          {selectedDay && (
            <div className="kmDayList">
              <strong>
                {selectedDay} · {time(v.days[selectedDay] || 0)}
              </strong>
              <button onClick={() => inspect('')}>收起</button>
              {rows
                .filter((t) => dateKey(t.at) === selectedDay)
                .map((t) => (
                  <p key={t.uid}>
                    {t.title} · {t.artist}　{time(t.seconds)}
                  </p>
                ))}
            </div>
          )}
          {['歌曲', '歌手', '专辑', '流派与标签'].map((k, i) => (
            <button key={k} aria-pressed={i === rank} onClick={() => select(i)}>
              {k}
            </button>
          ))}
        </div>
        {v.ranks[rank].slice(0, 20).map((r, i) => (
          <div key={r.label} className="plusRow">
            <small>{i + 1}</small>
            <b className="plusGrow">{r.label}</b>
            <small>
              {r.n} 次　{time(r.seconds)}　听满 {rate(r.full, r.n)}　跳过{' '}
              {rate(r.skips, r.n)}
            </small>
          </div>
        ))}
        {!v.ranks[rank].length && (
          <p>
            {read.isError ? '读取失败，请刷新' : '暂无统计，播放后刷新报告。'}
          </p>
        )}
        {v.anniversary.length > 0 && (
          <p>历史上的今天　{v.anniversary.join('、')}</p>
        )}
      </section>
      <p>
        从本次更新后开始统计实际播放时间，暂停与拖动不累计，续播沿用同一记录。仅统计
        KingMusic 主播放器，风格根据曲库标签和已读取的流派生成。
      </p>
      <details>
        <summary>可选 · 手动同步至 Last.fm</summary>
        <p>
          只向 Last.fm 发送你点击的记录，包含歌名、歌手和时间。输入 API
          Key、Secret 与已授权的 Session Key，仅在当前页面使用。
        </p>
        <form className="kmTools" onSubmit={(e) => e.preventDefault()}>
          {['api', 'secret', 'session'].map((k) => (
            <input
              key={k}
              name={k}
              type="password"
              autoComplete="off"
              placeholder={k}
            />
          ))}
          {rows
            .filter(
              (r) =>
                r.duration > 30 && r.seconds >= Math.min(r.duration / 2, 240),
            )
            .slice(0, 30)
            .map((r) => (
              <button
                key={r.uid}
                disabled={sent.includes(r.uid)}
                onClick={async (e) => {
                  const data = Object.fromEntries(
                    new FormData(e.currentTarget.form),
                  );
                  try {
                    const v = await request('/plays', {
                      op: 'scrobble',
                      uid: r.uid,
                      ...data,
                    });
                    if (v.accepted) mark((a) => [...a, r.uid]);
                    say(v.accepted ? '已同步' : '未接受，请检查授权或时间');
                  } catch {
                    say('同步失败，请检查凭据和网络');
                  }
                }}
              >
                {sent.includes(r.uid) ? '已发送' : '发送'} · {r.title}
              </button>
            ))}
        </form>
      </details>
    </>
  );
}
