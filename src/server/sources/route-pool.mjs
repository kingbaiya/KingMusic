import { routeKeys } from '../../shared/sources/lx-routes.mjs';
const storage = 'routes:history:1';
const day = 86400000;
export function createRoutePool({
  get,
  put,
  report,
  plugins,
  clock = Date.now,
}) {
  const history = get(storage) || {};
  // Aggregate locally. No search term, media URL, account, or song identifier.
  function record(key, kind, ok, ms, affectsHealth = true, quality) {
    if (
      !(routeKeys.includes(key) || plugins?.routes().includes(key)) ||
      !['check', 'start'].includes(kind) ||
      typeof ok !== 'boolean' ||
      !Number.isFinite(ms) ||
      ms < 0 ||
      ms > 120000
    )
      return;
    const byRoute = (history[key] ??= {});
    const today = Math.floor((clock() + 28800000) / day);
    const daily = (byRoute.daily ??= {});
    for (const k of Object.keys(daily)) if (+k < today - 29) delete daily[k];
    if (affectsHealth || ok) {
      const d = (daily[today] ??= { n: 0, ok: 0 });
      d.n++;
      d.ok += Number(ok);
    }
    const rows = (byRoute[kind] ??= []);
    rows.push({
      hq: ok && /flac|320|lossless|无损/i.test(quality || ''),
      ok,
      affectsHealth,
      ms: Math.round(ms),
      at: clock(),
    });
    if (rows.length > 24) rows.shift();
    try {
      put(storage, history);
    } catch {
      /* A failed stats write must never block playback. */
    }
  }
  function status() {
    const now = clock(),
      latest = report();
    const rows = [...routeKeys, ...(plugins?.routes() || [])]
      .map((key) => {
        const recent = (kind) =>
          (history[key]?.[kind] || []).filter((r) => now - r.at < 7 * day);
        const checks = recent('check'),
          starts = recent('start');
        const passed = checks.filter((r) => r.ok),
          played = starts.filter((r) => r.ok);
        const sample =
          latest && now - latest.at < 2 * day ? latest.samples?.[key] : null;
        const ms = passed.length
          ? Math.round(passed.reduce((sum, r) => sum + r.ms, 0) / passed.length)
          : sample?.ok
            ? sample.ms
            : null;
        const streak = (items) =>
          items.length >= 3 &&
          items.slice(-3).every((x) => !x.ok) &&
          now - items.at(-1).at < 120000 &&
          !(sample?.ok && latest.at > items.at(-1).at);
        const healthChecks = checks.filter(
          (row) => row.affectsHealth !== false,
        );
        const cooling = streak(healthChecks) || streak(starts);
        // Smooth small samples, give real playback more weight than probes.
        const rate =
          (passed.length + 2 * played.length + 2 + Number(!!sample?.ok)) /
          (healthChecks.length + 2 * starts.length + 4 + Number(!!sample));
        const hq = played.filter((x) => x.hq).length / (starts.length + 3);
        const score =
          hq * 0.055 +
          rate -
          Math.min(ms ?? 700, 6000) / 30000 -
          (cooling ? 1 : 0);
        return {
          key,
          checks: checks.length,
          passed: passed.length,
          starts: starts.length,
          played: played.length,
          ms,
          cooling,
          score,
        };
      })
      .sort((a, b) => b.score - a.score);
    return {
      order: rows.map((r) => r.key),
      rows,
      pluginFirst: !!plugins?.first,
    };
  }
  function command(body) {
    if (body?.op === 'status') return status();
    if (body?.op === 'trends') {
      const today = Math.floor((clock() + 28800000) / day);
      return {
        rows: status().rows.map((r) => ({
          ...r,
          trend: Array.from({ length: 30 }, (_, i) => {
            const n = today - 29 + i;
            return {
              day: new Date(n * day).toISOString().slice(0, 10),
              ...(history[r.key]?.daily?.[n] || { ok: 0, n: 0 }),
            };
          }),
        })),
      };
    }
    if (
      body?.op === 'start' &&
      (routeKeys.includes(body.key) || plugins?.routes().includes(body.key)) &&
      typeof body.ok === 'boolean' &&
      Number.isFinite(body.ms) &&
      body.ms >= 0 &&
      body.ms <= 120000
    ) {
      record(body.key, 'start', body.ok, body.ms, true, body.quality);
      return { ok: true };
    }
    throw Object.assign(Error('无效的线路统计'), { status: 400 });
  }
  return {
    command,
    status,
    observe: (key, ok, ms, affectsHealth = true) =>
      record(key === 'qq' ? 'qqDirect' : key, 'check', ok, ms, affectsHealth),
  };
}
