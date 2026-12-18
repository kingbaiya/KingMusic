import { suitableTiming, timingScore } from './lyric-check.mjs';
import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import React, { useState, useEffect, useRef } from 'react';
import { request } from '../state/client.mjs';
import { timingRequests } from '../library/MusicOptions.jsx';
import { scoreAutoMatchCandidate } from '../../../vendor/otter-music/score.mjs';
import { performers } from '../discovery/artist-data.mjs';
import { playbackMatch } from '../../shared/library/listening.mjs';
import { queryClient } from '../state/queries.mjs';
const comparable = (t) => ({ name: t.title, artist: performers(t) });
async function* lookup(t, signal) {
  yield* timingRequests(t, []);
  if (t.key === 'netease' || signal.aborted) return;
  const r = await request(
    '/music-search',
    { term: (t.title + ' ' + t.artist).slice(0, 120), page: 1, key: 'netease' },
    signal,
  );
  const found = r.rows
    .filter((v) => playbackMatch(t, v))
    .map((v, i) => ({
      v,
      score: timingScore(
        t,
        v,
        scoreAutoMatchCandidate(comparable(t), comparable(v), i),
      ),
    }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 3);
  for (const { v: match } of found)
    yield* [
      ['ttml', 'net-' + match.id],
      ['yrc', 'net-' + match.id],
    ];
}
export function BatchLyrics({ db, byId, own, p }) {
  const now = useNowPlaying();
  const [result, set] = useState({}),
    [target, select] = useState('likes'),
    [busy, spin] = useState(false),
    controller = useRef(null);
  const items = (
    target === 'own'
      ? own
      : (target === 'queue'
          ? p.queue
          : target === 'likes'
            ? db.likes
            : db.lists.find((l) => l.id === target)?.ids || []
        ).map((id) => byId.get(id))
  ).filter((t) => t && t.demo == null && t.key !== 'webdav');
  useEffect(() => () => controller.current?.abort(), []);
  async function check() {
    const task = (controller.current = new AbortController());
    spin(true);
    for (const t of items) {
      if (task.signal.aborted) break;
      const update = (v) => set((old) => ({ ...old, [t.id]: v }));
      update('正在查询');
      try {
        if (
          (await request('/lyric-copy/' + t.id, { op: 'read' }, task.signal))
            .lines
        ) {
          update('已有曲库版');
          continue;
        }

        let saved = false,
          failed = false,
          wrongVersion = false;
        for await (const [kind, id] of lookup(t, task.signal)) {
          task.signal.throwIfAborted();
          try {
            const v = await request('/timing/' + id, { kind }, task.signal);
            if (!suitableTiming(v.lines, t.duration)) {
              if (v.lines?.length) wrongVersion = true;
              continue;
            }
            const row = await request(
              '/lyric-copy/' + t.id,
              { op: 'save', missing: true, lines: v.lines },
              task.signal,
            );
            if (!row.skipped) queryClient.setQueryData(['copy', t.id], row);
            update(row.skipped ? '已有曲库版' : '已保存 · ' + v.source);
            saved = true;
            break;
          } catch {
            task.signal.throwIfAborted();
            failed = true;
          }
        }
        if (!saved)
          update(
            wrongVersion
              ? '时间轴与歌曲不符，已跳过'
              : failed
                ? '读取失败'
                : '暂无匹配',
          );
      } catch {
        update(task.signal.aborted ? '已停止' : '读取失败');
      }
    }
    controller.current = null;
    spin(false);
  }
  return (
    <section>
      <h2>批量匹配逐字歌词</h2>
      <p>
        按同版曲目匹配并保存到曲库数据库。保留先前保存的曲库版与原文件。先读取同名逐字文件，缺少匹配时会向网易云查询歌名和歌手。
      </p>
      <div className="kmTools">
        <select
          disabled={busy}
          value={target}
          onChange={(e) => select(e.target.value)}
        >
          <option value="likes">我喜欢的</option>
          <option value="own">本地曲库</option>
          <option value="queue">当前队列</option>
          {db.lists.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <button
          className="primary"
          disabled={!busy && !items.length}
          onClick={() => (busy ? controller.current.abort() : check())}
        >
          {busy ? '停止匹配' : '匹配并保存 ' + items.length + ' 首'}
        </button>
      </div>
      {items.map((t) => (
        <div className="plusRow" key={t.id} {...now.props(t)}>
          <span className="plusGrow">
            {!!now.match(t) && <PlaybackMark compact />}
            {t.title} · {t.artist}
          </span>
          <small>{result[t.id] || '待处理'}</small>
        </div>
      ))}
    </section>
  );
}
