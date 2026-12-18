import { noteIssue } from './playback-health.mjs';
import { levelFor } from './engine-options.mjs';
import {
  onlineURL,
  directStream,
  bufferedUntil,
} from './stream-preparation.mjs';

// Handles share a clock and lifecycle. The account channel never exposes a URL.
function disconnect(v) {
  v.node?.disconnect();
  v.gain?.disconnect();
}
const bufferEngine = {
  id: 'buffer',
  label: '本地精确解码',
  effects: true,
  rate: false,
  position(v, ctx) {
    return Math.max(0, Math.min(v.duration, ctx.currentTime - v.zero));
  },
  buffered: (v) => v.duration,
  release(v) {
    v.node.onended = null;
    try {
      v.node.stop();
    } catch {}
    disconnect(v);
  },
};
const mediaEngine = {
  id: 'media',
  label: '网页流式播放',
  effects: true,
  rate: true,
  position: (v) => v.el.currentTime,
  buffered: (v) => bufferedUntil(v.el),
  seek(v, time) {
    v.el.currentTime = time;
  },
  setRate(v, rate) {
    v.el.playbackRate = rate;
  },
  release(v) {
    clearTimeout(v.timer);
    v.el.onplaying =
      v.el.onwaiting =
      v.el.onended =
      v.el.onerror =
      v.el.ondurationchange =
        null;
    v.el.pause();
    v.el.removeAttribute('src');
    v.el.load();
    disconnect(v);
  },
};
const directEngine = {
  ...mediaEngine,
  id: 'direct',
  label: '平台直连',
  effects: false,
  volume(v, value) {
    v.el.volume = value;
  },
  sink(v, id) {
    return v.el.setSinkId?.(id);
  },
};
const accountEngine = {
  id: 'member',
  label: '网易云账号',
  effects: false,
  rate: false,
  position: mediaEngine.position,
  buffered: mediaEngine.position,
  seek: mediaEngine.seek,
  volume: directEngine.volume,
  hold(v, paused) {
    v.el.hold(paused);
  },
  release(v) {
    v.el.close();
  },
};
export function engineFor(v) {
  return !v
    ? null
    : v.member
      ? accountEngine
      : v.direct
        ? directEngine
        : v.el
          ? mediaEngine
          : bufferEngine;
}
export function releaseVoice(v) {
  engineFor(v)?.release(v);
}
export function scheduleBuffer(deck, track, buf, when, from, fadeIn) {
  const ctx = deck.ctx,
    node = ctx.createBufferSource(),
    gain = ctx.createGain();
  const peak = levelFor(track, deck.fx.gain);
  gain.gain.value = peak;
  node.buffer = buf;
  node.connect(gain);
  gain.connect(deck.input);
  const v = {
    node,
    gain,
    track,
    when,
    zero: when - from,
    duration: buf.duration,
    end: when + buf.duration - from,
  };
  if (fadeIn > 0) {
    gain.gain.setValueAtTime(0, when);
    gain.gain.linearRampToValueAtTime(peak, when + fadeIn);
  }
  node.onended = () => deck.ended(v);
  node.start(when, from);
  return v;
}
export async function loadMedia(deck, t, from) {
  const seq = deck.serial;

  const transfer = deck.handoff;
  const warm = transfer ? await transfer.consume(t) : null;
  if (deck.handoff === transfer) deck.handoff = null;
  if (seq !== deck.serial) {
    if (warm) releaseVoice({ el: warm });
    return;
  }
  let url = '/audio/' + t.id;
  if (t.online && !warm) {
    const controller = (deck.resolving = new AbortController());
    try {
      url = await onlineURL(t, controller.signal);
    } finally {
      if (deck.resolving === controller) deck.resolving = null;
    }
  }
  if (seq !== deck.serial) return;
  const el = warm || new Audio();
  el.preload = 'auto';
  el.defaultPlaybackRate = el.playbackRate = deck.fx.rate;
  el.preservesPitch = true;
  const direct = directStream(t);
  if (t.online && !direct) el.crossOrigin = 'anonymous';
  if (direct) {
    el.volume = deck.volume;
    if (deck.sink) await el.setSinkId?.(deck.sink).catch(() => {});
    if (seq !== deck.serial) {
      releaseVoice({ el, direct });
      return;
    }
  }
  if (!warm) el.src = url;
  const node = direct ? null : deck.ctx.createMediaElementSource(el);
  const gain = direct ? null : deck.ctx.createGain();
  node?.connect(gain);
  gain?.connect(deck.input);
  if (gain) gain.gain.value = levelFor(t, deck.fx.gain);
  const v = (deck.current = {
    track: t,
    el,
    direct,
    node,
    gain,
    duration: t.duration,
  });
  return startMedia(deck, v, from);
}
export async function startMedia(deck, v, from = 0) {
  const { el, track: t } = v;
  el.ondurationchange = () => {
    if (Number.isFinite(el.duration)) v.duration = el.duration;
  };
  el.onended = () => deck.ended(v);
  el.onerror = () => {
    const fault = Error(
      el.error?.code === 2
        ? '网络异常'
        : el.error?.code === 3
          ? '音频解码失败'
          : 'Audio unavailable',
    );
    if (!v.ready) rejectLoad(fault);
    else if (deck.current === v) deck.failed(fault);
  };
  if (from) el.currentTime = from;
  // Bound loading and mid-song stalls. Only the active instance may recover.
  let rejectLoad;
  const loading = new Promise((_, reject) => {
    rejectLoad = reject;
  });
  const watchdog = () => {
    clearTimeout(v.timer);
    if (t.online)
      v.timer = setTimeout(() => {
        if (deck.current === v || deck.mixing === v) {
          if (v.ready) deck.failed(Error('网络超时'));
          else rejectLoad(Error('Audio loading timeout'));
        }
      }, 13000);
  };
  el.onwaiting = watchdog;
  el.onplaying = () => clearTimeout(v.timer);
  watchdog();
  try {
    await Promise.race([el.play(), loading]);
    v.ready = true;
    if (Number.isFinite(el.duration) && el.duration > 0)
      v.duration = el.duration;
  } finally {
    clearTimeout(v.timer);
  }
}
export async function connectAccount(deck, track, from, seq) {
  const valid = () => seq === deck.serial;
  const controller = (deck.resolving = new AbortController());
  const volume = deck.volume;
  const halt = (position) => {
    if (valid()) {
      deck.offset = Number.isFinite(position) ? position : deck.time;
      deck.stop();
      deck.callbacks.state?.(false);
    }
  };
  const fail = (replaced, confirmed, reason) => {
    if (!valid()) return;
    if (replaced || !deck.running) {
      halt(confirmed);
      if (reason === 'sync') {
        noteIssue('进度连接中断', 'account');
        deck.callbacks.notice?.('网易云连接中断，点击播放从上次确认的位置继续');
      }
      return;
    }
    if (
      !deck.memberRetried &&
      Number.isFinite(confirmed) &&
      confirmed > 0 &&
      confirmed < deck.duration - 6
    ) {
      deck.callbacks.disrupted?.();
      deck.callbacks.notice?.('网易云播放中断，正在从上次进度恢复');
      void deck.play(track, confirmed, false, true);
    } else deck.failed();
  };
  try {
    const el = await deck.callbacks.member({
      track,
      from,
      volume,
      signal: controller.signal,
      valid,
      ended: () => {
        if (valid()) deck.ended(deck.current);
      },
      failed: fail,
      controlError: (op) => {
        if (valid()) {
          deck.callbacks.notice?.('网易云播放控制失败，请重试');
          if (op === 'pause' || op === 'resume') halt();
        }
      },
    });
    if (!valid()) {
      el?.close();
      return true;
    }
    if (el) {
      if (deck.volume !== volume) el.volume = deck.volume;
      deck.current = {
        member: true,
        track,
        el,
        direct: true,
        ready: true,
        duration: el.duration,
      };
      deck.handoff?.clear();
      deck.handoff = null;
      deck.usedRoute = track.id;
      deck.callbacks.route?.({ ...track, accountPlaying: true }, false);
      deck.callbacks.started?.(track);
      return true;
    }
  } catch (e) {
    if (!valid()) return true;
    deck.memberError = noteIssue(e, 'account');
    if (track.accountChoice) {
      halt();
      deck.callbacks.notice?.(deck.memberError);
      return true;
    }
  } finally {
    if (deck.resolving === controller) deck.resolving = null;
  }
  return false;
}
