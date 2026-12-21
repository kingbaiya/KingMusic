import { onlineRecord } from '../../shared/library/collections.mjs';
import { request } from '../state/client.mjs';
export const preferMember = () =>
  globalThis.localStorage?.getItem('km.neteaseMember') !== 'off';
export function accountTrack(item, manual = false) {
  if (!item || item.key !== 'netease' || item.via) return null;
  const sourceId = String(item.sourceId || item.id);
  const t = onlineRecord({
    ...item,
    online: true,
    sourceId,
    id: 'net-' + sourceId,
    duration: Number(item.duration) || 0,
  });
  return t && manual ? { ...t, accountChoice: true } : t;
}
const send = (body, signal) => request('/account-player', body, signal);
let cached,
  until = 0;
export function invalidateProfile() {
  cached = null;
  until = 0;
}
export async function memberProfile(refresh = false) {
  if (refresh || !cached || Date.now() > until) {
    until = Date.now() + 60000;
    cached = sessionRequest({ op: 'status' })
      .catch(() => null)
      .then(
        (r) =>
          r?.profile || send({ op: 'profile', refresh }).then((r) => r.profile),
      )
      .catch(() => null);
  }
  const value = await cached;
  if (value?.expires && value.expires <= Date.now()) {
    invalidateProfile();
    if (!refresh) return memberProfile(true);
    return { ...value, member: false };
  }
  return value;
}
export async function preferForSearch(group) {
  const t = accountTrack(
    group.items.find((i) => i.key === 'netease' && !i.via),
  );
  if (!t || !preferMember()) return null;
  const profile = await memberProfile();
  return profile?.native || profile?.member ? t : null;
}
export const sessionRequest = (body, signal) =>
  request('/netease-session', body, signal);
const changed = 'km.netease.changed';
const events = new EventTarget();
function notify() {
  invalidateProfile();
  events.dispatchEvent(new Event('change'));
}
globalThis.addEventListener?.('storage', (e) => {
  if (e.key === changed) notify();
});
export function sessionChanged() {
  notify();
  localStorage.setItem(changed, crypto.randomUUID());
}

export async function openNative(
  { track, from, volume, valid, ended, failed, signal },
  call = sessionRequest,
  AudioType = Audio,
) {
  const stop = () => {
    close();
    if (valid()) failed(true, position);
  };
  let audio,
    disposed = false,
    position = from;
  function close() {
    if (disposed) return;
    disposed = true;
    events.removeEventListener('change', stop);
    signal.removeEventListener('abort', close);
    if (audio) {
      position = audio.currentTime;
      audio.onended = audio.onerror = null;
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
  }
  events.addEventListener('change', stop);
  signal.addEventListener('abort', close, { once: true });
  try {
    const { url } = await call(
      { op: 'play', id: String(track.sourceId) },
      signal,
    );
    if (disposed || !valid() || signal.aborted) {
      close();
      return;
    }
    audio = new AudioType();
    audio.volume = volume;
    audio.src = url;
    if (from > 0) audio.currentTime = from;
    let timer;
    try {
      await Promise.race([
        audio.play(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(Error()), 15000);
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
    if (disposed || !valid()) {
      close();
      return;
    }
    audio.onended = ended;
    audio.onerror = () => failed(false, audio.currentTime);
    return {
      close,
      get duration() {
        return Number.isFinite(audio.duration)
          ? audio.duration
          : track.duration;
      },
      get currentTime() {
        return audio.currentTime;
      },
      set currentTime(t) {
        audio.currentTime = t;
      },
      set volume(v) {
        audio.volume = v;
      },
      get paused() {
        return audio.paused;
      },
      hold(pause) {
        if (!disposed) {
          if (pause) audio.pause();
          else
            audio.play().catch(() => {
              if (!disposed) failed(true, audio.currentTime);
            });
        }
      },
    };
  } catch (e) {
    close();
    if (e.status === 401) invalidateProfile();
    throw Error(e.status ? e.message : '网易云音频未能播放，请重试');
  }
}

// Keep signed playback out of HTML media URLs, downloads and browser storage.
export async function openMember({
  track,
  from,
  volume,
  valid,
  ended,
  failed,
  controlError,
  signal,
  call = send,
}) {
  const token = crypto.randomUUID();
  let disposed = false,
    paused = false,
    pos = from,
    stamp = performance.now(),
    clock = 0,
    timer,
    adjust,
    errors = 0,
    confirmed = from;
  const invoke = (op, value) => call({ op, token, value });
  const data = await call(
    {
      op: 'open',
      token,
      id: track.sourceId,
      term: track.title.slice(0, 120),
      artist: track.artist.slice(0, 100),
      volume: Math.round(volume * 100),
      from,
      duration: track.duration,
    },
    signal,
  ).catch((e) => {
    if (e.status === 401 || /登录|会员|授权|权限/.test(e.message))
      invalidateProfile();
    throw e;
  });
  const duration = data.duration;
  function reset(n) {
    pos = n;
    stamp = performance.now();
  }
  function time() {
    return Math.min(
      duration,
      pos + (paused ? 0 : Math.max(0, performance.now() - stamp) / 1000),
    );
  }
  function close() {
    if (disposed) return;
    disposed = true;
    clearTimeout(timer);
    clearTimeout(adjust);
    globalThis.removeEventListener?.('pagehide', unload);
    return invoke('close').catch(() => {});
  }
  function unload() {
    if (disposed) return;
    fetch('/account-player', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-King': '1' },
      keepalive: true,
      body: JSON.stringify({ op: 'close', token }),
    }).catch(() => {});
  }
  if (!valid()) {
    await close();
    return;
  }
  if (!Number.isFinite(duration) || duration <= 0) {
    await close();
    throw Error('未读取到网易云歌曲时长');
  }
  globalThis.addEventListener?.('pagehide', unload);
  reset((confirmed = data.position || 0));
  function schedule() {
    clearTimeout(timer);
    if (!disposed && !paused)
      timer = setTimeout(
        sync,
        Math.max(500, Math.min(3400, (duration - time()) * 1000)),
      );
  }
  async function sync() {
    if (disposed || paused) return;
    const current = clock;
    try {
      const s = await invoke('sync');
      if (disposed || !valid()) return;
      if (current !== clock) return;
      if (s.ended) {
        if (s.replaced || confirmed < duration - 6)
          failed(s.replaced, confirmed);
        else ended();
        return;
      }
      errors = 0;
      if (Number.isFinite(s.position)) confirmed = s.position;
      if (Math.abs(time() - s.position) > 1.1) reset(s.position);
    } catch {
      if (disposed || !valid() || current !== clock) return;
      if (++errors >= 3) {
        failed(true, confirmed, 'sync');
        return;
      }
    } finally {
      schedule();
    }
  }
  function change(op, value) {
    clock++;
    return invoke(op, value)
      .then((s) => {
        if (!disposed && s.ended) failed(true);
      })
      .catch(() => {
        if (!disposed) controlError(op);
      });
  }
  schedule();
  return {
    duration,
    close,
    get currentTime() {
      return time();
    },
    set currentTime(n) {
      reset((confirmed = n));
      change('seek', n);
    },
    get paused() {
      return paused;
    },
    set volume(n) {
      clearTimeout(adjust);
      adjust = setTimeout(() => change('volume', Math.round(n * 100)), 150);
    },
    hold(value) {
      if (disposed || paused === value) return;
      reset(time());
      paused = value;
      clearTimeout(timer);
      change(value ? 'pause' : 'resume');
      if (!value) schedule();
    },
  };
}
