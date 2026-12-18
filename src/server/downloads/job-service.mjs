import { randomUUID } from 'node:crypto';
import { createTransfers, pendingJob } from '../../shared/transfers.mjs';
const fail = (message) => {
  throw Object.assign(Error(message), { status: 400 });
};
const valid = new Set(['netease', 'kuwo', 'qq']);
const text = (s) => (typeof s === 'string' ? s.trim().slice(0, 240) : '');
const meta = (t) => ({
  title: text(t.title),
  artist: text(t.artist),
  album: text(t.album),
  duration: Number.isFinite(t.duration) ? t.duration : 0,
});
function candidate(t) {
  const id = t?.online ? t.sourceId : t?.id;
  if (
    !valid.has(t?.key) ||
    typeof id !== 'string' ||
    !/^[a-zA-Z0-9]{1,15}$/.test(id)
  )
    return null;
  return { ...meta(t), key: t.key, id, playerId: text(t.playerId) };
}
export function cleanJob(t) {
  if (!t || !text(t.title)) fail('歌曲名称不完整');
  if (t.online) {
    const item = candidate(t);
    if (!item || t.via) fail('请选择受支持的原始下载来源');
    return {
      ...item,
      online: true,
      id: { netease: 'net-', kuwo: 'kw-', qq: 'qq-' }[item.key] + item.id,
      sourceId: item.id,
    };
  }
  const filter = (a) =>
    Array.isArray(a) ? a.slice(0, 25).map(candidate).filter(Boolean) : [];
  const items = filter(t.items);
  if (!items.length) fail('此版本暂无可检查的下载平台');
  return {
    ...meta(t),
    uid: items.map((x) => x.key + '/' + x.id).join(','),
    items,
    backups: filter(t.backups),
  };
}
function preferences(o = {}) {
  return {
    speed: [128, 256, 512, 1024, 2048].includes(o?.speed) ? o.speed : 0,
    quality: ['best', 'small'].includes(o?.quality) ? o.quality : 'first',
    folder: ['artist', 'album', 'downloads'].includes(o?.folder)
      ? o.folder
      : 'root',
    order: o?.order === 'title' ? 'title' : 'artist',
    listId: text(o?.listId),
    metadata: o?.metadata !== false,
  };
}
// SQL holds stable catalog identifiers, never signed stream URLs or account data.
export function jobService({ db, request, save, assign, lookup }) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS transfer_state(id INTEGER PRIMARY KEY, body TEXT NOT NULL)',
  );
  const write = db.prepare(
      'INSERT OR REPLACE INTO transfer_state(id,body) VALUES(?,?)',
    ),
    remove = db.prepare('DELETE FROM transfer_state WHERE id=?');
  const instance = randomUUID();
  let version = 0,
    stamp = 0,
    history = [],
    last = 0,
    concurrency = 1;
  const restored = [];
  for (const { id, body } of db
    .prepare('SELECT * FROM transfer_state ORDER BY id')
    .all()) {
    try {
      const row = JSON.parse(body);
      if (!id) {
        history = row.history;
        last = row.last || 0;
        if ([1, 2, 3].includes(row.concurrency)) concurrency = row.concurrency;
        continue;
      }
      const job = { ...row, id };
      if (job.localId) job.local = lookup(job.localId);
      if (pendingJob(job)) job.state = 'paused';
      if (
        !Number.isSafeInteger(job.scheduled) ||
        job.scheduled <= Date.now() ||
        job.state !== 'paused'
      )
        delete job.scheduled;
      restored.push(job);
      last = Math.max(last, id);
    } catch {}
  }
  const manager = createTransfers({
    request,
    save,
    assign,
    initialJobs: restored,
    last,
    initialHistory: history,
    notify: () => {},
    onTrack() {
      stamp++;
    },
  });
  manager.setConcurrency(concurrency);
  const read = manager.store.getState;
  manager.store.subscribe((s, prev) => {
    version++;
    if (s.jobs === prev.jobs && s.history === prev.history) return;
    const old = new Map(prev.jobs.map((j) => [j.id, j]));
    const changed = [];
    for (const j of s.jobs) {
      const before = old.get(j.id);
      old.delete(j.id);
      if (
        before &&
        before.scheduled === j.scheduled &&
        before.priority === j.priority &&
        before.state === j.state &&
        before.local === j.local &&
        before.source === j.source
      )
        continue;
      if (j.state === 'done') stamp++;
      last = Math.max(last, j.id);
      const { id, input, options, state, auto, existing, error, missing } = j;
      changed.push([
        id,
        JSON.stringify({
          input,
          priority: j.priority,
          scheduled: j.scheduled,
          options,
          state,
          auto,
          existing,
          error,
          missing,
          source: j.source ? cleanJob(j.source) : null,
          localId: j.local?.id,
        }),
      ]);
    }
    if (!old.size && !changed.length && s.history === prev.history) return;
    db.exec('BEGIN IMMEDIATE');
    try {
      for (const id of old.keys()) remove.run(id);
      for (const row of changed) write.run(...row);
      if (s.history !== prev.history || s.jobs.length !== prev.jobs.length)
        write.run(0, JSON.stringify({ history: s.history, last, concurrency }));
      db.exec('COMMIT');
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  });
  let timer;
  function plan() {
    clearTimeout(timer);
    const times = read()
      .jobs.filter((j) => j.state === 'paused' && j.scheduled)
      .map((j) => j.scheduled);
    if (!times.length) return;
    timer = setTimeout(
      () => {
        const now = Date.now();
        for (const job of read().jobs)
          if (job.state === 'paused' && job.scheduled && job.scheduled <= now)
            manager.resume(job.id);
        plan();
      },
      Math.max(1, Math.min(86400000, Math.min(...times) - Date.now())),
    );
    timer.unref();
  }
  plan();
  return (body) => {
    const { op, id } = body || {};
    let added = 0;
    if (
      op === 'status' &&
      body.instance === instance &&
      body.version === version
    )
      return { instance, version, stamp, unchanged: true };
    if (op === 'schedule') {
      const at = body.at;
      if (
        at !== null &&
        (!Number.isSafeInteger(at) ||
          at <= Date.now() ||
          at > Date.now() + 30 * 86400000)
      )
        fail('请选择未来 30 天内的时间');
      if (!read().jobs.some((j) => j.state === 'paused'))
        fail('先暂停需要定时的任务');
      manager.store.setState({
        jobs: read().jobs.map((j) =>
          j.state === 'paused' ? { ...j, scheduled: at || undefined } : j,
        ),
      });
    } else if (op === 'concurrency') {
      if (![1, 2, 3].includes(body.value)) fail('请选择 1 到 3 个并行下载任务');
      concurrency = body.value;
      write.run(
        0,
        JSON.stringify({ history: read().history, last, concurrency }),
      );
      manager.setConcurrency(concurrency);
    } else if (op === 'add' || op === 'restore') {
      if (
        !Array.isArray(body.inputs) ||
        !body.inputs.length ||
        body.inputs.length > 500
      )
        fail('每批请选择 1 至 500 首');
      const inputs = body.inputs.map(cleanJob);
      const length = read().jobs.length;
      if (length + inputs.length > 1500) fail('请先清理已完成的下载任务');
      manager.store.setState({
        auto: body.auto === true,
        options: preferences(body.options),
      });
      manager.add(inputs, op === 'restore');
      added = read().jobs.length - length;
    } else if (['clearHistory', 'clear', 'pauseAll', 'resumeAll'].includes(op))
      manager[op]();
    else if (
      ['prioritize', 'pause', 'resume', 'remove', 'retry'].includes(op) &&
      (Number.isSafeInteger(id) || (op === 'retry' && id === undefined))
    )
      manager[op](id);
    else if (op !== 'status') fail('无效的后台任务操作');
    if (op !== 'status') plan();
    const { jobs, history } = read();
    return {
      instance,
      version,
      stamp,
      added,
      concurrency,
      jobs: jobs.map((j) => ({
        ...j,
        source: j.source
          ? { ...cleanJob(j.source), downloadBytes: j.source.downloadBytes }
          : null,
        local: j.local ? { ...meta(j.local), id: j.local.id } : null,
      })),
      history,
    };
  };
}
