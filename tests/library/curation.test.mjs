import test from 'node:test';
import assert from 'node:assert/strict';
import {
  radioMix,
  recordingKey,
  changeTag,
  selectSmart,
  readSmartBackup,
} from '../../src/client/discovery/curation.mjs';
import { recentTracks, pushRecent, restoreRecent } from '../../src/client/state/recent.mjs';
import { portableTheme } from '../../src/client/settings/preferences.mjs';
const a = {
  id: 'a',
  title: '星河',
  artist: '歌手甲',
  duration: 231,
  format: 'FLAC',
  date: 101,
  quality: { lossless: true, bitrate: 905 },
};
const b = {
  ...a,
  id: 'b',
  duration: 232,
  format: 'MP3',
  quality: { lossless: false, bitrate: 320 },
};
const c = {
  ...b,
  id: 'c',
  title: '清晨',
  artist: '歌手乙',
  duration: 301,
  cover: 'test',
};
const d = { ...a, id: 'd', title: '晚风', artist: '歌手甲、歌手丙' };
const tracks = [a, b, c, d];
test('FM 去重、隐藏、排除最近和喜欢，合唱歌手独立匹配', () => {
  assert.equal(radioMix({ daily: [a, b], chart: tracks }).length, 3);
  assert.deepEqual(
    radioMix({ daily: tracks, mode: 'fresh', likes: [a], history: [c] }),
    [d],
  );
  assert.deepEqual(
    radioMix({ daily: tracks, hidden: [recordingKey(b)], focus: '歌手甲' }),
    [d],
  );
  assert.deepEqual(radioMix({ chart: tracks, focus: '歌手丙' }), [d]);
});
test('FM 按种子稳定轮换，优先分散同一歌手', () => {
  const group = Array.from({ length: 60 }, (_, i) => ({
    ...a,
    id: String(i),
    title: '新歌' + i,
    artist: '歌手' + (i % 15),
  }));
  const sample = (seed) => radioMix({ chart: group, seed });
  assert.deepEqual(sample('1'), sample('1'));
  assert.notDeepEqual(sample('2'), sample('1'));
  assert.equal(sample('1').length, 20);
  assert.ok(
    sample('1').every(
      (t) => sample('1').filter((s) => s.artist === t.artist).length <= 2,
    ),
  );
});
test('组合筛选不修改原曲库，不纳入样例或在线条目', () => {
  const withOthers = [
    ...tracks,
    { ...a, id: 'e', online: true },
    { ...a, id: 'f', demo: 0 },
  ];
  assert.deepEqual(
    selectSmart(withOthers, {
      text: '星河',
      artist: '甲',
      format: 'flac',
      min: 190,
      max: 240,
    }),
    [a],
  );
  assert.deepEqual(
    selectSmart(tracks, { kind: 'duplicates', sort: 'quality' }),
    [a, b],
  );
  assert.deepEqual(
    selectSmart(tracks, { kind: 'recent' }, { history: ['d'] }),
    [d],
  );
  assert.deepEqual(selectSmart(tracks, { kind: 'noCover', format: 'MP3' }), [
    b,
  ]);
  assert.deepEqual(selectSmart(tracks, { kind: 'lossless' }, { likes: [] }), [
    a,
    d,
  ]);
  assert.equal(tracks[0], a);
});
test('标签批量添加、去重、移除，规则响应匹配变化', () => {
  const tags = changeTag({}, ['a', 'b'], '  通勤 ');
  assert.deepEqual(changeTag(tags, ['a'], '通勤'), tags);
  assert.deepEqual(selectSmart(tracks, { tag: '通勤' }, { tags }), [a, b]);
  assert.deepEqual(changeTag(tags, ['a'], '通勤', true), { b: ['通勤'] });
});
test('合并备份跳过同名规则与无关歌曲，仅接受白名单筛选字段', () => {
  const existing = [{ name: '已有' }],
    input = {
      kind: 'KingMusic.smart',
      version: 1,
      sets: [
        { name: '已有', rule: {} },
        { name: '新', rule: { kind: 'liked', token: 'secret' } },
      ],
      tags: [
        { id: 'a', labels: ['新标签', '已有'] },
        { id: '__proto__', labels: ['未知'] },
      ],
    };
  const out = readSmartBackup(
    input,
    existing,
    { a: ['已有'] },
    tracks,
    () => 'new',
  );
  assert.equal(out.sets.length, 2);
  assert.equal(out.sets[1].rule.token, undefined);
  assert.equal(out.added, 1);
  assert.deepEqual(out.tags, { a: ['已有', '新标签'] });
  assert.throws(() => readSmartBackup({}, [], {}, tracks));
});
test('最近播放只保存稳定元数据，恢复时删除无效或已移走的歌曲', () => {
  const meta = {
    ...a,
    id: 'net-123',
    key: 'netease',
    sourceId: '123',
    online: true,
    url: 'https://example.com/temp',
    token: 'secret',
  };
  const list = pushRecent(pushRecent([], b), meta);
  const restored = restoreRecent([list[0], 'b', 'missing', {}]);
  assert.equal(restored[0].url, undefined);
  assert.equal(restored[0].token, undefined);
  const byId = new Map([...tracks, restored[0]].map((t) => [t.id, t]));
  assert.deepEqual(
    recentTracks(restored, ['b', 'a'], byId).map((t) => t.id),
    ['net-123', 'b', 'a'],
  );
});
test('主题文件不携带壁纸', () => {
  const data = portableTheme({
    color: '#000000',
    url: 'data:image',
    mode: 'custom',
  });
  assert.equal(data.mode, 'ambient');
  assert.equal(data.url, undefined);
});
