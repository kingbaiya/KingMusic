import { favoriteFilter } from './library/music-planner.mjs';
import { TouchNavigation, useSwipe } from './ui/TouchNavigation.jsx';
import { ListGroups, ManageLists, useListSync } from './library/PlaylistGroups.jsx';
import { jobClient } from './downloads/job-client.mjs';
import { useWorkspace, Workspace } from './library/Workspace.jsx';
import { nowPlaying } from './player/now-playing.mjs';
import { TrackTitle } from './player/Playing.jsx';
import { initProfile } from './state/profile-client.mjs';
import { useTheme } from './ui/Theme.jsx';
import { HomeStyle, useHomeStyle } from './discovery/HomeStyle.jsx';
import { SongActions, SongMenu, SongOptions } from './library/SongMenu.jsx';
import { useLyricLibrary } from './lyrics/lyric-library.jsx';
import { getMany } from 'idb-keyval';
const ListStudio = onDemand(() => import('./library/ListStudio.jsx'), 'ListStudio');
import { Icon, clock, Cover, Range, Progress } from './ui/Controls.jsx';
import { request } from './state/client.mjs';
import { onDemand } from './ui/AsyncView.jsx';
import { pushRecent, recentTracks, restoreRecent } from './state/recent.mjs';
import { remember } from '../shared/playback/playback.mjs';
import { observeRuntime } from '../shared/runtime.mjs';
observeRuntime();
const Editor = onDemand(() => import('./library/MediaEditor.jsx'), 'Editor');
const Complete = onDemand(() => import('./library/MediaEditor.jsx'), 'Complete');
const Stage = onDemand(() => import('./player/Stage.jsx'), 'Stage');
const DownloadSheet = onDemand(
  () => import('./downloads/DownloadSheet.jsx'),
  'DownloadSheet',
);
const DownloadCenter = onDemand(
  () => import('./downloads/DownloadCenter.jsx'),
  'DownloadCenter',
);
const PlaylistPanel = onDemand(
  () => import('./library/PlaylistPanel.jsx'),
  'PlaylistPanel',
);
const RadioPage = onDemand(() => import('./discovery/Radio.jsx'), 'RadioPage');
const SmartLibrary = onDemand(
  () => import('./library/SmartLibrary.jsx'),
  'SmartLibrary',
);
const SongTags = onDemand(() => import('./library/SmartLibrary.jsx'), 'SongTags');
const Settings = onDemand(() => import('./settings/Settings.jsx'), 'Settings');
import { useTimedLyrics } from './library/MusicOptions.jsx';

import { playbackSource } from '../shared/sources/lx-routes.mjs';
import { createTransfers, pendingJob, matchesJob } from '../shared/transfers.mjs';

import { readPref } from '../shared/playback/playback.mjs';
const Explore = onDemand(() => import('./discovery/Explore.jsx'), 'Explore'),
  Hints = onDemand(() => import('./discovery/Explore.jsx'), 'Hints'),
  RemoteLibrary = onDemand(() => import('./discovery/Explore.jsx'), 'RemoteLibrary');
const Studio = onDemand(() => import('./settings/Studio.jsx'), 'Studio');
import { Compass, Cloud } from 'lucide-react';
const NetEaseHome = onDemand(() => import('./discovery/NetEaseHome.jsx'), 'NetEaseHome');

import {
  artistParts,
  sourceLabel,
  playbackLabel,
  sameRecording,
} from '../shared/library/discovery.mjs';
import { qqFrame, lyricSources } from '../shared/library/listening.mjs';

import { SourcePanel, savedStreams, sourceGroup } from './sources/SourcePanel.jsx';
import { SourceIcon } from './sources/SourceIcon.jsx';
import { ArtistLinks } from './discovery/ArtistLinks.jsx';
const Discovery = onDemand(() => import('./discovery/Discovery.jsx'), 'Discovery');

import { useCompanion } from './player/deck-hook.jsx';
import { useDeck } from './player/useDeck.jsx';
const Floating = onDemand(() => import('./player/PlayerPanels.jsx'), 'Floating');
const Queue = onDemand(() => import('./player/Queue.jsx'), 'Queue');
import { ThemeLayer } from './ui/Theme.jsx';
import { Palette } from 'lucide-react';
import { LazyMotion, m, domAnimation, useReducedMotion } from 'motion/react';
import React, { useState, useRef, useEffect } from 'react';
import { qualityText } from './sources/quality-text.mjs';
const Organizer = onDemand(() => import('./library/Organizer.jsx'), 'Organizer');
import { createRoot } from 'react-dom/client';
import { useQuery } from '@tanstack/react-query';
import { useStore } from 'zustand';
import { queryClient, lyricsQuery } from './state/queries.mjs';

import { LibraryRows } from './library/LibraryRows.jsx';

import {
  SlidersHorizontal,
  ListEnd,
  Link2,
  Download,
  Tags,
  WandSparkles,
  House,
  Library,
  Heart,
  Clock3,
  Plus,
  Settings2,
  Search,
  FolderPlus,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  ListMusic,
  Volume2,
  VolumeX,
  X,
  Music2,
  ListPlus,
  RefreshCw,
  Globe,
  Check,
  Trash2,
  Upload,
  SquarePen,
  ChevronDown,
  ChevronUp,
} from 'lucide-react';

import {
  PanelLeftClose,
  PanelLeftOpen,
  Menu,
  Radio,
  SlidersHorizontal as SmartIcon,
} from 'lucide-react';
const LibraryViews = onDemand(
    () => import('./library/CatalogViews.jsx'),
    'LibraryViews',
  ),
  BatchButton = onDemand(() => import('./library/CatalogViews.jsx'), 'BatchButton');
const navigation = [
  ['home', '首页', House],
  ['explore', '发现音乐', Compass],
  ['radio', '私人 FM', Radio],
  ['library', '本地音乐', Library],
  ['smart', '智能歌单', SmartIcon],
  ['remote', '远程曲库', Cloud],
  ['likes', '我喜欢的', Heart],
  ['history', '最近播放', Clock3],
  ['downloads', '下载管理', Download],
  ['studio', '音乐工具', SlidersHorizontal],
];

import { SearchTrack, useLocalSearch } from './search/LocalSearch.jsx';

