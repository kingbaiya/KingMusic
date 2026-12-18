import { createAudioMemory } from './audio-memory.mjs';
import { tone, gains } from './pro-tone.mjs';
import {
  settings,
  standard,
  buildStereo,
  levelFor,
  migrateEQ,
} from './engine-options.mjs';
import { StreamPreparation, directStream } from './stream-preparation.mjs';
import {
  engineFor,
  releaseVoice,
  scheduleBuffer,
  connectAccount,
  loadMedia,
  startMedia,
} from './audio-engines.mjs';

export const bands = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
export const presets = {
  原声: [0, 0, 0, 0, 0, 0],
  流行: [-1, 1, 2, 3, 2, 0],
  人声: [-3, -1, 1, 4, 3, 1],
  低音: [5, 4, 2, 0, 0, 1],
  摇滚: [4, 2, -1, -2, 2, 4],
  柔和: [1, 2, 1, 0, -2, -3],
};
for (const name of Object.keys(presets))
  presets[name] = migrateEQ(presets[name]);
export const clamp = (x, a, b) => Math.min(b, Math.max(a, Number(x) || 0));
export function readPref(name, fallback) {
  try {
    return JSON.parse(localStorage.getItem('km.' + name)) ?? fallback;
  } catch {
    return fallback;
  }
}
export function remember(name, data) {
  try {
    localStorage.setItem('km.' + name, JSON.stringify(data));
  } catch {}
}
export function insertNext(ids, current, id) {
  if (current === id) return ids;
  const a = ids.filter((x) => x !== id);
  a.splice(a.indexOf(current) + 1, 0, id);
  return a;
}
// A direct play keeps an existing entry where the listener put it.
// Only a deliberate list switch should replace the rest of the queue.
export function queueForSong(ids, current, id, policy) {
  if (ids.includes(id)) return ids;
  if (policy === 'tail' || !ids.includes(current)) return [...ids, id];
  return insertNext(ids, current, id);
}
export function reorder(ids, from, to) {
  const i = ids.indexOf(from),
    j = ids.indexOf(to);
  if (i < 0 || j < 0 || i === j) return ids;
  const a = [...ids];
  a.splice(i, 1);
  a.splice(j, 0, from);
  return a;
}
export function nextId(
  ids,
  id,
  { mode = 0, random = false, forced, auto = true, delta = 1 } = {},
) {
  if (!ids.length) return null;
  if (delta > 0 && forced && forced !== id && ids.includes(forced))
    return forced;
  if (auto && mode === 2) return id;
  const i = ids.indexOf(id);
  if (i < 0) return delta > 0 ? ids[0] : ids.at(-1);
  if (random && ids.length > 1)
    return ids[
      (i + 1 + Math.floor(Math.random() * (ids.length - 1))) % ids.length
    ];
  if (auto && !mode && i === ids.length - 1) return null;
  return ids[(i + ids.length + delta) % ids.length];
}
export function overlap(seconds, left, right) {
  return Math.min(
    clamp(seconds, 0, 8),
    Math.max(0, left / 2),
    Math.max(0, right / 2),
  );
}
// Use the audio clock for the actual transition. React only paints its position.
export class Deck {
  constructor() {
    this.current = null;
    this.upcoming = null;
    this.tail = null;
    this.offset = 0;
    this.running = false;
    this.serial = 0;
    this.plan = 0;
    this.cache = new Map();
    this.memory = createAudioMemory(readPref('audioLimit', 64));
    this.prefetch = new StreamPreparation();
    this.preload = true;
    this.callbacks = {};
    this.fade = 0;
    this.bands = presets['原声'];
    this.proTone = tone(readPref('proTone', {}));
    this.volume = 0.74;
    this.fx = standard;
  }
  init() {
    if (!this.ctx) {
      const ctx = (this.ctx = new AudioContext());
      const input = (this.input = ctx.createGain());
      this.stereo = buildStereo(ctx, input);
      this.stereo.set(this.fx);
      let last = this.stereo.out;
      this.filters = bands.map((hz, i) => {
        const f = ctx.createBiquadFilter();
        f.frequency.value = hz;
        f.type =
          i === 0
            ? 'lowshelf'
            : i === bands.length - 1
              ? 'highshelf'
              : 'peaking';
        f.Q.value = 0.85;
        last.connect(f);
        last = f;
        return f;
      });
      this.output = ctx.createGain();
      this.last = last;
      last.connect(this.output);
      this.applyDynamics();
      this.output.connect(ctx.destination);
      this.output.gain.value = this.volume;
      this.setTone(this.bands);
    }
    return this.ctx.resume();
  }
  async outputTo(id) {
    await this.init();
    await this.ctx.setSinkId(id);
    this.sink = id;
    await engineFor(this.current)?.sink?.(this.current, id);
  }
  setLoop(loop) {
    this.loop = loop;
    if (loop?.b) this.prefetch.clear();
    this.cancelPlan();
    this.prepare();
  }
  tune(value) {
    const before = this.fx;
    this.fx = settings(value);
    this.stereo?.set(this.fx);
    const v = this.current;
    if (!v) return;
    engineFor(v)?.setRate?.(v, this.fx.rate);
    if (!v.el && before.rate !== this.fx.rate && this.running) {
      this.play(this.track, this.time, false);
      return;
    }
    if (before.gain !== this.fx.gain && v.gain)
      v.gain.gain.setTargetAtTime(
        levelFor(v.track, this.fx.gain),
        this.ctx.currentTime,
        0.02,
      );
    this.cancelPlan();
    this.prepare();
  }
  applyDynamics() {
    if (!this.last || !this.ctx.createDynamicsCompressor) return;
    this.last.disconnect();
    this.compressor?.disconnect();
    if (this.leveling) {
      const c = (this.compressor = this.ctx.createDynamicsCompressor());
      c.threshold.value = -18;
      c.knee.value = 18;
      c.ratio.value = 3;
      c.attack.value = 0.012;
      c.release.value = 0.25;
      this.last.connect(c);
      c.connect(this.output);
    } else this.last.connect(this.output);
  }
  get engine() {
    return engineFor(this.current);
  }
  get buffered() {
    return this.engine?.buffered(this.current) ?? 0;
  }
  setOptions(preload, leveling) {
    this.preload = preload;
    if (!preload) {
      this.prefetch.clear();
      this.cancelPlan();
      this.prune(this.track?.id);
    } else this.prepare();
    if (this.leveling !== leveling) {
      this.leveling = leveling;
      this.applyDynamics();
    }
  }
  setVolume(v) {
    this.volume = clamp(v, 0, 1);
    engineFor(this.current)?.volume?.(this.current, this.volume);
    if (this.ctx)
      this.output.gain.setTargetAtTime(
        this.volume,
        this.ctx.currentTime,
        0.012,
      );
  }
  setPro(v) {
    this.proTone = tone(v);
    remember('proTone', this.proTone);
    this.setTone(this.bands);
  }
  updateLevel() {
    const v = this.current;
    if (v?.gain)
      v.gain.gain.setTargetAtTime(
        levelFor(v.track, this.fx.gain),
        this.ctx.currentTime,
        0.02,
      );
  }
  setTone(values) {
    this.bands = values.map((x) => clamp(x, -10, 10));
    if (!this.ctx) return;
    const effective = gains(this.bands, this.proTone);
    this.filters.forEach((f, i) => {
      f.frequency.value = this.proTone.frequency[i];
      f.Q.value = this.proTone.q[i];
    });
    this.input.gain.setTargetAtTime(
      10 ** (-Math.max(0, ...effective) / 20),
      this.ctx.currentTime,
      0.018,
    );
    this.filters.forEach((f, i) =>
      f.gain.setTargetAtTime(effective[i], this.ctx.currentTime, 0.018),
    );
  }
  get time() {
    return this.engine?.position(this.current, this.ctx) ?? this.offset;
  }
  get duration() {
    return (
      this.current?.duration ||
      this.track?.duration ||
      (this.paused?.id === this.track?.id ? this.paused?.duration : 0) ||
      0
    );
  }
  async buffer(t) {
    // Keep long tracks and large multichannel files on the streaming path.
    if (
      this.fx.rate !== 1 ||
      t.online ||
      !t.duration ||
      t.duration > 420 ||
      t.quality?.bytes > 90000000 ||
      t.duration * (t.quality?.channels || 2) * this.ctx.sampleRate * 4 >
        128000000
    )
      return null;
    const entry = this.cache.get(t.id);
    if (entry?.track === t) return entry.promise;
    if (entry) {
      entry.ctl.abort();
      this.cache.delete(t.id);
    }
    const previous = this.memory.take(t);
    if (previous) return previous;
    const stamp = this.memory.version;
    const ctl = new AbortController();
    const promise = (async () => {
      try {
        const r = await fetch('/audio/' + t.id, { signal: ctl.signal });
        if (!r.ok || Number(r.headers.get('content-length')) > 90000000) {
          await r.body?.cancel();
          return null;
        }
        const decoded = await this.ctx.decodeAudioData(await r.arrayBuffer());
        if (!ctl.signal.aborted) this.memory.save(t, decoded, stamp);
        return decoded;
      } catch {
        return null;
      }
    })();
    this.cache.set(t.id, { promise, ctl, track: t });
    return promise;
  }
  prune(...ids) {
    for (const [id, entry] of this.cache)
      if (!ids.includes(id)) {
        entry.ctl.abort();
        this.cache.delete(id);
      }
  }
  source(...args) {
    return scheduleBuffer(this, ...args);
  }
  async stream(t, from) {
    if (!t.online || !this.callbacks.outcome) return this.loadStream(t, from);
    const seq = this.serial,
      start = Date.now();
    try {
      await this.loadStream(t, from);
    } catch (e) {
      if (
        seq === this.serial &&
        e.name !== 'NotAllowedError' &&
        e.name !== 'AbortError'
      )
        this.callbacks.outcome(t, false, Date.now() - start, e);
      throw e;
    }
    if (seq === this.serial)
      this.callbacks.outcome(t, true, Date.now() - start);
  }
  loadStream(t, from) {
    return loadMedia(this, t, from);
  }
  dispose(v) {
    releaseVoice(v);
  }
  cancelPlan() {
    this.plan++;
    this.readyLocal = null;
    this.localMedia = null;
    if (this.mixing) {
      this.dispose(this.mixing);
      this.mixing = null;
    }
    if (this.upcoming) {
      const v = this.current;
      if (v && !v.el) {
        const par = v.gain.gain,
          now = this.ctx.currentTime;
        par.cancelScheduledValues(now);
        par.setValueAtTime(levelFor(v.track, this.fx.gain), now);
      }
      this.dispose(this.upcoming);
      this.upcoming = null;
    }
    this.planKey = '';
  }
  stop(keepWarm = false) {
    this.handoff?.clear();
    this.handoff = null;
    if (!keepWarm) this.prefetch.clear();
    this.serial++;
    this.reconnect?.abort();
    this.reconnect = null;
    this.recovery?.controller.abort();
    this.recovery = null;
    this.resolving?.abort();
    this.resolving = null;
    this.cancelPlan();
    this.dispose(this.tail);
    this.dispose(this.current);
    this.tail = this.current = null;
    this.running = false;
  }
  pause() {
    if (this.engine?.hold) {
      this.offset = this.time;
      this.running = false;
      this.engine.hold(this.current, true);
      this.callbacks.state?.(false);
      return;
    }
    this.tick();
    this.offset = this.time;
    if (this.track?.online)
      this.paused = {
        id: this.track.id,
        duration: this.duration,
        route: this.current?.track,
      };
    this.stop();
    this.callbacks.state?.(false);
  }
  async failed(error) {
    if (error) this.failure = error;
    if (this.current?.ready) this.callbacks.disrupted?.();
    if (this.current?.member && this.track?.accountChoice) {
      this.offset = this.time;
      this.stop();
      this.callbacks.state?.(false);
      this.callbacks.notice?.('网易云账号播放中断，请重新播放');
      return;
    }
    if (
      this.running &&
      this.track?.online &&
      globalThis.navigator?.onLine === false &&
      globalThis.window
    ) {
      if (this.reconnect) return;
      const ctl = (this.reconnect = new AbortController()),
        seq = this.serial,
        from = this.time || this.offset;
      this.offset = from;
      this.cancelPlan();
      this.dispose(this.current);
      this.current = null;
      this.callbacks.route?.(null, true);
      const online = await new Promise((resolve) => {
        const timeout = setTimeout(() => resolve(false), 30000);
        const finish = () => {
          clearTimeout(timeout);
          resolve(true);
        };
        ctl.signal.addEventListener('abort', finish, { once: true });
        window.addEventListener('online', finish, {
          signal: ctl.signal,
          once: true,
        });
      });
      ctl.abort();
      if (seq !== this.serial) return;
      this.reconnect = null;
      if (online && this.running) {
        await this.play(this.track, from, false);
        return;
      }
    }
    if (this.track?.online && this.callbacks.alternates && this.running) {
      if (this.recovery?.busy) return;
      if (
        this.current?.ready &&
        !this.current.member &&
        this.current.track?.online
      )
        this.callbacks.interrupted?.(this.current.track);
      const original = this.track;
      const from =
        this.current?.ready && this.time > 0 ? this.time : this.offset;
      this.offset = from;
      const seq = ++this.serial;
      this.resolving?.abort();
      this.cancelPlan();
      this.dispose(this.current);
      this.current = null;
      if (!this.recovery) {
        const controller = new AbortController();
        const candidates = this.callbacks.alternates(
          original,
          controller.signal,
        );
        this.recovery = { controller, candidates };
      }
      const job = this.recovery;
      job.busy = true;
      this.callbacks.route?.(null, true);
      try {
        while (seq === this.serial) {
          const { value: t, done } = await job.candidates.next();
          if (seq !== this.serial) return;
          if (done) break;
          try {
            if (t.id === this.resumedRoute) continue;
            await this.stream(t, Math.min(from, Math.max(0, t.duration - 0.1)));
            if (seq !== this.serial) return;
            job.busy = false;
            this.callbacks.route?.(t, false);
            this.callbacks.started?.(original);
            this.prepare();
            return;
          } catch {
            if (seq !== this.serial) return;
            this.dispose(this.current);
            this.current = null;
          }
        }
      } catch {}
      if (seq !== this.serial) return;
    }
    this.stop();
    this.callbacks.state?.(false);
    this.callbacks.error?.(this.track, this.failure);
  }
  async play(track, from = 0, soft = true, retryingMember = false) {
    this.memberRetried = retryingMember;
    this.failure = null;
    if (!track) return;
    if (
      this.current?.member &&
      this.track?.id === track.id &&
      !this.running &&
      from > 0
    ) {
      this.running = true;
      this.engine.hold(this.current, false);
      this.callbacks.state?.(true);
      this.callbacks.started?.(track, false, true);
      return;
    }
    if (this.loop?.id !== track.id) this.loop = null;
    if (!from && soft && track.duration > this.fx.intro + this.fx.outro + 2)
      from = this.fx.intro;
    this.stop(
      this.prefetch.matches(track) ||
        !!(track.online && this.callbacks.preferred),
    );
    this.running = true;
    let resume =
      this.paused?.id === track.id &&
      from > 0 &&
      this.callbacks.alternates &&
      this.paused.route?.id !== track.id
        ? this.paused.route
        : null;
    let denied = false;
    if (track.online && track.key !== 'webdav' && this.callbacks.preferred) {
      const alt = this.callbacks.preferred(track);
      denied = !alt;
      resume = alt?.id !== track.id ? alt : null;
    }
    // Transfer ownership before React updates the queue. A new plan can no
    // longer clear the audio being opened, including a pending URL lookup.
    if (this.prefetch.matches(resume || track)) {
      this.handoff = this.prefetch;
      this.prefetch = new StreamPreparation(
        this.handoff.resolve,
        this.handoff.create,
      );
    } else this.prefetch.clear();
    this.usedRoute = resume?.id || track.id;
    this.resumedRoute = resume?.id;
    this.paused = null;
    this.track = track;
    this.callbacks.route?.(resume || null, false);
    this.offset = from;
    const seq = this.serial;
    this.prune(track.id);
    this.callbacks.state?.(true);
    try {
      await this.init();
      if (seq !== this.serial) return;
      this.memberError = null;
      if (
        this.callbacks.member &&
        track.online &&
        track.key === 'netease' &&
        !track.via
      ) {
        if (await connectAccount(this, track, from, seq)) return;
      }
      if (denied) return this.failed();
      const buf = await this.buffer(track);
      if (seq !== this.serial) return;
      if (buf) {
        this.handoff?.clear();
        this.handoff = null;
        const pos =
          from >= buf.duration - 0.05 ? 0 : clamp(from, 0, buf.duration);
        this.current = this.source(
          track,
          buf,
          this.ctx.currentTime,
          pos,
          soft && this.fade ? Math.min(0.22, this.fade) : 0,
        );
      } else await this.stream(resume || track, from);
      if (seq !== this.serial) return;
      this.callbacks.started?.(track);
      this.prepare();
    } catch (e) {
      if (seq === this.serial) await this.failed(e);
    }
  }
  seek(time) {
    const to = clamp(time, 0, Math.max(0, this.duration - 0.025));
    if (this.mixing) this.cancelPlan();
    if (this.engine?.seek) {
      this.engine.seek(this.current, to);
      return;
    }
    if (this.running) this.play(this.track, to, false);
    else this.offset = to;
  }
  status() {
    const engine = this.engine,
      slot = this.prefetch.slot;
    const name = engine?.label || (this.running ? '正在连接' : '待播放');
    const detail =
      engine?.id === 'member'
        ? '由网易云授权播放，网页音效、变速和交叉淡化不可用。'
        : engine?.id === 'direct'
          ? '平台直连支持音量和变速，网页音效不生效。'
          : engine?.id === 'media'
            ? '流式播放按网络和浏览器缓冲情况衔接。'
            : '本地曲目解码完成后可按音频时钟衔接。';
    const next = !this.preload
      ? '预缓冲已关'
      : !this.running
        ? '已暂停'
        : !this.next
          ? '没有下一首'
          : this.loop?.b
            ? '片段循环中'
            : this.upcoming
              ? this.fade
                ? '已安排交叉淡化'
                : '已安排无缝衔接'
              : this.mixing
                ? '正在切换'
                : this.readyLocal === this.next.id
                  ? '下一首已解码'
                  : slot?.el?.readyState >= 3
                    ? '下一首已缓冲'
                    : slot?.failed
                      ? '切歌时重试'
                      : slot
                        ? '准备下一首'
                        : '等待衔接';
    return { engine: name, next, detail };
  }
  async prepare() {
    const v = this.current,
      t = this.next;
    if (!v || !this.running || (v.el && !v.ready)) return;
    const key = [
      t?.id || '-',
      this.fade,
      this.preload,
      this.fx.rate,
      this.fx.intro,
      this.fx.outro,
    ].join('|');
    if (this.planKey === key) return;
    this.cancelPlan();
    this.planKey = key;
    this.prune(v.track.id, this.preload ? t?.id : null);
    if (!this.preload || !t || t.online || this.loop?.b) return;
    const version = this.plan;
    const buf = await this.buffer(t);
    if (version !== this.plan || this.current !== v) return;
    if (!buf) {
      this.localMedia = t.id;
      return;
    }
    this.readyLocal = t.id;
    if (v.el) return;
    const { intro, outro } = this.fx;
    const from = buf.duration > intro + outro + 2 ? intro : 0;
    const cut = v.duration > intro + outro + 2 ? outro : 0;
    const end = v.end - cut;
    const remain = end - this.ctx.currentTime;
    if (remain < 0.025) return;
    const fade = overlap(this.fade, remain, buf.duration - from);
    const at = end - fade;
    this.upcoming = this.source(t, buf, at, from, fade);
    if (fade > 0) {
      v.gain.gain.setValueAtTime(levelFor(v.track, this.fx.gain), at);
      v.gain.gain.linearRampToValueAtTime(0, end);
    } else if (cut > 0) v.gain.gain.setValueAtTime(0, end);
    this.upcoming.releaseAt = cut > 0 ? end : null;
  }
  configure(next, fade) {
    if (this.next?.id !== next?.id) this.prefetch.clear();
    this.next = next;
    this.fade = clamp(fade, 0, 8);
    this.prepare();
  }
  async blend(next, old, el) {
    const now = Date.now(),
      seq = this.serial;
    const v = (this.mixing = { el, track: next, duration: next.duration });
    try {
      v.node = this.ctx.createMediaElementSource(el);
      v.gain = this.ctx.createGain();
      v.gain.gain.value = 0;
      v.node.connect(v.gain);
      v.gain.connect(this.input);
      el.playbackRate = el.defaultPlaybackRate = this.fx.rate;
      await startMedia(this, v);
      if (
        this.mixing !== v ||
        seq !== this.serial ||
        this.current !== old ||
        next.id !== this.next?.id
      )
        return;
      const at = this.ctx.currentTime,
        len = Math.max(
          0.05,
          Math.min(this.fade, (this.duration - this.time) / this.fx.rate),
        );
      old.gain.gain.cancelScheduledValues(at);
      old.gain.gain.setValueAtTime(old.gain.gain.value, at);
      old.gain.gain.linearRampToValueAtTime(0, at + len);
      v.gain.gain.setValueAtTime(0, at);
      v.gain.gain.linearRampToValueAtTime(
        levelFor(next, this.fx.gain),
        at + len,
      );
      if (Number.isFinite(el.duration)) v.duration = el.duration;
      this.dispose(this.tail);
      this.tail = old;
      this.current = v;
      this.track = next;
      this.next = null;
      this.planKey = '';
      this.plan++;
      v.ready = true;
      this.mixing = null;
      this.offset = 0;
      this.resumedRoute = null;
      this.recovery?.controller.abort();
      this.recovery = null;
      this.callbacks.route?.(null, false);
      if (next.online) this.callbacks.outcome?.(next, true, Date.now() - now);
      this.callbacks.started?.(next, true);
    } catch {
    } finally {
      if (this.mixing === v) {
        this.dispose(v);
        this.mixing = null;
      }
    }
  }
  advance() {
    if (this.upcoming && this.ctx.currentTime >= this.upcoming.when) {
      this.dispose(this.tail);
      this.tail = this.current;
      this.tail.releaseAt = this.upcoming.releaseAt;
      this.current = this.upcoming;
      this.current.releaseAt = null;
      this.upcoming = null;
      this.track = this.current.track;
      this.offset = 0;
      this.next = null;
      this.planKey = '';
      this.plan++;
      this.callbacks.route?.(null, false);
      this.callbacks.started?.(this.track, true);
    }
    if (this.tail?.releaseAt && this.ctx.currentTime >= this.tail.releaseAt) {
      this.dispose(this.tail);
      this.tail = null;
    }
  }
  warmNext() {
    const next = this.next;
    const local = next && !next.online && next.id === this.localMedia;
    if (
      !this.running ||
      !this.current ||
      !this.preload ||
      this.loop?.b ||
      this.recovery?.busy ||
      !next ||
      next.id === this.track?.id ||
      (!next.online && !local) ||
      next.key === 'webdav' ||
      next.accountChoice ||
      (!local && globalThis.navigator?.connection?.saveData === true)
    ) {
      if (this.prefetch.slot) this.prefetch.clear();
      return;
    }
    const trim =
      this.duration > this.fx.intro + this.fx.outro + 2 ? this.fx.outro : 0;
    const remaining = this.duration - this.time - trim;
    const rate = this.current.member ? 1 : this.fx.rate;
    const seconds = remaining / rate;
    if (seconds <= 0) return;
    if (seconds > 22) {
      if (this.prefetch.slot) this.prefetch.clear();
      return;
    }
    const candidate =
      next.online && this.callbacks.preferred
        ? this.callbacks.preferred(next)
        : next;
    if (!candidate) {
      this.prefetch.clear();
      return;
    }
    const authorization =
      next.key === 'netease' && !next.via && this.callbacks.wantsMember?.();
    const mix =
      this.fade > 0 &&
      !this.fx.intro &&
      !this.fx.outro &&
      !this.current.direct &&
      this.current.gain &&
      !directStream(candidate) &&
      candidate.id === next.id &&
      !authorization;
    if (this.mixing) return;
    const advance = seconds <= Math.max(7, this.fade + 4);
    this.prefetch.plan(candidate, seconds, true, { advance, local });
    const warm = this.prefetch.slot?.el;
    if (
      mix &&
      warm?.readyState >= 3 &&
      remaining > 0.12 &&
      remaining <=
        Math.min(this.fade * rate, this.duration / 2, next.duration / 2)
    ) {
      const el = this.prefetch.take(candidate);
      if (el) this.blend(next, this.current, el);
    }
  }
  tick() {
    this.advance();
    if (
      this.running &&
      this.current &&
      (!this.current.el || this.current.ready)
    ) {
      if (this.loop?.b && this.loop.id === this.track.id) {
        if (this.time >= this.loop.b) {
          this.seek(this.loop.a);
          return;
        }
      } else if (
        this.fx.outro &&
        this.duration > this.fx.intro + this.fx.outro + 2 &&
        this.time >= this.duration - this.fx.outro
      ) {
        this.offset = 0;
        this.stop(true);
        this.callbacks.state?.(false);
        this.callbacks.ended?.();
        return;
      }
    }
    this.warmNext();
  }
  ended(v) {
    if (this.current === v && this.loop?.b && this.loop.id === this.track.id) {
      this.seek(this.loop.a);
      return;
    }
    this.advance();
    if (v === this.tail) {
      this.dispose(v);
      this.tail = null;
      return;
    }
    if (v !== this.current) return;
    this.offset = 0;
    this.stop(true);
    this.callbacks.ended?.();
  }
}
