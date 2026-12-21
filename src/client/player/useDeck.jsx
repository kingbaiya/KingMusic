import { mediaDevice } from './device-media.mjs';
import { healthStore, noteIssue, issue } from '../../shared/playback/playback-health.mjs';
import { useStore } from 'zustand';
import { highQuality } from '../../shared/sources/routing-strategy.mjs';
import { continuity } from '../../shared/playback/continuity.mjs';
import { preferMember, memberProfile, openNative, openMember } from '../accounts/member-client.mjs';
import { timer as createJournal } from '../state/journal.mjs';
import { bindings, recovery } from '../state/bindings.mjs';
import { settings, migrateEQ } from '../../shared/playback/engine-options.mjs';
import { queryClient } from '../state/queries.mjs';
import { noteRoute, rememberStart } from '../../shared/sources/route-memory.mjs';
import { routeOf } from '../../shared/sources/lx-routes.mjs';
import { createClock } from '../../shared/playback/player-state.mjs';
import { alternateStreams } from '../../shared/library/listening.mjs';
import { playbackLabel } from '../../shared/library/discovery.mjs';
import React, { useRef, useState, useEffect, useMemo } from 'react';
import {
  Deck,
  clamp,
  insertNext,
  nextId,
  queueForSong,
  readPref,
  remember,
  presets,
} from '../../shared/playback/playback.mjs';
export const defaults = {
  toggle: 'Space',
  prev: 'Alt+ArrowLeft',
  next: 'Alt+ArrowRight',
  back: 'ArrowLeft',
  forward: 'ArrowRight',
  up: 'ArrowUp',
  down: 'ArrowDown',
  mute: 'KeyM',
  stage: 'KeyL',
  queue: 'KeyQ',
};
export const shortcuts = {
  toggle: '播放 / 暂停',
  prev: '上一首',
  next: '下一首',
  back: '后退 5 秒',
  forward: '前进 5 秒',
  up: '提高音量',
  down: '降低音量',
  mute: '静音 / 恢复',
  stage: '播放页',
  queue: '播放队列',
};
export const combo = (e) =>
  [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.code]
    .filter(Boolean)
    .join('+');
export const pretty = (s) =>
  s
    .replace('ArrowLeft', '←')
    .replace('ArrowRight', '→')
    .replace('ArrowUp', '↑')
    .replace('ArrowDown', '↓')
    .replace('Space', '空格')
    .replace('Key', '')
    .replace('Digit', '');
