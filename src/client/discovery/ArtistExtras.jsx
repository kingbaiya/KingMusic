import React, { useState } from 'react';
import { useQuery, useQueries } from '@tanstack/react-query';
import { queryClient } from '../state/queries.mjs';
import {
  performers,
  normalizeName,
  creditedTo,
  partners,
  parseCredits,
  releaseDelta,
  timeline,
} from './artist-data.mjs';
import { readPref, remember } from '../../shared/playback/playback.mjs';
import { SourceIcon } from '../sources/SourceIcon.jsx';
import { ArrowLeft, ArrowUpRight, RefreshCw } from 'lucide-react';
import pLimit from 'p-limit';
const pending = pLimit(2);
const feed = (request, body) => ({
  queryKey: ['explore', body],
  queryFn: ({ signal }) =>
    pending(() => {
      signal.throwIfAborted();
      return request('/explore', body, signal);
    }),
  staleTime: 300000,
});
const platforms = ['netease', 'qq'];
const label = { netease: '网易云音乐', qq: 'QQ 音乐' };
export function ArtistLookup({ name, request, detail, back, exclude }) {
  const keys = platforms.filter((k) => k !== exclude);
  const results = useQueries(
    {
      queries: keys.map((key) => ({
        ...feed(request, {
          op: 'directory',
          category: 'artist',
          key,
          term: name,
          page: 0,
        }),
        enabled: !!name,
      })),
    },
    queryClient,
  );
  return (
    <section className="kmIdentity">
      {back && (
        <>
          <button className="kmBack" onClick={back}>
            <ArrowLeft size={16} />
            返回
          </button>
          <h2>{name} · 歌手主页</h2>
        </>
      )}
      <div className="kmTools">
        {keys.map((key, i) => {
          const r = results[i],
            matches = (r.data?.items || []).filter(
              (t) => normalizeName(t.name) === normalizeName(name),
            );
          const display =
            matches.length || exclude
              ? matches
              : (r.data?.items || []).slice(0, 4);
          return (
            <React.Fragment key={key}>
              {r.isPending ? (
                <small>正在匹配{label[key]}…</small>
              ) : r.isError ? (
                <button onClick={() => r.refetch()}>重试{label[key]}</button>
              ) : (
                display.map((t) => (
                  <button
                    className="kmPill"
                    key={t.key + t.id}
                    onClick={() => detail(t)}
                  >
                    <SourceIcon source={key} size={15} />
                    {exclude ? '切换至' + label[key] : t.name}{' '}
                    {t.count ? ' · ' + t.count + ' 首' : ''}
                    <ArrowUpRight size={14} />
                  </button>
                ))
              )}
            </React.Fragment>
          );
        })}
      </div>
      {back && results.every((r) => !r.isPending && !r.data?.items?.length) && (
        <p>暂无可用歌手资料，请尝试其他名称。</p>
      )}
    </section>
  );
}
export function AlbumYears({ items, detail, Cards }) {
  return (
    <div className="kmYears">
      {timeline(items).map(([year, rows]) => (
        <div key={year}>
          <h3>
            {year}
            <small>{rows.length} 张</small>
          </h3>
          <Cards items={rows} detail={detail} />
        </div>
      ))}
    </div>
  );
}
export function ArtistWorks({
  name,
  songs,
  own,
  detail,
  request,
  Tracks,
  ...props
}) {
  const [focus, set] = useState(''),
    [id, inspect] = useState('');
  const people = partners(songs, name);
  const local = own.filter((t) => creditedTo(t, name));
  const chosen = people.find((x) => x.name === focus);
  const credits = useQuery(
    {
      queryKey: ['credits', id],
      enabled: !!id,
      queryFn: async ({ signal }) =>
        parseCredits((await request('/lyrics/' + id, {}, signal)).text),
      staleTime: 300000,
    },
    queryClient,
  );
  return (
    <div className="kmWorks">
      <h3>合作歌手</h3>
      <div className="kmTools">
        {people.map((x) => (
          <button
            key={x.name}
            className="kmPill"
            aria-pressed={focus === x.name}
            onClick={() => set(focus === x.name ? '' : x.name)}
          >
            {x.name} · {x.songs.length}
          </button>
        ))}
        {!people.length && <small>热门作品中暂无明确合唱署名。</small>}
      </div>
      {chosen && (
        <>
          <button
            className="soft"
            onClick={() => detail({ op: 'lookup', name: chosen.name })}
          >
            查看 {focus} 的主页
          </button>
          <Tracks {...props} detail={detail} songs={chosen.songs} />
        </>
      )}
      <div className="kmTools">
        <h3>创作人员</h3>
        <select
          aria-label="查询歌曲署名"
          value={id}
          onChange={(e) => inspect(e.target.value)}
        >
          <option value="">从热门歌曲中选择</option>
          {songs.map((t) => (
            <option value={t.id} key={t.id}>
              {t.title}
            </option>
          ))}
        </select>
      </div>
      {id && (
        <div className="kmTools">
          {credits.isFetching
            ? '读取歌词署名…'
            : credits.data?.length
              ? credits.data.map(([role, person]) => (
                  <div className="kmByline" key={role}>
                    <small>{role}</small>
                    {person}
                  </div>
                ))
              : '歌词里未找到明确署名'}
        </div>
      )}
      <h3>本地作品 · {local.length}</h3>
      <Tracks {...props} detail={detail} songs={local} />
    </div>
  );
}
export function ArtistUpdates({ stars, request, detail, Cards }) {
  const [last, change] = useState(() => readPref('artists:albums', {}));
  const [page, select] = useState(0);
  const rows = stars.slice(page * 6, page * 6 + 6);
  const feeds = useQueries(
    {
      queries: rows.map((s) =>
        feed(request, {
          op: 'artistAlbums',
          key: s.key,
          id: s.id,
          name: s.name,
          page: 0,
        }),
      ),
    },
    queryClient,
  );
  const diffs = rows.map((s, i) =>
    releaseDelta(s, feeds[i].data?.items || [], last),
  );
  function read() {
    const next = { ...last };
    rows.forEach((s, i) => {
      if (diffs[i]) next[s.key + ':' + s.id] = diffs[i].ids;
    });
    remember('artists:albums', next);
    change(next);
  }
  return (
    <section className="kmUpdates">
      <div className="kmTools">
        <small>每位歌手对比最近一页专辑，首次查看请保存基准。</small>
        <button
          className="kmPill"
          onClick={() => feeds.forEach((q) => q.refetch())}
        >
          <RefreshCw size={14} />
          检查更新
        </button>
        <button
          className="kmPill"
          disabled={!diffs.some(Boolean)}
          onClick={read}
        >
          本页标为已读
        </button>
        {page > 0 && <button onClick={() => select(page - 1)}>上一页</button>}
        {stars.length > (page + 1) * 6 && (
          <button onClick={() => select(page + 1)}>下一页</button>
        )}
      </div>
      {!stars.length && <p>收藏歌手后可在这里检查新专辑。</p>}
      {rows.map((s, i) => {
        const r = feeds[i],
          d = diffs[i];
        return (
          <div key={s.key + s.id}>
            <div className="kmTools">
              <button className="kmPill" onClick={() => detail(s)}>
                <SourceIcon source={s.key} size={14} />
                {s.name}
              </button>
              <small>
                {r.isFetching
                  ? '检查中…'
                  : !d
                    ? '暂时没有数据'
                    : d.baseline
                      ? '最近发行'
                      : d.fresh.length
                        ? '新增 ' + d.fresh.length + ' 张'
                        : '没有新增专辑'}
              </small>
            </div>
            {d && (d.baseline || d.fresh.length > 0) && (
              <Cards
                items={d.baseline ? r.data.items.slice(0, 3) : d.fresh}
                detail={detail}
              />
            )}
          </div>
        );
      })}
    </section>
  );
}
