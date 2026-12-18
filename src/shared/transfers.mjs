import { downloadPlatforms } from './sources/source-spec.mjs';
import { createStore } from 'zustand/vanilla';
import { resolveSource } from './library/listening.mjs';
import { sameRecording, identity } from './library/discovery.mjs';

export const supported = (g) =>
  !g.local && g.items.some((x) => downloadPlatforms.includes(x.key));
export const pendingJob = (j) =>
  ['waiting', 'paused', 'checking', 'saving', 'filling'].includes(j.state);
export const matchesJob = (j, t) =>
  j.source
    ? j.source.id === t.id
    : j.input.items?.some((i) => i.key === t.key && i.id === t.sourceId);
export const canRetry = (j) =>
  j.state === 'failed' || (j.state === 'done' && j.missing);
export async function transfer(t, report, signal, options = {}) {
  const response = await fetch('/download', {
    method: 'POST',
    headers: {
      'X-King': '1',
      'Content-Type': 'application/json',
      Accept: 'application/x-ndjson',
    },
    signal,
    body: JSON.stringify({
      key: t.key,
      id: t.sourceId,
      folder: options.folder,
      order: options.order,
      speed: options.speed,
    }),
  });
  if (
    !response.ok ||
    !response.headers.get('content-type')?.includes('ndjson')
  ) {
    const data = await response.json();
    if (!response.ok || !data.track) throw Error(data.error || '下载未完成');
    return data;
  }
  return readEvents(response.body, report);
}
export async function readEvents(body, report) {
  let partial = '';
  for await (const chunk of body.pipeThrough(new TextDecoderStream())) {
    const lines = (partial + chunk).split('\n');
    partial = lines.pop();
    for (const line of lines) {
      if (!line) continue;
      const event = JSON.parse(line);
      if (event.error) throw Error(event.error);
      if (event.track) return event;
      if (event.total > 0) report(event);
    }
  }
  throw Error('传输中断，请重试');
}
export function preferredDownload(tracks, quality) {
  const rate = (t) => t.downloadBytes / Math.max(1, t.duration || 0);
  if (quality === 'best')
    return tracks.reduce((a, b) => (!a || rate(b) > rate(a) ? b : a), null);
  if (quality === 'small')
    return tracks.reduce(
      (a, b) => (!a || b.downloadBytes < a.downloadBytes ? b : a),
      null,
    );
  return tracks[0];
}
// Only identifiers and display metadata survive a page reload. The server
// resolves a fresh authorized download even when resuming partial content.
const meta = (t) =>
  Object.fromEntries(
    [
      'uid',
      'id',
      'key',
      'online',
      'sourceId',
      'artist',
      'album',
      'duration',
      'downloadBytes',
      'title',
      'playerId',
      'mid',
    ]
      .filter((k) => ['string', 'number', 'boolean'].includes(typeof t[k]))
      .map((k) => [k, t[k]]),
  );
