import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
const minute = 60000,
  life = {
    search: 12,
    lyrics: 60 * 24 * 7,
    cover: 60 * 24 * 7,
    artist: 360,
    album: 360,
    directory: 30,
  };
const limits = [0, 16, 64, 128, 256];
export function createPublicCache(file, now = Date.now) {
  const db = new DatabaseSync(file);
  try {
    db.exec(
      'PRAGMA auto_vacuum=INCREMENTAL; CREATE TABLE IF NOT EXISTS cache (id TEXT PRIMARY KEY, kind TEXT, body TEXT, bytes INTEGER, expires INTEGER, used INTEGER); CREATE INDEX IF NOT EXISTS recent ON cache(used);CREATE INDEX IF NOT EXISTS ttl ON cache(expires);CREATE INDEX IF NOT EXISTS category ON cache(kind)',
    );
    let cap = db.prepare('PRAGMA user_version').get().user_version;
    if (!limits.includes(cap - 1)) cap = 65;
    let generation = 0;
    function trim() {
      db.prepare('DELETE FROM cache WHERE expires<=?').run(now());
      const max = (cap - 1) * 1048576;
      if (db.prepare('SELECT sum(bytes) AS n FROM cache').get().n > max)
        db.prepare(
          'DELETE FROM cache WHERE id IN (SELECT id FROM (SELECT id,sum(bytes) OVER (ORDER BY used DESC,rowid DESC) n FROM cache) WHERE n>?)',
        ).run(max);
      db.exec('PRAGMA incremental_vacuum(16)');
    }
    const pending = new Map();
    async function load(kind, input, fn) {
      if (cap === 1 || !Object.hasOwn(life, kind)) return fn();
      const id = JSON.stringify([generation, kind, input]);
      if (!pending.has(id))
        pending.set(
          id,
          loadOnce(kind, input, fn).finally(() => pending.delete(id)),
        );
      return structuredClone(await pending.get(id));
    }
    async function loadOnce(kind, input, fn) {
      if (cap === 1 || !Object.hasOwn(life, kind)) return fn();
      const key = createHash('sha256')
        .update(JSON.stringify([kind, input]))
        .digest('hex');
      try {
        const hit = db
          .prepare('SELECT body FROM cache WHERE id=? AND expires>?')
          .get(key, now());
        if (hit) {
          db.prepare('UPDATE cache SET used=? WHERE id=?').run(now(), key);
          return JSON.parse(hit.body);
        }
      } catch {}
      const stamp = generation,
        result = await fn();
      if (
        stamp !== generation ||
        !result ||
        result.suggestions ||
        !Object.keys(result).length ||
        result.rows?.length === 0 ||
        (kind === 'lyrics' && !result.text && !result.instrumental)
      )
        return result;
      try {
        const body = JSON.stringify(result),
          size = Buffer.byteLength(body);
        if (
          size > 3 * 1048576 ||
          /"(?:url|token|cookie|authorization|audioUrl|streamUrl|apiKey|password|secret|access_token|refresh_token|appSecret|headers)"\s*:/i.test(
            body,
          )
        )
          return result;
        db.prepare('INSERT OR REPLACE INTO cache VALUES(?,?,?,?,?,?)').run(
          key,
          kind,
          body,
          size,
          now() + minute * life[kind],
          now(),
        );
        trim();
      } catch {}
      return result;
    }
    function command({ op, kind, mb } = {}) {
      if (op === 'limit' && limits.includes(mb)) {
        generation++;
        cap = mb + 1;
        db.exec('PRAGMA user_version=' + cap);
      } else if (
        op === 'clear' &&
        (kind === 'all' || Object.hasOwn(life, kind))
      ) {
        generation++;
        if (kind === 'all') db.exec('DELETE FROM cache');
        else db.prepare('DELETE FROM cache WHERE kind=?').run(kind);
      } else if (op !== 'status')
        throw Object.assign(Error('无效缓存操作'), { status: 400 });
      trim();
      return {
        mb: cap - 1,
        rows: db
          .prepare(
            'SELECT kind,count(*) AS count,sum(bytes) AS bytes FROM cache GROUP BY kind',
          )
          .all(),
      };
    }
    return { load, command, close: () => db.close() };
  } catch (e) {
    db.close();
    throw e;
  }
}
