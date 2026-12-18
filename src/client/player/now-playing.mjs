import { sameRecording } from '../../shared/library/discovery.mjs';
import { isCurrent } from '../../shared/library/listening.mjs';

// A queue entry keeps its original ID even when the decoder uses a fallback.
function sourceMatch(a, b) {
  return (
    a?.key &&
    a.key === b?.key &&
    ((a.sourceId && a.sourceId === (b.sourceId || b.hash || b.mid || b.id)) ||
      (a.key === 'qq' && a.playerId && a.playerId === b.playerId))
  );
}
function bestIndex(rows, score) {
  let best = 0,
    index = -1;
  for (let i = 0; i < rows.length; i++) {
    const n = score(rows[i], i);
    if (n === 6) return i;
    if (n > best) {
      best = n;
      index = i;
    } else if (n === 1 && best === 1) index = -1; // Never guess between two different editions.
  }
  return index;
}
export function nowPlaying(
  { current, route, playing, switching, hasStarted },
  qq,
) {
  const state = qq
    ? 'external'
    : switching
      ? 'switching'
      : playing
        ? 'playing'
        : hasStarted
          ? 'paused'
          : 'ready';
  const attrs = { 'data-now': state, 'aria-current': 'true' };
  const match = (t) => {
    if (!t) return 0;
    if (qq)
      return t.key === 'qq' &&
        (sourceMatch(qq, t) || (qq.id && (t.sourceId || t.id) === qq.id))
        ? 6
        : 0;
    if (t.id && t.id === current.id && t.key === current.key) return 6;
    if (t.id && t.id === route?.id && t.key === route.key) return 5;
    if (sourceMatch(current, t)) return 4;
    if (sourceMatch(route, t)) return 3;
    return 0;
  };
  function crossPlatform(t) {
    if (
      !t ||
      qq ||
      t.key === current.key ||
      t.key === 'webdav' ||
      current.key === 'webdav' ||
      t.demo != null ||
      current.demo != null
    )
      return 0;
    return t.duration > 0 &&
      current.duration > 0 &&
      t.title === current.title &&
      sameRecording(t, current)
      ? 1
      : 0;
  }
  function find(rows, mapped) {
    return bestIndex(
      rows,
      (t, i) => Math.max(match(t), match(mapped?.[i])) || crossPlatform(t),
    );
  }
  function search(groups, verified) {
    return bestIndex(groups, (g) => {
      if (qq) return isCurrent(g, current, qq) ? 6 : 0;
      const exact = Math.max(
        match(g.local),
        ...g.items.map(match),
        ...(g.backups || []).map(match),
      );
      if (exact > 0) return exact;
      if (match(verified?.get(g.uid))) return 2;
      return isCurrent(g, current, null) || (route && isCurrent(g, route, null))
        ? 1
        : 0;
    });
  }
  return {
    state,
    attrs,
    find,
    search,
    match,
    props: (...songs) => (songs.some(match) ? attrs : undefined),
  };
}
