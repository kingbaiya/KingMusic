import { ListeningSets } from '../library/ListeningSets.jsx';
import { DailyFeature, Print } from './DailyFeature.jsx';
import { charts } from '../../shared/library/explore-data.mjs';
import { Picks, HomeLists } from './HomeExtras.jsx';
import { useNowPlaying, PlaybackMark, TrackTitle } from '../player/Playing.jsx';
import { Tide, useHomeStyle } from './HomeStyle.jsx';
import { SongMenu, SongOptions } from '../library/SongMenu.jsx';
import Nightscape from '../player/Nightscape.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Flame,
  Play,
  Pause,
  RefreshCw,
} from 'lucide-react';
import { SourceIcon } from '../sources/SourceIcon.jsx';
import { ArtistLinks } from './ArtistLinks.jsx';
import { queryClient } from '../state/queries.mjs';
import { chinaDay, homeFeedQuery } from './home-feed.mjs';

function Artwork({ song, daily }) {
  const [failed, setFailed] = useState('');
  const size = daily ? 480 : 120;
  const src =
    song.cover && !song.cover.includes('?')
      ? song.cover + '?param=' + size + 'y' + size
      : song.cover;
  if (!src || failed === song.cover) return <Print song={song} />;
  const url = failed === src ? song.cover : src;
  return (
    <img
      src={url}
      decoding="async"
      loading="lazy"
      alt=""
      referrerPolicy="no-referrer"
      onError={() => setFailed(url)}
    />
  );
}

