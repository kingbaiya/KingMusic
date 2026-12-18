// Count only forward progress in realtime. Seeks, stalls and time hidden in sleep do not qualify.
export let continuityRevision = 0;
export function continuity({
  store = globalThis.localStorage,
  now = Date.now,
} = {}) {
  const key = 'km.continuity.v1';
  function read() {
    try {
      const data = JSON.parse(store.getItem(key) || '[]');
      return Array.isArray(data)
        ? data.filter((x) => x?.at > now() - 30 * 86400000)
        : [];
    } catch {
      return [];
    }
  }
  let row, wall, last, seconds;
  function save() {
    try {
      store.setItem(
        key,
        JSON.stringify(
          [row, ...read().filter((x) => x.uid !== row.uid)].slice(0, 500),
        ),
      );
      continuityRevision++;
    } catch {}
  }
  return {
    read,
    start(route, pos = 0, sample) {
      wall = now();
      last = pos;
      seconds = 0;
      row = route
        ? {
            uid: crypto.randomUUID(),
            route,
            at: wall,
            ...(Number.isFinite(sample?.ms)
              ? { ms: Math.round(sample.ms) }
              : {}),
            ...(typeof sample?.high === 'boolean' ? { high: sample.high } : {}),
            steady: false,
            broken: false,
          }
        : null;
      if (row) save();
    },
    tick(pos) {
      if (!row || row.steady) return;
      const t = now(),
        dt = (t - wall) / 1000,
        dp = pos - last;
      if (dt > 0 && dt < 3 && dp > 0 && dp <= dt * 3 + 0.15)
        seconds += Math.min(dt, dp);
      last = pos;
      wall = t;
      if (seconds >= 30) {
        row.steady = true;
        save();
      }
    },
    interrupt() {
      if (row) {
        row.broken = true;
        save();
        row = null;
      }
    },
    finish() {
      if (row) {
        row.finished = true;
        save();
        row = null;
      }
    },
    summary() {
      const map = new Map();
      for (const x of read()) {
        const r = map.get(x.route) || {
          route: x.route,
          count: 0,
          steady: 0,
          broken: 0,
          finished: 0,
        };
        r.count++;
        if (x.steady) r.steady++;
        if (x.broken) r.broken++;
        if (x.finished) r.finished++;
        map.set(x.route, r);
      }
      return [...map.values()];
    },
  };
}
