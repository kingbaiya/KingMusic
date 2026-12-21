import { SearchKinds } from '../library/CatalogSpotlight.jsx';
import { issue } from '../../shared/playback/playback-health.mjs';
import { Print } from './DailyFeature.jsx';
import {
  accountTrack,
  memberProfile,
  preferMember,
  preferForSearch,
} from '../accounts/member-client.mjs';
import { editions, updateHistory } from '../search/search-tools.mjs';
import { readPref, remember } from '../../shared/playback/playback.mjs';
import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import {
  SearchFilter,
  defaults as filterDefaults,
  passes,
} from '../search/SearchFilter.jsx';
import { SongMenu } from '../library/SongMenu.jsx';
import { neteaseEdition } from '../../shared/library/listening.mjs';
import { Directory } from './Explore.jsx';
import { supported } from '../../shared/transfers.mjs';
import { AutoFill } from '../downloads/DownloadCenter.jsx';
import { useInfiniteQuery, useQueries } from '@tanstack/react-query';
import { SourcePanel } from '../sources/SourcePanel.jsx';
import { artworkURL } from '../../shared/theme.mjs';

function ResultArt({ group }) {
  const src = group.items
    .map((item) => artworkURL(item.cover || item.img))
    .find(Boolean);
  const hue =
    Array.from(group.title).reduce((n, c) => n + c.codePointAt(0), 0) % 360;
  return (
    <span className="discNum" style={{ '--hue': hue }}>
      <Print song={{ id: group.uid, title: group.title }} />
      {src && (
        <img
          key={src}
          loading="lazy"
          referrerPolicy="no-referrer"
          alt=""
          src={src}
          onError={(e) => (e.currentTarget.hidden = true)}
        />
      )}
    </span>
  );
}
import { SourceIcon } from '../sources/SourceIcon.jsx';
import { queryClient, searchQuery } from '../state/queries.mjs';
import {
  resolvePlayback,
  rememberMatches,
  previewRecording,
  reuseVerified,
  otherEdition,
  previewPlan,
  prioritizePlayable,
} from '../../shared/library/listening.mjs';
import React, { useState, useEffect, useRef, useMemo } from 'react';
import {
  ArrowUpRight,
  Download,
  X,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Globe,
  Play,
  Pause,
  Headphones,
  Disc3,
  Users,
  LoaderCircle,
  Check,
} from 'lucide-react';
import {
  sources,
  communitySources,
  searchSources,
  mergeSearch,
  sourceLabel,
  playbackLabel,
  aggregate,
  trackLink,
  searchLink,
  artistParts,
} from '../../shared/library/discovery.mjs';
import pLimit from 'p-limit';
const probe = pLimit(2);
const lookup = new Map(sources.map((s) => [s.key, s]));
function usePlatform(request, term, key, enabled) {
  const search = useInfiniteQuery(
    searchQuery(request, term, key, enabled),
    queryClient,
  );
  return {
    rows: search.data,
    busy: search.isFetching || search.isPending,
    error: search.error?.message,
    more: search.hasNextPage,
    load: search.fetchNextPage,
    retry: search.isFetchNextPageError ? search.fetchNextPage : search.refetch,
  };
}
function groupBy(items, field) {
  const buckets = new Map();
  for (const t of items) {
    const value = t[field];
    if (!value) continue;
    const key = field === 'album' ? value + ' · ' + t.artist : value;
    if (!buckets.has(key)) buckets.set(key, []);
    buckets.get(key).push(t);
  }
  return Array.from(buckets.entries()).sort(
    (a, b) => b[1].length - a[1].length,
  );
}
import { ArtistLinks } from './ArtistLinks.jsx';