function DailyRail({ children }) {
  const rail = useRef(null);
  const [edges, setEdges] = useState({ first: true, last: false });
  useEffect(() => {
    const el = rail.current;
    function measure() {
      const first = el.scrollLeft < 2;
      const last = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
      setEdges((old) =>
        old.first === first && old.last === last ? old : { first, last },
      );
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    el.addEventListener('scroll', measure);
    return () => {
      observer.disconnect();
      el.removeEventListener('scroll', measure);
    };
  }, [children.length]);
  function move(dir) {
    const el = rail.current;
    const gap = parseFloat(getComputedStyle(el).columnGap) || 0;
    el.scrollBy({
      left: dir * (el.clientWidth + gap),
      behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
        ? 'instant'
        : 'smooth',
    });
  }
  return (
    <>
      <div className="ncmPager">
        <button
          aria-label="上一组每日推荐"
          disabled={edges.first}
          onClick={() => move(-1)}
        >
          <ChevronLeft size={16} />
        </button>
        <button
          aria-label="下一组每日推荐"
          disabled={edges.last}
          onClick={() => move(1)}
        >
          <ChevronRight size={16} />
        </button>
      </div>
      <div className="ncmRail" ref={rail}>
        {children}
      </div>
    </>
  );
}

function Feed({
  daily = false,
  variant = 'chart',
  custom,
  day,
  request,
  accounts,
  playing,
  play,
  playSong,
  toggle,
  like,

  searchArtist,
  clock,
}) {
  const { amount, scene, chart, change, shortcuts, cycle } = useHomeStyle();
  const board = !daily && variant === 'chart';
  const [platform, chartId] = chart.split(':');
  const provider = charts.find((x) => x.key === platform) || charts[0];
  const isExtra =
    !daily && (variant === 'latest' || (board && chart !== 'netease:3778678'));
  const body =
    variant === 'latest'
      ? { op: 'newSongs', page: 0 }
      : { op: 'chart', key: provider.key, id: chartId, page: 0 };
  const result = useQuery(
    isExtra
      ? {
          queryKey: ['explore', body],
          queryFn: ({ signal }) => request('/explore', body, signal),
          staleTime: 300000,
          select: (d) => d.songs,
        }
      : { ...homeFeedQuery(request, daily, day), enabled: !custom },
    queryClient,
  );
  const feed = custom || result;
  const songs = feed.data || [];
  const [all, expand] = useState(false);
  const name = daily
    ? '每日推荐'
    : variant === 'personal'
      ? '为你推荐'
      : variant === 'latest'
        ? '新歌速递'
        : provider.entries.find(([id]) => id === chartId)?.[1] || '排行榜';
  const header = useRef(null);
  const dailyOptions = useRef(null);
  const title = board ? provider.label + name : daily ? '网易云' + name : name;
  const visible = daily || all ? songs : songs.slice(0, amount);
  const now = useNowPlaying();
  const selectedIndex = now.find(visible);
  const rows = visible.map((t, i) => {
    const selected = i === selectedIndex;
    const active =
      selected && playing && now.state !== 'external' && !!now.match(t);
    const label = (active ? '暂停 ' : '播放 ') + t.title + ' · ' + t.artist;
    const go = () => (active ? toggle() : playSong(t, songs));
    const Glyph = active ? Pause : Play;
    return (
      <SongMenu key={t.id} song={t} list={songs}>
        <article
          {...(selected && now.attrs)}
          className={'ncmSong' + (selected ? ' selectedSong' : '')}
          key={t.id}
        >
          {!daily && (
            <span className="ncmRank">{String(i + 1).padStart(2, '0')}</span>
          )}
          <button
            className="ncmArt"
            onClick={go}
            aria-label={label}
            title={label}
          >
            <Artwork song={t} daily={daily} />
            {daily && selected && <PlaybackMark />}
            <span className="ncmListen">
              <Glyph size={daily ? 16 : 14} fill="currentColor" />
            </span>
          </button>
          <div className="meta">
            <TrackTitle active={!daily && selected}>
              <button className="ncmTitle" onClick={go} title={t.title}>
                {t.title}
              </button>
            </TrackTitle>
            <small title={t.artist}>
              <ArtistLinks artist={t.artist} onSearch={searchArtist} />
            </small>
          </div>
          {!daily && (
            <>
              <span className="ncmTime">
                {t.duration ? clock(t.duration) : '—'}
              </span>
              {like(t)}
            </>
          )}
          <SongOptions
            song={t}
            className="ncmOptions"
            slot={daily ? dailyOptions : null}
            label={'歌曲选项 ' + t.title}
          />
        </article>
      </SongMenu>
    );
  });
  const canExpand = !daily && songs.length > amount;
  const expandButton = canExpand && (
    <button
      className="ncmExpand"
      aria-expanded={all}
      onClick={() => {
        if (all) header.current.scrollIntoView({ block: 'nearest' });
        expand(!all);
      }}
    >
      {all ? '收起榜单' : '查看全部'}
      <ChevronDown size={15} />
    </button>
  );
  return (
    <section aria-label={title} className={daily ? 'ncmDaily' : 'ncmChart'}>
      {daily && songs.length > 0 ? (
        <>
          <DailyFeature
            cycle={cycle}
            {...{
              songs,
              scene,
              day,
              Artwork,
              play,
              playSong,
              toggle,
              searchArtist,
              feed,
            }}
          />
          {shortcuts && <ListeningSets songs={songs} play={play} day={day} />}
          <div className="aqRailTitle" ref={header}>
            <h3>今日歌单</h3>
            <span>网易云音乐 · {songs.length} 首</span>
          </div>
        </>
      ) : (
        <div className="ncmHeading" ref={header}>
          {daily ? (
            <>
              {scene === 'tide' ? (
                <Tide />
              ) : scene === 'mountain' ? (
                <Nightscape />
              ) : null}
              <span className="vMix">
                <i />
                {day.slice(5).replace('-', ' / ')} <b /> DAILY MIX
              </span>
            </>
          ) : (
            <Flame className="ncmFire" size={26} fill="currentColor" />
          )}
          <h2>{name}</h2>
          {board ? (
            <select
              className="kmChartPick"
              aria-label="切换排行榜"
              value={chart}
              onChange={(e) => {
                change('chart', e.target.value);
                expand(false);
              }}
            >
              {charts.map((p) => (
                <optgroup key={p.key} label={p.label}>
                  {p.entries.map(([id, label]) => (
                    <option key={id} value={p.key + ':' + id}>
                      {p.label} · {label}
                    </option>
                  ))}
                </optgroup>
              ))}
            </select>
          ) : (
            <span className="ncmSource">
              {custom ? (
                '根据喜欢、收听时长和跳过记录'
              ) : (
                <>
                  <SourceIcon source="netease" size={16} />
                  网易云音乐
                </>
              )}
            </span>
          )}
          {!!songs.length && (
            <span className="ncmCount">{songs.length} 首</span>
          )}
          <div className="ncmActions">
            {!!songs.length && (
              <>
                <button
                  className="icon ncmRefresh"
                  title={'刷新' + name}
                  aria-label={'刷新' + name}
                  disabled={feed.isFetching}
                  onClick={() => feed.refetch()}
                >
                  <RefreshCw
                    size={15}
                    className={feed.isFetching ? 'discSpin' : ''}
                  />
                </button>
                <button
                  className="ncmPlayAll"
                  aria-label={'播放全部' + name}
                  onClick={() => play(songs)}
                >
                  <Play size={13} fill="currentColor" />
                  播放全部
                </button>
                {expandButton}
              </>
            )}
          </div>
        </div>
      )}
      {feed.isPending ? (
        <div
          className="ncmPending"
          role="status"
          aria-label={'正在读取' + title}
        >
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} />
          ))}
        </div>
      ) : feed.isError && !songs.length ? (
        <div className="ncmError" role="status">
          <span>{feed.error.message || title + '暂时无法读取'}</span>
          {daily && (
            <button className="soft" onClick={accounts}>
              平台账号
            </button>
          )}
          <button
            className="soft"
            disabled={feed.isFetching}
            onClick={() => feed.refetch()}
          >
            <RefreshCw size={14} />
            重试
          </button>
        </div>
      ) : (
        <>
          {!songs.length && <p className="kmMessage">暂时没有合适的歌曲</p>}
          {feed.isRefetchError && (
            <small role="status">刷新失败，暂时显示上一次的结果。</small>
          )}
          {daily ? (
            <>
              <DailyRail>{rows}</DailyRail>
              <div className="kmDailyOptions" ref={dailyOptions} />
            </>
          ) : (
            <div className="ncmRanks">{rows}</div>
          )}
          {all && canExpand && <div className="ncmBottom">{expandButton}</div>}
        </>
      )}
    </section>
  );
}

export function NetEaseHome(props) {
  const [day, changeDay] = useState(chinaDay);
  useEffect(() => {
    const check = () => changeDay(chinaDay());
    const timer = setInterval(check, 60000);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, []);
  const { order, density, personal, playlists, latest } = useHomeStyle();
  const daily = <Feed {...props} daily day={day} key={day} />,
    chart = <Feed key="chart" {...props} />;
  return (
    <div className="ncmHome" data-density={density} data-order={order}>
      {order === 'onlyChart'
        ? chart
        : order === 'onlyDaily'
          ? daily
          : order === 'chart'
            ? [chart, daily]
            : [daily, chart]}
      {personal && <Picks key={day} Feed={Feed} day={day} {...props} />}
      {playlists && <HomeLists request={props.request} open={props.open} />}
      {latest && <Feed {...props} variant="latest" />}
    </div>
  );
}
