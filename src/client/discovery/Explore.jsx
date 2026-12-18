import { AlbumEditions, LatestReleases } from '../library/CatalogSpotlight.jsx';
import {
  readPref as savedSearch,
  remember as saveSearch,
} from '../../shared/playback/playback.mjs';
import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import { SongMenu, SongOptions } from '../library/SongMenu.jsx';
const Biography = onDemand(() => import('./artist-bio.jsx'), 'Biography');
import { onDemand } from '../ui/AsyncView.jsx';
const ArtistLookup = onDemand(
  () => import('./ArtistExtras.jsx'),
  'ArtistLookup',
);
const AlbumYears = onDemand(() => import('./ArtistExtras.jsx'), 'AlbumYears');
const ArtistWorks = onDemand(() => import('./ArtistExtras.jsx'), 'ArtistWorks');
const ArtistUpdates = onDemand(
  () => import('./ArtistExtras.jsx'),
  'ArtistUpdates',
);
import React, { useState, useRef, useEffect } from 'react';
import { useQuery, useQueries } from '@tanstack/react-query';
import { queryClient } from '../state/queries.mjs';
import {
  ArchiveAlbum,
  BatchButton,
  RelatedArtists,
  MusicLanes,
} from '../library/CatalogViews.jsx';
import { charts, categories } from '../../shared/library/explore-data.mjs';
import { SourceIcon } from '../sources/SourceIcon.jsx';
import { matchPlaylist } from '../../shared/library/discovery.mjs';
import {
  Heart,
  AudioLines,
  ArrowLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  Library,
  Headphones,
  Disc3,
  UserRound,
  Music2,
  RefreshCw,
  Radio,
  Folder,
  Cloud,
  CloudOff,
  Server,
  LockKeyhole,
  Search,
} from 'lucide-react';

