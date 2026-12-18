import React from 'react';
import { useQueries, useQuery } from '@tanstack/react-query';
import { queryClient } from '../state/queries.mjs';
import { sourceLabel } from '../../shared/library/discovery.mjs';
import {
  Disc3,
  ArrowUpRight,
  Music2,
  UserRound,
  ListMusic,
} from 'lucide-react';
function query(body, request, enabled = true) {
  return {
    queryKey: ['explore', body],
    queryFn: ({ signal }) => request('/explore', body, signal),
    staleTime: 300000,
    enabled,
  };
}
export function LatestReleases({ artist, name, request, detail }) {
  const key = artist.key || 'netease';
  const q = useQuery(
    query(
      { op: 'artistAlbums', key, id: artist.id, name, page: 0 },
      request,
      !!name && ['qq', 'netease'].includes(key),
    ),
    queryClient,
  );
  const items = q.data?.items?.slice(0, 3);
  if (!items?.length) return null;
  return (
    <section className="kmReleases">
      <h3>近期发行</h3>
      <div>
        {items.map((a) => (
          <button key={a.id} onClick={() => detail(a)}>
            {a.cover ? (
              <img src={a.cover} loading="lazy" alt="" />
            ) : (
              <Disc3 size={30} />
            )}
            <span>
              <strong>{a.name}</strong>
              <small>{a.date || a.by || '查看专辑'}</small>
            </span>
            <ArrowUpRight size={15} />
          </button>
        ))}
      </div>
    </section>
  );
}
export function AlbumEditions({ body, data, request, detail }) {
  const [open, toggle] = React.useState(false);
  const term = (data.name || body.name || '').trim().slice(0, 120);
  const queries = useQueries(
    {
      queries: ['netease', 'qq', 'kugou'].map((key) =>
        query(
          { op: 'directory', key, category: 'album', term, page: 0 },
          request,
          open && !!term,
        ),
      ),
    },
    queryClient,
  );
  const base = term
    .normalize('NFKC')
    .toLowerCase()
    .split(/[（(【[]/)[0]
    .trim();
  const items = queries
    .flatMap((q) => q.data?.items || [])
    .filter(
      (a) =>
        a.op === 'album' &&
        a.name?.normalize('NFKC').toLowerCase().includes(base) &&
        !(
          a.key === (body.key || 'netease') && String(a.id) === String(body.id)
        ),
    )
    .slice(0, 12);
  if (!term) return null;
  return (
    <details
      className="kmEditions"
      onToggle={(e) => toggle(e.currentTarget.open)}
    >
      <summary>查找其他发行版本</summary>
      <p>按专辑名称搜索，请核对歌手、发行日期和曲目。</p>
      {items.map((a) => (
        <button key={a.key + a.id} onClick={() => detail(a)}>
          <Disc3 size={18} />
          <strong>{a.name}</strong>
          <small>
            {[a.by, a.date, sourceLabel(a.key)].filter(Boolean).join(' · ')}
          </small>
          <ArrowUpRight size={15} />
        </button>
      ))}
      {queries.some((q) => q.isFetching) ? (
        <p>正在比对目录…</p>
      ) : queries.some((q) => q.isError) ? (
        <button
          onClick={() =>
            queries.filter((q) => q.isError).forEach((q) => q.refetch())
          }
        >
          部分目录未响应，点击重试
        </button>
      ) : (
        !items.length && <p>暂未找到其他发行版本</p>
      )}
    </details>
  );
}
export function SearchKinds({ scope, field, choose, count }) {
  return (
    <div className="kmKinds" role="group" aria-label="搜索分类">
      {[
        ['song', '歌曲', Music2],
        ['artist', '歌手', UserRound],
        ['album', '专辑', Disc3],
        ['list', '歌单', ListMusic],
      ]
        .filter(
          ([k]) =>
            k !== 'list' || ['all', 'netease', 'qq', 'kugou'].includes(scope),
        )
        .map(([k, label, Icon]) => (
          <button key={k} aria-pressed={field === k} onClick={() => choose(k)}>
            <Icon size={16} />
            {label}
            {field === k && count != null && <small>{count}</small>}
          </button>
        ))}
    </div>
  );
}