function restore(byId, main) {
  const stored = readPref('queue', null);
  if (Array.isArray(stored)) {
    const ids = [...new Set(stored)].filter((id) => byId.has(id));
    if (ids.length || !stored.length) return ids;
  }
  return main.map((x) => x.id);
}
const idle = Object.freeze({
  id: '',
  title: '尚未播放',
  artist: '搜索或导入歌曲开始播放',
  album: '',
  duration: 0,
  empty: true,
});
export function useDeck({
  queueOpen,
  setQueueOpen,
  frameActive,
  request,
  byId,
  main,
  say,
  act,
  history,
  noteStart,
  restoreQueue,
  dialog,
  stage,
  closeStage,
  showStage,
  modal,
  search,
  setQuery,
}) {
  const [deck] = useState(() => new Deck());
  const [monitor] = useState(() => continuity());
  const sample = useRef(null);
  const [fx, tune] = useState(() => settings(readPref('fx', {})));
  useEffect(() => {
    deck.tune(fx);
    remember('fx', fx);
  }, [fx, deck]);
  const [preload, preloadNext] = useState(() => readPref('preload', true));
  const [leveling, level] = useState(() => readPref('leveling', false));
  useEffect(() => {
    deck.setOptions(preload, leveling);
    remember('preload', preload);
    remember('leveling', leveling);
  }, [deck, preload, leveling]);
  const [songQueue, setSongQueue] = useState(() => {
    const saved = readPref('songQueue', 'after');
    return ['after', 'tail', 'list'].includes(saved) ? saved : 'after';
  });
  function changeSongQueue(value) {
    setSongQueue(value);
    remember('songQueue', value);
  }
  const [queue, setIds] = useState(() => restore(byId, main));
  const [active, setActive] = useState(
    () => byId.get(localStorage.track)?.id || queue[0] || main[0]?.id || '',
  );
  const current = byId.get(active) || main[0] || byId.get(queue[0]) || idle;
  const [forced, setForced] = useState(() => readPref('next', null));
  const [mode, repeat] = useState(() => readPref('mode', 0));
  const [random, shuffle] = useState(() => readPref('random', false));
  const [volume, volumeTo] = useState(() =>
    clamp(localStorage.volume ?? 0.74, 0, 1),
  );
  const prior = useRef(Number(localStorage.lastVolume) || 0.74);
  const playing = useStore(healthStore, (s) => s.playing);
  const setPlay = (playing) => healthStore.setState({ playing });
  const [autoSource, autoSourceTo] = useState(() =>
    readPref('autoSource', true),
  );
  const route = useStore(healthStore, (s) => s.route),
    switching = useStore(healthStore, (s) => s.switching);
  const switchingTo = (switching) => healthStore.setState({ switching });
  const missed = useRef(new Set());
  const fromAuto = useRef(false);
  function changeAuto(enabled) {
    autoSourceTo(enabled);
    remember('autoSource', enabled);
    if (!enabled && deck.recovery?.busy) deck.pause();
  }
  const [sourceChoices] = useState(() => bindings());
  const [journalPlay] = useState(() =>
    createJournal((event) =>
      request('/plays', { op: 'record', event }).catch(() => {}),
    ),
  );
  const [playClock] = useState(() =>
    createClock(
      current.id === localStorage.track ? Number(localStorage.seconds) || 0 : 0,
    ),
  );
  const { setPos } = playClock.getState();
  const [duration, setDuration] = useState(
    current.duration ||
      (current.id === localStorage.track
        ? Number(localStorage.trackDuration) || 0
        : 0),
  );
  const startedId = useRef(
    playClock.getState().position > 0 ? current.id : null,
  );
  const [epoch, change] = useState(0);
  const [fade, setFade] = useState(() => readPref('fade', 0));
  const [eq, setEQ] = useState(() =>
    migrateEQ(readPref('eq', presets['原声'])),
  );
  const [keys, setKeys] = useState(() => ({
    ...defaults,
    ...readPref('keys', {}),
  }));
  const [sleep, setSleep] = useState(() => {
    const t = readPref('sleep', 0);
    return t > Date.now() ? t : 0;
  });
  const [pip, setPip] = useState(null);
  const ids = useMemo(() => queue.filter((id) => byId.has(id)), [queue, byId]);
  const queueSongs = useMemo(() => ids.map((id) => byId.get(id)), [ids, byId]);
  const planned = useMemo(
    () => nextId(ids, current.id, { mode, random, forced }),
    [ids, current.id, mode, random, forced, epoch],
  );
  function setVolume(v) {
    const value = clamp(v, 0, 1);
    if (value > 0) {
      prior.current = value;
      localStorage.lastVolume = value;
    }
    volumeTo(value);
    deck.setVolume(value);
    localStorage.volume = value;
  }
  function mute() {
    setVolume(volume ? 0 : prior.current);
  }
  const journal = useRef({ past: [], future: [] });
  function undoQueue(redo = false) {
    const { past, future } = journal.current,
      src = redo ? future : past,
      dest = redo ? past : future;
    if (!src.length) return say('没有更多队列变更');
    const prior = src.pop();
    dest.push(queueSongs);
    restoreQueue(prior);
    setIds(prior.map((t) => t.id));
    setForced(null);
  }
  function setQueue(next) {
    if (ids.join() !== next.join()) {
      const a = journal.current.past;
      a.push(queueSongs);
      if (a.length > 15) a.shift();
      journal.current.future = [];
    }
    setIds(next);
    if (!next.includes(forced)) setForced(null);
  }
  function enqueue(t, first = false) {
    if (first && t.id === current.id) {
      say('这首歌正在播放');
      return;
    }
    if (first) {
      setQueue(insertNext(ids, current.id, t.id));
      setForced(t.id);
      say('已设为下一首');
    } else if (ids.includes(t.id)) say('歌曲已在队列中');
    else {
      setQueue([...ids, t.id]);
      say('已加入播放队列');
    }
  }
  function remove(id) {
    let next = ids.filter((x) => x !== id);
    if (id === current.id && ids.indexOf(id) >= 0) {
      const following = ids[ids.indexOf(id) + 1];
      setQueue(next);
      if (following && !forced) setForced(following);
      return;
    }
    setQueue(next);
  }
  function savePosition() {
    if (!deck.track && current.empty) return;
    localStorage.track = deck.track?.id || current.id;
    if (deck.duration > 0) localStorage.trackDuration = String(deck.duration);
    else if (!deck.time) localStorage.trackDuration = '0';
    localStorage.seconds = String(Math.max(0, deck.time || 0).toFixed(2));
  }
  function seek(n) {
    if (current.empty) return;
    deck.seek(n);
    setPos(deck.time);
    savePosition();
  }
  function start(t, sources) {
    if (!t || t.empty) return;
    fromAuto.current = !!sources;
    missed.current.clear();
    if (sources) {
      setQueue([...new Set(sources.map((x) => x.id))]);
      setForced(null);
    }
    if (t.id === forced) setForced(null);
    const from =
      t.id === deck.track?.id && deck.time < deck.duration - 0.1
        ? deck.time
        : 0;
    setActive(t.id);
    setDuration(t.duration);
    setPos(from);
    deck.play(t, from);
    savePosition();
  }
  function playOne(t) {
    const next = queueForSong(ids, current.id, t.id, songQueue);
    if (next !== ids) setQueue(next);
    start(t);
  }
  function toggle() {
    if (current.empty) {
      if (ids.length) start(byId.get(ids[0]));
      else say('请先搜索或导入歌曲');
      return;
    }
    if (deck.running) {
      deck.pause();
      savePosition();
    } else start(current);
  }
  function skip(delta, auto = false) {
    if (auto && sleep === -1) {
      setSleep(0);
      setPos(0);
      savePosition();
      setPlay(false);
      say('已播完本首，定时播放结束');
      return;
    }
    let id = auto
      ? planned
      : nextId(ids, current.id, { mode, random, forced, auto: false, delta });
    if (!auto && delta === 1 && random && mode !== 2 && planned) id = planned;
    const t = byId.get(id);
    if (!t) {
      if (!auto) {
        say('播放队列为空');
        return;
      }
      setPlay(false);
      setPos(0);
      savePosition();
      return;
    }
    if (t.id === forced) setForced(null);
    setActive(t.id);
    setDuration(t.duration);
    setPos(0);
    fromAuto.current = auto;
    if (!auto) missed.current.clear();
    deck.play(t, 0, true);
    savePosition();
  }
  const pipRequest = useRef(0);
  function floating(inPage = false) {
    if (current.empty) return;
    const request = ++pipRequest.current;
    if (pip) {
      if (pip !== true) pip.close();
      setPip(null);
      return;
    }
    if (inPage === true) {
      setPip(true);
      return;
    }
    if (!window.documentPictureInPicture) {
      setPip(true);
      say('当前浏览器仅支持页内浮窗');
      return;
    }
    const fallback = () => {
      if (pipRequest.current !== request) return;
      pipRequest.current++;
      setPip(true);
      say('独立窗口未能打开，已使用页内浮窗');
    };
    const timeout = setTimeout(fallback, 2200);
    window.documentPictureInPicture
      .requestWindow({ width: 510, height: 175 })
      .then((w) => {
        clearTimeout(timeout);
        if (request !== pipRequest.current) {
          w.close();
          return;
        }
        if (w.closed) {
          fallback();
          return;
        }
        const doc = w.document;
        doc.title = 'KingMusic · 桌面歌词';
        const link = doc.createElement('link');
        link.rel = 'stylesheet';
        link.href = new URL('/style.css', location.href).href;
        doc.head.append(link);
        const launched = Date.now();
        w.addEventListener(
          'pagehide',
          () => {
            if (Date.now() - launched < 750) fallback();
            else setPip((old) => (old === w ? null : old));
          },
          { once: true },
        );
        setPip(w);
      })
      .catch(() => {
        clearTimeout(timeout);
        fallback();
      });
  }
  function viewStage() {
    if (current.empty) return;
    if (stage) closeStage();
    else showStage(true);
  }
  function reportStart(t, ok) {
    noteRoute(t, ok);
    rememberStart(t, ok);
    queryClient.invalidateQueries({
      queryKey: ['route-pool'],
      refetchType: 'none',
    });
    if (!ok)
      queryClient.invalidateQueries({
        queryKey: ['recording-check'],
        predicate: (q) => {
          const hit = q.state.data?.track;
          return (
            !!hit && hit.sourceId === t.sourceId && routeOf(hit) === routeOf(t)
          );
        },
      });
  }
  deck.callbacks = {
    notice: say,
    disrupted: () => monitor.interrupt(),
    wantsMember: preferMember,
    member: async (opts) => {
      if (!opts.track.accountChoice && !preferMember()) return;
      const profile=await memberProfile();
      if (!opts.valid()) return;
      if (profile?.native) return openNative(opts);
      if (opts.track.accountChoice || profile?.member) return openMember(opts);
    },
    state: (value) => {
      if (!value) {
        if (deck.track) {
          setPos(deck.time);
          savePosition();
        }
        journalPlay.tick(deck.track, deck.time, false);
        journalPlay.flush();
        switchingTo(false);
      }
      setPlay(value);
    },
    interrupted: (t) => {
      if (t.key !== 'webdav') reportStart(t, false);
    },
    preferred: autoSource ? (t) => sourceChoices.choices(t)[0] || null : null,
    outcome: (t, ok, ms, error) => {
      if (t.key === 'webdav') return;
      if (!ok) noteIssue(error, routeOf(t));
      reportStart(t, ok);
      sample.current = ok
        ? { id: t.id, ms, high: t.quality ? highQuality(t.quality) : undefined }
        : null;
      if (ok && t.id !== deck.track?.id)
        sourceChoices.prefer(deck.track, t, false);
      else if (!ok) bindings().fail(deck.track, t, error);
      request('/route-pool', {
        op: 'start',
        key: routeOf(t),
        id: t.sourceId,
        quality: t.quality,
        ok,
        ms,
      }).catch(() => {});
    },
    alternates: autoSource
      ? (t, signal) =>
          recovery(t, request, signal, alternateStreams, deck.usedRoute)
      : null,
    route: (actual, busy) => {
      healthStore.setState({ route: actual, switching: busy });
      if (actual?.accountPlaying) say('网易云账号 · 已获完整播放授权');
      else if (actual && deck.resumedRoute !== actual.id)
        say('已切换至 ' + playbackLabel(actual) + ' · 同一版本');
    },
    started: (t, auto, resumed) => {
      const stream = deck.current?.track || t;
      if (auto) {
        fromAuto.current = true;
        monitor.finish();
        journalPlay.end();
      }
      if (!resumed)
        monitor.start(
          !stream.online || stream.key === 'webdav'
            ? null
            : deck.current?.member
              ? 'account'
              : routeOf(stream),
          deck.time,
          sample.current?.id === stream.id && !deck.current?.member
            ? sample.current
            : null,
        );
      sample.current = null;
      startedId.current = t.id;
      missed.current.clear();
      if (auto) {
        setActive(t.id);
        if (t.id === forced) setForced(null);
      }
      change((n) => n + 1);
      setPos(deck.time);
      setDuration(deck.duration);
      savePosition();
      journalPlay.start(t, deck.time);
      noteStart?.(t);
      if (!t.online && history[0] !== t.id) act('play', t.id);
    },
    ended: () => {
      monitor.finish();
      journalPlay.end();
      skip(1, true);
    },
    error: (track, error) => {
      if (track?.key === 'webdav') {
        say('请检查 WebDAV 连接，并重新打开歌曲所在目录');
        return;
      }
      if (
        autoSource &&
        fromAuto.current &&
        track?.online &&
        mode !== 2 &&
        sleep !== -1 &&
        ids.length > 1
      ) {
        missed.current.add(track.id);
        const next = planned && !missed.current.has(planned) ? planned : null;
        if (next && missed.current.size <= 3) {
          say('「' + track.title + '」暂不可用，已跳至下一首');
          skip(1, true);
          return;
        }
      }
      say(
        track?.online
          ? deck.memberError || issue(error)
          : '无法播放此音频，请检查文件或浏览器音频权限',
      );
    },
  };
  useEffect(() => {
    if (current.empty) {
      if (deck.track) {
        deck.stop();
        deck.track = null;
      }
      if (stage) closeStage();
      setPlay(false);
      setDuration(0);
      healthStore.setState({ route: null });
      setPos(0);
      for (const key of ['track', 'trackDuration', 'seconds'])
        localStorage.removeItem(key);
      return;
    }
    if (!deck.track || !byId.has(deck.track.id)) {
      if (deck.track) deck.stop();
      deck.track = current;
      const restored =
        current.duration ||
        (current.id === localStorage.track
          ? Number(localStorage.trackDuration) || 0
          : 0);
      if (current.online && restored && !current.duration)
        deck.paused = { id: current.id, duration: restored };
      const pos = playClock.getState().position;
      deck.offset =
        current.id === localStorage.track && pos < restored - 1 ? pos : 0;
      setActive(current.id);
      setPlay(false);
      setDuration(restored);
      healthStore.setState({ route: null });
      setPos(deck.offset);
      savePosition();
    } else if (deck.track.id === current.id) deck.track = current;
  }, [current, byId]);
  useEffect(() => {
    remember('queue', ids);
    remember(
      'onlineQueue',
      Array.from(new Set([...ids, current.id]), (id) => byId.get(id)).filter(
        (t) => t?.online,
      ),
    );
    remember('next', forced);
    remember('mode', mode);
    remember('random', random);
  }, [ids, forced, mode, random, current.id, byId]);
  useEffect(() => {
    deck.setVolume(volume);
  }, [volume]);
  useEffect(() => {
    deck.setTone(eq);
    remember('eq', eq);
  }, [eq]);
  useEffect(() => {
    remember('fade', fade);
    deck.configure(sleep === -1 ? null : byId.get(planned), fade);
  }, [planned, fade, byId, sleep, epoch, current.id]);
  useEffect(() => {
    remember('sleep', sleep);
    if (sleep <= 0) return;
    const expire = () => {
      if (Date.now() < sleep) return;
      if (deck.running) deck.pause();
      savePosition();
      setSleep(0);
      say('定时已到，播放已暂停');
    };
    const timer = setTimeout(expire, Math.max(0, sleep - Date.now()) + 20);
    document.addEventListener('visibilitychange', expire);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', expire);
    };
  }, [sleep]);
  useEffect(() => {
    remember('keys', keys);
  }, [keys]);
  useEffect(() => {
    let last = 0;
    const update = () => {
      if (!deck.running) return;
      deck.tick();
      if (deck.current?.ready && !deck.current.el?.paused)
        monitor.tick(deck.time);
      journalPlay.tick(
        deck.track,
        deck.time,
        !!deck.current && (!deck.current.el || !deck.current.el.paused),
        deck.fx.rate,
      );
      playClock.setState({ buffered: deck.buffered });
      setPos(deck.time);
      setDuration(deck.duration);
      if (Date.now() - last >= 900) {
        savePosition();
        last = Date.now();
      }
    };
    const timer = setInterval(update, 150);
    const exit = () => {
      if (deck.running) {
        deck.pause();
        savePosition();
      }
    };
    window.addEventListener('pagehide', exit);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pagehide', exit);
      deck.stop();
      deck.ctx?.close();
    };
  }, []);
  useEffect(() => {
    mediaDevice().publish(
      frameActive || current.empty ? null : current,
      playing,
    );
  }, [current, playing, frameActive]);
  useEffect(() => {
    const device = mediaDevice();
    const actions = {
      play: () => {
        if (!deck.running) toggle();
      },
      pause: () => {
        if (deck.running) toggle();
      },
      previoustrack: () => skip(-1),
      nexttrack: () => skip(1),
      seekto: (e) => seek(e.seekTime),
    };
    const release = device.listen(
      frameActive
        ? null
        : {
            ...actions,
            seekbackward: (e) => seek(deck.time - (e.seekOffset || 10)),
            seekforward: (e) => seek(deck.time + (e.seekOffset || 10)),
          },
    );
    function down(e) {
      if (
        e.defaultPrevented ||
        e.isComposing ||
        e.metaKey ||
        document.querySelector('[data-lyric-lab],[data-km-context]')
      )
        return;
      if (e.key === 'Escape') {
        if (dialog) modal(null);
        else if (queueOpen) setQueueOpen(false);
        else if (stage) closeStage();
        else {
          setQuery('');
          search.current?.blur();
        }
        return;
      }
      if (
        dialog ||
        frameActive ||
        e.target.matches?.('input,select,textarea,[contenteditable]')
      )
        return;
      if (e.key === '/' && !stage) {
        e.preventDefault();
        search.current.focus();
        return;
      }
      const name = Object.keys(keys).find((k) => keys[k] === combo(e));
      if (!name) return;
      e.preventDefault();
      if (e.repeat && !['back', 'forward', 'up', 'down'].includes(name)) return;
      const cmds = {
        toggle,
        prev: () => skip(-1),
        next: () => skip(1),
        forward: () => seek(deck.time + 5),
        back: () => seek(deck.time - 5),
        up: () => setVolume(volume + 0.05),
        down: () => setVolume(volume - 0.05),
        mute,
        stage: viewStage,
        queue: () => setQueueOpen((v) => !v),
      };
      cmds[name]?.();
    }
    window.addEventListener('keydown', down);
    return () => {
      release();
      window.removeEventListener('keydown', down);
    };
  }, [
    current,
    playing,
    mode,
    random,
    forced,
    ids,
    volume,
    dialog,
    frameActive,
    queueOpen,
    stage,
    keys,
    sleep,
    planned,
  ]);
  return {
    flushReport: journalPlay.flush,
    undoQueue: () => undoQueue(),
    redoQueue: () => undoQueue(true),
    applySink() {
      const v = readPref('sinkProfile:' + (deck.sink || ''), null);
      if (v) {
        setEQ(migrateEQ(v.eq));
        deck.setPro(v.pro);
        tune({ ...fx, width: v.width, balance: v.balance });
      }
    },
    preparePlayback() {
      deck.init().catch(() => {});
      const serial = deck.serial;
      return () => serial === deck.serial;
    },
    pauseForFrame() {
      if (deck.running) {
        deck.pause();
        savePosition();
      }
    },
    route,
    autoSource,
    changeAuto,
    switching,
    hasStarted: startedId.current === current.id,
    queue: ids,
    songQueue,
    changeSongQueue,
    playOne,
    queueSongs,
    current,
    playing,
    playClock,
    audio: deck,
    fx,
    tune,
    preload,
    preloadNext,
    leveling,
    level,
    duration,
    volume,
    setVolume,
    mute,
    mode,
    repeat,
    random,
    shuffle,
    toggle,
    start,
    skip,
    seek,
    setQueue,
    enqueue,
    remove,
    forced,
    setForced,
    fade,
    setFade,
    eq,
    setEQ,
    sleep,
    setSleep,
    keys,
    setKeys,
    pip,
    floating,
    planned,
  };
}
