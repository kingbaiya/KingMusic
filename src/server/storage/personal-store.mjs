import { onlineRecord } from '../../shared/library/collections.mjs';
import { validDraft } from '../../shared/lyrics/word-studio.mjs';
import { personalKeys, documentKey } from '../../shared/profile-keys.mjs';
const invalid = (message = '个人数据格式无效') => {
  throw Object.assign(Error(message), { status: 400 });
};
function safeObject(value) {
  if (!value || typeof value !== 'object') return;
  for (const [k, v] of Object.entries(value)) {
    if (
      /^(?:__proto__|prototype|constructor|cookie|secret|token|apiKey|password|authorization|streamUrl|accessToken|refreshToken|appSecret)$/i.test(
        k,
      )
    )
      invalid();
    safeObject(v);
  }
}
const validId = (id) =>
  typeof id === 'string' && /^[\w-]{1,120}$/.test(id) && !id.startsWith('dav-');
function stable(item) {
  return typeof item === 'string'
    ? validId(item)
      ? item
      : null
    : item?.key !== 'webdav'
      ? onlineRecord(item)
      : null;
}
function rows(value, limit) {
  if (!Array.isArray(value) || value.length > limit) invalid();
  return value.map(stable).filter(Boolean);
}
function normalize(key, value) {
  if (value == null) return null;
  if (key === 'queue') {
    const ids = JSON.parse(value['km.queue'] || '[]');
    if (!Array.isArray(ids) || ids.length > 50000) invalid();
    const next = JSON.parse(value['km.next'] || 'null');
    return {
      'km.queue': JSON.stringify(ids.filter(validId)),
      'km.onlineQueue': JSON.stringify(
        rows(JSON.parse(value['km.onlineQueue'] || '[]'), 50000).filter(
          (x) => x.online,
        ),
      ),
      'km.next': JSON.stringify(validId(next) ? next : null),
    };
  }
  if (key === 'position') {
    if (!validId(value.track)) invalid();
    const seconds = Number(value.seconds || 0),
      duration = Number(value.trackDuration || 0);
    if (
      ![seconds, duration].every(
        (n) => Number.isFinite(n) && n >= 0 && n <= 864000,
      )
    )
      invalid();
    return {
      track: value.track,
      seconds: String(seconds),
      trackDuration: String(duration),
    };
  }
  if (key.startsWith('snap:'))
    return {
      key,
      title: String(value.title || '队列').slice(0, 80),
      tracks: rows(value.tracks, 50000),
    };
  if (key.startsWith('lyrics:edits:')) {
    if (
      !Array.isArray(value.versions) ||
      value.versions.length > 5 ||
      typeof value.selected !== 'string'
    )
      invalid();
    const versions = value.versions.map((v) => {
      if (!/^[\da-f-]{36}$/i.test(v.id) || typeof v.name !== 'string')
        invalid();
      const name = v.name.slice(0, 100),
        lines = validDraft(v.data.lines, 0);
      safeObject(lines);
      return {
        name,
        id: v.id,
        custom: true,
        createdAt: Number(v.createdAt) || undefined,
        data: {
          source: name,
          lines,
          text: lines.map((l) => l.text).join('\n'),
        },
      };
    });
    return {
      versions,
      selected: value.selected.slice(0, 128),
      offset: Math.max(-30, Math.min(30, Number(value.offset) || 0)),
    };
  }
  if (typeof value !== 'string' || value.length > 2500000) invalid();
  if (key === 'km.recent') return JSON.stringify(rows(JSON.parse(value), 150));
  if (['kmWordLyrics', 'dual', 'km.neteaseMember', 'km.roman'].includes(key)) {
    if (!/^(on|off|true|false|auto|native)$/.test(value)) invalid();
  } else {
    const parsed = JSON.parse(value);
    safeObject(parsed);
    if (
      [
        'km.rules',
        'km.eq',
        'km.closedFolders',
        'km.searchHistory',
        'km.radio:hidden',
        'km.radio:muted',
      ].includes(key) &&
      !Array.isArray(parsed)
    )
      invalid();
    if (
      [
        'km.tags',
        'km.workspace',
        'km.keys',
        'km.fx',
        'kingmusic.appearance',
        'kingmusic.player.scene',
        'km.home.style.v1',
      ].includes(key) &&
      (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    )
      invalid();
  }
  return value;
}
function allowed(k) {
  return personalKeys.includes(k) || documentKey(k);
}
export function personalStore(db) {
  const lookup = db.prepare('SELECT rev,body FROM personal WHERE k=?');
  const put = db.prepare(
    'INSERT INTO personal VALUES(?,?,?,?) ON CONFLICT(k) DO UPDATE SET rev=excluded.rev,body=excluded.body,updated=excluded.updated',
  );
  const count = db.prepare(
    'SELECT count(*) AS records,max(updated) AS lastWrite FROM personal WHERE body IS NOT NULL',
  );
  function command(input) {
    if (input?.op === 'stats') return count.get();
    if (input?.op === 'open') {
      return {
        rows: db
          .prepare(
            "SELECT k,rev,CASE WHEN k LIKE 'snap:%' OR k LIKE 'lyrics:%' THEN NULL ELSE body END AS body FROM personal",
          )
          .all()
          .filter((t) => allowed(t.k))
          .map(({ k, rev, body }) => ({ k, rev, value: JSON.parse(body) })),
      };
    }
    if (input?.op === 'get' && documentKey(input.k)) {
      const item = lookup.get(input.k);
      return { rev: item?.rev || 0, value: JSON.parse(item?.body ?? null) };
    }
    if (
      input?.op !== 'save' ||
      !Array.isArray(input.rows) ||
      input.rows.length > 80
    )
      invalid();
    const seen = new Set();
    const writes = input.rows.map((row) => {
      if (
        !row ||
        !allowed(row.k) ||
        !Number.isSafeInteger(row.rev) ||
        row.rev < 0 ||
        seen.has(row.k)
      )
        invalid();
      seen.add(row.k);
      try {
        const data = normalize(row.k, row.value);
        return {
          k: row.k,
          rev: row.rev,
          body: data === null ? null : JSON.stringify(data),
        };
      } catch {
        invalid();
      }
    });
    db.exec('BEGIN IMMEDIATE');
    try {
      const rows = writes.map(({ k, rev, body }) => {
        const prior = lookup.get(k);
        if (prior && prior.body === body) return { k, rev: prior.rev };
        if ((prior?.rev ?? 0) !== rev)
          return { k, rev: prior?.rev || 0, conflict: true };
        put.run(k, rev + 1, body, Date.now());
        return { k, rev: rev + 1 };
      });
      db.exec('COMMIT');
      return { rows };
    } catch (e) {
      db.exec('ROLLBACK');
      throw e;
    }
  }
  return command;
}
