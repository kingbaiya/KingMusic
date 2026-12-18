import { isBackup } from '../sources/lx-routes.mjs';
import { transport } from '../runtime.mjs';
export function streamKey(t) {
  return isBackup(t.via) ? t.via : t.key;
}
export function directStream(t) {
  return !!t.online && ['migu', 'kuwo'].includes(t.key);
}
export function bufferedUntil(el) {
  if (!el) return 0;
  try {
    for (let i = 0; i < el.buffered.length; i++)
      if (
        el.buffered.start(i) <= el.currentTime + 0.05 &&
        el.buffered.end(i) >= el.currentTime
      )
        return el.buffered.end(i);
  } catch {}
  return 0;
}
export async function onlineURL(track, signal) {
  const r = await transport('/online', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-King': '1' },
    signal: AbortSignal.any([signal, AbortSignal.timeout(15000)]),
    body: JSON.stringify({
      op: 'play',
      key: streamKey(track),
      id: track.sourceId,
    }),
  });
  const data = await r.json();
  if (!r.ok || !data.url)
    throw Object.assign(Error(data.error || 'Unavailable source'), {
      status: r.status,
    });
  return data.url;
}
const signature = (t) => [t.id, streamKey(t), t.sourceId].join('|');
export class StreamPreparation {
  constructor(resolve = onlineURL, create = () => new Audio()) {
    this.resolve = resolve;
    this.create = create;
  }
  matches(t) {
    return !!(this.slot && t && this.slot.key === signature(t));
  }
  clear() {
    const slot = this.slot;
    this.slot = null;
    if (!slot) return;
    slot.ctl.abort();
    if (slot.el) {
      slot.el.removeAttribute?.('src');
      slot.el.load?.();
    }
  }
  async plan(
    track,
    remaining,
    enabled = true,
    { advance = false, local = false } = {},
  ) {
    if (
      !enabled ||
      !track?.id ||
      (track.online ? !track.sourceId : !local) ||
      track.key === 'webdav' ||
      !(remaining > 0 && remaining <= 22)
    ) {
      if (this.slot) this.clear();
      return;
    }
    const key = signature(track);
    if (this.slot?.key === key) {
      const slot = this.slot;
      if (!slot.el?.error && !slot.failed && Date.now() - slot.at < 28000) {
        if (advance && !slot.advance) {
          slot.advance = true;
          if (slot.el) slot.el.preload = 'auto';
        }
        return;
      }
      if (slot.retried || Date.now() - slot.at < 2500 || remaining < 1) return;
    }
    const retried = this.slot?.key === key;
    this.clear();
    const slot = (this.slot = {
      key,
      advance,
      retried,
      ctl: new AbortController(),
      at: Date.now(),
    });
    try {
      slot.pending = track.online
        ? this.resolve(track, slot.ctl.signal)
        : Promise.resolve('/audio/' + track.id);
      const url = await slot.pending;
      if (slot !== this.slot || slot.ctl.signal.aborted) return;
      const el = (slot.el = this.create());
      if (track.online && !directStream(track)) el.crossOrigin = 'anonymous';
      el.preload = slot.advance ? 'auto' : 'metadata';
      el.src = url;
    } catch {
      slot.failed = true; /* A background miss never interrupts current playback. */
    }
  }
  async consume(t) {
    const slot = this.slot;
    if (!this.matches(t) || slot.el || slot.failed) return this.take(t);
    try {
      await slot.pending;
    } catch {}
    return slot === this.slot ? this.take(t) : null;
  }
  take(t) {
    const slot = this.slot;
    if (
      !slot ||
      !t?.id ||
      slot.key !== signature(t) ||
      !slot.el ||
      slot.el.error ||
      Date.now() - slot.at > 30000
    ) {
      this.clear();
      return null;
    }
    this.slot = null;
    return slot.el;
  }
}
