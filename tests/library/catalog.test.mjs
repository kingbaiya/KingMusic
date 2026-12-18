import { testAudio } from '../helpers/qa-audio.mjs';
import { suggestion, cleanupRows, selectedChanges } from '../../src/shared/library/cleanup.mjs';
import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { DatabaseSync } from 'node:sqlite';
import { parseFile } from 'music-metadata';
import { createCatalog } from '../../src/server/library/catalog.mjs';
async function setup(t) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'km-catalog-'));
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE storage(k TEXT PRIMARY KEY,v TEXT)');
  const get = (k) =>
    JSON.parse(
      db.prepare('SELECT v FROM storage WHERE k=?').get(k)?.v || 'null',
    );
  const put = (k, v) =>
    db
      .prepare('INSERT OR REPLACE INTO storage VALUES(?,?)')
      .run(k, JSON.stringify(v));
  const library = new Map();
  t.after(async () => {
    db.close();
    if (
      path.dirname(root) === path.resolve(os.tmpdir()) &&
      path.basename(root).startsWith('km-catalog-')
    )
      await fs.rm(root, { recursive: true });
  });
  const hash = (name) => 'id-' + name;
  const c = createCatalog({
    root,
    library,
    data: path.join(root, 'backups'),
    db,
    get,
    put,
    hash,
    remember: (e) => put('library:' + e.track.id, e.track),
    media: { view: (e) => e.track },
    audioTypes: { '.mp3': 'audio/mpeg' },
  });
  const add = async (name, data, artist = 'artist') => {
    const file = path.join(root, name + '.mp3'),
      id = c.idFor(name + '.mp3');
    await fs.writeFile(file, data);
    const st = await fs.stat(file);
    put('track:' + id, { version: st.mtimeMs + '-' + st.size });
    const track = {
      id,
      artist,
      title: 'song',
      album: 'album',
      duration: 144,
      format: 'MP3',
    };
    library.set(id, { track, file });
    return id;
  };
  return {
    root,
    db,
    library,
    get,
    put,
    c,
    add,
    cmd: (op, extra = {}) => c.command({ op, ...extra }),
  };
}
test('批量修改校验失败时整批不变，支持恢复和并发校验', async (t) => {
  const { add, cmd, library } = await setup(t),
    id = await add('A', 'a'),
    b = await add('B', 'b');
  await assert.rejects(
    cmd('edit', {
      changes: [
        { id, values: { artist: 'other' } },
        { id: b, values: { title: '' } },
      ],
    }),
  );
  assert.equal(library.get(id).track.artist, 'artist');
  const r = await cmd('edit', {
    changes: [{ id, values: { artist: 'other' } }],
  });
  assert.equal(r.tracks[0].modified, true);
  await assert.rejects(
    cmd('edit', { changes: [{ id, values: { artist: 'outdated' } }] }),
  );
  const reset = await cmd('edit', {
    changes: [{ id, revision: r.tracks[0].revision, reset: true }],
  });
  assert.equal(reset.tracks[0].artist, 'artist');
});
test('文件内容相同和仅信息相似分组', async (t) => {
  const { cmd, add } = await setup(t),
    ids = [
      await add('A', 'abc'),
      await add('B', 'abc', 'other'),
      await add('C', 'xyz'),
    ];
  const { groups } = await cmd('duplicates', { ids });
  assert.deepEqual(
    groups.map((g) => g.type),
    ['exact', 'similar'],
  );
});
test('重命名保留稳定 ID、翻译及缓存，同名目标不覆盖', async (t) => {
  const { root, cmd, add, c, put, get } = await setup(t),
    id = await add('A', 'audio'),
    b = await add('B', 'copy');
  for (const name of ['A.lrc', 'A.zh.lrc', 'A.KingMusic.2.jpg'])
    await fs.writeFile(path.join(root, name), name);
  put('artInfo:' + id, { filename: 'A.KingMusic.2.jpg' });
  put('files:cover:' + id, [{ name: 'A.KingMusic.2.jpg', hash: 'test' }]);
  const plan = await cmd('preview', { ids: [id, b] });
  assert.equal(plan.items[0].pairs.length, 4);
  assert.ok(plan.items[1].error);
  const result = await cmd('apply', { token: plan.token });
  assert.equal(result.tracks.length, 1);
  assert.equal(c.idFor('artist - song.mp3'), id);
  assert.notEqual(c.idFor('A.mp3'), id);
  assert.equal(get('artInfo:' + id).filename, 'artist - song.KingMusic.2.jpg');
  assert.equal(
    get('files:cover:' + id)[0].name,
    'artist - song.KingMusic.2.jpg',
  );
  assert.equal(
    await fs.readFile(path.join(root, 'artist - song.zh.lrc'), 'utf8'),
    'A.zh.lrc',
  );
  assert.equal(await fs.readFile(path.join(root, 'B.mp3'), 'utf8'), 'copy');
  await assert.rejects(cmd('apply', { token: plan.token }));
});
test('预览后目标被占用时保留双方文件', async (t) => {
  const { root, cmd, add } = await setup(t),
    id = await add('A', 'audio');
  const { token } = await cmd('preview', { ids: [id] });
  const target = path.join(root, 'artist - song.mp3');
  await fs.writeFile(target, 'keep');
  assert.equal((await cmd('apply', { token })).tracks.length, 0);
  assert.equal(await fs.readFile(target, 'utf8'), 'keep');
  assert.equal(await fs.readFile(path.join(root, 'A.mp3'), 'utf8'), 'audio');
});
test('保存同步标签和关联文件，保留原音频、编号和备份，同名时可再改专辑', async (t) => {
  const { root, cmd, add, c, get, library } = await setup(t);
  const original = testAudio();
  const id = await add('123456', original);
  const values = { title: '日落', artist: '小王', album: '雨天' };
  for (const ext of ['.lrc', '.zh.lrc', '.KingMusic.2.jpg'])
    await fs.writeFile(path.join(root, '123456' + ext), ext);
  const save = (values) =>
    cmd('edit', {
      syncFiles: true,
      changes: [{ id, values, revision: library.get(id).track.revision }],
    });
  const first = await save(values);
  assert.deepEqual(first.issues, []);
  const dest = path.join(root, '小王 - 日落.mp3');
  assert.equal(c.idFor(path.basename(dest)), id);
  assert.equal(first.tracks[0].filename, path.basename(dest));
  for (const ext of ['.lrc', '.zh.lrc', '.KingMusic.2.jpg'])
    assert.equal(
      await fs.readFile(path.join(root, '小王 - 日落' + ext), 'utf8'),
      ext,
    );
  await assert.rejects(fs.stat(path.join(root, '123456.mp3')));
  const folder = path.join(root, 'backups', 'tag-backups');
  const backup = path.join(folder, (await fs.readdir(folder))[0], '123456.mp3');
  assert.ok(original.equals(await fs.readFile(backup)));
  const second = await save({ album: '晴天' });
  assert.deepEqual(second.issues, []);
  const { common } = await parseFile(dest);
  assert.equal(common.album, '晴天');
  assert.equal(common.artist, values.artist);
  assert.equal(common.title, values.title);
  const payload = (buf) =>
    buf.toString('ascii', 0, 3) === 'ID3'
      ? buf.subarray(10 + buf.subarray(6, 10).reduce((n, v) => n * 128 + v, 0))
      : buf;
  assert.ok(payload(original).equals(payload(await fs.readFile(dest))));
  const st = await fs.stat(dest);
  assert.equal(get('track:' + id).version, st.mtimeMs + '-' + st.size);
  const v = await save({ album: '晴天' });
  assert.deepEqual(v.issues, []);
  assert.equal((await fs.readdir(folder)).length, 2);
});
test('保存同步检查重名、过期文件和批量部分失败', async (t) => {
  const { root, cmd, add, library } = await setup(t);
  const id = await add('123', 'invalid'),
    another = await add('456', 'audio');
  const conflict = path.join(root, 'artist - song.lrc');
  await fs.writeFile(conflict, '保留');
  await assert.rejects(
    cmd('edit', {
      syncFiles: true,
      changes: [{ id, values: { album: 'new' } }],
    }),
    /已有歌词/,
  );
  assert.equal(library.get(id).track.album, 'album');
  assert.equal(await fs.readFile(conflict, 'utf8'), '保留');
  await fs.appendFile(path.join(root, '123.mp3'), 'change');
  const result = await cmd('edit', {
    syncFiles: true,
    changes: [
      { id, values: { title: 'new' } },
      { id: another, values: { title: '另一首' } },
    ],
  });
  assert.equal(result.tracks.length, 1);
  assert.equal(result.issues.filter((x) => !x.saved).length, 1);
  assert.equal(result.issues.filter((x) => x.saved).length, 1);
  assert.equal(
    await fs.readFile(path.join(root, 'artist - 另一首.mp3'), 'utf8'),
    'audio',
  );
  assert.equal(
    await fs.readFile(path.join(root, '123.mp3'), 'utf8'),
    'invalidchange',
  );
});
test('数据库失败时撤销新建文件，保留旧文件', async (t) => {
  const { root, cmd, add, db } = await setup(t);
  const original = testAudio();
  const id = await add('raw', original);
  db.exec(
    "CREATE TRIGGER reject_save BEFORE INSERT ON storage WHEN NEW.k LIKE 'edits:%' BEGIN SELECT RAISE(ABORT,'fail'); END",
  );
  await assert.rejects(
    cmd('edit', {
      syncFiles: true,
      changes: [{ id, values: { title: '新' } }],
    }),
  );
  assert.ok((await fs.readFile(path.join(root, 'raw.mp3'))).equals(original));
  await assert.rejects(fs.stat(path.join(root, 'artist - 新.mp3')));
});
test('全库检查只读、略过试听和正常歌曲，确认时只改勾选项', async (t) => {
  const { root, cmd, add, library, db, c } = await setup(t);
  await add('artist - song', 'match');
  const first = await add('A', 'first', '歌手甲'),
    second = await add('B', 'second', '歌手乙');
  library.set('demo0', { track: { id: 'demo0', demo: 0 } });
  await fs.writeFile(path.join(root, 'A.zh.lrc'), 'translation');
  await fs.writeFile(path.join(root, 'unindexed.mp3'), 'unindexed');
  const rows = () => db.prepare('SELECT * FROM storage ORDER BY k').all();
  const before = rows(),
    names = await fs.readdir(root);
  const report = await cmd('auditNames');
  assert.equal(report.total, 3);
  assert.equal(report.matched, 1);
  assert.deepEqual(
    report.items.map((i) => i.id),
    [first, second],
  );
  assert.equal(report.items[0].from, 'A.mp3');
  assert.equal(report.items[0].to, '歌手甲 - song.mp3');
  assert.equal(report.items[0].associated, 1);
  assert.equal(report.token, undefined);
  assert.deepEqual(await fs.readdir(root), names);
  assert.deepEqual(rows(), before);
  const preview = await cmd('preview', { ids: [first] });
  assert.deepEqual(await fs.readdir(root), names);
  const result = await cmd('apply', { token: preview.token });
  assert.equal(result.tracks[0].id, first);
  assert.equal(c.idFor('歌手甲 - song.mp3'), first);
  assert.equal(
    await fs.readFile(path.join(root, '歌手甲 - song.zh.lrc'), 'utf8'),
    'translation',
  );
  assert.equal(await fs.readFile(path.join(root, 'B.mp3'), 'utf8'), 'second');
  assert.deepEqual(
    (await cmd('auditNames')).items.map((i) => i.id),
    [second],
  );
});
test('检查同时标明目标冲突双方、缺失信息、同名封面和外部变化', async (t) => {
  const { root, cmd, add, library } = await setup(t);
  const a = await add('one', '1'),
    b = await add('two', '2');
  const unknown = await add('unknown', '3', '未知歌手');
  const cover = await add('coverFile', '4', 'C');
  await fs.writeFile(path.join(root, 'C - song.KingMusic.jpg'), 'cover');
  const changed = await add('D - song', '5', 'D');
  await fs.appendFile(library.get(changed).file, 'changed');
  const lost = await add('E - song', '6', 'E');
  await fs.unlink(library.get(lost).file);
  const report = await cmd('auditNames');
  assert.equal(report.total, 6);
  assert.equal(report.matched, 0);
  const error = (id) => report.items.find((i) => i.id === id).error;
  for (const id of [a, b]) assert.match(error(id), /同一文件名/);
  assert.match(error(unknown), /歌手/);
  assert.match(error(cover), /封面/);
  assert.match(error(changed), /已变化/);
  assert.match(error(lost), /移走/);
});
test('全库检查后出现冲突，预览重新检查并阻止覆盖', async (t) => {
  const { root, cmd, add } = await setup(t);
  const id = await add('old', 'original');
  assert.equal((await cmd('auditNames')).items[0].error, undefined);
  await fs.writeFile(path.join(root, 'artist - song.lrc'), 'keep');
  const preview = await cmd('preview', { ids: [id] });
  assert.match(preview.items[0].error, /歌词/);
  assert.equal((await cmd('apply', { token: preview.token })).tracks.length, 0);
  assert.equal(
    await fs.readFile(path.join(root, 'old.mp3'), 'utf8'),
    'original',
  );
});
test('全选修复避开网站后缀、合唱署名和版本冲突，允许标点规范化', async (t) => {
  const { add, cmd, library } = await setup(t);
  const domain = await add('甲 - song', '1', '甲[music.example.cn]');
  const artist = await add('乙,丙 - song', '2', '乙');
  const version = await add('丁 - song (Live)', '3', '丁');
  const punctuation = await add('甲,丙 - song', '4', '甲、丙');
  const unknown = await add('未知歌手 - 123456', '5', '歌手');
  const result = await cmd('auditNames');
  const reason = (id) => result.items.find((x) => x.id === id).error;
  assert.match(reason(domain), /网址/);
  assert.match(reason(artist), /合唱/);
  assert.match(reason(version), /版本/);
  assert.equal(reason(punctuation), undefined);
  assert.equal(reason(unknown), undefined);
  library.get(unknown).track.title = 'song[example.org]';
  const plan = await cmd('preview', { ids: [unknown], fromAudit: true });
  assert.match(plan.items[0].error, /网址/);
});
test('清洗已知网址、推广、扩展名和多余空格，保留版本、语言、年份、表情和艺名', () => {
  for (const [input, expected] of [
    ['周杰伦[music.migu.cn]', '周杰伦'],
    ['【免费下载】歌名 (Live) [320kbps].mp3', '歌名 (Live)'],
    ['   歌名\u200b\u00a0  feat. Hanser   ', '歌名 feat. Hanser'],
    ['夜曲（下载自 https://www.example.com/song）', '夜曲'],
    ['乐队 - example.org', '乐队'],
    ['歌名 - [www.example.cn]', '歌名'],
    ['[www.example.org] 荒野【酷我音乐】', '荒野'],
  ])
    assert.equal(suggestion(input, 'title')?.after, expected);
  for (const title of [
    '[2012]',
    '[A]ddiction',
    '家👨‍👩‍👧',
    '一首歌 (with 杨瑞代)',
    'A [feat. X]',
    'OP [DJ MIX]',
    'Live (Remix)',
    '[music.migu.cn]',
    'EVO+',
    'Will.i.am',
    '版本 (无损)',
    'A (320年前)',
  ]) {
    assert.equal(suggestion(title, 'title'), null, title);
  }
  assert.equal(suggestion('Artist.mp3', 'artist'), null);
  assert.equal(suggestion('专辑 [music.migu.cn]', 'album').after, '专辑');
  assert.deepEqual(cleanupRows([{ demo: 0, title: 'A.mp3' }]), []);
});
test('只清洗已选字段并写入标签，保留不同的文件名、音频和未选标签', async (t) => {
  const { root, cmd, add, library, get } = await setup(t);
  const original = testAudio();
  const id = await add('A - song (with B)', original);
  const entry = library.get(id),
    old = entry.file;
  const before = await parseFile(old);
  const lrc = path.join(root, 'A - song (with B).lrc');
  await fs.writeFile(lrc, 'lyrics');
  entry.track.title = 'song[www.example.com]';
  entry.track.artist = 'A[music.migu.cn]';
  entry.track.album = 'album [192kbps]';
  const rows = cleanupRows([entry.track]);
  assert.equal(rows[0].changes.length, 3);
  const changes = selectedChanges(rows, new Set([id + ':artist']));
  assert.deepEqual(changes[0].values, { artist: 'A' });
  const result = await cmd('cleanup', { changes, syncTags: true });
  assert.deepEqual(result.issues, []);
  assert.equal(result.tracks[0].artist, 'A');
  assert.equal(result.tracks[0].title, 'song[www.example.com]');
  assert.equal(library.get(id).file, old);
  assert.equal(await fs.readFile(lrc, 'utf8'), 'lyrics');
  const after = await parseFile(old);
  assert.equal(after.common.artist, 'A');
  assert.equal(after.common.title, before.common.title);
  assert.equal(after.common.album, before.common.album);
  assert.equal(get('track:' + id).track.artist, 'A');
  const backupFolder = path.join(root, 'backups', 'tag-backups');
  const backupFile = path.join(
    backupFolder,
    (await fs.readdir(backupFolder))[0],
    path.basename(old),
  );
  assert.ok(original.equals(await fs.readFile(backupFile)));
  await assert.rejects(cmd('cleanup', { changes, syncTags: true }), /已更新/);
  const rows2 = cleanupRows([library.get(id).track]);
  assert.equal(rows2[0].changes.length, 2);
  const prior = await fs.readFile(old);
  const result2 = await cmd('cleanup', {
    changes: selectedChanges(rows2, new Set([id + ':title', id + ':album'])),
    syncTags: false,
  });
  assert.equal(result2.tracks[0].title, 'song');
  assert.equal(result2.tracks[0].album, 'album');
  assert.ok(prior.equals(await fs.readFile(old)));
  assert.equal(cleanupRows(result2.tracks).length, 0);
});
test('清洗拒绝伪造的替换和过期建议，不支持的文件仅更新曲库并提示', async (t) => {
  const { cmd, add, library } = await setup(t);
  const id = await add('original', 'not audio', 'A[example.com]');
  const entry = library.get(id);
  const changes = selectedChanges(
    cleanupRows([entry.track]),
    new Set([id + ':artist']),
  );
  await assert.rejects(
    cmd('cleanup', {
      changes: [{ ...changes[0], values: { artist: 'other' } }],
      syncTags: true,
    }),
    /建议已变化/,
  );
  await assert.rejects(
    cmd('cleanup', {
      changes: [{ ...changes[0], before: { artist: 'other' } }],
    }),
    /建议已变化/,
  );
  const r = await cmd('cleanup', { changes, syncTags: true });
  assert.equal(r.tracks[0].artist, 'A');
  assert.match(r.issues[0].error, /仅更新曲库/);
  assert.equal(await fs.readFile(entry.file, 'utf8'), 'not audio');
});
