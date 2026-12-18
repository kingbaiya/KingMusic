import { DatabaseSync } from 'node:sqlite';
import { searchable, pageRequest } from '../../shared/work-control.ts';
export function libraryIndex(library, view) {
  let db,
    revision = 0;
  function invalidate() {
    revision++;
    db?.close();
    db = null;
  }
  async function build() {
    const stamp = revision,
      next = new DatabaseSync(':memory:');
    try {
      next.exec(
        "CREATE VIRTUAL TABLE tracks USING fts5(id UNINDEXED,names, tokenize='trigram');BEGIN",
      );
      const add = next.prepare('INSERT INTO tracks VALUES(?,?)');
      let count = 0;
      for (const row of library.values()) {
        const track = view(row);
        add.run(track.id, searchable(track));
        if (++count % 1500 === 0) {
          await new Promise((r) => setImmediate(r));
          if (stamp !== revision) throw Error('曲库已更新');
        }
      }
      next.exec("COMMIT;INSERT INTO tracks(tracks) VALUES('optimize')");
      db = next;
    } catch (e) {
      next.close();
      throw e;
    }
  }
  let pending;
  async function search({ query, offset = 0, limit = 200 }) {
    const { words, match } = pageRequest(query, offset, limit);
    if (!db)
      await (pending ??= build().finally(() => {
        pending = null;
      }));
    const where = [
      ...(match ? ['tracks MATCH ?'] : []),
      ...words.map(() => 'instr(names,?)>0'),
    ].join(' AND ');
    const ids = db
      .prepare(
        'SELECT id FROM tracks WHERE ' +
          where +
          ' ORDER BY rowid LIMIT ? OFFSET ?',
      )
      .all(...(match ? [match] : []), ...words, limit + 1, offset)
      .map((r) => r.id);
    return { ids: ids.slice(0, limit), more: ids.length > limit, revision };
  }
  return { search, invalidate };
}
