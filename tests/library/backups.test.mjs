import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { DatabaseSync } from 'node:sqlite';
import { createBackups } from '../../src/server/storage/backups.mjs';
async function fixture(t) {
  const base = await fs.mkdtemp(path.join(os.tmpdir(), 'km-bk-')),
    root = path.join(base, 'Music'),
    data = path.join(base, 'data');
  await fs.mkdir(root);
  await fs.mkdir(data);
  const db = new DatabaseSync(':memory:');
  db.exec('create table kv(k text primary key,v text)');
  t.after(async () => {
    db.close();
    if (
      path.dirname(base) === path.resolve(os.tmpdir()) &&
      path.basename(base).startsWith('km-bk-')
    )
      await fs.rm(base, { recursive: true, force: true });
  });
  const get = (k) =>
    JSON.parse(db.prepare('select v from kv where k=?').get(k)?.v || 'null');
  const put = (k, v) =>
    db
      .prepare('insert or replace into kv values(?,?)')
      .run(k, JSON.stringify(v));
  const id = 'a'.repeat(24),
    file = path.join(root, 'A.mp3'),
    lrc = path.join(root, 'A.lrc'),
    cover = path.join(root, 'A.jpg');
  for (const [p, v] of [
    [file, 'original audio'],
    [lrc, 'original lyrics'],
    [cover, 'image'],
    [path.join(root, 'A.zh.lrc'), 'translation'],
    [path.join(data, id + '.cover'), 'cached'],
  ])
    await fs.writeFile(p, v);
  const state = {
    lists: [{ id: 'list', name: 'Favorites', ids: [id] }],
    likes: [id],
    history: [id],
    offsets: { [id]: 5 },
    online: true,
  };
  const track = {
    id,
    title: 'Song',
    artist: 'Singer',
    album: 'Album',
    filename: 'A.mp3',
    relative: 'A.mp3',
  };
  const library = new Map([
    [id, { track, file, artwork: { path: cover, type: 'image/jpeg' } }],
  ]);
  put('state', state);
  put('track:' + id, { track, words: 'embedded' });
  put('picked:' + id, { filename: 'A.lrc', text: 'saved lyrics' });
  put('artInfo:' + id, { filename: 'A.jpg', source: 'local', version: 'v1' });
  put('artData:' + id, { data: 'cGlj', type: 'image/jpeg' });
  const remember = (e) => put('library:' + e.track.id, e.track);
  const bk = createBackups({
    root,
    data,
    state,
    library,
    get,
    put,
    db,
    remember,
    audioTypes: { '.mp3': 'audio/mpeg' },
  });
  const op = (op, args = {}) => bk.command({ op, ...args });
  const create = async () => (await op('create')).created;
  const preview = (id) => op('preview', { id });
  const restore = (token) => op('restore', { token });
  return {
    create,
    preview,
    restore,
    op,
    get,
    put,
    db,
    library,
    state,
    root,
    data,
    file,
    lrc,
    cover,
    id,
  };
}
test('备份恢复保存歌单、喜欢、歌词偏移、缓存和关联文件，保留新歌和当前网络偏好', async (t) => {
  const {
    create,
    preview,
    restore,
    op,
    get,
    put,
    library,
    state,
    root,
    data,
    file,
    lrc,
    cover,
    id,
  } = await fixture(t);
  const copy = await create();
  assert.deepEqual([copy.tracks, copy.lyrics, copy.covers], [1, 2, 2]);
  state.lists = [];
  state.likes = [];
  state.history = [];
  state.offsets = {};
  state.online = false;
  put('picked:' + id, null);
  put('artData:' + id, null);
  await fs.writeFile(lrc, 'changed');
  await fs.unlink(cover);
  await fs.unlink(path.join(data, id + '.cover'));
  library.get(id).track.title = 'New title';
  const other = 'b'.repeat(24);
  library.set(other, {
    file: path.join(root, 'B.mp3'),
    track: { ...library.get(id).track, id: other },
  });
  const p = await preview(copy.id);
  assert.deepEqual([p.missingFiles, p.replacedFiles, p.changed], [2, 1, 1]);
  assert.equal(await fs.readFile(lrc, 'utf8'), 'changed');
  const done = await restore(p.token);
  assert.ok(done.safety.auto);
  assert.equal((await op('list')).items.length, 2);
  assert.equal(state.lists[0].ids[0], id);
  assert.equal(state.likes[0], id);
  assert.equal(state.history[0], id);
  assert.equal(state.offsets[id], 5);
  assert.equal(state.online, false);
  assert.equal(library.size, 2);
  assert.equal(library.get(id).track.title, 'Song');
  assert.equal(get('picked:' + id).text, 'saved lyrics');
  assert.equal(get('artData:' + id).data, 'cGlj');
  for (const [p, s] of [
    [file, 'original audio'],
    [lrc, 'original lyrics'],
    [cover, 'image'],
    [path.join(data, id + '.cover'), 'cached'],
  ])
    assert.equal(await fs.readFile(p, 'utf8'), s);
  await assert.rejects(restore(p.token), /过期/);
});
test('预览过期、路径非法、归档损坏时拒绝写入', async (t) => {
  const { create, preview, restore, data, lrc } = await fixture(t);
  const copy = await create();
  await assert.rejects(preview('../Music'));
  const p = await preview(copy.id);
  await fs.writeFile(lrc, 'newer');
  await assert.rejects(restore(p.token), /变化/);
  const dir = path.join(data, 'backups', copy.id);
  const blob = (await fs.readdir(dir)).find((n) => /^[0-9a-f]{64}$/.test(n));
  await fs.writeFile(path.join(dir, blob), 'bad');
  await assert.rejects(preview(copy.id), /校验/);
  await fs.appendFile(path.join(dir, 'library.json'), 'x');
  await assert.rejects(preview(copy.id), /损坏/);
  assert.equal(await fs.readFile(lrc, 'utf8'), 'newer');
});
test('数据库故障回滚替换和补回的文件并保留安全备份', async (t) => {
  const { create, preview, restore, db, op, lrc, cover, state } =
    await fixture(t);
  const copy = await create();
  await fs.writeFile(lrc, 'edited');
  await fs.unlink(cover);
  state.likes = [];
  const p = await preview(copy.id);
  db.exec(
    "CREATE TRIGGER fail BEFORE INSERT ON kv WHEN NEW.k='state' BEGIN SELECT RAISE(ABORT,'fail');END",
  );
  await assert.rejects(restore(p.token));
  assert.equal(await fs.readFile(lrc, 'utf8'), 'edited');
  await assert.rejects(fs.stat(cover));
  assert.deepEqual(state.likes, []);
  assert.equal((await op('list')).items.filter((x) => x.auto).length, 1);
});
test('按稳定编号恢复到新名称，缺失音频不会凭空创建', async (t) => {
  const { create, preview, restore, library, id, file, lrc, root, get } =
    await fixture(t);
  const copy = await create(),
    next = path.join(root, 'New.mp3');
  await fs.rename(file, next);
  await fs.unlink(lrc);
  library.get(id).file = next;
  library.get(id).track.filename = 'New.mp3';
  await restore((await preview(copy.id)).token);
  assert.equal(
    await fs.readFile(path.join(root, 'New.lrc'), 'utf8'),
    'original lyrics',
  );
  assert.equal(get('picked:' + id).filename, 'New.lrc');
  await assert.rejects(fs.stat(file));
  await fs.unlink(next);
  assert.equal((await preview(copy.id)).missing, 1);
});
test('空索引能根据现有音频和备份重建歌曲条目', async (t) => {
  const { create, preview, restore, library, id, get } = await fixture(t);
  const copy = await create();
  library.clear();
  const p = await preview(copy.id);
  assert.equal(p.reindexed, 1);
  await restore(p.token);
  assert.equal(library.get(id).track.title, 'Song');
  assert.equal(get('fileId:a.mp3'), id);
});

test('混合歌单和在线喜欢随备份恢复，旧备份不会保留多余的在线记录', async (t) => {
  const { create, preview, restore, state, get, id } = await fixture(t);
  const old = await create();
  const song = {
    key: 'netease',
    sourceId: '123',
    id: 'net-123',
    online: true,
    artist: '歌手',
    album: '专辑',
    title: '歌名',
    duration: 214,
    format: '网易云音乐 · 在线',
    cover: null,
  };
  state.savedOnline = [song];
  state.likes.push(song.id);
  state.lists[0].ids.push(song.id);
  const mixed = await create();
  state.savedOnline = [];
  state.likes = [];
  state.lists = [];
  await restore((await preview(mixed.id)).token);
  assert.deepEqual(get('state').savedOnline, [song]);
  assert.deepEqual(state.lists[0].ids, [id, song.id]);
  assert.deepEqual(state.likes, [id, song.id]);
  await restore((await preview(old.id)).token);
  assert.deepEqual(state.savedOnline, []);
  assert.deepEqual(state.lists[0].ids, [id]);
});
