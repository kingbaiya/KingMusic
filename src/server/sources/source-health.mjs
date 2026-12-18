import { createSearch } from './music-search.mjs';
import { communitySources } from '../../shared/library/discovery.mjs';
import { createHash } from 'node:crypto';
import { createStreaming } from './streaming.mjs';
const base = 'https://raw.githubusercontent.com/pdone/lx-music-source/';
const mirror = 'https://gh-proxy.org/';
const seed =
  'changqing feichangdao fish flower grass helloworld huanyin huibq hyw jiexiang juhe qdy qingliang suyin xinghai xinglan yuningxi'.split(
    ' ',
  );
const day = 86400000;
// A day begins at 02:00 China time, one hour after the repository's planned check.
export const period = (now) => Math.floor((now + 6 * 3600000) / day);
const next = (now) => (period(now) + 1) * day - 6 * 3600000;
export function catalog(readme) {
  const found = new Set();
  for (const line of readme.split(/\r?\n/)) {
    const raw = line.trim();
    if (!raw.startsWith(base + 'main/')) continue;
    const key = /^([a-z][a-z0-9_-]{0,35})\/latest\.js$/.exec(
      raw.slice((base + 'main/').length),
    )?.[1];
    if (key) found.add(key);
    if (found.size > 40) throw Error('目录过大');
  }
  if (!found.size) throw Error('目录不可用');
  return [...found];
}
async function read(request, url, limit = 1600000) {
  const res = await request(url, {
    redirect: 'error',
    signal: AbortSignal.timeout(6500),
  });
  if (
    res.status !== 200 ||
    !res.body ||
    Number(res.headers.get('content-length')) > limit
  ) {
    await res.body?.cancel();
    throw Error(res.status === 200 ? '响应异常' : 'HTTP ' + res.status);
  }
  const parts = [];
  let len = 0;
  for await (const part of res.body) {
    len += part.length;
    if (len > limit) throw Error('响应过大');
    parts.push(part);
  }
  return Buffer.concat(parts);
}
// Treat JavaScript as opaque data. Do not install, execute, or expose script contents.
async function check(request, url) {
  try {
    const bytes = await read(request, url);
    if (
      !bytes.includes('@name') ||
      /^\s*</.test(bytes.toString('utf8', 0, 150))
    )
      return { status: '内容异常' };
    return {
      status: '可读',
      hash: createHash('sha256').update(bytes).digest('hex'),
    };
  } catch (e) {
    return {
      status:
        e.name === 'TimeoutError'
          ? '超时'
          : /^HTTP \d+$/.test(e.message)
            ? e.message
            : '连接失败',
    };
  }
}
export async function inspect(request = fetch, prior, probe) {
  let keys,
    report = null;
  const warnings = [];
  try {
    keys = catalog(
      (await read(request, base + 'main/README.md', 160000)).toString(),
    );
  } catch {
    keys = prior?.rows?.map((r) => r.key) || seed;
    warnings.push('目录更新失败，使用上次或内置清单');
  }
  try {
    const d = JSON.parse(
      (
        await read(request, base + 'health-status/health-state.json', 240000)
      ).toString(),
    );
    if (
      !d.sources ||
      typeof d.updated_at !== 'string' ||
      !/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(d.updated_at)
    )
      throw Error();
    report = d;
  } catch {
    warnings.push('仓库报告读取失败，仓库列显示上次记录');
  }
  const rows = [],
    revisions = {},
    changes = [];
  let index = 0;
  const worker = async () => {
    while (index < keys.length) {
      const i = index++,
        key = keys[i],
        url = base + 'main/' + key + '/latest.js';
      const [a, b] = await Promise.all([
        check(request, url),
        check(request, mirror + url),
      ]);
      const last = prior?.rows?.find((r) => r.key === key);
      // Keep the last known digest through outages. New remote code never runs.
      const old = prior?.revisions?.[key];
      if (a.hash || old) revisions[key] = a.hash || old;
      if (a.hash && old && old !== a.hash) changes.push(key);
      const upstream = report ? report.sources[key] : last?.upstream;
      rows[i] = {
        key,
        raw: a.status,
        proxy: a.hash && b.hash && a.hash !== b.hash ? '内容不同' : b.status,
        upstream: ['可用', '异常', '失效', '无法探测'].includes(upstream)
          ? upstream
          : '未收录',
      };
    }
  };
  const command = probe || createStreaming(request).command;
  const samples = {};
  async function sample(key, id) {
    const start = Date.now(),
      result = (samples[key === 'qq' ? 'qqDirect' : key] = {
        ok: false,
        ms: 0,
      });
    try {
      const { track } = await command({ op: 'check', key, id });
      return (result.ok =
        !!track?.online &&
        track.sourceId === id &&
        (['ql', 'gd', 'sy'].includes(key)
          ? track.via === key
          : track.key === key));
    } catch {
      return false;
    } finally {
      result.ms = Date.now() - start;
    }
  }
  const search = createSearch(request);
  const probeSearch = async ({ key }) => {
    const start = Date.now();
    try {
      const { rows } = await search({ key, term: '天后' });
      return [
        key,
        {
          ok: rows.some(
            (t) => t.title.includes('天后') && t.artist.includes('陈势安'),
          ),
          count: rows.length,
          ms: Date.now() - start,
        },
      ];
    } catch {
      return [key, { ok: false, count: 0, ms: Date.now() - start }];
    }
  };
  const [ql, gd, qq, searches] = await Promise.all([
    sample('ql', '30031040'),
    sample('gd', '30031040'),
    sample('qq', '001al98243E0Lx'),
    Promise.all(communitySources.map(probeSearch)),
    worker(),
    worker(),
    (async () => {
      await sample('migu', '600902000008854761');
      await sample('kugou', 'E4C838FC7EDE9278436066A7935429ED');
    })(),
    (async () => {
      await sample('sy', '681988851');
      await sample('kuwo', '548062');
      await sample('netease', '30031040');
    })(),
  ]);
  return {
    rows,
    warnings,
    upstreamAt: report?.updated_at || prior?.upstreamAt || null,
    tests: { ql, gd, qq },
    samples,
    revisions,
    changes,
    added: prior?.rows
      ? keys.filter((k) => !prior.rows.some((t) => t.key === k))
      : [],
    removed: (prior?.rows || [])
      .filter((t) => !keys.includes(t.key))
      .map((t) => t.key),
    search: Object.fromEntries(searches),
  };
}
export function createHealth({
  get,
  put,
  clock = Date.now,
  inspectNow = inspect,
}) {
  const key = 'lx-health:v1';
  let data = get(key) || { auto: true, report: null },
    running = null,
    timer,
    problem = '';
  function status() {
    return {
      ...data,
      busy: !!running,
      problem,
      next: data.auto ? next(clock()) : null,
    };
  }
  function start(manual = false) {
    if (running) return running;
    const now = clock(),
      last = data.report?.at;
    if (
      last &&
      !(data.report.tests && !data.report.samples) &&
      (manual ? now - last < 60000 : period(now) <= period(last))
    )
      return;
    problem = '';
    running = Promise.resolve()
      .then(() => inspectNow(fetch, data.report))
      .then((report) => {
        const updated = { ...data, report: { ...report, at: clock() } };
        put(key, updated);
        data = updated;
      })
      .catch(() => {
        problem = '未能完成检测，保留上次结果';
      })
      .finally(() => {
        running = null;
      });
    return running;
  }
  function tick() {
    if (data.auto) start();
  }
  function schedule() {
    if (timer) return;
    tick();
    timer = setInterval(tick, 60000);
    timer.unref();
  }
  function command(input) {
    if (input?.op === 'check') start(true);
    else if (input?.op === 'auto' && typeof input.enabled === 'boolean') {
      const updated = { ...data, auto: input.enabled };
      put(key, updated);
      data = updated;
      tick();
    } else if (input?.op !== 'status')
      throw Object.assign(Error('无效操作'), { status: 400 });
    return status();
  }
  return {
    command,
    start,
    status,
    schedule,
    stop() {
      clearInterval(timer);
      timer = null;
    },
  };
}
