import { AccountMerge } from './AccountMerge.jsx';
import { accountTrack } from './member-client.mjs';
import React, { useEffect, useState } from 'react';
import { matchPlaylist } from '../../shared/library/discovery.mjs';

export function AccountShelf({
  lists,
  byId,
  act,
  platform,
  request,
  own,
  play,
  playImported,
  saveImport,
  p,
}) {
  const [result, show] = useState(null),
    [busy, working] = useState(false),
    [error, warn] = useState(''),
    [term, search] = useState(''),
    [active, mark] = useState(null);
  useEffect(() => {
    request('/account-player', { op: 'status' })
      .then((r) => mark(r.active))
      .catch(() => {});
  }, []);
  async function run(action) {
    if (busy) return;
    warn('');
    working(true);
    try {
      await action();
    } catch (e) {
      warn(e.message);
    } finally {
      working(false);
    }
  }
  const load = (op, input) =>
    run(async () => {
      const data = await request('/playlist-import', {
        op,
        input,
        key: platform,
      });
      show({ ...data, origin: { op, input }, name: data.name || '账号歌单' });
      search('');
      more(20);
    });
  const songs = result?.songs || [];
  const matches = React.useMemo(() => matchPlaylist(songs, own), [songs, own]);
  const mapped = songs.map((t, i) => matches[i] || t);
  const [limit, more] = useState(20);
  const shown = songs
    .map((s, i) => ({ s, i }))
    .filter(({ s }) =>
      (s.title + ' ' + s.artist).toLowerCase().includes(term.toLowerCase()),
    );
  return (
    <details className="kmWorkshop kmDeep">
      <summary>账号曲库 · 直接收听</summary>
      <p>
        {
          '可读取每日推荐、红心和歌单。网易云账号播放使用官方授权，可在底栏控制、切歌和同步歌词。'
        }
      </p>
      <div className="kmTools">
        {[
          ['daily', '每日推荐'],
          ['favorite', '红心歌曲'],
          ['created', '创建的歌单'],
          ['collected', '收藏的歌单'],
        ].map(([op, name]) => (
          <button
            key={op}
            disabled={busy}
            className="soft"
            onClick={() => load(op)}
          >
            {name}
          </button>
        ))}
        {active && (
          <button
            className="soft"
            disabled={busy}
            onClick={() =>
              run(async () => {
                await request('/account-player', { op: 'stop', id: active.id });
                mark(null);
              })
            }
          >
            停止官方播放 · {active.title}
          </button>
        )}
      </div>
      <p role="status">{busy ? '正在读取…' : error}</p>
      {result?.lists?.map((l) => (
        <button
          className="kmShelfLink"
          key={l.id}
          disabled={busy}
          onClick={() => load('tracks', l.id)}
        >
          {l.name} · {l.count} 首
        </button>
      ))}
      {songs.length > 0 && (
        <>
          <div className="kmTools">
            <strong>
              {result.name} · {songs.length} 首
            </strong>
            <button className="primary" onClick={() => playImported(mapped)}>
              播放全部
            </button>
            <button
              className="soft"
              onClick={() => saveImport(result.name.slice(0, 36), mapped)}
            >
              存为歌单
            </button>
            <input
              aria-label="筛选账号歌曲"
              placeholder="歌名或歌手"
              value={term}
              onChange={(e) => search(e.target.value)}
            />
          </div>
          {lists && byId && (
            <AccountMerge
              {...{ lists, byId, act, busy }}
              songs={mapped}
              load={() => load(result.origin.op, result.origin.input)}
            />
          )}
          {shown.slice(0, limit).map(({ s, i }) => (
            <div className="kmMetric" key={s.id}>
              <strong>
                {s.title}
                <small>
                  {s.artist}
                  {matches[i] ? ' · 本地已有' : ''}
                </small>
              </strong>
              <button className="soft" onClick={() => play(mapped[i])}>
                站内播放
              </button>
              <button
                className="soft"
                disabled={busy}
                onClick={() => play(accountTrack(s, true))}
              >
                网易云账号播放
              </button>
            </div>
          ))}
          {shown.length > limit && (
            <button className="soft" onClick={() => more(limit + 40)}>
              加载更多
            </button>
          )}
        </>
      )}
    </details>
  );
}
