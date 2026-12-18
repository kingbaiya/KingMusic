import { onlineRecord } from '../../shared/library/collections.mjs';
export function restoreRecent(rows) {
  if (!Array.isArray(rows)) return [];
  const result = new Map();
  for (const t of rows.slice(0, 150)) {
    const item = typeof t === 'string' ? { id: t } : onlineRecord(t);
    if (item && !result.has(item.id)) result.set(item.id, item);
  }
  return [...result.values()];
}
export function pushRecent(rows, track) {
  const item = track.online ? onlineRecord(track) : { id: track.id };
  if (!item || rows[0]?.id === item.id) return rows;
  return [item, ...rows.filter((t) => t.id !== item.id)].slice(0, 150);
}
export function recentTracks(rows, history, byId) {
  const ids = new Set([...rows.map((t) => t.id), ...history]);
  return [...ids]
    .map((id) => byId.get(id))
    .filter(Boolean)
    .slice(0, 150);
}