const [Commands, Info, Snapshots, HomeOrder] = [
  'Commands',
  'Info',
  'Snapshots',
  'HomeOrder',
].map((n) => onDemand(() => import('./settings/PlusPanel.jsx'), n));
function App({ initial }) {
  const reduced = useReducedMotion();
  const [compact, collapse] = useState(() => readPref('compact', false));
  const [db, setDB] = useState(initial);
  const [tags, tagSongs] = useState(() => readPref('tags', {}));
  function onTags(next) {
    try {
      localStorage.setItem('km.tags', JSON.stringify(next));
      tagSongs(next);
      return true;
    } catch {
      say('浏览器存储空间不足');
      return false;
    }
  }
  useEffect(() => {
    if (readPref('watch', false))
      import('./state/watch.mjs')
        .then((m) => m.checkArtists(false, say))
        .catch(() => {});
  }, []);
  const [seedTrack, seedRadio] = useState(null),
    [roam, setRoam] = useState(null);
  const [page, setPage] = useState(() =>
    location.hash === '#discover'
      ? 'explore'
      : location.hash === '#webdav'
        ? 'remote'
        : 'home',
  );
  const [browseId, resetBrowse] = useState(0);
  const [hints, setHints] = useState(false);
  const [entry, setEntry] = useState(null);
  const [searchInput, typeQuery] = useState('');
  const query = searchInput.trim();
  const [composing, setComposing] = useState(false);
  const [onlineTerm, submitSearch] = useState('');
  const setQuery = React.useCallback((value) => {
    document.querySelector('main')?.scrollTo(0, 0);
    typeQuery(value);
    if (!value) setComposing(false);
    submitSearch((prev) => (prev === value.trim() ? prev : ''));
  }, []);
  function searchArtist(name) {
    modal(null);
    setComposing(false);
    setQuery(name);
    submitSearch(name);
  }
  const canSearch = query.length > 0 && query.length <= 120;
  useEffect(() => {
    if (!canSearch || composing || onlineTerm === query) return;
    const job = setTimeout(() => submitSearch(query), 550);
    return () => clearTimeout(job);
  }, [query, onlineTerm, canSearch, composing]);

  const [preferences, setPreferences] = useState({ section: '常规' });
  const [backupBusy, lockBackup] = useState(false);
  const [stage, showStage] = useState(false);
  const { dialog, modal, top, events } = useWorkspace(stage);
  function collapseTools(restore = true) {
    modal(null);
    if (restore && dialog)
      requestAnimationFrame(() => {
        if (!dialog.bottom)
          document.querySelector('main')?.scrollTo(0, dialog.scroll);
        dialog.trigger?.closest('button')?.focus({ preventScroll: true });
      });
  }
  const [revision, bump] = useState(0);
  function closeStage() {
    modal(null);
    showStage(false);
    if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
  }
  function updateTracks(items) {
    bump((x) => x + 1);
    const map = new Map(items.map((t) => [t.id, t]));
    setDB((old) => ({
      ...old,
      tracks: old.tracks.map((t) => map.get(t.id) || t),
    }));
  }
  function patch(song) {
    updateTracks([song]);
  }
  function edit(song, kind = 'lyrics') {
    modal({ type: '匹配歌词与封面', song, kind });
  }
  const [toast, setToast] = useState('');
  const [recovery, notice] = useState(initial.databaseRecovery);
  const [sort, setSort] = useState('最新导入');
  const [name, setName] = useState('');
  const [busy, setBusy] = useState('');
  const [streams, updateStreams] = useState(savedStreams);
  const [recent, setRecent] = useState(() =>
    restoreRecent(readPref('recent', [])),
  );
  function noteStart(song) {
    const list = pushRecent(recent, song);
    if (list !== recent) {
      setRecent(list);
      remember(
        'recent',
        list.map((t) => (t.online ? t : t.id)),
      );
    }
  }
  const byId = React.useMemo(
    () =>
      new Map(
        [
          ...recent.filter((t) => t.online),
          ...db.tracks,
          ...(db.savedOnline || []),
          ...streams,
        ].map((t) => [t.id, t]),
      ),
    [db.tracks, db.savedOnline, streams, recent],
  );
  const sync = useListSync(db.lists, byId, act);
  const played = React.useMemo(
    () => recentTracks(recent, db.history, byId),
    [recent, db.history, byId],
  );
  const trackById = (id) => byId.get(id);
  const expand = (ids) => ids.map(trackById).filter(Boolean);
  const own = React.useMemo(
    () =>
      db.tracks.filter((t) => t.demo == null).sort((a, b) => b.date - a.date),
    [db.tracks],
  );
  const main = own;
  const isHome = page === 'home' && !query;
  const [inList, filterList] = useState(''),
    [customArt, setArt] = useState({});
  useEffect(() => filterList(''), [page]);
  const listKey = db.lists.map((l) => l.id).join(',');
  useEffect(() => {
    let live = true;
    const ids = db.lists.map((l) => l.id);
    if (ids.length)
      getMany(ids.map((i) => 'list-art:' + i))
        .then((urls) => {
          if (live) setArt(Object.fromEntries(ids.map((i, k) => [i, urls[k]])));
        })
        .catch(() => {});
    return () => {
      live = false;
    };
  }, [listKey]);
  const list = db.lists.find((l) => l.id === page);
  const title = query
    ? '本地搜索结果'
    : list?.name || navigation.find((n) => n[0] === page)?.[1] || '本地音乐';
  const [likesKind, chooseKind] = useState('全部');
  const [view, selectView] = useState('tracks'),
    [subset, setSubset] = useState(null);
  const browsing = page === 'library' && !query;
  const localMatches = useLocalSearch(db.tracks, query);
  let songs = query
    ? localMatches
    : list
      ? expand(list.ids).filter((t) =>
          [t.title, t.artist, t.album]
            .join(' ')
            .toLowerCase()
            .includes(inList.toLowerCase()),
        )
      : page === 'likes'
        ? favoriteFilter(expand(db.likes), inList, likesKind, tags)
        : page === 'history'
          ? played
          : own;
  if (browsing && subset)
    songs = subset.map((id) => byId.get(id)).filter(Boolean);
  if (page === 'library' && sort !== '最新导入')
    songs = [...songs].sort((a, b) =>
      a[sort === '歌名' ? 'title' : 'artist'].localeCompare(
        b[sort === '歌名' ? 'title' : 'artist'],
        'zh-CN',
      ),
    );
  const timer = useRef();
  const search = useRef();
  const input = useRef();
  const dragging = useRef(0);
  const [drop, setDrop] = useState(false);
  function say(message) {
    clearTimeout(timer.current);
    setToast(message);
    timer.current = setTimeout(() => setToast(''), 3200);
  }
  function go(p, section = '常规', platform) {
    if (backupBusy) return;
    if (p === 'settings') {
      if (stage) closeStage();
      setMini(false);
      setQueueOpen(false);
      setPreferences({ section, platform });
    }

    seedRadio(null);
    setTool('');
    setQuery('');
    if (p !== page) {
      selectView('tracks');
      setSubset(null);
    }
    setPage(p);
    if (p === 'explore') resetBrowse((n) => n + 1);
    const hash =
      p === 'explore' ? '#discover' : p === 'remote' ? '#webdav' : '';
    if (location.hash !== hash)
      window.history.replaceState(
        null,
        '',
        location.pathname + location.search + hash,
      );
    setEntry(null);
    setHints(false);
    modal(null);
    document.querySelector('main')?.scrollTo(0, 0);
  }
  async function act(op, id, extra = {}) {
    try {
      const saved = await request('/action', { op, id, ...extra });
      setDB((old) => ({ ...old, ...saved }));
      return saved;
    } catch (e) {
      say(e.message);
    }
  }
  async function scan() {
    try {
      setBusy('扫描中…');
      const b = await request('/scan', {});
      setDB(b);
      bump((x) => x + 1);
      say(
        '曲库已更新 · ' +
          b.tracks.filter((t) => t.demo == null).length +
          ' 首本地歌曲',
      );
    } catch (e) {
      say(e.message);
    } finally {
      setBusy('');
    }
  }
  async function upload(selected) {
    if (!selected.length || busy) return;
    let count = 0,
      err = '';
    let processed = 0;
    for (const file of selected) {
      setBusy('导入中 ' + ++processed + ' / ' + selected.length);
      try {
        const r = await fetch('/upload', {
          method: 'POST',
          headers: {
            'X-King': '1',
            'X-Filename': encodeURIComponent(file.name),
          },
          body: file,
        });
        if (!r.ok) throw new Error((await r.json()).error);
        count++;
      } catch (e) {
        err = e.message;
      }
    }
    try {
      if (count) {
        setDB(await request('/library'));
        bump((x) => x + 1);
      }
    } catch {
      say('导入完成，点击右上角刷新曲库即可查看');
      return;
    } finally {
      setBusy('');
    }
    go('library');
    say(
      '已导入 ' +
        count +
        ' 个文件' +
        (err ? '，跳过 ' + (selected.length - count) + ' 个 · ' + err : ''),
    );
  }
  const [qqTrack, setQQ] = useState(null);
  const [queueOpen, setQueueOpen] = useState(false);
  const queueButton = useRef(null);
  useEffect(() => {
    if (qqTrack) setQueueOpen(false);
  }, [qqTrack]);
  const p = useDeck({
    queueOpen,
    setQueueOpen,
    frameActive: !!qqTrack,
    request,
    byId,
    main,
    act,
    history: db.history,
    noteStart,
    restoreQueue: (items) =>
      updateStreams((old) => [
        ...old,
        ...items.filter((t) => t.online && !old.some((v) => v.id === t.id)),
      ]),
    dialog,
    stage,
    closeStage,
    showStage,
    modal,
    search,
    setQuery,
    say,
  });
  const {
    current,
    mode,
    repeat,
    playing,
    volume,
    setVolume,
    random,
    shuffle,
    playClock,
    duration,
    toggle,
    skip,
    start,
    seek,
  } = p;
  useEffect(() => {
    if (playing) setQQ(null);
  }, [playing]);
  // The queue owns a copy so removing the last saved reference cannot stop playback.
  useEffect(() => {
    const queued = [...new Set([...p.queueSongs, current])].filter(
      (t) => t.online,
    );
    updateStreams((old) =>
      old.length === queued.length && old.every((t, i) => t === queued[i])
        ? old
        : queued,
    );
  }, [p.queueSongs, current]);
  const audible = p.route || current;
  const now = React.useMemo(
    () => nowPlaying(p, qqTrack),
    [current, p.route, playing, p.switching, p.hasStarted, qqTrack],
  );
  const sourceName = playbackLabel(audible);
  const [precise, setPrecise] = useState(
    () => localStorage.kmWordLyrics !== 'off',
  );
  const otherLyrics = lyricSources(audible, current);
  const [nativeLyrics, setNativeLyrics] = useState(false);
  const lyrics = useQuery(
    {
      ...lyricsQuery(request, audible.id, db.online, revision, otherLyrics),
      enabled: !current.empty && !!(stage || p.pip || nativeLyrics),
    },
    queryClient,
  );
  const timedLyrics = useTimedLyrics(
    request,
    audible,
    otherLyrics,
    lyrics.data,
    !current.empty && precise && !!(stage || p.pip || nativeLyrics),
    revision,
  );
  const libraryLyrics = useLyricLibrary(
    audible,
    !current.empty && !!(stage || p.pip || nativeLyrics),
    timedLyrics.best,
    lyrics.data,
    timedLyrics.versions,
    revision,
  );
  const activeLyrics = libraryLyrics.data;
  useCompanion(
    p,
    db,
    setDB,
    activeLyrics?.lines,
    playSong,
    setNativeLyrics,
    libraryLyrics.offset,
  );
  const openSources = (group, errors) =>
    modal({ type: '播放来源', group, errors });
  function playSong(t, list) {
    if (!t) return;
    if (
      t.id === current.id &&
      playing &&
      !(t.accountChoice && !p.route?.accountPlaying)
    ) {
      toggle();
      modal(null);
      return;
    }
    if (p.songQueue === 'list' && list?.length) {
      playImported(list, t);
      return;
    }
    setQQ(null);
    if (t.online) cacheStream(t);
    p.playOne(t);
    modal(null);
  }
  function cacheStream(t) {
    updateStreams((old) => [...old.filter((x) => x.id !== t.id), t]);
  }
  function chooseSource(t, action, list) {
    if (!t.online && t.key === 'qq' && qqFrame(t.playerId)) {
      p.pauseForFrame();
      closeStage();
      setQQ(t);
      modal(null);
      return;
    }
    if (action === 'play') return playSong(t, list);
    if (t.online) cacheStream(t);
    p.enqueue(t, action === 'next');
    modal(null);
  }
  function openImport(initial) {
    modal({ type: '导入歌单', initial });
  }
  function beginRadio(pool) {
    const initial = pool.slice(0, 20);
    if (!initial.length) return;
    playImported(initial);
    setRoam({ initial: initial.map((t) => t.id), rest: pool.slice(20) });
  }
  useEffect(() => {
    if (!roam) return;
    if (p.queue.join('|') !== roam.initial.join('|')) {
      setRoam(null);
      return;
    }
    if (!playing || p.queue.indexOf(current.id) < p.queue.length - 3) return;
    const batch = roam.rest.slice(0, 15);
    if (!batch.length) {
      setRoam(null);
      return;
    }
    const ids = [...p.queue, ...batch.map((t) => t.id)];
    updateStreams((old) => [...old, ...batch.filter((t) => t.online)]);
    p.setQueue(ids);
    setRoam({ initial: ids, rest: roam.rest.slice(15) });
  }, [roam, p.queue, current.id, playing]);
  function playImported(items, first = items[0]) {
    setRoam(null);
    if (!items.length) return;
    setQQ(null);
    updateStreams(items.filter((t) => t.online));
    start(first, items);
    modal(null);
  }
  async function saveImport(name, tracks) {
    const result = await act('import', null, {
      name,
      items: tracks.map((t) => (t.online ? t : t.id)),
    });
    if (result) {
      go(result.lists.at(-1).id);
      say('已导入 ' + result.lists.at(-1).ids.length + ' 首歌曲');
    }
  }
  const openPlayer = () => go('settings', '播放设置');
  const saveSong = (op, t, extra = {}) =>
    act(op, t?.id, { ...extra, ...(t?.online ? { song: t } : {}) });
  const like = (t) => (
    <Icon
      label={db.likes.includes(t.id) ? '取消喜欢' : '喜欢'}
      icon={Heart}
      className={db.likes.includes(t.id) ? 'accent' : ''}
      fill={db.likes.includes(t.id)}
      aria-pressed={db.likes.includes(t.id)}
      onClick={() => saveSong('like', t)}
    />
  );
  const newList = (back) => {
    setName('');
    modal({ type: '新建歌单', back });
  };
  const add = (t) => modal({ type: '添加到歌单', song: t });
  const [manager] = useState(() =>
    initial.jobsVersion
      ? jobClient(request, say, async () => {
          const fresh = await request('/library');
          setDB(fresh);
        })
      : createTransfers({
          assign: (id, listId) => act('add', id, { listId }),
          request,
          auto: readPref('downloadFill', true),
          notify: say,
          onTrack(track) {
            queryClient.invalidateQueries({ queryKey: ['lyrics', track.id] });
            setDB((old) => ({
              ...old,
              tracks: [track, ...old.tracks.filter((x) => x.id !== track.id)],
            }));
          },
        }),
  );
  useEffect(() => manager.start?.(), [manager]);
  const downloads = useStore(manager.store, (s) => s.jobs);
  const pending = downloads.filter(pendingJob);

  function openDownload(song, group) {
    modal({
      type: '下载歌曲',
      song,
      group: group || (song.online ? sourceGroup(song, own) : null),
      lines: stage && audible.id === song.id ? activeLyrics?.lines : null,
    });
  }
  function downloadControl(t) {
    if (!t?.online || !t.downloadBytes || t.via) return null;
    const saved = own.some((x) => sameRecording(x, t));
    const job = pending.find((j) => matchesJob(j, t));
    const label = saved
      ? '已在曲库'
      : job
        ? job.state === 'waiting'
          ? '排队中'
          : job.state === 'saving'
            ? Math.min(99, Math.floor((100 * (job.bytes || 0)) / job.total)) +
              '%'
            : '检查中…'
        : '下载到曲库';
    const detail =
      sourceLabel(t.key) +
      ' · ' +
      (t.key === 'qq' ? 'M4A' : 'MP3') +
      ' · ' +
      (t.downloadBytes / 1048576).toFixed(1) +
      ' MB';
    return (
      <button
        className="discSave"
        disabled={saved || !!job}
        aria-label={[label, sourceLabel(t.key), t.title, t.artist].join(' ')}
        title={label + ' · ' + detail}
        onClick={() => manager.add([t])}
      >
        {saved ? (
          <Check size={13} />
        ) : job ? (
          <RefreshCw className="discSpin" size={13} />
        ) : (
          <Download size={13} />
        )}
        {label}
      </button>
    );
  }
  const collectionControls = (t) => (
    <>
      {like(t)}
      <Icon label="添加到歌单" icon={ListPlus} onClick={() => add(t)} />
    </>
  );
  function enqueue(items, skipped) {
    manager.add(items);
    go('downloads');
    if (skipped) say('已跳过 ' + skipped + ' 首本地、重复或暂不支持下载的歌曲');
  }
  const browseProps = {
    enqueue,
    collections:
      page === 'explore' || query
        ? [expand(db.likes), ...db.lists.map((l) => expand(l.ids)), own]
        : [],
    request,
    say,
    current,
    playing,
    play: playImported,
    playSong,
    toggle,
    clock,
    like,
    search: searchArtist,
    Cover,
    own,
    save: saveImport,
  };
  const importBtn = (
    <button
      className="primary import"
      disabled={!!busy}
      onClick={() => modal({ type: '导入音乐' })}
    >
      <FolderPlus size={17} />
      {busy || '导入音乐'}
    </button>
  );
  const [prefs, writePrefs] = useState(() => readPref('workspace', {}));
  const change = (patch) =>
    writePrefs((old) => {
      const next = { ...old, ...patch };
      remember('workspace', next);
      return next;
    });
  const nav = [...navigation].sort(([a], [b]) => {
    const idx = (k) =>
      prefs.order?.includes(k) ? prefs.order.indexOf(k) : 100;
    return idx(a) - idx(b);
  });
  const trackGesture = useSwipe((dir) => skip(dir));
  const [mini, setMini] = useState(false),
    [picked, pickRows] = useState([]),
    [tool, setTool] = useState(''),
    [batchMode, multi] = useState(false);
  const tab = (name) => {
    go('studio');
    setTool(name);
  };
  useEffect(() => {
    pickRows([]);
    multi(false);
  }, [page, query]);
  useEffect(() => {
    function key(e) {
      if (
        (e.ctrlKey || e.metaKey) &&
        e.code === 'KeyK' &&
        !e.isComposing &&
        !document.querySelector('[data-lyric-lab]')
      ) {
        e.preventDefault();
        if (!backupBusy) modal({ type: '快捷命令' });
      }
    }
    document.addEventListener('keydown', key);
    return () => document.removeEventListener('keydown', key);
  }, [dialog, backupBusy]);
  function batchAdd(target, ids) {
    const list = db.lists.find((l) => l.id === target);
    if (!list) return;
    const next = [...new Set([...list.ids, ...ids])],
      items = next.map((id) => (byId.get(id)?.online ? byId.get(id) : id));
    act('revise', null, { listId: list.id, base: list.ids, items }).then(
      (v) => {
        if (v) {
          say('已添加 ' + (next.length - list.ids.length) + ' 首');
          pickRows([]);
          modal(null);
        }
      },
    );
  }
  function load(items) {
    updateStreams((old) => [
      ...old,
      ...items.filter((t) => t.online && !old.some((v) => v.id === t.id)),
    ]);
    p.setQueue(items.map((t) => t.id));
  }
  function togglePick(t) {
    pickRows((prev) =>
      prev.includes(t.id) ? prev.filter((id) => id !== t.id) : [...prev, t.id],
    );
  }
  const bulk = (items) => (
    <div className="kmTools plusBatch">
      <button
        className="kmPill"
        onClick={() => {
          multi(!batchMode);
          pickRows([]);
        }}
      >
        {batchMode ? '退出多选' : '多选'}
      </button>
      {(batchMode || picked.length > 0) && (
        <>
          <button
            onClick={() =>
              pickRows(items.filter((t) => t.demo == null).map((t) => t.id))
            }
          >
            全选 · {picked.length}
          </button>
          <button
            disabled={!picked.length}
            onClick={() => modal({ type: '批量操作' })}
          >
            批量操作
          </button>
          <small>可拖入左侧歌单</small>
        </>
      )}
    </div>
  );
  const renderSongOptions = (item) => (
    <>
      {' '}
      <button onClick={() => modal({ type: '歌曲详情', song: item.song })}>
        <Search />
        歌曲详情
      </button>
      <button onClick={() => add(item.song)}>
        <ListPlus />
        添加到歌单
      </button>
      <button
        onClick={() => {
          chooseSource(item.song, 'next');
        }}
      >
        <ListEnd />
        下一首播放
      </button>
      <button
        onClick={() => {
          chooseSource(item.song, 'queue');
        }}
      >
        <ListMusic />
        加入播放队列
      </button>
      {item.song.key !== 'webdav' && (
        <button onClick={() => openDownload(item.song)}>
          <Download />
          下载歌曲
        </button>
      )}
      {item.song.key !== 'webdav' &&
        artistParts(item.song.artist)
          .filter((a) => a.name)
          .slice(0, 4)
          .map(({ name }, i) => (
            <button
              key={i}
              onClick={() => {
                go('explore');
                setEntry({ op: 'lookup', name });
              }}
            >
              <Search />
              歌手主页 · {name}
            </button>
          ))}
      {item.song.key !== 'webdav' && (
        <button
          onClick={() => {
            go('radio');
            seedRadio(item.song);
          }}
        >
          <Radio />
          听相似歌曲
        </button>
      )}
      {item.muteArtist &&
        artistParts(item.song.artist)
          .filter((a) => a.name)
          .map((x, i) => (
            <button key={i} onClick={() => item.muteArtist(x.name)}>
              <X />
              不再推荐 · {x.name}
            </button>
          ))}
      {item.kind === 'radio' && (
        <button onClick={item.dismiss}>
          <X />
          不再向我推荐这首歌
        </button>
      )}
      {!item.song.online && item.song.demo == null && (
        <button onClick={() => modal({ type: '歌曲标签', song: item.song })}>
          <Tags />
          歌曲标签 {tags[item.song.id]?.join(' · ')}
        </button>
      )}
      {!item.song.online && item.song.demo == null && !!db.catalogVersion && (
        <button onClick={() => modal({ type: '歌曲管理', song: item.song })}>
          <SquarePen />
          编辑歌曲信息
        </button>
      )}
      {!item.song.online && item.song.demo == null && !!db.mediaVersion && (
        <button onClick={() => edit(item.song)}>
          <SquarePen />
          匹配歌词与封面
        </button>
      )}
      {item.song.online && item.song.key !== 'webdav' && (
        <button onClick={() => openSources(sourceGroup(item.song, own))}>
          <Globe />
          切换播放来源
        </button>
      )}
      {list &&
        !query &&
        !item.kind &&
        [-1, 1].map((delta) => {
          const index = songs.findIndex((t) => t.id === item.song.id);
          const target = songs[index + delta];
          if (index < 0 || !target) return null;
          return (
            <button
              key={delta}
              onClick={async () => {
                if (
                  await act('move', item.song.id, {
                    listId: page,
                    to: target.id,
                  })
                )
                  modal(null);
              }}
            >
              {delta < 0 ? <ChevronUp /> : <ChevronDown />}
              {delta < 0 ? '上移一首' : '下移一首'}
            </button>
          );
        })}
      {list && !query && !item.kind && (
        <button
          className="kmOptionRemove"
          onClick={() => {
            act('remove', item.song.id, { listId: page });
            modal(null);
          }}
        >
          <Trash2 />
          从歌单移除
        </button>
      )}
    </>
  );
  const rows = (items, kind = '', onArtist = query ? searchArtist : null) => {
    const Track = onArtist ? SearchTrack : 'button';
    const selected = now.find(items);
    return (
      <LibraryRows items={items}>
        {(t, i) => (
          <SongMenu song={t} key={t.id} list={items}>
            <div
              draggable={t.demo == null}
              data-picked={picked.includes(t.id)}
              onContextMenuCapture={(e) => {
                if (picked.length && picked.includes(t.id)) {
                  e.preventDefault();
                  e.stopPropagation();
                  modal({ type: '批量操作' });
                }
              }}
              onClickCapture={(e) => {
                if (e.target.closest('.kmSongOptions,.kmInline')) return;
                if ((batchMode || e.ctrlKey || e.metaKey) && t.demo == null) {
                  e.preventDefault();
                  e.stopPropagation();
                  togglePick(t);
                }
              }}
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  'application/x-king-pick',
                  JSON.stringify(picked.includes(t.id) ? picked : [t.id]),
                );
                if (list && !query)
                  e.dataTransfer.setData('application/x-king-track', t.id);
              }}
              onDrop={(e) => {
                const id = e.dataTransfer.getData('application/x-king-track');
                if (list && id && list.ids.includes(id)) {
                  e.stopPropagation();
                  e.preventDefault();
                  if (id !== t.id)
                    act('move', id, { listId: list.id, to: t.id });
                }
              }}
              {...(i === selected && now.attrs)}
              className={'row ' + (i === selected ? 'chosen' : '')}
              key={t.id}
            >
              <Track
                className="track"
                aria-label={
                  onArtist
                    ? (current.id === t.id && playing ? '暂停 ' : '播放 ') +
                      t.title +
                      ' ' +
                      t.artist
                    : undefined
                }
                onClick={() => {
                  playSong(t, items);
                  if (kind === 'queue') modal(null);
                }}
              >
                <span className="number">{String(i + 1).padStart(2, '0')}</span>
                <Cover song={t} />
                <span className="meta">
                  <TrackTitle active={i === selected}>
                    <strong>{t.title}</strong>
                  </TrackTitle>
                  <small>
                    {onArtist ? (
                      <ArtistLinks artist={t.artist} onSearch={onArtist} />
                    ) : (
                      t.artist
                    )}
                    {t.online
                      ? ' · ' + playbackLabel(t)
                      : tags[t.id]?.length
                        ? ' · ' + tags[t.id].join(' / ')
                        : ''}
                  </small>
                </span>
              </Track>
              <span className="album">
                <span className="plusAlbum">{t.album}</span>
                <span className="plusQuick">
                  <button onClick={() => chooseSource(t, 'next')}>
                    下一首播放
                  </button>
                  <button onClick={() => modal({ type: '歌曲详情', song: t })}>
                    详情
                  </button>
                </span>
              </span>
              <span
                className="format"
                title={t.online ? t.format : qualityText(t, true)}
              >
                {t.online ? '在线' : t.format}
              </span>
              {like(t)}
              <span className="time">
                {t.duration
                  ? clock(t.duration)
                  : current.id === t.id && duration
                    ? clock(duration)
                    : '—'}
              </span>
              <SongOptions song={t} kind={kind} />
            </div>
          </SongMenu>
        )}
      </LibraryRows>
    );
  };
  return (
    <SongActions.Provider
      value={{
        now,
        active: current.id,
        playing,
        likes: db.likes,
        choose: chooseSource,
        like: (t) => saveSong('like', t),
        add,
        info: (song) => modal({ type: '歌曲详情', song }),
        artist: searchArtist,
        profile: (name) => {
          go('explore');
          setEntry({ op: 'lookup', name });
        },
        similar: (t) => {
          go('radio');
          seedRadio(t);
        },
        options: renderSongOptions,
      }}
    >
      <div
        {...events}
        data-compact={compact}
        data-font-family={prefs.font}
        data-density={prefs.space}
        data-skin={prefs.theme}
        data-mini={mini && !stage && !qqTrack}
        className={
          queueOpen && !qqTrack && !stage ? 'shell withQueue' : 'shell'
        }
        onDragEnter={(e) => {
          if (e.dataTransfer.types.includes('Files')) {
            dragging.current++;
            setDrop(true);
          }
        }}
        onDragOver={(e) => e.preventDefault()}
        onDragLeave={() => {
          if (--dragging.current <= 0) {
            dragging.current = 0;
            setDrop(false);
          }
        }}
        onDrop={(e) => {
          e.preventDefault();
          dragging.current = 0;
          setDrop(false);
          upload(Array.from(e.dataTransfer.files));
        }}
      >
        <input
          type="file"
          hidden
          multiple
          ref={input}
          accept=".mp3,.flac,.wav,.m4a,.aac,.ogg,.opus,.oga,.weba,.lrc"
          onChange={(e) => {
            upload(Array.from(e.target.files));
            e.target.value = '';
          }}
        />
        <ThemeLayer track={audible?.cover ? audible : current} />
        <aside inert={stage || backupBusy}>
          <button className="brand" onClick={() => go('home')}>
            <svg
              className="vMark"
              aria-hidden="true"
              width="36"
              height="36"
              viewBox="0 0 40 40"
            >
              <path
                fill="none"
                stroke="var(--mint)"
                strokeWidth="5.2"
                strokeLinecap="round"
                transform="translate(3 1) skewX(-9)"
                d="M5 14v10M12.5 8v22M20 14v21M27.5 4v26M35 12v12"
              />
            </svg>
            KingMusic
          </button>
          <nav>
            {nav
              .filter(([k]) => !prefs.hidden?.includes(k))
              .map(([key, text, Glyph]) => (
                <button
                  key={key}
                  aria-label={text}
                  title={text}
                  className={key === page && !query ? 'selected' : ''}
                  onClick={() => go(key)}
                >
                  <Glyph size={20} />
                  <span>{text}</span>
                  {key === 'downloads' && pending.length > 0 && (
                    <small className="dlBadge">{pending.length}</small>
                  )}
                </button>
              ))}
          </nav>
          <div className="divider" />
          <div className="listHeader">
            <span>我的歌单</span>
            {!!db.lists.length && (
              <Icon
                className="mixImportIcon"
                label="整理歌单"
                icon={FolderPlus}
                size={17}
                onClick={() => modal({ type: '整理歌单' })}
              />
            )}
            <Icon
              className="mixImportIcon"
              label="导入在线歌单"
              icon={Download}
              size={17}
              onClick={() => openImport()}
            />
            <Icon
              label="新建歌单"
              icon={Plus}
              size={18}
              onClick={() => newList()}
            />
          </div>
          <div className="lists">
            <ListGroups lists={db.lists}>
              {(x) => (
                <button
                  key={x.id}
                  title={x.name}
                  onDrop={(e) => {
                    const value = e.dataTransfer.getData(
                      'application/x-king-pick',
                    );
                    if (!value) return;
                    e.preventDefault();
                    e.stopPropagation();
                    try {
                      const ids = JSON.parse(value);
                      if (Array.isArray(ids) && ids.every((id) => byId.has(id)))
                        batchAdd(x.id, ids);
                    } catch {}
                  }}
                  className={page === x.id && !query ? 'selected' : ''}
                  onClick={() => go(x.id)}
                >
                  {customArt[x.id] ? (
                    <img className="kmMixThumb" alt="" src={customArt[x.id]} />
                  ) : expand(x.ids.slice(0, 12)).some((t) => t.cover) ? (
                    <i className="kmCollage">
                      {expand(x.ids.slice(0, 12))
                        .filter((t) => t.cover)
                        .slice(0, 4)
                        .map((t) => (
                          <img key={t.id} src={t.cover} loading="lazy" alt="" />
                        ))}
                    </i>
                  ) : (
                    <ListMusic size={18} />
                  )}
                  <span>
                    {x.pinned ? '↑ ' : ''}
                    {x.pinned && x.folder ? x.folder + ' / ' : ''}
                    {x.name}
                  </span>
                </button>
              )}
            </ListGroups>
            {!db.lists.length && (
              <button className="create" onClick={() => newList()}>
                <Plus size={17} />
                <span>创建歌单</span>
              </button>
            )}
          </div>
          <div className="asideEnd">
            {!!db.catalogVersion && (
              <button
                title="歌曲管理"
                onClick={() => modal({ type: '歌曲管理' })}
              >
                <Tags size={19} />
                <span>歌曲管理</span>
              </button>
            )}
            {db.mediaVersion && (
              <button
                title="曲库补全"
                onClick={() => modal({ type: '曲库补全' })}
              >
                <WandSparkles size={19} />
                <span>曲库补全</span>
              </button>
            )}
            <button
              title="设置"
              className={page === 'settings' && !query ? 'selected' : ''}
              onClick={() => go('settings')}
            >
              <Settings2 size={19} />
              <span>设置</span>
            </button>
          </div>
        </aside>
        <main inert={stage}>
          <div className="content">
            <header
              inert={backupBusy}
              onFocusCapture={(e) => {
                if (e.target === search.current && dialog) modal(null);
              }}
            >
              <button
                className="kmCompact icon"
                title={compact ? '展开侧栏' : '收起侧栏'}
                onClick={() => {
                  collapse(!compact);
                  localStorage.setItem('km.compact', JSON.stringify(!compact));
                }}
              >
                {compact ? (
                  <PanelLeftOpen size={19} />
                ) : (
                  <PanelLeftClose size={19} />
                )}
              </button>
              <button
                className="kmMobileMenu icon"
                aria-label="打开导航"
                onClick={() => modal({ type: '导航' })}
              >
                <Menu size={21} />
              </button>
              <div
                className="search kmSearch"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget))
                    setHints(false);
                }}
              >
                {hints && (
                  <Hints
                    key={query ? 'typed' : 'empty'}
                    show={
                      hints && !composing && (!query || query === onlineTerm)
                    }
                    term={query}
                    request={request}
                    search={(name) => {
                      setHints(false);
                      searchArtist(name);
                      search.current?.blur();
                    }}
                    detail={(body) => {
                      go('explore');
                      setEntry(body);
                      search.current?.blur();
                    }}
                  />
                )}
                <Search size={18} />
                <input
                  ref={search}
                  onFocus={() => setHints(true)}
                  onClick={() => setHints(true)}
                  type="text"
                  value={searchInput}
                  placeholder="搜索歌曲、歌手、专辑或歌单"
                  onCompositionStart={() => setComposing(true)}
                  onCompositionEnd={(e) => {
                    setComposing(false);
                    setQuery(e.currentTarget.value);
                  }}
                  onChange={(e) => {
                    setHints(true);
                    setQuery(e.target.value);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape' && hints) {
                      setHints(false);
                      e.stopPropagation();
                      return;
                    }
                    if (
                      e.key === 'Enter' &&
                      !composing &&
                      !e.nativeEvent.isComposing &&
                      e.keyCode !== 229
                    ) {
                      e.preventDefault();
                      setHints(false);
                      if (query.startsWith('>')) {
                        modal({ type: '快捷命令', initial: query.slice(1) });
                        setQuery('');
                      } else if (canSearch) submitSearch(query);
                      document.querySelector('main')?.scrollTo(0, 0);
                    }
                  }}
                  aria-label="搜索歌曲、歌手、专辑"
                  title="自动搜索本地、国内五平台和社区音源。向 OIAPI 发送关键词与页码，回车立即搜索"
                />
                {searchInput ? (
                  <Icon
                    label="清空搜索"
                    icon={X}
                    size={16}
                    onClick={() => setQuery('')}
                  />
                ) : (
                  <kbd>/</kbd>
                )}
              </div>
              <div className="actions">
                <button
                  className="kmCmd"
                  title="快捷命令 Ctrl + K"
                  aria-label="快捷命令"
                  onClick={() => modal({ type: '快捷命令' })}
                >
                  Ctrl K
                </button>
                {isHome && (
                  <Icon
                    label="首页布局"
                    icon={SmartIcon}
                    size={18}
                    onClick={() => modal({ type: '首页布局' })}
                  />
                )}
                <Icon
                  label="外观主题"
                  icon={Palette}
                  size={19}
                  onClick={() => go('settings', '外观主题')}
                />
                <Icon
                  label="刷新曲库"
                  icon={RefreshCw}
                  disabled={!!busy}
                  size={18}
                  onClick={scan}
                />
                {importBtn}
              </div>
            </header>
            <div className="kmPageSlot" ref={top} />
            <LazyMotion features={domAnimation}>
              <m.div
                key={canSearch ? 'search' : page}
                className="vPage"
                initial={reduced ? false : { opacity: 0.3, y: 7 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
              >
                {page === 'studio' && !query ? (
                  <Studio
                    key={tool}
                    tab={tool}
                    {...{
                      nav,
                      prefs,
                      change,
                      db,
                      byId,
                      p,
                      say,
                      go,
                      own,
                      act,
                      modal,
                      searchArtist,
                      playSong,
                      updateStreams,
                      rows,
                      expand,
                      tags,
                    }}
                    open={(t) => openSources(sourceGroup(t, own))}
                  />
                ) : canSearch ? (
                  <Discovery
                    openDownload={openDownload}
                    browseProps={browseProps}
                    queueOpen={queueOpen}
                    manager={manager}
                    batchDownload={(items) => {
                      manager.add(items);
                      go('downloads');
                    }}
                    downloadControl={downloadControl}
                    p={p}
                    collectionControls={collectionControls}
                    key={query}
                    term={query}
                    enabled={!composing && onlineTerm === query}
                    request={request}
                    own={own}
                    localSongs={songs.filter((t) => t.demo == null)}
                    localRows={(items, quickSearch) =>
                      rows(items, '', quickSearch)
                    }
                    searchArtist={searchArtist}
                    qq={qqTrack}
                    choose={chooseSource}
                    blocked={stage}
                    closeQQ={() => setQQ(null)}
                    Cover={Cover}
                    clock={clock}
                  />
                ) : page === 'radio' && !query ? (
                  <RadioPage
                    key={seedTrack?.id || 'radio'}
                    {...browseProps}
                    likes={expand(db.likes)}
                    history={played}
                    lists={db.lists.map((l) => expand(l.ids))}
                    tags={tags}
                    begin={beginRadio}
                    roam={roam}
                    stop={() => setRoam(null)}
                    initial={seedTrack}
                  />
                ) : page === 'smart' && !query ? (
                  <SmartLibrary
                    {...{ db, own, rows, tags, onTags, say }}
                    save={saveImport}
                    play={playImported}
                  />
                ) : page === 'settings' && !query ? (
                  <Settings
                    syncTracks={(tracks) =>
                      setDB((prev) => ({ ...prev, tracks }))
                    }
                    byId={byId}
                    updateFolders={(scanFolders) =>
                      setDB((prev) => ({ ...prev, scanFolders }))
                    }
                    layout={change}
                    prefs={prefs}
                    select={setPreferences}
                    restored={(next) => {
                      setDB(next);
                      bump((x) => x + 1);
                    }}
                    {...{
                      preferences,
                      backupBusy,
                      lockBackup,
                      chooseSource,
                      playImported,
                      saveImport,
                      say,
                      precise,
                      setPrecise,
                      p,
                      db,
                      own,
                      act,
                      go,
                    }}
                  />
                ) : page === 'explore' && !query ? (
                  <Explore key={browseId} entry={entry} {...browseProps} />
                ) : page === 'remote' && !query ? (
                  <RemoteLibrary {...browseProps} />
                ) : page === 'downloads' && !query ? (
                  <DownloadCenter
                    lists={db.lists}
                    manager={manager}
                    byId={byId}
                    play={chooseSource}
                    p={p}
                    Cover={Cover}
                    search={() => search.current?.focus()}
                  />
                ) : isHome ? (
                  <NetEaseHome
                    request={request}
                    likes={expand(db.likes)}
                    history={played}
                    open={(body) => {
                      go('explore');
                      setEntry(body);
                    }}
                    accounts={() => go('settings', '平台账号', 'netease')}
                    current={current}
                    playing={playing}
                    play={playImported}
                    playSong={playSong}
                    toggle={toggle}
                    clock={clock}
                    like={like}
                    searchArtist={searchArtist}
                  />
                ) : (
                  <section className="view">
                    <div className="sectionTitle">
                      <h2>
                        {title}{' '}
                        <small>
                          {browsing && view !== 'tracks' && !songs.length
                            ? own.length
                            : songs.length}{' '}
                          首
                        </small>
                      </h2>
                      <div className="actions">
                        {list && !query && (
                          <Icon
                            label="删除歌单"
                            icon={Trash2}
                            onClick={() => modal({ type: '删除歌单' })}
                          />
                        )}
                        {page === 'library' && !query && (
                          <select
                            aria-label="排序"
                            value={sort}
                            onChange={(e) => setSort(e.target.value)}
                          >
                            {['最新导入', '歌名', '歌手'].map((v) => (
                              <option key={v}>{v}</option>
                            ))}
                          </select>
                        )}
                        {!!songs.length && (
                          <button
                            className="primary"
                            onClick={() => playImported(songs)}
                          >
                            <Play size={15} fill="currentColor" />
                            播放全部
                          </button>
                        )}
                      </div>
                    </div>
                    {page === 'likes' && !query && (
                      <div className="kmTools kmLikedFilters">
                        <input
                          placeholder="筛选喜欢的歌曲、歌手、标签"
                          value={inList}
                          onChange={(e) => filterList(e.target.value)}
                        />
                        <select
                          value={likesKind}
                          aria-label="喜欢的歌曲分类"
                          onChange={(e) => chooseKind(e.target.value)}
                        >
                          {[
                            '全部',
                            '本地',
                            '在线',
                            '无损',
                            ...new Set(
                              db.likes.flatMap((id) =>
                                (tags[id] || []).map((t) => '#' + t),
                              ),
                            ),
                          ].map((k) => (
                            <option key={k}>{k}</option>
                          ))}
                        </select>
                        <button
                          className="soft"
                          onClick={() => {
                            filterList('');
                            chooseKind('全部');
                          }}
                        >
                          重置
                        </button>
                        <button
                          className="soft"
                          disabled={!songs.length}
                          onClick={() =>
                            saveImport(
                              '红心精选 · ' + likesKind.slice(0, 18),
                              songs.slice(0, 500),
                            )
                          }
                        >
                          另存{songs.length > 500 ? '前 500 首' : ''}为歌单
                        </button>
                      </div>
                    )}
                    {browsing && (
                      <LibraryViews
                        all={own}
                        view={view}
                        select={selectView}
                        setSongs={setSubset}
                        play={playSong}
                        search={searchArtist}
                        save={saveImport}
                      />
                    )}
                    {list && !query && (
                      <BatchButton songs={expand(list.ids)} enqueue={enqueue} />
                    )}
                    {list && !query && (
                      <ListStudio
                        sync={sync}
                        key={list.id}
                        list={list}
                        lists={db.lists}
                        songs={expand(list.ids)}
                        own={own}
                        byId={byId}
                        act={act}
                        say={say}
                        term={inList}
                        filter={filterList}
                        art={(id, url) =>
                          setArt((prev) => ({ ...prev, [id]: url }))
                        }
                      />
                    )}
                    {query && (
                      <p role="status">
                        平台搜索最多支持 120 个字符，当前仅显示本地结果。
                      </p>
                    )}
                    {songs.length > 0 && bulk(songs)}
                    {browsing && subset && !songs.length ? (
                      view === 'tracks' ? (
                        <p>当前筛选条件下没有歌曲</p>
                      ) : null
                    ) : songs.length ? (
                      rows(songs)
                    ) : (
                      <div className="empty">
                        <Music2 size={40} />
                        <h3>
                          {query
                            ? '没有匹配的歌曲'
                            : list
                              ? '歌单还是空的'
                              : page === 'history'
                                ? '还没有播放记录'
                                : page === 'likes'
                                  ? '还没有喜欢的歌曲'
                                  : '把音乐拖到这里'}
                        </h3>
                        <p>
                          {query
                            ? '试试其他歌名或歌手'
                            : list
                              ? '在歌曲选项中选择「添加到歌单」'
                              : page === 'likes'
                                ? '点击歌曲旁边的爱心收藏'
                                : page === 'library'
                                  ? '也可以将歌曲放进项目同级的 Music 文件夹'
                                  : '播放记录将自动保存'}
                        </p>
                        {page === 'library' && !query ? (
                          importBtn
                        ) : (
                          <button className="soft" onClick={() => go('home')}>
                            回到首页
                          </button>
                        )}
                      </div>
                    )}
                  </section>
                )}
              </m.div>
            </LazyMotion>
          </div>
        </main>
        {!stage && !mini && !backupBusy && !dialog && (
          <TouchNavigation page={query ? '' : page} go={go} />
        )}
        {stage && !current.empty && (
          <Stage
            download={() => openDownload(audible)}
            favorite={like(current)}
            blocked={false}
            toggle={toggle}
            library={libraryLyrics}
            other={otherLyrics}
            floating={p.floating}
            key={audible.id + '-' + revision}
            track={audible}
            audio={p.audio}
            playClock={playClock}
            duration={duration || audible.duration}
            data={
              activeLyrics ??
              (lyrics.error ? { source: lyrics.error.message } : null)
            }
            db={db}
            act={act}
            seek={seek}
            playing={playing}
            close={closeStage}
            edit={(kind) => edit(current, kind)}
            say={say}
          />
        )}
        {p.pip && (
          <Floating
            key={audible.id + '-' + revision}
            p={p.route ? { ...p, current: audible } : p}
            offset={
              audible.online
                ? libraryLyrics.offset
                : db.offsets[audible.id] || 0
            }
            lyrics={activeLyrics?.lines || []}
            Icon={Icon}
          />
        )}
        {queueOpen && !qqTrack && (
          <section
            className={'queueDock' + (stage ? ' stageQueue' : '')}
            id="playQueue"
            aria-label="播放队列"
          >
            <Queue
              snapshots={() => {
                setQueueOpen(false);
                modal({ type: '队列快照' });
              }}
              collectionControls={collectionControls}
              p={p}
              Cover={Cover}
              Icon={Icon}
              clock={clock}
              close={() => {
                setQueueOpen(false);
                queueButton.current?.focus({ preventScroll: true });
              }}
            />
          </section>
        )}
        {qqTrack ? (
          <footer className="qqDeck">
            <div className="qqIntro">
              <strong>QQ 音乐</strong>
              <small>点击封面播放或暂停 · 以平台授权为准</small>
            </div>
            <iframe
              key={qqTrack.playerId}
              title={'QQ 音乐播放器 · ' + qqTrack.title}
              src={qqFrame(qqTrack.playerId)}
              sandbox="allow-scripts allow-same-origin"
              referrerPolicy="no-referrer"
              allow="autoplay"
            />
            <div className="qqExit">
              <Icon
                label="下载歌曲"
                icon={Download}
                onClick={() =>
                  openDownload(qqTrack, { ...qqTrack, items: [qqTrack] })
                }
              />
              <a
                href={
                  'https://y.qq.com/n/ryqq/songDetail/' +
                  encodeURIComponent(qqTrack.id)
                }
                target="_blank"
                rel="noreferrer"
              >
                官网收听 ↗
              </a>
              <Icon
                label="关闭 QQ 音乐播放器"
                icon={X}
                onClick={() => setQQ(null)}
              />
            </div>
          </footer>
        ) : (
          <footer>
            {mini && (
              <button className="plusRestore" onClick={() => setMini(false)}>
                展开 KingMusic ↗
              </button>
            )}
            <div className={'now' + (current.online ? ' onlineNow' : '')}>
              <button
                className="track"
                {...trackGesture}
                disabled={current.empty}
                title={
                  current.empty
                    ? '请先选择歌曲'
                    : stage
                      ? '收起播放页'
                      : '打开播放页'
                }
                onClick={() => {
                  modal(null);
                  stage ? closeStage() : showStage(true);
                }}
              >
                <span
                  key={current.id}
                  className={'vThumb' + (playing ? ' live' : '')}
                >
                  <Cover song={audible.cover ? audible : current} />
                  {playing && (
                    <span className="vBars" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                  )}
                </span>
                <span className="meta">
                  <strong>{current.title}</strong>
                  <small>
                    {current.artist}
                    {p.switching
                      ? ' · 正在换源…'
                      : current.online
                        ? ' · ' + sourceName
                        : ''}
                  </small>
                </span>
              </button>
              {current.empty ? null : current.online ? (
                <div className="saveNow">
                  {collectionControls(current)}
                  {current.key !== 'webdav' && (
                    <Icon
                      label="下载歌曲"
                      icon={Download}
                      size={17}
                      onClick={() => openDownload(audible)}
                    />
                  )}
                  {current.key === 'webdav' ? (
                    <button
                      className="icon"
                      title="远程曲库"
                      onClick={() => go('remote')}
                    >
                      <Cloud size={18} />
                    </button>
                  ) : (
                    <button
                      className="icon sourceSwitch"
                      aria-label={'切换播放来源，当前为' + sourceName}
                      title={
                        '当前播放来源：' + sourceName + ' · 点击切换播放来源'
                      }
                      onClick={() => openSources(sourceGroup(current, own))}
                    >
                      <SourceIcon source={playbackSource(audible)} />
                    </button>
                  )}
                </div>
              ) : (
                like(current)
              )}
            </div>
            <div className="transport">
              <div className="controls">
                <Icon
                  label={random ? '关闭随机' : '随机播放'}
                  icon={Shuffle}
                  className={random ? 'accent' : ''}
                  size={18}
                  onClick={() => {
                    shuffle(!random);
                    say(random ? '顺序播放' : '随机播放');
                  }}
                />
                <Icon
                  label="上一首"
                  icon={SkipBack}
                  size={19}
                  fill
                  onClick={() => skip(-1)}
                />
                <Icon
                  className="play"
                  label={playing ? '暂停' : '播放'}
                  icon={playing ? Pause : Play}
                  size={21}
                  fill
                  onClick={toggle}
                />
                <Icon
                  label="下一首"
                  icon={SkipForward}
                  size={19}
                  fill
                  onClick={() => skip(1)}
                />
                <Icon
                  label={['顺序播放', '列表循环', '单曲循环'][mode]}
                  className={mode ? 'accent' : ''}
                  icon={mode === 2 ? Repeat1 : Repeat}
                  size={18}
                  onClick={() => {
                    repeat((mode + 1) % 3);
                    say(['列表循环', '单曲循环', '顺序播放'][mode]);
                  }}
                />
              </div>
              <Progress
                playClock={playClock}
                duration={duration || current.duration}
                seek={seek}
              />
            </div>
            <div className="options">
              <Icon
                label="播放设置"
                className={
                  p.sleep
                    ? 'hasTimer'
                    : p.fade || p.eq.some(Boolean)
                      ? 'accent'
                      : ''
                }
                icon={SlidersHorizontal}
                onClick={openPlayer}
              />
              <button
                title="歌词"
                disabled={current.empty}
                aria-label="歌词"
                className={stage ? 'lyricIcon accent' : 'lyricIcon'}
                onClick={() => {
                  modal(null);
                  stage ? closeStage() : showStage(true);
                }}
              >
                词
              </button>
              <Icon
                label="播放队列"
                icon={ListMusic}
                size={21}
                ref={queueButton}
                aria-expanded={queueOpen}
                aria-controls={queueOpen ? 'playQueue' : undefined}
                className={queueOpen ? 'queueToggle accent' : 'queueToggle'}
                onClick={() => {
                  modal(null);
                  setQueueOpen((v) => !v);
                }}
              />
              <div className="volume">
                <Icon
                  label={volume ? '静音' : '恢复音量'}
                  icon={volume ? Volume2 : VolumeX}
                  onClick={p.mute}
                />
                <Range
                  name="音量"
                  value={volume}
                  max={1}
                  step={0.01}
                  change={setVolume}
                />
              </div>
            </div>
          </footer>
        )}
        {dialog && (
          <Workspace dialog={dialog} top={top} close={collapseTools}>
            <section
              key={dialog.type}
              role="region"
              aria-label={dialog.type}
              className={
                'panel ' +
                (dialog.type === '歌曲详情'
                  ? 'infoSide'
                  : dialog.type === '导入歌单'
                    ? 'mixPanel'
                    : dialog.type === '播放来源'
                      ? 'sourcesPanel'
                      : dialog.type === '歌曲管理'
                        ? 'organizerPanel'
                        : dialog.type === '匹配歌词与封面'
                          ? 'editPanel'
                          : dialog.type === '曲库补全'
                            ? 'fillPanel'
                            : '')
              }
            >
              <div className="modalHeader">
                <h3>{dialog.heading || dialog.type}</h3>
                <Icon label="收起" icon={X} onClick={() => collapseTools()} />
              </div>
              {dialog.type === '下载歌曲' && (
                <DownloadSheet
                  {...dialog}
                  lines={
                    dialog.lines ||
                    (stage && dialog.song.id === audible.id
                      ? activeLyrics?.lines
                      : null)
                  }
                  manager={manager}
                  own={own}
                  manage={() => {
                    closeStage();
                    setQueueOpen(false);
                    go('downloads');
                  }}
                />
              )}
              {dialog.type === '快捷命令' && (
                <Commands
                  playSong={playSong}
                  playAll={playImported}
                  {...{
                    p,
                    own,
                    nav,
                    go,
                    modal,
                    closeStage,
                    searchArtist,
                    setMini,
                    showStage,
                    tab,
                  }}
                  initial={dialog.initial}
                />
              )}
              {dialog.type === '队列快照' && (
                <Snapshots {...{ p, byId, load, say, modal }} />
              )}
              {dialog.type === '歌曲详情' && (
                <Info song={dialog.song} {...{ p, modal, searchArtist }} />
              )}
              {dialog.type === '批量操作' && (
                <div className="kmPlus">
                  <h2>{picked.length} 首已选</h2>
                  <div className="kmTools">
                    <button
                      onClick={() => {
                        playImported(expand(picked));
                        modal(null);
                      }}
                    >
                      临时播放
                    </button>
                    <button
                      onClick={() => {
                        load(expand([...new Set([...p.queue, ...picked])]));
                        modal(null);
                      }}
                    >
                      追加到队列
                    </button>
                  </div>
                  <p>添加到歌单</p>
                  {db.lists.map((l) => (
                    <button key={l.id} onClick={() => batchAdd(l.id, picked)}>
                      {l.name}
                    </button>
                  ))}
                </div>
              )}
              {dialog.type === '导航' && (
                <div className="kmMobileLinks">
                  {[...navigation, ['settings', '设置', Settings2]].map(
                    ([key, text, Glyph]) => (
                      <button
                        key={key}
                        aria-pressed={page === key}
                        onClick={() => go(key)}
                      >
                        <Glyph size={18} />
                        {text}
                      </button>
                    ),
                  )}
                  {db.catalogVersion > 0 && (
                    <button onClick={() => modal({ type: '歌曲管理' })}>
                      <Tags size={18} />
                      歌曲管理
                    </button>
                  )}
                  {db.mediaVersion > 0 && (
                    <button onClick={() => modal({ type: '曲库补全' })}>
                      <WandSparkles size={18} />
                      曲库补全
                    </button>
                  )}
                  <h4>我的歌单</h4>
                  {!!db.lists.length && (
                    <button onClick={() => modal({ type: '整理歌单' })}>
                      <FolderPlus size={17} />
                      整理歌单
                    </button>
                  )}
                  <button onClick={() => newList()}>
                    <Plus size={17} />
                    创建歌单
                  </button>
                  <button onClick={() => openImport()}>
                    <Download size={17} />
                    导入歌单
                  </button>
                  {db.lists.map((x) => (
                    <button key={x.id} onClick={() => go(x.id)}>
                      <ListMusic size={17} />
                      {x.name}
                    </button>
                  ))}
                </div>
              )}
              {dialog.type === '播放来源' && (
                <SourcePanel
                  downloadControl={downloadControl}
                  collectionControls={collectionControls}
                  group={dialog.group}
                  errors={dialog.errors}
                  request={request}
                  choose={chooseSource}
                  p={p}
                  Cover={Cover}
                  clock={clock}
                />
              )}
              {dialog.type === '歌曲管理' && (
                <Organizer
                  act={act}
                  refresh={async () => {
                    setDB(await request('/library'));
                    bump((n) => n + 1);
                  }}
                  own={own}
                  initial={dialog.song}
                  request={request}
                  replace={updateTracks}
                  say={say}
                  Cover={Cover}
                  clock={clock}
                />
              )}
              {dialog.type === '匹配歌词与封面' && (
                <Editor
                  key={dialog.kind}
                  song={dialog.song}
                  kind={dialog.kind}
                  change={(kind) => edit(dialog.song, kind)}
                  apply={(song, message) => {
                    patch(song);
                    modal(null);
                    say(message);
                  }}
                />
              )}
              {dialog.type === '曲库补全' && (
                <Complete
                  own={own}
                  patch={patch}
                  say={say}
                  setHeading={(heading) =>
                    modal((d) => (d ? { ...d, heading } : d))
                  }
                />
              )}
              {dialog.type === '整理歌单' && (
                <ManageLists lists={db.lists} act={act} />
              )}
              {dialog.type === '新建歌单' && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const song = dialog.back?.song;
                    const result = await saveSong('new', song, { name });
                    if (result) {
                      if (song) {
                        modal(null);
                        say(
                          '已创建「' +
                            result.lists.at(-1).name +
                            '」并添加歌曲',
                        );
                      } else go(result.lists.at(-1).id);
                    }
                  }}
                >
                  <input
                    autoFocus
                    value={name}
                    placeholder="歌单名称"
                    maxLength={36}
                    onChange={(e) => setName(e.target.value)}
                  />
                  <button className="primary" disabled={!name.trim()}>
                    {dialog.back?.song ? '创建并添加' : '创建'}
                  </button>
                </form>
              )}
              {dialog.type === '删除歌单' && (
                <>
                  <p>移除「{list?.name}」和歌单记录，保留曲库中的歌曲。</p>
                  <button
                    className="soft"
                    onClick={async () => {
                      if (await act('delete', null, { listId: page })) {
                        sync.stop(page);
                        go('home');
                      }
                    }}
                  >
                    确认删除
                  </button>
                </>
              )}
              {dialog.type === '导入音乐' && (
                <>
                  <button
                    className="soft playerEntry"
                    onClick={() => openImport()}
                  >
                    <Link2 size={16} />
                    导入在线歌单
                  </button>
                  <button
                    className="dropzone"
                    onClick={() => input.current.click()}
                    disabled={!!busy}
                  >
                    <Upload size={30} />
                    <b>{busy || '点击选择或拖入文件'}</b>
                    <small>
                      MP3 · FLAC · M4A · WAV · AAC · OGG · OPUS · LRC
                    </small>
                  </button>
                  <p>
                    复制到本地曲库的 Music 文件夹，同名文件会跳过。单个音频最大 512
                    MB。也可直接把音乐文件夹放进曲库，点击刷新。
                  </p>
                </>
              )}
              {dialog.type === '首页布局' && (
                <>
                  <HomeStyle />
                  <HomeOrder />
                </>
              )}
              {dialog.type === '导入歌单' && (
                <PlaylistPanel
                  request={request}
                  initial={dialog.initial}
                  own={own}
                  play={playImported}
                  save={saveImport}
                  accounts={(platform) => go('settings', '平台账号', platform)}
                />
              )}
              {dialog.type === '歌曲标签' && (
                <SongTags track={dialog.song} tags={tags} onTags={onTags} />
              )}
              {dialog.type === '添加到歌单' && (
                <div className="menu">
                  <p>
                    {dialog.song.title} ·{' '}
                    {dialog.song.online
                      ? playbackLabel(dialog.song)
                      : '本地音乐'}
                  </p>
                  <button onClick={() => newList(dialog)}>
                    <Plus />
                    新建歌单
                  </button>
                  {db.lists.map((x) => (
                    <button
                      key={x.id}
                      disabled={x.ids.includes(dialog.song.id)}
                      onClick={async () => {
                        if (
                          await saveSong('add', dialog.song, { listId: x.id })
                        ) {
                          modal(null);
                          say('已添加到「' + x.name + '」');
                        }
                      }}
                    >
                      <ListMusic />
                      {x.name}
                      {x.ids.includes(dialog.song.id) && <Check />}
                    </button>
                  ))}
                </div>
              )}
            </section>
          </Workspace>
        )}
        {recovery && (
          <div className="toast" role="status">
            已从 {recovery.from} 恢复数据库。原文件已隔离保留，请核对最近更改。
            <button className="soft" onClick={() => notice(null)}>
              知道了
            </button>
          </div>
        )}
        {!recovery && toast && (
          <div role="status" className="toast">
            {toast}
          </div>
        )}
        {drop && (
          <div className="dropping">
            <Upload />
            松开鼠标，导入音乐
          </div>
        )}
      </div>
    </SongActions.Provider>
  );
}
async function boot(attempt = 0) {
  const host = document.getElementById('root');
  try {
    const initial = await request(
      '/library',
      undefined,
      AbortSignal.timeout(12000),
    );
    if (initial.profileVersion && (await initProfile())) {
      useTheme.persist?.rehydrate();
      useHomeStyle.persist?.rehydrate();
    }
    createRoot(host).render(<App initial={initial} />);
  } catch {
    if (attempt < 4) {
      host.textContent = '正在重新连接 KingMusic 本机服务…';
      setTimeout(() => boot(attempt + 1), Math.min(4000, 750 * 2 ** attempt));
    } else {
      host.textContent = '暂时无法读取曲库，请检查本机服务。';
      const retry = document.createElement('button');
      retry.className = 'primary';
      retry.textContent = '重新连接';
      retry.onclick = () => {
        retry.remove();
        boot();
      };
      host.append(retry);
    }
  }
}
boot();
