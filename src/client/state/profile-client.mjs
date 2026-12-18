import { get, keys, set, del } from 'idb-keyval';
import { personalKeys, groups, documentKey } from '../../shared/profile-keys.mjs';
const rev = new Map(),
  last = new Map(),
  queued = new Set(),
  blocked = new Set();
const pendingKey = (k) => 'km.sync.pending.' + k;
const meta = (k) => 'km.sync.rev.' + k;
let active = false,
  writing = false,
  failed = false;
export function profileStatus() {
  if (!active) return '本次仅使用浏览器缓存，重新加载可重试';
  if (blocked.size)
    return (
      blocked.size +
      ' 项数据有版本冲突或格式异常，已保留本地缓存，请检查其他标签页并刷新'
    );
  if (failed) return '本机数据库暂时离线，恢复后自动重试';
  return queued.size ? '有 ' + queued.size + ' 项等待写入' : '本机数据库已连接';
}
async function api(body, keepalive = false) {
  const text = JSON.stringify(body);
  const res = await fetch('/personal', {
    method: 'POST',
    headers: { 'X-King': '1', 'Content-Type': 'application/json' },
    body: text,
    keepalive: keepalive && new Blob([text]).size < 60000,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok)
    throw Object.assign(Error('本机数据写入失败'), { status: res.status });
  return res.json();
}
function current(k) {
  if (!groups[k]) return localStorage.getItem(k);
  const entries = groups[k]
    .map((name) => [name, localStorage.getItem(name)])
    .filter(([, v]) => v !== null);
  const value = Object.fromEntries(entries);
  if (k === 'position' && (!value.track || value.track.startsWith('dav-')))
    return null;
  return entries.length ? JSON.stringify(value) : null;
}
function install(k, value) {
  if (groups[k])
    for (const name of groups[k]) {
      if (value?.[name] == null) localStorage.removeItem(name);
      else localStorage.setItem(name, value[name]);
    }
  else if (value == null) localStorage.removeItem(k);
  else localStorage.setItem(k, value);
}
function mark(k) {
  queued.add(k);
  localStorage.setItem(pendingKey(k), String(rev.get(k) || 0));
}
async function push(rows, exit) {
  if (!rows.length) return;
  let reply;
  try {
    reply = await api({ op: 'save', rows }, exit);
  } catch (e) {
    if (![400, 413].includes(e.status)) throw e;
    if (rows.length > 1) {
      const n = Math.ceil(rows.length / 2);
      await push(rows.slice(0, n), exit);
      await push(rows.slice(n), exit);
      return;
    }
    blocked.add(rows[0].k);
    queued.delete(rows[0].k);
    return;
  }
  for (const row of reply.rows) {
    if (row.conflict) {
      blocked.add(row.k);
      queued.delete(row.k);
      continue;
    }
    rev.set(row.k, row.rev);
    if (documentKey(row.k)) localStorage.setItem(meta(row.k), row.rev);
    if (queued.has(row.k)) localStorage.setItem(pendingKey(row.k), row.rev);
    else localStorage.removeItem(pendingKey(row.k));
  }
}
function scan() {
  for (const k of personalKeys) {
    const value = current(k);
    if (value === last.get(k) || blocked.has(k)) continue;
    last.set(k, value);
    if (k !== 'position' || value !== null) mark(k);
  }
}
export async function flushProfile(exit = false) {
  if (!active) return;
  try {
    scan();
  } catch {
    failed = true;
    return;
  }
  if (writing || !queued.size) return;
  writing = true;
  const batch = [...queued].filter((k) => !blocked.has(k));
  queued.clear();
  try {
    await push(
      batch
        .filter((k) => !documentKey(k))
        .map((k) => ({
          k,
          rev: rev.get(k) || 0,
          value: groups[k] ? JSON.parse(last.get(k)) : last.get(k),
        })),
      exit,
    );
    for (const k of batch.filter(documentKey)) {
      await push(
        [{ k, rev: rev.get(k) || 0, value: (await get(k)) ?? null }],
        exit,
      );
    }
    failed = false;
  } catch {
    failed = true;
    for (const k of batch)
      if (!blocked.has(k) && localStorage.getItem(pendingKey(k)) != null)
        queued.add(k);
  } finally {
    writing = false;
  }
}
export function documentChanged(k) {
  if (!documentKey(k)) return;
  mark(k);
  void flushProfile();
}
export async function initProfile() {
  try {
    const { rows } = await api({ op: 'open' });
    const remote = new Map(rows.map((t) => [t.k, t]));
    for (const { k, rev: r } of rows) rev.set(k, r);
    const dirty = (k) =>
      localStorage.getItem(pendingKey(k)) === String(rev.get(k) || 0);
    for (const k of personalKeys) {
      const row = remote.get(k);
      try {
        if (!row || dirty(k)) {
          if (current(k) !== null || dirty(k)) mark(k);
        } else {
          install(k, row.value);
          localStorage.removeItem(pendingKey(k));
        }
      } catch {
        blocked.add(k);
      }
      last.set(k, current(k));
    }
    active = true;
    try {
      const browser = new Set((await keys()).filter(documentKey));
      for (const k of new Set([
        ...browser,
        ...rows.map((r) => r.k).filter(documentKey),
      ])) {
        const r = rev.get(k);
        if (!r || dirty(k)) {
          mark(k);
          continue;
        }
        if (browser.has(k) && localStorage.getItem(meta(k)) === String(r))
          continue;
        const doc = await api({ op: 'get', k });
        if (doc.value === null) await del(k);
        else await set(k, doc.value);
        rev.set(k, doc.rev);
        localStorage.setItem(meta(k), doc.rev);
        localStorage.removeItem(pendingKey(k));
      }
    } catch {
      blocked.add('IndexedDB');
    }
    void flushProfile();
    setInterval(() => flushProfile(), 2500);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) void flushProfile(true);
    });
    window.addEventListener('pagehide', () =>
      queueMicrotask(() => flushProfile(true)),
    );
    window.addEventListener('online', () => flushProfile());
    return true;
  } catch {
    failed = true;
    return false;
  }
}