const Hints = React.lazy(() => import('../search/SearchHints.jsx'));
export function Discovery({
  browseProps,
  queueOpen,
  manager,
  batchDownload,
  openDownload,
  searchArtist,
  collectionControls,
  downloadControl,
  p,
  term,
  enabled,
  request,
  own,
  localSongs,
  localRows,
  choose,
  blocked,
  qq,
  closeQQ,
  Cover,
  clock,
}) {
  const { current, playing, preparePlayback } = p;
  const [eligible, rights] = useState(null);
  useEffect(() => {
    if (!term || !enabled || !preferMember()) return;
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const profile=await memberProfile();
        if (profile?.native || !profile?.member || ctrl.signal.aborted) return;
        const { ids } = await request(
          '/account-player',
          { op: 'discover', term },
          ctrl.signal,
        );
        if (Array.isArray(ids) && !ctrl.signal.aborted)
          rights({ term, ids: new Set(ids) });
      } catch {}
    }, 600);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [term, enabled]);
  const [expanded, setExpanded] = useState(null);
  const panelId = React.useId();
  const panel = useRef(null);
  const trigger = useRef(null);
  // Keep the song and its first choices together when opening near the fold.
  React.useLayoutEffect(() => {
    const row = panel.current?.parentElement;
    const scroller = row?.closest('main');
    if (!scroller) return;
    const bounds = row.getBoundingClientRect();
    const viewport = scroller.getBoundingClientRect();
    const offset = bounds.top - viewport.top - 8;
    const overflow = bounds.bottom - viewport.bottom + 8;
    if (offset < 0 || overflow > 0)
      scroller.scrollTop += Math.min(offset, overflow > 0 ? overflow : 0);
  }, [expanded]);
  const state = {
    netease: usePlatform(request, term, 'netease', enabled),
    qq: usePlatform(request, term, 'qq', enabled),
    kugou: usePlatform(request, term, 'kugou', enabled),
    kuwo: usePlatform(request, term, 'kuwo', enabled),
    migu: usePlatform(request, term, 'migu', enabled),
    'lx-netease': usePlatform(request, term, 'lx-netease', enabled),
    'lx-kuwo': usePlatform(request, term, 'lx-kuwo', enabled),
    'lx-migu': usePlatform(request, term, 'lx-migu', enabled),
  };
  const [fold, foldTo] = useState(() => readPref('foldEditions', false));
  const [expandedEditions, expandEditions] = useState(new Set());
  const [original, originalOnly] = useState(false);
  useEffect(() => {
    if (!enabled || !term) return;
    const job = setTimeout(
      () =>
        remember(
          'searchHistory',
          updateHistory(readPref('searchHistory', []), term),
        ),
      950,
    );
    return () => clearTimeout(job);
  }, [enabled, term]);
  const [scope, filter] = useState('all');
  const [field, tab] = useState('song');
  const [detail, open] = useState('');
  const [matched, restrict] = useState(false);
  const [playable, only] = useState(false);
  const [batch, moreChecks] = useState(6);
  const filterVerified = playable && field === 'song' && !matched;
  const directoryScope =
    ['all', 'netease', 'qq'].includes(scope) ||
    (scope === 'kugou' && field !== 'artist');
  const independent = field !== 'song' && directoryScope && !matched;
  const pending = useRef();
  const [checking, check] = useState('');
  const latest = useRef();
  latest.current = { choose, blocked };
  function cancel() {
    pending.current?.abort();
    pending.current = null;
    check('');
  }
  useEffect(() => {
    if (blocked) cancel();
  }, [blocked]);
  useEffect(() => () => pending.current?.abort(), []);
  function resetRow() {
    cancel();
    setExpanded(null);
  }
  async function listen(g, selected, verified) {
    resetRow();
    if (selected) {
      if (qq) closeQQ();
      else choose(current, 'play');
      return;
    }
    if (g.local) {
      choose(g.local, 'play');
      return;
    }
    const valid = preparePlayback();
    const task = (pending.current = new AbortController());
    const ok = () => !task.signal.aborted && !latest.current.blocked && valid();
    check(g.uid);
    try {
      const member = verified?.accountVerified
        ? verified
        : await preferForSearch(g);
      if (!ok()) return;
      if (member || verified) {
        latest.current.choose(rememberMatches(member || verified, g), 'play');
        return;
      }
      const track = await resolvePlayback(g, request, task.signal, {
        nativeOnly: true,
        usePool: true,
      });
      if (ok()) latest.current.choose(track, 'play');
    } catch (err) {
      if (!ok()) return;
      const suggestion = await otherEdition(
        g,
        tracks,
        request,
        task.signal,
        verifiedRows,
        queryClient.getQueryData(['route-pool']),
      ).catch(() => null);
      if (ok())
        setExpanded({ uid: g.uid, errors: err.errors || {}, suggestion });
    } finally {
      if (pending.current === task && !task.signal.aborted) cancel();
    }
  }
  const active = searchSources.filter(
    (s) =>
      scope === 'all' ||
      (scope === 'community' ? !!s.platform : scope === s.key),
  );
  const ready = active.filter((s) => state[s.key] && !state[s.key].busy);
  const errors = ready.filter((s) => state[s.key].error);
  const communityErrors = errors.filter((s) => s.platform);
  const sourceCount = (list) =>
    new Set(list.map((s) => (s.platform ? 'community' : s.key))).size;
  const loading = ready.length < active.length;
  const more = ready.filter((s) => state[s.key].more && !state[s.key].error);
  const rawResults = useMemo(
    () =>
      Object.fromEntries(
        searchSources.map(({ key }) => [key, state[key].rows || []]),
      ),
    [...searchSources.map(({ key }) => state[key].rows)],
  );
  const allTracks = useMemo(
    () => aggregate(mergeSearch(rawResults), own, term),
    [rawResults, own, term],
  );
  const communityTracks = useMemo(
    () => allTracks.filter((g) => g.community),
    [allTracks],
  );
  const tracks = useMemo(
    () =>
      scope === 'all'
        ? allTracks
        : scope === 'community'
          ? communityTracks
          : aggregate(rawResults, own, term, scope),
    [allTracks, communityTracks, rawResults, own, term, scope],
  );
  const communityCount = communityTracks.length;

  const candidates = useMemo(
    () => previewPlan(tracks, tracks.length),
    [tracks],
  );
  const allow =
    enabled && field === 'song' && scope !== 'local' && !matched && !loading;
  const [seen, markSeen] = useState([]);
  const checks = allow
    ? candidates.filter(
        (g, i) => i < batch || (!filterVerified && seen.includes(g.uid)),
      )
    : [];
  const rowsRef = useRef(null);
  useEffect(() => {
    markSeen([]);
  }, [scope, term]);
  useEffect(() => {
    if (
      !allow ||
      filterVerified ||
      !rowsRef.current ||
      typeof IntersectionObserver === 'undefined' ||
      navigator.connection?.saveData
    )
      return;
    const observer = new IntersectionObserver(
      (changes) => {
        const found = changes
          .filter((c) => c.isIntersecting)
          .map((c) => c.target.dataset.recording);
        if (found.length)
          markSeen((old) => {
            const next = [...new Set([...old, ...found])].slice(0, 36);
            return next.length === old.length ? old : next;
          });
      },
      { root: rowsRef.current.closest('main'), threshold: 0.4 },
    );
    for (const row of rowsRef.current.querySelectorAll('[data-recording]'))
      observer.observe(row);
    return () => observer.disconnect();
  }, [allow, candidates, filterVerified, field, scope, detail]);

  const checked = useQueries(
    {
      queries: checks.map((group) => ({
        queryKey: [
          'recording-check',
          group.uid,
          group.album,
          group.duration,
          group.title,
          group.artist,
          ...[...group.items, ...(group.backups || [])].map(
            (t) => t.key + ':' + t.id,
          ),
        ],
        queryFn: ({ signal }) =>
          probe(async () => {
            signal.throwIfAborted();
            const pool = await queryClient
              .fetchQuery({
                queryKey: ['route-pool'],
                queryFn: () => request('/route-pool', { op: 'status' }),
                staleTime: 5000,
              })
              .catch(() => ({}));
            signal.throwIfAborted();
            const deadline = AbortSignal.any([
              signal,
              AbortSignal.timeout(8500),
            ]);
            const issues = new Set();
            const track = await previewRecording(
              group,
              request,
              deadline,
              pool,
              (issue) => issues.add(issue),
            );
            return {
              track,
              reason: track ? '' : [...issues].join('、') || '本轮无匹配',
            };
          }),
        staleTime: (q) => (q.state.data?.track ? 180000 : 25000),
        gcTime: 600000,
        retry: false,
        refetchInterval: false,
      })),
    },
    queryClient,
  );
  const verifiedRows = reuseVerified(
    checks,
    new Map(
      checks.map((group, i) => [
        group.uid,
        checked[i].isError ? null : checked[i].data?.track,
      ]),
    ),
  );
  if (eligible?.term === term && preferMember())
    for (const g of tracks) {
      const match = neteaseEdition(g, rawResults.netease, eligible.ids);
      const song = accountTrack(match);
      if (song) verifiedRows.set(g.uid, { ...song, accountVerified: true });
    }
  const notices = new Map(
    checks.map((g, i) => [
      g.uid,
      checked[i].isError ? '线路超时或繁忙' : checked[i].data?.reason,
    ]),
  );
  const complete = checked.filter((r) => !r.isFetching).length;
  const ranked = prioritizePlayable(tracks, verifiedRows);
  const passed = ranked.filter((t) => t.local || verifiedRows.get(t.uid));
  const [refine, adjust] = useState(() => {
    try {
      const x = JSON.parse(sessionStorage.pendingFilter);
      return x.term === term ? x.f : filterDefaults;
    } catch {
      return filterDefaults;
    }
  });
  React.useEffect(() => {
    sessionStorage.removeItem('pendingFilter');
  }, [term]);
  const unfiltered = matched
    ? tracks.filter((t) => t.local)
    : filterVerified
      ? passed
      : ranked;
  const visible = unfiltered.filter(
    (g) =>
      (!original || field !== 'song' || g.originalSources?.length) &&
      passes(g, refine, verifiedRows.get(g.uid)),
  );
  const groups = field === 'song' ? [] : groupBy(visible, field);
  const beforeFold = detail
    ? groups.find(([k]) => k === detail)?.[1] || []
    : visible;
  const marking = useNowPlaying();
  const marked = beforeFold[marking.search(beforeFold, verifiedRows)];
  const folded =
    field === 'song' && fold
      ? editions(beforeFold, expandedEditions, marked)
      : null;
  const displayed = folded?.rows || beforeFold;
  const selectedIndex = marked ? displayed.indexOf(marked) : -1;
  const [selection, pick] = useState(null);
  const choices = selection ? displayed.filter(supported) : [];
  const chosen = choices.filter((g) => selection.has(g.uid));
  const all = chosen.length > 0 && chosen.length === choices.length;
  function toggleRow(g) {
    pick((old) => {
      const next = new Set(old);
      if (next.has(g.uid)) next.delete(g.uid);
      else next.add(g.uid);
      return next;
    });
  }
  function select(key) {
    pick(null);
    resetRow();
    filter(key);
    if (
      key === 'local' ||
      key === 'community' ||
      (field === 'list' && !['all', 'qq', 'netease', 'kugou'].includes(key))
    )
      tab('song');
    open('');
    restrict(false);
    only(false);
    moreChecks(6);
  }
  function quickSearch(name) {
    select('all');
    searchArtist(name);
  }
  const source = lookup.get(scope);
  return (
    <section className="discover aqResults">
      <div className="discTitle">
        <h2>
          搜索结果 <span title={term}>“{term}”</span>
        </h2>
        <span role="status">
          {independent
            ? { artist: '歌手搜索', album: '专辑搜索', list: '歌单搜索' }[field]
            : loading
              ? '正在搜索…'
              : scope === 'local'
                ? '本地曲库'
                : sourceCount(ready.filter((s) => !state[s.key].error)) +
                  ' 个来源已响应'}
        </span>
      </div>
      {enabled && !loading && field === 'song' && (
        <React.Suspense fallback={null}>
          <Hints
            term={term}
            own={own}
            results={allTracks}
            onPick={quickSearch}
          />
        </React.Suspense>
      )}
      {scope !== 'local' && (
        <SearchKinds
          scope={scope}
          field={field}
          count={
            independent
              ? null
              : field === 'song'
                ? visible.length
                : groups.length
          }
          choose={(k) => {
            resetRow();
            pick(null);
            tab(k);
            if (k !== 'song') restrict(false);
            open('');
          }}
        />
      )}
      <div className="discSources" aria-label="搜索来源">
        <button aria-pressed={scope === 'all'} onClick={() => select('all')}>
          <Globe size={15} />
          综合
        </button>
        <button
          aria-pressed={scope === 'community'}
          onClick={() => select('community')}
          title="已合并社区搜索结果中的同版歌曲，播放时自动查找可用线路"
        >
          <SourceIcon source="community" size={16} />
          社区音源
          {independent ? null : communitySources.some(
              (s) => state[s.key].busy,
            ) ? (
            <LoaderCircle className="discSpin" size={12} />
          ) : (
            <small>
              {communityCount ||
                (communitySources.every((s) => state[s.key].error) ? '!' : 0)}
            </small>
          )}
        </button>
        <button
          aria-pressed={scope === 'local'}
          onClick={() => select('local')}
        >
          本地 {!independent && <small>{localSongs.length}</small>}
        </button>
        {sources.map(({ key, label }) => {
          const result = state[key];
          const count = rawResults[key].length;
          return (
            <button
              key={key}
              aria-pressed={scope === key}
              onClick={() => select(key)}
              title={result.error || label}
            >
              <SourceIcon source={key} size={16} />
              {label}
              {independent ? null : result.busy ? (
                <LoaderCircle className="discSpin" size={12} />
              ) : (
                <small>{result.error && !count ? '!' : count}</small>
              )}
            </button>
          );
        })}
      </div>
      {scope === 'local' ? (
        localSongs.length ? (
          localRows(localSongs, quickSearch)
        ) : (
          <p className="discEmpty">本地曲库没有匹配的歌曲</p>
        )
      ) : (
        <>
          {field === 'song' && (
            <details className="aqFilter">
              <summary>
                筛选与版本{' '}
                {fold ||
                original ||
                refine.year ||
                refine.quality ||
                refine.tree ||
                refine.omit.length
                  ? '· 已开启'
                  : ''}
              </summary>
              <div className="kmTools kmResultModes">
                <button
                  className="kmPill"
                  aria-pressed={fold}
                  onClick={() => {
                    foldTo(!fold);
                    remember('foldEditions', !fold);
                    resetRow();
                    pick(null);
                  }}
                >
                  折叠同名版本
                </button>
                <button
                  className="kmPill"
                  aria-pressed={original}
                  onClick={() => {
                    originalOnly(!original);
                    resetRow();
                    pick(null);
                  }}
                >
                  仅看已标注原唱
                </button>
              </div>
              <SearchFilter
                filter={refine}
                set={adjust}
                term={term}
                search={searchArtist}
                rows={visible}
                marked={displayed[selectedIndex]}
                chooseVersion={(g) => {
                  cancel();
                  foldTo(false);
                  setExpanded({ uid: g.uid });
                  setTimeout(
                    () =>
                      Array.from(document.querySelectorAll('[data-recording]'))
                        .find((e) => e.dataset.recording === g.uid)
                        ?.scrollIntoView({ block: 'center' }),
                    100,
                  );
                }}
              />
            </details>
          )}
          <div className="discTools">
            {!independent && (
              <button
                className="discOwned"
                aria-pressed={matched}
                onClick={() => {
                  resetRow();
                  pick(null);
                  restrict(!matched);
                  open('');
                }}
              >
                {matched ? <Check size={14} /> : <Headphones size={14} />}
                本地可播 {tracks.filter((x) => x.local).length}
              </button>
            )}
          </div>
          {field === 'song' && (
            <div className="checkTray">
              <button
                aria-pressed={filterVerified}
                title="仅显示本地匹配和本轮已验证的在线音频"
                onClick={() => {
                  resetRow();
                  pick(null);
                  restrict(false);
                  only(!filterVerified);
                  if (!filterVerified) moreChecks((n) => Math.max(12, n));
                }}
              >
                <Check size={14} />
                仅看可播 · {passed.length}
              </button>
              {allow && checks.length > 0 && (
                <>
                  <span role="status">
                    {complete < checks.length ? '正在验证' : '已检查'}{' '}
                    {complete}/{checks.length}
                  </span>
                  {candidates.length > batch && (
                    <button
                      disabled={complete < checks.length}
                      onClick={() => moreChecks((n) => n + 12)}
                    >
                      再验 {Math.min(12, candidates.length - batch)} 首
                    </button>
                  )}
                  {complete === checks.length && (
                    <button
                      onClick={() =>
                        checked.forEach((r) => {
                          if (!r.data?.track && !r.isFetching) r.refetch();
                        })
                      }
                      disabled={checked.every((r) => r.data?.track)}
                    >
                      重试未通过项
                    </button>
                  )}
                </>
              )}
            </div>
          )}
          {independent ? (
            <Directory
              key={scope + field}
              {...browseProps}
              enabled={enabled}
              term={term}
              scope={scope}
              kind={field}
            />
          ) : (
            <>
              {selection && field === 'song' && (
                <div className="dlBatch">
                  <label>
                    <input
                      type="checkbox"
                      checked={all}
                      disabled={!choices.length}
                      onChange={() =>
                        pick(new Set(all ? [] : choices.map((g) => g.uid)))
                      }
                    />
                    全选
                  </label>
                  <AutoFill manager={manager} />
                  <button onClick={() => pick(null)}>取消</button>
                  <button
                    className="primary"
                    disabled={!chosen.length}
                    onClick={() => batchDownload(chosen)}
                  >
                    <Download size={15} />
                    下载所选 · {chosen.length}
                  </button>
                  <small>
                    按当前结果逐首核对网易云、酷我或 QQ
                    音乐的下载权限，每首只保存一个匹配版本。
                  </small>
                </div>
              )}
              <div className="discInfo">
                {field === 'song' &&
                  !selection &&
                  displayed.some(supported) && (
                    <button
                      className="discSave"
                      onClick={() => {
                        resetRow();
                        pick(new Set());
                      }}
                    >
                      <Download size={14} />
                      批量下载
                    </button>
                  )}
                <span title="原唱依据平台标注，综合热度参考各平台的热度、播放量和搜索排名。">
                  {field === 'song'
                    ? '原唱优先 · 同等匹配按可播状态与热度排序'
                    : '根据已加载的歌曲分组'}
                  {scope === 'community' && ' · 社区搜索结果已合并同版歌曲'}
                  {(scope === 'qq' || scope === 'all') &&
                  state.qq.rows?.suggestions
                    ? ' · QQ 完整检索暂不可用，已回退到搜索建议'
                    : ''}
                </span>
                {(scope === 'qq' || scope === 'all') &&
                  state.qq.rows?.suggestions && (
                    <button
                      className="discSave"
                      disabled={state.qq.busy}
                      onClick={() => state.qq.retry()}
                    >
                      {state.qq.busy ? '正在重试…' : '重试 QQ 完整搜索'}
                    </button>
                  )}
                {source && (
                  <a
                    href={searchLink(scope, term)}
                    target="_blank"
                    rel="noreferrer"
                  >
                    在{source.label}搜索 <ArrowUpRight size={14} />
                  </a>
                )}
              </div>
              {communityErrors.length > 0 && (
                <div className="discError">
                  <span>
                    社区音源 ·{' '}
                    {communityCount
                      ? '部分搜索线路暂不可用'
                      : '暂未获取完整搜索结果'}
                  </span>
                  <button
                    onClick={() =>
                      communityErrors.forEach((s) => state[s.key].retry())
                    }
                  >
                    <RefreshCw size={13} />
                    重试
                  </button>
                </div>
              )}
              {errors
                .filter((s) => !s.platform)
                .map(({ key, label }) => (
                  <div className="discError" key={key}>
                    <span>
                      {label} · {state[key].error}
                    </span>
                    <button onClick={() => state[key].retry()}>
                      <RefreshCw size={13} />
                      重试
                    </button>
                    <a
                      target="_blank"
                      rel="noreferrer"
                      href={searchLink(key, term)}
                    >
                      官网搜索 <ArrowUpRight size={13} />
                    </a>
                  </div>
                ))}
              {detail && (
                <button
                  className="discBack"
                  onClick={() => {
                    resetRow();
                    open('');
                  }}
                >
                  <ChevronLeft size={15} />
                  返回{field === 'artist' ? '歌手' : '专辑'}列表 · {detail}
                </button>
              )}
              {!visible.length ||
              (!detail && field !== 'song' && !groups.length) ? (
                <div className="discEmpty">
                  {loading ? (
                    <>
                      <LoaderCircle className="discSpin" />
                      正在获取平台结果…
                    </>
                  ) : original && field === 'song' ? (
                    '没有符合条件的原唱标注，可关闭原唱筛选查看其他版本。'
                  ) : filterVerified ? (
                    complete < checks.length ? (
                      '正在验证当前搜索结果…'
                    ) : (
                      '本轮暂无已验证可播的版本，关闭筛选可查看全部结果。'
                    )
                  ) : matched ? (
                    '没有匹配到本地歌曲'
                  ) : field === 'album' ? (
                    '当前结果没有专辑信息'
                  ) : (
                    '没有找到歌曲，试试其他歌名或歌手'
                  )}
                </div>
              ) : field !== 'song' && !detail ? (
                <div className="discGroups">
                  {groups.map(([name, items]) => (
                    <button key={name} onClick={() => open(name)}>
                      {field === 'artist' ? (
                        <Users size={19} />
                      ) : (
                        <Disc3 size={20} />
                      )}
                      <span className="meta">
                        <strong title={name}>{name}</strong>
                        <small>{items.length} 首歌曲</small>
                      </span>
                      <ChevronRight size={14} />
                    </button>
                  ))}
                </div>
              ) : (
                <div ref={rowsRef} className="discList">
                  {displayed.map((g, i) => {
                    const edition = folded?.heads.get(g.uid);
                    const t = g.local,
                      verified = verifiedRows.get(g.uid),
                      selected = i === selectedIndex,
                      now = selected && playing,
                      waiting = checking === g.uid;
                    // A later platform response can change the leading item of a merged result.
                    const isOpen =
                      !!expanded &&
                      g.items.some(
                        (item) => item.key + ':' + item.id === expanded.uid,
                      );
                    const togglePanel = () => {
                      cancel();
                      setExpanded(isOpen ? null : { uid: g.uid });
                    };
                    const playRow = () =>
                      waiting ? cancel() : listen(g, selected, verified);
                    const playLabel = waiting
                      ? '取消查找'
                      : selected && qq
                        ? '关闭 QQ 播放器'
                        : now
                          ? '暂停'
                          : '播放';
                    return (
                      <SongMenu
                        key={g.uid}
                        song={
                          t ||
                          verified || {
                            id: 'seed:' + g.uid,
                            title: g.title,
                            artist: g.artist,
                            album: g.album,
                            online: true,
                          }
                        }
                        searchRow={{
                          label: playLabel,
                          play: playRow,
                          sources: togglePanel,
                        }}
                      >
                        <div
                          className={
                            (isOpen ? 'discRow discExpanded' : 'discRow') +
                            (i === 0 && !selection && !loading ? ' aqBest' : '')
                          }
                          {...(selected && marking.attrs)}
                          data-recording={g.uid}
                          onKeyDown={
                            isOpen
                              ? (e) => {
                                  if (
                                    e.key !== 'Escape' ||
                                    queueOpen ||
                                    e.isComposing ||
                                    e.nativeEvent.isComposing
                                  )
                                    return;
                                  e.preventDefault();
                                  trigger.current?.focus({
                                    preventScroll: true,
                                  });
                                  setExpanded(null);
                                }
                              : undefined
                          }
                        >
                          <div className="discLead">
                            {selection && !t ? (
                              <label className="dlPick">
                                <input
                                  type="checkbox"
                                  aria-label={
                                    '选择下载 ' +
                                    g.title +
                                    ' ' +
                                    g.artist +
                                    ' ' +
                                    g.album
                                  }
                                  checked={selection.has(g.uid)}
                                  disabled={!supported(g)}
                                  onChange={() => toggleRow(g)}
                                />
                              </label>
                            ) : t ? (
                              <Cover song={t} />
                            ) : (
                              <ResultArt group={g} />
                            )}
                            <div className="meta">
                              {i === 0 && !selection && !loading && (
                                <div className="aqBestTag">最佳匹配</div>
                              )}
                              <div className="discSongTitle">
                                <strong title={g.title}>{g.title}</strong>
                                {selected && <PlaybackMark />}
                                {g.originalSources.length > 0 && (
                                  <span
                                    className="discOriginal"
                                    title={
                                      g.originalSources
                                        .map(sourceLabel)
                                        .join('、') + ' 标注为原唱'
                                    }
                                  >
                                    原唱
                                  </span>
                                )}
                                {g.community && (
                                  <span
                                    className="discCommunity"
                                    title="由社区音源搜到，播放时仍需验证"
                                  >
                                    社区
                                  </span>
                                )}
                                {verified && (
                                  <span
                                    className="discVerified"
                                    title={
                                      verified.accountVerified
                                        ? '网易云账号已获该编号完整播放权限，播放时重新确认'
                                        : playbackLabel(verified) +
                                          ' · 音频校验通过'
                                    }
                                  >
                                    <Check size={12} />
                                    {playbackLabel(verified)
                                      .replace('音乐', '')
                                      .trim()}
                                    {verified.accountVerified
                                      ? '账号已授权'
                                      : verified.duration > 0 &&
                                          verified.duration < 60
                                        ? '短曲可播'
                                        : '可播'}
                                    {verified.quality
                                      ? ' · ' + verified.quality
                                      : ''}
                                  </span>
                                )}
                              </div>
                              <small title={g.artist}>
                                <ArtistLinks
                                  artist={g.artist}
                                  onSearch={quickSearch}
                                />
                                {g.album ? ' · ' + g.album : ''}
                                {!verified && notices.get(g.uid) && (
                                  <span
                                    className="kmNotice"
                                    title="快速检查仅测试部分来源，点击播放可继续查找"
                                  >
                                    {' '}
                                    · 初检 {notices.get(g.uid)}
                                  </span>
                                )}
                              </small>
                              {edition && (
                                <button
                                  className="kmEditionBtn"
                                  aria-expanded={edition.open}
                                  onClick={() => {
                                    const next = new Set(expandedEditions);
                                    edition.open
                                      ? next.delete(edition.key)
                                      : next.add(edition.key);
                                    expandEditions(next);
                                    pick(null);
                                  }}
                                >
                                  {edition.open
                                    ? '收起版本'
                                    : '另有 ' + (edition.count - 1) + ' 个版本'}
                                </button>
                              )}
                            </div>
                          </div>
                          <div className="discLinks">
                            {g.items.map((item) => {
                              const { label } = lookup.get(item.key);
                              return (
                                <a
                                  key={item.key}
                                  href={trackLink(item)}
                                  aria-label={
                                    '在' +
                                    label +
                                    (item.key === 'migu' ? '搜索' : '打开') +
                                    '《' +
                                    item.title +
                                    '》 · ' +
                                    item.artist
                                  }
                                  target="_blank"
                                  rel="noreferrer"
                                  title={
                                    label +
                                    ' · ' +
                                    item.title +
                                    ' · ' +
                                    item.artist +
                                    (item.album ? ' · ' + item.album : '') +
                                    (item.key === 'migu' ? ' · 官网搜索' : '')
                                  }
                                >
                                  <SourceIcon source={item.key} size={21} />
                                </a>
                              );
                            })}
                          </div>
                          <span className="discTime">
                            {g.duration || verified?.duration
                              ? clock(verified?.duration || g.duration)
                              : '—'}
                          </span>
                          <div className="discAction">
                            <button
                              className="kmSearchGet"
                              aria-label={'下载 ' + g.title + ' ' + g.artist}
                              title={
                                t ? '下载本地原文件' : '检查同版下载来源和音质'
                              }
                              onClick={() =>
                                openDownload(t || verified || g, g)
                              }
                            >
                              <Download size={15} />
                              下载
                            </button>
                            <button
                              className="listenNow"
                              aria-label={
                                playLabel + ' ' + g.title + ' ' + g.artist
                              }
                              aria-busy={waiting}
                              title={
                                waiting
                                  ? '取消查找'
                                  : t
                                    ? '本地文件 · ' + t.relative
                                    : '查找同版歌曲并播放'
                              }
                              onClick={playRow}
                            >
                              {waiting ? (
                                <LoaderCircle className="discSpin" size={14} />
                              ) : selected && qq ? (
                                <X size={14} />
                              ) : now ? (
                                <Pause size={14} />
                              ) : (
                                <Play size={14} />
                              )}
                              {waiting
                                ? '查找中'
                                : selected && qq
                                  ? '关闭 QQ'
                                  : now
                                    ? '暂停'
                                    : t
                                      ? '本地播放'
                                      : '播放'}
                            </button>
                            <button
                              className="streamOpen"
                              aria-expanded={isOpen}
                              aria-controls={isOpen ? panelId : undefined}
                              ref={isOpen ? trigger : null}
                              onClick={togglePanel}
                              aria-label={
                                '播放来源 ' + g.title + ' ' + g.artist
                              }
                            >
                              播放来源
                              <ChevronDown size={14} aria-hidden="true" />
                            </button>
                          </div>
                          {isOpen && (
                            <section
                              className="inlineSources"
                              id={panelId}
                              ref={panel}
                              aria-label={g.title + ' · 播放来源'}
                            >
                              {expanded.errors && (
                                <div
                                  className="discPlaybackNotice"
                                  role="status"
                                >
                                  {expanded.suggestion ? (
                                    <>
                                      <div>
                                        <strong>找到同一歌手的另一版本</strong>
                                        <small>
                                          {expanded.suggestion.artist} ·{' '}
                                          {expanded.suggestion.album} ·{' '}
                                          {clock(expanded.suggestion.duration)}{' '}
                                          ·{' '}
                                          {expanded.suggestion.online
                                            ? playbackLabel(expanded.suggestion)
                                            : '本地音乐'}
                                        </small>
                                      </div>
                                      <button
                                        className="primary"
                                        onClick={() => {
                                          const song = expanded.suggestion;
                                          resetRow();
                                          choose(song, 'play');
                                        }}
                                      >
                                        <Play size={14} />
                                        播放此版
                                      </button>
                                    </>
                                  ) : (
                                    <span>
                                      {[
                                        ...new Set(
                                          Object.values(expanded.errors).map(
                                            issue,
                                          ),
                                        ),
                                      ]
                                        .slice(0, 2)
                                        .join('；') || '暂时无法在站内播放'}
                                      。可展开线路详情，或使用平台账号收听。
                                    </span>
                                  )}
                                </div>
                              )}
                              <SourcePanel
                                downloadControl={downloadControl}
                                inline
                                group={g}
                                errors={expanded.errors}
                                collectionControls={collectionControls}
                                request={request}
                                choose={choose}
                                p={p}
                                Cover={Cover}
                                clock={clock}
                                blocked={blocked}
                              />
                            </section>
                          )}
                        </div>
                      </SongMenu>
                    );
                  })}
                </div>
              )}
              {!detail &&
                (more.length > 0 || (loading && visible.length > 0)) && (
                  <div className="discMore">
                    <button
                      className="soft"
                      disabled={loading}
                      onClick={() => more.forEach((s) => state[s.key].load())}
                    >
                      {loading ? '加载中…' : '加载更多歌曲'}
                    </button>
                  </div>
                )}
            </>
          )}
        </>
      )}
    </section>
  );
}
