import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { queryClient } from '../state/queries.mjs';
import { homeFeedQuery } from './home-feed.mjs';
import { chooseStation } from './radio-engine.mjs';
import { readPref } from '../../shared/playback/playback.mjs';
import { RefreshCw, ListMusic } from 'lucide-react';

const empty = [];
export function useListening(request, enabled = true) {
  const result = useQuery(
    {
      queryKey: ['listening-taste'],
      queryFn: ({ signal }) => request('/plays', { op: 'list' }, signal),
      enabled,
      staleTime: 60000,
    },
    queryClient,
  );
  return (enabled && result.data) || empty;
}
export function Picks({ Feed, day, likes, history, request, ...props }) {
  const daily = useQuery(homeFeedQuery(request, true, day), queryClient);
  const chart = useQuery(homeFeedQuery(request, false), queryClient);
  const events = useListening(request);
  const [{ round, profile }, change] = useState(() => ({
    round: 0,
    profile: { likes, history },
  }));
  const songs = React.useMemo(
    () =>
      chooseStation({
        daily: daily.data,
        chart: chart.data,
        ...profile,
        events,
        blocked: readPref('radio:muted', []),
        hidden: readPref('radio:hidden', []),
        seed: day + '/' + round,
        count: 20,
      }).songs,
    [daily.data, chart.data, profile, events, day, round],
  );
  return (
    <Feed
      {...props}
      request={request}
      variant="personal"
      custom={{
        data: songs,
        isError: daily.isError && chart.isError,
        error: chart.error || daily.error,
        isFetching: daily.isFetching || chart.isFetching,
        isPending: !songs.length && (daily.isPending || chart.isPending),
        refetch: () => {
          change((r) => ({ round: r.round + 1, profile: { likes, history } }));
          queryClient.invalidateQueries({ queryKey: ['listening-taste'] });
          if (!songs.length) {
            chart.refetch();
            daily.refetch();
          }
        },
      }}
    />
  );
}
export function HomeLists({ request, open }) {
  const [page, to] = useState(0);
  const body = { op: 'lists', category: '全部', key: 'hot', page };
  const result = useQuery(
    {
      queryKey: ['explore', body],
      queryFn: ({ signal }) => request('/explore', body, signal),
      staleTime: 300000,
    },
    queryClient,
  );
  const lists = result.data?.lists?.slice(0, 6) || [];
  return (
    <section className="ncmChart" aria-label="推荐歌单">
      <div className="ncmHeading">
        <ListMusic size={21} />
        <h2>推荐歌单</h2>
        <div className="ncmActions">
          <button
            className="kmPill"
            disabled={result.isFetching}
            onClick={() =>
              result.isError || (!page && !result.data?.more)
                ? result.refetch()
                : to(result.data?.more ? (page + 1) % 50 : 0)
            }
          >
            <RefreshCw size={14} />
            {result.isError ? '重试' : '换一批'}
          </button>
        </div>
      </div>
      {lists.length ? (
        <div className="kmHomeLists">
          {lists.map((l) => (
            <button
              key={l.id}
              onClick={() => open({ op: 'list', id: l.id, cover: l.cover })}
            >
              {l.cover ? (
                <img src={l.cover} alt="" loading="lazy" />
              ) : (
                <i>
                  <ListMusic />
                </i>
              )}
              <strong>{l.name}</strong>
              <small>{l.count} 首</small>
            </button>
          ))}
        </div>
      ) : (
        <p className="kmMessage">
          {result.isPending ? '正在读取推荐歌单…' : '暂时没有推荐歌单'}
        </p>
      )}
    </section>
  );
}