function useFeed(request, body, enabled = true) {
  return useQuery(
    {
      queryKey: ['explore', body],
      queryFn: ({ signal }) => request('/explore', body, signal),
      staleTime: body.op === 'picks' ? 0 : 300000,
      gcTime: body.op === 'picks' ? 0 : 180000,
      enabled,
    },
    queryClient,
  );
}
function Feedback({ result }) {
  if (result.isFetching)
    return (
      <p className="kmMessage" role="status">
        <RefreshCw size={16} className="discSpin" />
        正在读取…
      </p>
    );
  if (result.error)
    return (
      <div className="kmMessage" role="alert">
        {result.error.message}
        <button className="soft" onClick={() => result.refetch()}>
          重试
        </button>
      </div>
    );
  return null;
}
export function Hints({ request, term, show, search, detail }) {
  const [history, update] = React.useState(() =>
    savedSearch('searchHistory', []),
  );
  function forget(word) {
    const next = word ? history.filter((x) => x !== word) : [];
    saveSearch('searchHistory', next);
    update(next);
  }
  const hot = useFeed(request, { op: 'hot' }, show && !term);
  const suggestions = useFeed(request, { op: 'suggest', term }, show && !!term);
  if (!show) return null;
  const rows = term
    ? suggestions.data?.items
    : hot.data?.words?.map((name) => ({ kind: 'hot', name }));
  if (!rows?.length && (term || !history.length)) return null;
  return (
    <div className="kmHints" onMouseDown={(e) => e.preventDefault()}>
      {!term && history.length > 0 && (
        <section className="kmRecentTerms">
          <strong>
            最近搜索 <button onClick={() => forget()}>清空记录</button>
          </strong>
          <div>
            {history.map((word) => (
              <span key={word}>
                <button onClick={() => search(word)}>{word}</button>
                <button
                  aria-label={'移除搜索 ' + word}
                  onClick={() => forget(word)}
                >
                  ×
                </button>
              </span>
            ))}
          </div>
        </section>
      )}
      {!!rows?.length && <strong>{term ? '搜索建议' : '网易云热搜'}</strong>}
      <div className={term ? '' : 'kmHot'}>
        {rows?.map(({ kind, id, name, by }, index) => {
          const Icon = { artist: UserRound, album: Disc3, song: Music2 }[kind];
          return (
            <button
              key={kind + (id || index)}
              onClick={() =>
                ['artist', 'album'].includes(kind)
                  ? detail({ op: kind, id })
                  : search(
                      kind === 'song' && by
                        ? (name + ' ' + by).slice(0, 120)
                        : name,
                    )
              }
            >
              {Icon ? <Icon size={15} /> : <b>{index + 1}</b>}
              <span>
                {name}
                {by ? ' · ' + by : ''}
              </span>
              <small>
                {{ artist: '歌手', album: '专辑', song: '歌曲' }[kind]}
              </small>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function Tracks({
  songs,
  matched,
  playSong,
  playing,
  toggle,
  like,
  radioActions,
  search,
  detail,
  Cover,
  clock,
  offset = 0,
}) {
  const now = useNowPlaying(),
    selected = now.find(songs, matched);
  return (
    <div className="kmTracks">
      {songs.map((song, i) => {
        const track = matched?.[i] || song;
        const go = () => playSong(track, matched || songs);
        const active =
            i === selected &&
            now.state !== 'external' &&
            !!(now.match(song) || now.match(matched?.[i])),
          Glyph = active && playing ? Pause : Play;
        return (
          <SongMenu song={track} key={song.id} list={matched || songs}>
            <div
              key={song.id}
              {...(selected === i && now.attrs)}
              className={'kmTrack' + (active ? ' kmActive' : '')}
              onDoubleClick={(e) => {
                if (!e.target.closest('button')) go();
              }}
            >
              <button
                className="kmStart"
                aria-label={
                  (active && playing ? '暂停 ' : '播放 ') + song.title
                }
                onClick={() => (active && playing ? toggle() : go())}
              >
                <em>{String(i + 1 + offset).padStart(2, '0')}</em>
                <div>
                  <Cover song={song} />
                  <Glyph size={16} fill="currentColor" />
                </div>
              </button>
              <div className="kmMeta">
                <button
                  title={song.title}
                  onClick={() => (active && playing ? toggle() : go())}
                >
                  {i === selected ? (
                    <>
                      <span className="kmTrackName">{song.title}</span>
                      <PlaybackMark />
                    </>
                  ) : (
                    song.title
                  )}
                </button>
                <button
                  disabled={song.key === 'webdav'}
                  onClick={() =>
                    song.artistRef
                      ? detail({
                          op: 'artist',
                          id: song.artistRef,
                          key: song.key,
                          name: song.artist.split('、')[0],
                        })
                      : search(song.artist)
                  }
                >
                  {song.artist}
                </button>
              </div>
              <button
                className="kmAlbum"
                disabled={
                  song.key === 'webdav' ||
                  !song.album ||
                  song.album === '未知专辑'
                }
                onClick={() =>
                  song.albumRef
                    ? detail({
                        op: 'album',
                        id: song.albumRef,
                        key: song.key,
                        name: song.album,
                      })
                    : search(song.album)
                }
              >
                {song.album === '未知专辑' ? '' : song.album}
              </button>
              <small>
                {song.key === 'webdav'
                  ? song.format.split(' · ').at(-1)
                  : song.duration
                    ? clock(song.duration)
                    : '—'}
              </small>
              {like(song)}
              <SongOptions
                song={song}
                radio={radioActions?.(song)}
                label={song.title + '的更多操作'}
              />
            </div>
          </SongMenu>
        );
      })}
    </div>
  );
}
function Pager({ page, more, set }) {
  if (!page && !more) return null;
  return (
    <div className="kmPager">
      <button className="soft" disabled={!page} onClick={() => set(page - 1)}>
        <ChevronLeft size={16} />
        上一页
      </button>
      第 {page + 1} 页
      <button className="soft" disabled={!more} onClick={() => set(page + 1)}>
        下一页
        <ChevronRight size={16} />
      </button>
    </div>
  );
}
const providerTitle = {
  netease: '网易云音乐',
  qq: 'QQ 音乐',
  kugou: '酷狗音乐',
};
const kindTitle = { artist: '歌手', album: '专辑', list: '歌单' };
function DirectoryCards({ items, detail }) {
  return (
    <div className="kmLists mtTiles">
      {items.map((t) => {
        const avatar = t.op === 'artist';
        return (
          <button
            key={t.key + t.op + t.id}
            className={avatar ? 'mtArtist' : ''}
            title={t.name}
            onClick={() => detail(t)}
          >
            <div>
              {t.cover ? (
                <img
                  loading="lazy"
                  alt=""
                  src={t.cover}
                  onError={(e) => {
                    e.currentTarget.hidden = true;
                  }}
                />
              ) : null}
              <span className="mtEmptyArt">
                {avatar ? <UserRound size={42} /> : <Disc3 size={48} />}
              </span>
              <small>
                <SourceIcon source={t.key} size={16} />
                {providerTitle[t.key]}
              </small>
            </div>
            <strong>{t.name}</strong>
            <span>
              {t.why
                ? '为你推荐 · ' + t.why
                : [t.by, t.date || (t.count ? t.count + ' 首' : '')]
                    .filter(Boolean)
                    .join(' · ') || providerTitle[t.key]}
            </span>
          </button>
        );
      })}
    </div>
  );
}
function ArtistPage({ body, back, ...props }) {
  const [tab, select] = useState('artist'),
    [page, setPage] = useState(0);
  const key = body.key || 'netease';
  const info = useFeed(props.request, {
    op: 'artist',
    id: body.id,
    key,
    name: body.name,
    page: 0,
  });
  const data = info.data;
  const name = data?.name || body.name;
  const result = useFeed(
    props.request,
    { op: tab, id: body.id, key, name, page },
    !['artist', 'works'].includes(tab) && !!name,
  );
  const active = tab === 'artist' || tab === 'works' ? info : result;
  const artistId = body.id;
  const hotMore = useQueries(
    {
      queries: (key === 'qq' &&
      name &&
      info.data?.songs?.length >= 18 &&
      ['artist', 'works'].includes(tab)
        ? [1, 2]
        : []
      ).map((page) => {
        const body = { op: 'artistSongs', id: artistId, key, name, page };
        return {
          queryKey: ['explore', body],
          queryFn: ({ signal }) => props.request('/explore', body, signal),
          staleTime: 300000,
        };
      }),
    },
    queryClient,
  );
  const top = [
    ...new Map(
      [
        ...(info.data?.songs || []),
        ...hotMore.flatMap((q) => q.data?.songs || []),
      ].map((t) => [t.id, t]),
    ).values(),
  ].slice(0, 50);
  const songs =
      (tab === 'artist' || tab === 'works' ? top : active.data?.songs) || [],
    local = matchPlaylist(songs, props.own);
  const mapped = songs.map((s, i) => local[i] || s);
  const [stars, mark] = useState(readStars);
  const starred = stars.some((x) => x.key === key && x.id === body.id);
  const [brokenCover, setBrokenCover] = useState('');
  const cover = data?.cover || body.cover;
  return (
    <section className="mtArtistPage">
      <button className="kmBack" onClick={back}>
        <ArrowLeft size={17} />
        返回
      </button>
      <div className="kmDetail mtProfile">
        {cover && cover !== brokenCover ? (
          <img src={cover} alt="" onError={() => setBrokenCover(cover)} />
        ) : (
          <div>
            <UserRound size={52} />
          </div>
        )}
        <div>
          <small>
            <SourceIcon source={key} size={16} />
            {providerTitle[key]} · 歌手
          </small>
          <h2>{name || '歌手主页'}</h2>
          {key === 'netease' ? (
            <Biography
              id={body.id}
              request={props.request}
              summary={data?.intro}
            />
          ) : (
            data?.intro && (
              <details className="kmBio">
                <summary>歌手简介</summary>
                <p>{data.intro}</p>
              </details>
            )
          )}
          <ArtistLookup
            name={name}
            request={props.request}
            detail={props.detail}
            exclude={key}
          />
          <div className="actions">
            {songs.length > 0 && (
              <button className="primary" onClick={() => props.play(mapped)}>
                <Play size={15} fill="currentColor" />
                播放{tab === 'artist' ? '热门' : '本页'}
              </button>
            )}
            <button
              className="soft"
              disabled={!name}
              aria-pressed={starred}
              onClick={() => {
                const next = starred
                  ? stars.filter((x) => !(x.key === key && x.id === body.id))
                  : [{ op: 'artist', id: body.id, key, name, cover }, ...stars];
                try {
                  localStorage.setItem('kmArtists', JSON.stringify(next));
                  mark(next);
                } catch {
                  props.say('浏览器空间不足，未保存收藏');
                }
              }}
            >
              <Heart size={16} fill={starred ? 'currentColor' : 'none'} />
              {starred ? '已收藏' : '收藏歌手'}
            </button>
            {!!songs.length && (
              <button
                className="soft"
                onClick={() =>
                  props.save(
                    (
                      name +
                      (tab === 'artist'
                        ? ' · 热门'
                        : ' · 第' + (page + 1) + '页')
                    ).slice(0, 36),
                    mapped,
                  )
                }
              >
                <Library size={15} />
                存为歌单
              </button>
            )}
          </div>
        </div>
      </div>
      {tab === 'artist' && (
        <LatestReleases
          artist={body}
          name={name}
          request={props.request}
          detail={props.detail}
        />
      )}
      <RelatedArtists
        name={name}
        top={top}
        collections={props.collections || []}
        detail={props.detail}
      />
      <div className="mtTabs">
        {[
          [
            'artist',
            (key === 'qq' ? '相关作品' : '热门歌曲') + ' · ' + top.length,
          ],
          ['artistSongs', key === 'qq' ? '相关歌曲' : '全部歌曲'],
          ['artistAlbums', '发行时间线'],
          ['works', '合作与署名'],
        ].map(([v, l]) => (
          <button
            key={v}
            aria-pressed={tab === v}
            onClick={() => {
              select(v);
              setPage(0);
            }}
          >
            {l}
          </button>
        ))}
        <small>
          {active.data?.total
            ? '共 ' + active.data.total + ' 首'
            : tab === 'artistAlbums'
              ? '按发行时间排列'
              : ''}
        </small>
      </div>
      <Feedback result={active} />
      {tab === 'artistAlbums' ? (
        <AlbumYears
          Cards={DirectoryCards}
          items={active.data?.items || []}
          detail={props.detail}
        />
      ) : tab === 'works' ? (
        <ArtistWorks {...props} Tracks={Tracks} name={name} songs={songs} />
      ) : (
        <Tracks
          {...props}
          songs={songs}
          matched={mapped}
          offset={page * (active.data?.step || 40)}
        />
      )}
      {active.data && !songs.length && !active.data.items?.length && (
        <div className="kmMessage">暂时没有内容</div>
      )}
      <Pager
        page={page}
        more={active.data?.more}
        set={(n) => {
          setPage(n);
          windowTop();
        }}
      />
    </section>
  );
}
function readStars() {
  try {
    const values = JSON.parse(localStorage.kmArtists || '[]');
    return Array.isArray(values)
      ? values.filter((x) => x?.op === 'artist' && x.id && x.name)
      : [];
  } catch {
    return [];
  }
}
function Destination(props) {
  if (props.body.op === 'lookup')
    return <ArtistLookup {...props} name={props.body.name} />;
  return props.body.op === 'artist' ? (
    <ArtistPage {...props} />
  ) : (
    <Detail {...props} />
  );
}
function DiscoverShelf({ request, detail }) {
  const [tab, select] = useState('radar'),
    [page, setPage] = useState(0);
  const anchor = useRef(null);
  const data = useFeed(
    request,
    { op: tab, page },
    !['favorites', 'savedAlbums', 'updates'].includes(tab),
  );
  const items =
    tab === 'savedAlbums'
      ? savedSearch('savedAlbums', [])
      : tab === 'favorites'
        ? readStars()
        : data.data?.items;
  const labels = [
    ['radar', '雷达歌单'],
    ['picks', '每日个性歌单'],
    ['releases', '新碟上架'],
    ['trending', '热门专辑'],
    ['favorites', '收藏歌手'],
    ['savedAlbums', '收藏专辑'],
    ['updates', '关注更新'],
  ];
  return (
    <section className="mtShelf" ref={anchor}>
      <div className="kmHeading">
        <h2>音乐推荐</h2>
        <SourceIcon source="netease" size={17} />
        <button className="soft" onClick={() => detail({ op: 'newSongs' })}>
          <AudioLines size={16} />
          新歌速递
          <ChevronRight size={15} />
        </button>
      </div>
      <div className="mtTabs">
        {labels.map(([key, text]) => (
          <button
            key={key}
            aria-pressed={key === tab}
            onClick={() => {
              select(key);
              setPage(0);
            }}
          >
            {text}
          </button>
        ))}
      </div>
      {tab === 'picks' && <p>按当前网易云账号每日推荐中的歌手匹配公开歌单</p>}
      {tab === 'trending' && <p>根据网易云热歌榜中的上榜歌曲和名次排列</p>}
      {tab === 'radar' && <p>网易云公开雷达歌单，含私人雷达、时光雷达等</p>}
      {tab === 'updates' ? (
        <ArtistUpdates
          stars={readStars()}
          Cards={DirectoryCards}
          request={request}
          detail={detail}
        />
      ) : (
        tab !== 'savedAlbums' &&
        tab !== 'favorites' && <Feedback result={data} />
      )}
      {items?.length ? (
        <DirectoryCards items={items} detail={detail} />
      ) : (
        items && (
          <p className="kmMessage">
            {tab === 'favorites'
              ? '在歌手主页点击「收藏歌手」，即可在这里查看。收藏保存在本机。'
              : '暂无内容'}
          </p>
        )
      )}
      {tab === 'releases' && (
        <Pager
          page={page}
          more={data.data?.more}
          set={(p) => {
            setPage(p);
            anchor.current?.scrollIntoView();
          }}
        />
      )}
    </section>
  );
}
export function Directory({ term, scope, kind, enabled, ...props }) {
  const [page, setPage] = useState(0),
    [stack, set] = useState([]);
  const anchor = useRef(null);
  const keys = (
    kind === 'artist' ? ['netease', 'qq'] : ['netease', 'qq', 'kugou']
  ).filter((k) => scope === 'all' || scope === k);
  const results = useQueries(
    {
      queries: keys.map((key) => {
        const body = { op: 'directory', category: kind, key, page, term };
        return {
          queryKey: ['directory', body],
          queryFn: ({ signal }) => props.request('/explore', body, signal),
          staleTime: 300000,
          enabled,
        };
      }),
    },
    queryClient,
  );
  const detail = (body) => {
    set((old) => [
      ...old,
      { ...body, scroll: document.querySelector('main')?.scrollTop || 0 },
    ]);
    windowTop();
  };
  const back = () => {
    const pos = stack.at(-1)?.scroll;
    set(stack.slice(0, -1));
    requestAnimationFrame(() =>
      document.querySelector('main')?.scrollTo(0, pos || 0),
    );
  };
  if (stack.length) {
    const { scroll, ...body } = stack.at(-1);
    return (
      <Destination
        key={JSON.stringify(body)}
        {...props}
        body={body}
        detail={detail}
        back={back}
      />
    );
  }
  const items = Array.from({ length: 20 }, (_, i) =>
    results.map((r) => r.data?.items[i]),
  )
    .flat()
    .filter(Boolean);
  const loading = results.some((r) => r.isFetching);
  return (
    <section className="mtDirectory" ref={anchor}>
      <div className="mtSummary">
        {keys.map((k, i) => (
          <span key={k}>
            <SourceIcon source={k} size={15} />
            {providerTitle[k]}{' '}
            {results[i].isError ? (
              <button onClick={() => results[i].refetch()}>重试</button>
            ) : results[i].isFetching ? (
              '加载中'
            ) : (
              results[i].data?.items?.length || 0
            )}
          </span>
        ))}
        <small>
          本页 {items.length} 个{kindTitle[kind]}
        </small>
      </div>
      <DirectoryCards items={items} detail={detail} />
      {!items.length && (
        <div className="kmMessage">
          {loading || !enabled
            ? '正在搜索…'
            : results.every((r) => r.isError)
              ? '暂时无法连接平台'
              : '没有匹配的' + kindTitle[kind]}
        </div>
      )}
      <Pager
        page={page}
        more={!loading && results.some((r) => r.data?.more)}
        set={(p) => {
          setPage(p);
          anchor.current?.scrollIntoView();
        }}
      />
    </section>
  );
}

function Detail({ body, back, ...props }) {
  const [page, setPage] = useState(0);
  const result = useFeed(props.request, {
      op: body.op,
      key: body.key,
      id: body.id,
      name: body.name,
      page,
    }),
    d = result.data;
  const label = {
    list: '精选歌单',
    artist: '歌手 · 热门歌曲',
    album: '专辑',
    chart: '排行榜',
    newSongs: '网易云音乐 · 新歌',
  }[body.op];
  const art = body.cover || d?.cover || d?.songs.find((s) => s.cover)?.cover;
  const list = d?.songs || [];
  const local = matchPlaylist(list, props.own);
  const mapped = list.map((s, i) => local[i] || s);
  return (
    <>
      <button className="kmBack" onClick={back}>
        <ArrowLeft size={17} />
        返回
      </button>
      <Feedback result={result} />
      {d && (
        <>
          <div
            className={
              'kmDetail' + (body.op === 'album' ? ' kmAlbumHeader' : '')
            }
          >
            {art ? (
              <img src={art} alt="" />
            ) : (
              <div>
                <Radio size={48} />
              </div>
            )}
            <div>
              <small>
                {body.key ? providerTitle[body.key] + ' · ' : ''}
                {label}　·　
                {page || d.more
                  ? '本页 '
                  : (d.total || body.count) > list.length
                    ? '已载入 '
                    : ''}
                {list.length} 首
                {(d.total || body.count) > list.length
                  ? ' / 共 ' + (d.total || body.count) + ' 首'
                  : ''}
              </small>
              <h2>{d.name}</h2>
              <div className="kmTools">
                {body.op === 'album' && <ArchiveAlbum body={body} data={d} />}
                {['list', 'album'].includes(body.op) && (
                  <BatchButton
                    songs={list}
                    body={{
                      op: body.op,
                      key: body.key,
                      id: body.id,
                      name: body.name,
                    }}
                    request={props.request}
                    data={page ? null : d}
                    enqueue={props.enqueue}
                    label={body.op === 'album' ? '下载专辑' : '下载歌单'}
                  />
                )}
              </div>
              {body.op === 'album' && (
                <AlbumEditions
                  body={body}
                  data={d}
                  request={props.request}
                  detail={props.detail}
                />
              )}
              {body.op === 'album' && (
                <div className="kmTools">
                  <span className="kmPill">
                    {Math.round(
                      list.reduce((n, t) => n + (t.duration || 0), 0) / 60,
                    )}{' '}
                    分钟 · 本页
                  </span>
                  <span className="kmPill">
                    本地已有 {local.filter(Boolean).length} 首
                  </span>
                  {[...new Set(list.map((t) => t.artist))]
                    .slice(0, 4)
                    .map((a) => (
                      <button
                        className="kmPill"
                        key={a}
                        onClick={() => props.search(a)}
                      >
                        {a}
                      </button>
                    ))}
                </div>
              )}
              {(d.intro || body.by || body.date) && (
                <p>
                  {[d.intro || body.by, body.date].filter(Boolean).join(' · ')}
                </p>
              )}
              <div className="actions">
                <button className="primary" onClick={() => props.play(mapped)}>
                  <Play size={15} fill="currentColor" />
                  {d.more || page
                    ? '播放本页'
                    : (d.total || body.count) > list.length
                      ? '播放已载入'
                      : '播放全部'}
                </button>
                <button
                  className="soft"
                  onClick={() =>
                    props.save(
                      (
                        d.name +
                        (page || d.more ? ' 第' + (page + 1) + '页' : '')
                      ).slice(0, 36),
                      mapped,
                    )
                  }
                >
                  <Library size={16} />
                  {page || d.more
                    ? '收藏本页'
                    : (d.total || body.count) > list.length
                      ? '收藏已载入'
                      : '收藏到我的歌单'}
                </button>
              </div>
            </div>
          </div>
          <Tracks
            {...props}
            matched={mapped}
            songs={list}
            offset={page * (d.step || 22)}
          />
          <Pager
            page={page}
            more={d.more}
            set={(p) => {
              setPage(p);
              windowTop();
            }}
          />
        </>
      )}
    </>
  );
}
function Board({ group, request, detail }) {
  const now = useNowPlaying();
  const { label, key, entries } = group;
  const data = useFeed(request, {
    op: 'chart',
    key,
    id: entries[0][0],
    page: 0,
  });
  const show = (id) => detail({ op: 'chart', key, id });
  return (
    <div className={'kmBoard km-' + key}>
      <button className="kmBoardHead" onClick={() => show(entries[0][0])}>
        <SourceIcon source={key} size={22} />
        {label}
        <ArrowUpRight size={17} />
      </button>
      <button className="kmPreview" onClick={() => show(entries[0][0])}>
        <strong>{entries[0][1]}</strong>
        {data.data?.songs.slice(0, 3).map((t, i) => (
          <span key={t.id} {...now.props(t)}>
            <b>{now.match(t) ? <PlaybackMark compact /> : '0' + (i + 1)}</b>
            {t.title}
          </span>
        ))}
        {!data.data && (
          <span>{data.error ? '暂不可用，点击重试' : '正在读取…'}</span>
        )}
      </button>
      <div>
        {entries.slice(1).map(([id, name]) => (
          <button onClick={() => show(id)} key={id}>
            {name}
            <ChevronRight size={14} />
          </button>
        ))}
      </div>
    </div>
  );
}
const windowTop = () => document.querySelector('main')?.scrollTo(0, 0);
export function Explore({ entry, ...props }) {
  const [stack, setStack] = useState(entry ? [entry] : []);
  const [category, change] = useState('全部'),
    [order, sort] = useState('hot'),
    [page, setPage] = useState(0);
  const result = useFeed(
    props.request,
    { op: 'lists', category, key: order, page },
    !stack.length,
  );
  const anchor = useRef(null);
  const detail = (body) => {
    setStack((old) => [
      ...old,
      { ...body, scroll: document.querySelector('main')?.scrollTop || 0 },
    ]);
    windowTop();
  };
  const back = () => {
    const pos = stack.at(-1).scroll;
    setStack(stack.slice(0, -1));
    requestAnimationFrame(() =>
      document.querySelector('main')?.scrollTo(0, pos || 0),
    );
  };
  if (stack.length) {
    const { scroll, ...body } = stack.at(-1);
    return (
      <Destination
        key={JSON.stringify(body)}
        {...props}
        body={body}
        detail={detail}
        back={back}
      />
    );
  }
  return (
    <section className="kmExplore">
      <div className="kmHeading">
        <h2>发现音乐</h2>
        <small>五平台排行榜</small>
      </div>
      <MusicLanes
        categories={categories}
        detail={detail}
        choose={(n) => {
          change(n);
          setPage(0);
          anchor.current?.scrollIntoView({
            behavior: 'smooth',
            block: 'start',
          });
        }}
      />
      <div className="kmBoards">
        {charts.map((group) => (
          <Board
            key={group.key}
            group={group}
            request={props.request}
            detail={detail}
          />
        ))}
      </div>
      <DiscoverShelf request={props.request} detail={detail} />
      <div className="kmHeading" ref={anchor}>
        <h2>精选歌单</h2>
        <SourceIcon source="netease" size={17} />
        <small>网易云音乐</small>
        <div className="kmSort">
          {[
            ['hot', '热门'],
            ['new', '最新'],
          ].map(([key, label]) => (
            <button
              key={key}
              aria-pressed={order === key}
              onClick={() => {
                sort(key);
                setPage(0);
              }}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <div className="kmCats">
        {categories.map((t) => (
          <button
            key={t}
            aria-pressed={t === category}
            onClick={() => {
              change(t);
              setPage(0);
            }}
          >
            {t}
          </button>
        ))}
      </div>
      <Feedback result={result} />
      <div className="kmLists">
        {result.data?.lists.map((l) => (
          <button
            key={l.id}
            title={l.name}
            onClick={() => detail({ op: 'list', id: l.id, cover: l.cover })}
          >
            <div>
              <img loading="lazy" src={l.cover} alt="" />
              <small>
                <Headphones size={13} />
                {l.plays >= 10000
                  ? (l.plays / 10000).toFixed(1) + '万'
                  : l.plays}
              </small>
              <i>
                <Play size={16} fill="currentColor" />
              </i>
            </div>
            <strong>{l.name}</strong>
            <span>{l.count} 首</span>
          </button>
        ))}
      </div>
      <Pager
        page={page}
        more={result.data?.more}
        set={(p) => {
          setPage(p);
          anchor.current?.scrollIntoView();
        }}
      />
    </section>
  );
}
export function RemoteLibrary(props) {
  const [view, show] = useState(null),
    [error, report] = useState(''),
    [busy, setBusy] = useState(false),
    [filter, setFilter] = useState('');
  async function load(body) {
    report('');
    setBusy(true);
    try {
      const v = await props.request('/webdav', body);
      show(v);
      setFilter('');
      windowTop();
    } catch (e) {
      report(e.message);
      show((old) => old || { connected: false });
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    load({ op: 'status' });
  }, []);
  const match = (s) => s.toLowerCase().includes(filter.trim().toLowerCase());
  const songs =
      view?.songs?.filter((t) => match(t.artist + ' ' + t.title)) || [],
    folders = view?.folders?.filter((f) => match(f.name)) || [];
  return (
    <section className="kmRemote">
      <div className="kmHeading">
        <h2>远程曲库</h2>
        <small>WebDAV</small>
        {view?.connected && (
          <div className="kmSort">
            <button disabled={busy} onClick={() => load({ op: 'refresh' })}>
              <RefreshCw size={15} />
              刷新
            </button>
            <button disabled={busy} onClick={() => load({ op: 'disconnect' })}>
              <CloudOff size={15} />
              断开
            </button>
          </div>
        )}
      </div>
      {error && (
        <p className="kmError" role="alert">
          {error}
        </p>
      )}
      {busy && (
        <p role="status" className="kmMessage">
          正在连接远程曲库…
        </p>
      )}
      {view && !view.connected ? (
        <div className="kmConnect">
          <div>
            <div className="kmCloud">
              <Cloud size={36} />
            </div>
            <h2>连接你的音乐文件夹</h2>
            <p>
              直接播放 NAS 或网盘里的歌曲，无需下载到电脑。把同名 LRC
              放在歌曲旁边，就可以同步显示歌词。
            </p>
            <span>
              <LockKeyhole size={16} />
              只读访问，连接信息只保留到断开或服务重启。
            </span>
          </div>
          <form
            autoComplete="off"
            onSubmit={(e) => {
              e.preventDefault();
              load({
                op: 'connect',
                ...Object.fromEntries(new FormData(e.currentTarget)),
              });
            }}
          >
            <label>
              WebDAV 目录地址
              <input
                required
                type="url"
                name="url"
                placeholder="https://nas.example.com/dav/Music/"
                autoComplete="off"
              />
            </label>
            <label>
              用户名
              <input
                name="username"
                placeholder="匿名访问可留空"
                autoComplete="off"
              />
            </label>
            <label>
              应用密码
              <input
                type="password"
                name="password"
                placeholder="建议使用只读账号"
                autoComplete="new-password"
              />
            </label>
            <button className="primary" disabled={busy}>
              <Server size={16} />
              连接曲库
            </button>
            <small>
              推荐 HTTPS。局域网 HTTP
              连接不会加密账号和密码。重启后请重新连接并打开歌曲所在目录。
            </small>
          </form>
        </div>
      ) : (
        view?.connected && (
          <>
            <div className="kmCrumbs">
              <Cloud size={20} />
              {view.server}
              {view.crumbs.map((c) => (
                <React.Fragment key={c.id}>
                  <ChevronRight size={16} />
                  <button
                    disabled={busy}
                    onClick={() => load({ op: 'open', id: c.id })}
                  >
                    {c.name}
                  </button>
                </React.Fragment>
              ))}
            </div>
            <div className="kmFolderBar">
              <button
                className="primary"
                disabled={!songs.length || busy}
                onClick={() => props.play(songs)}
              >
                <Play size={14} fill="currentColor" />
                播放全部 · {songs.length}
              </button>
              <div className="search">
                <Search size={16} />
                <input
                  type="text"
                  value={filter}
                  placeholder="筛选当前目录"
                  onChange={(e) => setFilter(e.target.value)}
                />
              </div>
            </div>
            <div className="kmFolders">
              {folders.map((f) => (
                <button
                  key={f.id}
                  disabled={busy}
                  onClick={() => load({ op: 'open', id: f.id })}
                >
                  <Folder size={18} />
                  <span>{f.name}</span>
                  <ChevronRight size={15} />
                </button>
              ))}
            </div>
            {!folders.length && !songs.length && (
              <p className="kmMessage">
                {filter ? '没有匹配的内容' : '此目录没有支持的音乐或子文件夹'}
              </p>
            )}
            <Tracks {...props} songs={songs} />
          </>
        )
      )}
    </section>
  );
}
