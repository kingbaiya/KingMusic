import { platformOf, routeOf, routeKeys, isLX } from './lx-routes.mjs';
const slot = 'km.source-wins.v1';
export function historyOfRoutes(
  store = globalThis.localStorage,
  now = Date.now(),
) {
  try {
    return JSON.parse(store?.getItem(slot) || '[]')
      .filter(
        (x) =>
          x &&
          typeof x.id === 'string' &&
          now >= x.at &&
          now - x.at < 30 * 86400000 &&
          (routeKeys.includes(x.route) || isLX(x.route)),
      )
      .slice(0, 300);
  } catch {
    return [];
  }
}
export function noteRoute(
  t,
  ok,
  store = globalThis.localStorage,
  now = Date.now(),
) {
  try {
    const id = String(t.sourceId),
      route = routeOf(t);
    if (
      !t.online ||
      !/^\w{1,64}$/.test(id) ||
      platformOf(route) !== t.key ||
      !(routeKeys.includes(route) || isLX(route))
    )
      return;
    const rows = historyOfRoutes(store, now).filter(
      (x) => x.id !== id || x.route !== route,
    );
    if (ok)
      rows.unshift({
        route,
        id,
        at: now,
        quality:
          typeof t.quality === 'string' && /^[\w -]{1,15}$/.test(t.quality)
            ? t.quality
            : '',
      });
    store?.setItem(slot, JSON.stringify(rows.slice(0, 300)));
  } catch {}
}
export function priorRoute(items, rows = historyOfRoutes()) {
  const ids = new Set(
    items.map(
      (t) => t.key + ':' + (t.sourceId || (t.key === 'kugou' ? t.hash : t.id)),
    ),
  );
  return rows.find((r) => ids.has(platformOf(r.route) + ':' + r.id));
}
export function clearRoutes() {
  try {
    localStorage.removeItem(slot);
  } catch {}
}

// A real start failure is specific to the recording. Keep it separate from
// global server health so a missing song cannot disable an entire platform.
const misses = new Map();
const routeId = (r, t) =>
  r + ':' + (t.sourceId || (t.key === 'kugou' ? t.hash : t.id));
export function rememberStart(t, ok, now = Date.now()) {
  if (!t?.online || !t.sourceId || t.key === 'webdav') return;
  const id = routeId(routeOf(t), t);
  misses.delete(id);
  if (!ok) misses.set(id, now + 120000);
  if (misses.size > 400) misses.delete(misses.keys().next().value);
}
export function routeAdjustment(key, items, stats, now = Date.now()) {
  const recentFailure = items.some(
    (t) => t.key === platformOf(key) && misses.get(routeId(key, t)) > now,
  );
  const rate =
    stats?.starts >= 3 ? (stats.played + 1) / (stats.starts + 2) : 0.5;
  return (recentFailure ? 9 : 0) + (0.5 - rate) * 1.5;
}
