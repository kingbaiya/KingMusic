import { createHash } from 'node:crypto';
export function historyApi(db, fetcher = fetch) {
  db.exec(
    'CREATE TABLE IF NOT EXISTS plays (uid TEXT PRIMARY KEY,stamp INTEGER,row TEXT)',
  );
  const save = db.prepare(
    "INSERT INTO plays VALUES (?,?,?) ON CONFLICT(uid) DO UPDATE SET row=excluded.row WHERE json_extract(excluded.row,'$.seconds')>=json_extract(plays.row,'$.seconds')",
  );
  return async (b) => {
    if (b.op === 'list')
      return db
        .prepare('SELECT row FROM plays ORDER BY stamp DESC LIMIT 100000')
        .all()
        .map((t) => JSON.parse(t.row));
    if (b.op === 'record') {
      const e = b.event;
      if (
        !e ||
        !/^[\da-f-]{36}$/.test(e.uid) ||
        typeof e.id !== 'string' ||
        !Number.isSafeInteger(e.at) ||
        !Number.isFinite(e.seconds) ||
        e.seconds < 1 ||
        typeof e.title !== 'string' ||
        typeof e.artist !== 'string'
      )
        throw Object.assign(Error('记录无效'), { status: 400 });
      save.run(e.uid, e.at, JSON.stringify(e));
      return { ok: true };
    }
    if (b.op === 'scrobble') {
      const row = db.prepare('SELECT row FROM plays WHERE uid=?').get(b.uid);
      if (
        !row ||
        ![b.api, b.secret, b.session].every(
          (x) => typeof x === 'string' && /^[a-zA-Z0-9_-]{12,100}$/.test(x),
        )
      )
        throw Object.assign(Error('请检查 Last.fm 凭据和记录'), {
          status: 400,
        });
      const t = JSON.parse(row.row);
      if (!(t.duration > 30 && t.seconds >= Math.min(t.duration / 2, 240)))
        throw Object.assign(Error('尚未达到上报时长'), { status: 400 });
      const payload = {
        api_key: b.api,
        sk: b.session,
        method: 'track.scrobble',
        artist: t.artist,
        track: t.title,
        timestamp: String(Math.floor(t.at / 1000)),
      };
      const sig = createHash('md5')
        .update(
          Object.keys(payload)
            .sort()
            .map((k) => k + payload[k])
            .join('') + b.secret,
        )
        .digest('hex');
      const res = await fetcher('https://ws.audioscrobbler.com/2.0/', {
        method: 'POST',
        body: new URLSearchParams({ ...payload, api_sig: sig, format: 'json' }),
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      });
      const data = await res.json();
      return { accepted: Number(data.scrobbles?.['@attr']?.accepted) === 1 };
    }
    throw Object.assign(Error('未知记录操作'), { status: 400 });
  };
}