export function pendingTransfers(jobs) {
  return jobs
    .filter((j) => pendingJob(j) && !j.local)
    .map(({ input, source, auto, options }) => {
      const t = source || input;
      return {
        input: t.online
          ? meta(t)
          : {
              ...meta(t),
              items: t.items
                .filter((i) => downloadPlatforms.includes(i.key))
                .map(meta),
              backups: (t.backups || [])
                .filter((i) => downloadPlatforms.includes(i.key))
                .map(meta),
            },
        auto,
        options,
      };
    });
}
function restoreJobs() {
  try {
    return JSON.parse(sessionStorage.getItem('km.unfinished') || '[]')
      .filter(
        (j) =>
          j.input?.title &&
          (j.input.online ? j.input.sourceId : Array.isArray(j.input.items)),
      )
      .map((j, i) => ({
        ...j,
        id: i + 1,
        state: 'paused',
        source: j.input.online ? j.input : null,
      }));
  } catch {
    return [];
  }
}
async function pick(input, request, signal, quality) {
  if (input.online) return input;
  const available = [];
  let lastError,
    checked = false;
  for (const key of downloadPlatforms) {
    if (!input.items.some((t) => t.key === key)) continue;
    try {
      const t = await resolveSource(
        input,
        key === 'qq' ? 'qqDirect' : key,
        request,
        signal,
      );
      if (t.downloadBytes && !t.via) {
        if (!['best', 'small'].includes(quality)) return t;
        available.push(t);
      }
      checked = true;
    } catch (e) {
      signal.throwIfAborted();
      lastError = e;
    }
  }
  if (available.length) return preferredDownload(available, quality);
  if (!checked && lastError) throw lastError;
  throw Error('此版本未确认免费下载权限');
}
export function createTransfers({
  request,
  save = transfer,
  onTrack,
  notify,
  assign,
  auto = true,
  initialJobs,
  last = 0,
  initialHistory,
}) {
  const load = (key, empty) => {
    try {
      return JSON.parse(localStorage.getItem(key)) ?? empty;
    } catch {
      return empty;
    }
  };
  const restored = initialJobs || restoreJobs();
  const history = initialHistory || load('km.downloadLog', []);
  const store = createStore(() => ({
    jobs: restored,
    auto,
    options: initialJobs ? {} : load('km.downloadOptions', {}),
    history: Array.isArray(history) ? history : [],
  }));
  if (!initialJobs)
    store.subscribe(({ jobs }, previous) => {
      if (
        jobs === previous.jobs ||
        (jobs.length === previous.jobs.length &&
          jobs.every(
            (j, i) =>
              j.state === previous.jobs[i].state &&
              j.id === previous.jobs[i].id,
          ))
      )
        return;
      try {
        sessionStorage.setItem(
          'km.unfinished',
          JSON.stringify(pendingTransfers(jobs)),
        );
      } catch {}
    });
  const running = new Map();
  const persist = (key, v) => {
    if (initialJobs) return;
    try {
      localStorage.setItem(key, JSON.stringify(v));
    } catch {}
  };
  function options(patch) {
    const options = { ...store.getState().options, ...patch };
    store.setState({ options });
    persist('km.downloadOptions', options);
  }
  function log(item) {
    const history = item
      ? [item, ...store.getState().history].slice(0, 150)
      : [];
    store.setState({ history });
    persist('km.downloadLog', history);
  }
  let active = 0,
    concurrency = 1,
    nextId = Math.max(last, restored.length) + 1;
  const jobs = () => store.getState().jobs;
  const set = (fn) => store.setState(({ jobs }) => ({ jobs: fn(jobs) }));
  const change = (id, patch) =>
    set((list) => list.map((j) => (j.id === id ? { ...j, ...patch } : j)));
  const nextJob = () =>
    jobs()
      .filter((j) => j.state === 'waiting')
      .reduce(
        (best, j) =>
          !best || (j.priority || 0) > (best.priority || 0) ? j : best,
        null,
      );
  async function run() {
    const tasks = [];
    while (active < concurrency && nextJob()) tasks.push(worker());
    await Promise.all(tasks);
  }
  async function worker() {
    active++;
    try {
      let job;
      while (active <= concurrency && (job = nextJob())) {
        const { id, input } = job;
        const update = (patch) => change(id, patch);
        let local = job.local;
        if (!local) {
          update({ state: 'checking', error: '', bytes: 0, total: 0 });
          try {
            const ctl = new AbortController();
            running.set(id, ctl);
            const source =
              job.source ||
              (await pick(input, request, ctl.signal, job.options?.quality));
            ctl.signal.throwIfAborted();
            update({ state: 'saving', source, total: source.downloadBytes });
            const result = await save(source, update, ctl.signal, job.options);
            running.delete(id);
            local = result.track;
            onTrack(local);
            log({
              id: local.id,
              title: local.title,
              artist: local.artist,
              at: Date.now(),
              existing: result.existing,
            });
            if (job.options?.listId && assign)
              await assign(local.id, job.options.listId).catch(() =>
                notify('已入库，加入歌单失败'),
              );
            update({ local, existing: result.existing });
            notify(
              (result.existing ? '已在本地曲库 · ' : '已下载到本地曲库 · ') +
                local.title,
            );
            if (result.existing || !job.auto) {
              update({ state: 'done' });
              continue;
            }
          } catch (e) {
            const paused = running.get(id)?.signal.aborted;
            running.delete(id);
            if (paused) {
              update({ state: 'paused' });
              continue;
            }
            update({ state: 'failed', error: e.message });
            notify('下载失败 · ' + input.title + ' · 可在下载管理重试');
            continue;
          }
        }
        update({ state: 'filling' });
        try {
          const result = await request('/media/' + local.id, {
            op: 'fill',
            fromDownload: true,
            lyrics: true,
            cover: true,
          });
          onTrack(result.track);
          const missing = [
            result.gap.lyrics && '歌词',
            result.gap.cover && '封面',
          ]
            .filter(Boolean)
            .join('、');
          update({ state: 'done', local: result.track, missing });
        } catch {
          update({ state: 'done', missing: '歌词和封面' });
        }
      }
    } finally {
      active--;
    }
  }
  function add(inputs, paused = false) {
    const list = [...jobs()];
    let count = 0;
    const records = new Map(),
      ids = new Set(),
      uids = new Set();
    function index(job) {
      const key = identity(job.input);
      if (!records.has(key)) records.set(key, []);
      records.get(key).push(job.input);
      if (job.source) ids.add(job.source.id);
      else
        for (const item of job.input.items || [])
          ids.add(item.key + ':' + item.id);
      if (job.input.uid) uids.add(job.input.uid);
    }
    for (const j of list) if (pendingJob(j)) index(j);
    for (const input of inputs) {
      if (
        (records.get(identity(input)) || []).some((t) =>
          sameRecording(t, input),
        ) ||
        (input.online
          ? ids.has(input.id) || ids.has(input.key + ':' + input.sourceId)
          : input.uid && uids.has(input.uid))
      )
        continue;
      list.push({
        id: nextId++,
        input,
        source: input.online ? input : null,
        state: paused ? 'paused' : 'waiting',
        options: store.getState().options,
        auto: store.getState().auto,
      });
      index(list.at(-1));
      count++;
    }
    if (!count) {
      notify('所选歌曲已在下载队列中');
      return;
    }
    store.setState({ jobs: list });
    return run();
  }
  function retry(id) {
    set((rows) =>
      rows.map((j) =>
        (id == null || id === j.id) && canRetry(j)
          ? { ...j, state: 'waiting', error: '' }
          : j,
      ),
    );
    return run();
  }
  return {
    store,
    options,
    clearHistory: () => log(null),
    setConcurrency(value) {
      if (![1, 2, 3].includes(value)) return;
      concurrency = value;
      store.setState({ concurrency });
      return run();
    },
    prioritize(id) {
      const job = jobs().find((j) => j.id === id);
      if (job?.state === 'waiting' || job?.state === 'paused')
        change(id, {
          priority: Math.max(0, ...jobs().map((j) => j.priority || 0)) + 1,
        });
    },
    pauseAll() {
      set((rows) =>
        rows.map((j) =>
          j.state === 'waiting' || j.scheduled
            ? { ...j, state: 'paused', scheduled: undefined }
            : j,
        ),
      );
      for (const ctl of running.values()) ctl.abort();
    },
    resumeAll() {
      set((rows) =>
        rows.map((j) =>
          j.state === 'paused'
            ? { ...j, state: 'waiting', scheduled: undefined }
            : j,
        ),
      );
      return run();
    },
    pause(id) {
      const j = jobs().find((j) => j.id === id);
      if (j?.state === 'waiting') change(id, { state: 'paused' });
      else running.get(id)?.abort();
    },
    resume(id) {
      if (jobs().some((j) => j.id === id && j.state === 'paused')) {
        change(id, { state: 'waiting', scheduled: undefined });
        return run();
      }
    },
    add,
    retry,
    remove: (id) =>
      set((rows) =>
        rows.filter(
          (j) =>
            j.id !== id ||
            (pendingJob(j) && !['paused', 'waiting'].includes(j.state)),
        ),
      ),
    clear: () =>
      set((rows) => rows.filter((j) => j.state !== 'done' || j.missing)),
  };
}
