import { routeOf } from './lx-routes.mjs';
import { continuity, continuityRevision } from '../playback/continuity.mjs';
export const strategies = {
  balanced: '综合优先',
  stable: '稳定优先',
  fast: '起播速度优先',
  quality: '音质优先',
};
export function routeMode(store = globalThis.localStorage) {
  try {
    const key = JSON.parse(store?.getItem('km.workspace') || '{}')?.routeMode;
    if (Object.hasOwn(strategies, key)) return key;
  } catch {}
  return 'balanced';
}
export function highQuality(quality) {
  return typeof quality === 'string' && /flac|320|lossless|无损/i.test(quality);
}
// Recent playback is separate from server probes. Do not count a manual skip
// as a failure or a failed start as a completed stream.
export function signalMap(rows, now = Date.now()) {
  const map = new Map();
  for (const row of rows) {
    if (
      row.route === 'account' ||
      !row.route ||
      now < row.at ||
      now - row.at > 7 * 86400000
    )
      continue;
    const r = map.get(row.route) || {
      times: [],
      decisive: 0,
      breaks: 0,
      high: 0,
      known: 0,
      n: 0,
    };
    if (r.n >= 40) continue;
    r.n++;
    if (row.steady || row.finished || row.broken) r.decisive++;
    if (row.broken) r.breaks++;
    if (Number.isFinite(row.ms) && row.ms >= 0 && row.ms <= 120000)
      r.times.push(row.ms);
    if (typeof row.high === 'boolean') {
      r.known++;
      if (row.high) r.high++;
    }
    map.set(row.route, r);
  }
  for (const r of map.values()) {
    r.times.sort((a, b) => a - b);
    r.median = r.times.length ? r.times[Math.floor(r.times.length / 2)] : null;
  }
  return map;
}
let recent;
export function routeContext() {
  const now = Date.now();
  // warmNext also ranks routes on timer ticks. Only reparse after a write
  // or a short expiry for changes made by another tab.
  if (
    !recent ||
    recent.revision !== continuityRevision ||
    now - recent.at >= 3000 ||
    now < recent.at
  )
    recent = {
      revision: continuityRevision,
      at: now,
      map: signalMap(continuity().read(), now),
    };
  return { mode: routeMode(), signals: recent.map };
}
export function routeCost(key, { mode, signals }, stats) {
  const r = signals.get(key);
  const penalty = r?.breaks
    ? (r.breaks / (r.decisive + 1)) * (mode === 'stable' ? 3 : 1.8)
    : 0;
  const speed =
    r?.times.length >= 2 ? r.median : stats?.checks >= 3 ? stats.ms : null;
  const latency =
    speed == null ? 0 : Math.max(-0.3, Math.min(0.8, (speed - 1000) / 4000));
  const quality = r?.known >= 2 ? r.high / (r.known + 1) : 0;
  return (
    penalty +
    latency * (mode === 'fast' ? 1.65 : 0.35) -
    quality * (mode === 'quality' ? 1.2 : 0.12)
  );
}
export function rankedChoices(choices, pinned, context = undefined) {
  if (choices.length < 2) return choices;
  const ctx = context || routeContext();
  const cost = (v) =>
    v.id === pinned
      ? -100
      : routeCost(routeOf(v), ctx) -
        (ctx.mode === 'quality' && highQuality(v.quality) ? 0.4 : 0);
  return [...choices].sort((a, b) => cost(a) - cost(b));
}
