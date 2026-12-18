import { isBackup, backupName, platformOf } from '../sources/lx-routes.mjs';
import { sourceLabel } from './discovery.mjs';
import { reorder } from '../playback/playback.mjs';
import { providers } from '../sources/source-spec.mjs';
const clean = (s) => (typeof s === 'string' ? s.trim().slice(0, 300) : '');
// Keep only stable catalog metadata. Always resolve the stream again on play.
export function onlineRecord(t) {
  if (
    t?.online !== true ||
    typeof t.key !== 'string' ||
    !Object.hasOwn(providers, t.key)
  )
    return null;
  const { key, id, sourceId, duration } = t;
  const [base, number, images] = providers[key];
  const via = isBackup(t.via) && platformOf(t.via) === key ? t.via : null;
  const prefix = via ? via + '-' : base;
  const title = clean(t.title),
    artist = clean(t.artist);
  if (
    typeof sourceId !== 'string' ||
    !number.test(sourceId) ||
    id !== prefix + sourceId ||
    !title ||
    !artist ||
    !Number.isFinite(duration) ||
    duration < 0 ||
    duration >= 86400
  )
    return null;
  const cover =
    typeof t.cover === 'string' &&
    t.cover.length <= 1500 &&
    images.test(t.cover)
      ? t.cover.split(/[?#]/)[0]
      : null;
  const record = {
    online: true,
    id,
    key,
    sourceId,
    title,
    artist,
    album: clean(t.album) || '未知专辑',
    duration,
    cover,
    format: via
      ? sourceLabel(key) + ' · ' + backupName(via)
      : key === 'qq'
        ? 'QQ 音乐 · AAC'
        : sourceLabel(key) + (key === 'netease' ? ' · 在线' : ' · 标准'),
    ...(via
      ? {
          via,
          ...(t.pluginName
            ? { pluginName: clean(t.pluginName).slice(0, 32) }
            : {}),
        }
      : {}),
  };
  if (
    key === 'kugou' &&
    typeof t.albumId === 'string' &&
    /^\d{1,20}$/.test(t.albumId)
  )
    record.albumId = t.albumId;
  if (
    key === 'qq' &&
    typeof t.playerId === 'string' &&
    /^[1-9]\d{0,14}$/.test(t.playerId)
  )
    record.playerId = t.playerId;
  if (typeof t.matchQQ === 'string' && /^[1-9]\d{0,14}$/.test(t.matchQQ))
    record.matchQQ = t.matchQQ;
  return record;
}
export function referencedSongs({ likes, lists, savedOnline = [] }) {
  const refs = new Set(likes);
  for (const list of lists) for (const id of list.ids) refs.add(id);
  const songs = new Map();
  for (const t of savedOnline) {
    if (!refs.has(t?.id)) continue;
    const song = onlineRecord(t);
    if (song) songs.set(song.id, song);
  }
  return [...songs.values()];
}
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
export function changeCollection(state, action, library, makeId) {
  const { op, id, listId } = action;
  let { likes, lists, savedOnline = [] } = state;
  const list = lists.find((x) => x.id === listId);
  function requireTrack() {
    if (library.has(id) || savedOnline.some((t) => t.id === id)) return;
    const t = onlineRecord(action.song);
    if (!t || t.id !== id) fail('歌曲已移走或来源无效', 404);
    savedOnline = [...savedOnline, t];
  }
  switch (op) {
    case 'like':
      if (likes.includes(id)) likes = likes.filter((x) => x !== id);
      else {
        requireTrack();
        likes = [id, ...likes];
      }
      break;
    case 'import': {
      const name =
        typeof action.name === 'string' ? action.name.trim().slice(0, 36) : '';
      if (!name || lists.some((l) => l.name === name))
        fail('请换一个未使用的歌单名称');
      if (
        !Array.isArray(action.items) ||
        action.items.length < 1 ||
        action.items.length > 500
      )
        fail('每次可导入 1 到 500 首歌曲');
      const added = new Map(),
        ids = new Set();
      for (const item of action.items) {
        if (
          typeof item === 'string' &&
          library.has(item) &&
          library.get(item).track.demo == null
        )
          ids.add(item);
        else {
          const t = onlineRecord(item);
          if (!t || t.key === 'webdav') fail('歌曲已变动，请重新读取歌单');
          ids.add(t.id);
          added.set(t.id, t);
        }
      }
      savedOnline = [...added.values(), ...savedOnline];
      lists = [...lists, { id: makeId(), name, ids: [...ids] }];
      break;
    }
    case 'new': {
      const name = String(action.name || '')
        .trim()
        .slice(0, 36);
      if (!name || lists.some((x) => x.name === name))
        fail('请输入不同的歌单名');
      const ids = action.ids ?? [];
      if (
        !Array.isArray(ids) ||
        ids.length > 500 ||
        ids.some((i) => !library.has(i) || library.get(i).track.demo != null)
      )
        fail('歌曲已变动，请重新匹配');
      if (id != null) requireTrack();
      lists = [
        ...lists,
        {
          id: makeId(),
          name,
          ids: [...new Set(id == null ? ids : [...ids, id])],
        },
      ];
      break;
    }
    case 'revise': {
      if (!list || JSON.stringify(action.base) !== JSON.stringify(list.ids))
        fail('歌单已变动，请刷新后重试', 409);
      const name = String(action.name ?? list.name)
        .trim()
        .slice(0, 36);
      if (!name || lists.some((l) => l !== list && l.name === name))
        fail('请使用其他歌单名称');
      let ids = list.ids;
      if (action.items !== undefined) {
        if (!Array.isArray(action.items) || action.items.length > 2000)
          fail('最多 2000 首');
        const seen = new Map(savedOnline.map((t) => [t.id, t]));
        ids = [
          ...new Set(
            action.items.map((item) => {
              if (
                typeof item === 'string' &&
                library.has(item) &&
                library.get(item).track.demo == null
              )
                return item;
              const song = onlineRecord(item);
              if (
                !song ||
                (song.key === 'webdav' && !list.ids.includes(song.id))
              )
                fail('有歌曲已移走或来源无效');
              if (!seen.has(song.id)) seen.set(song.id, song);
              return song.id;
            }),
          ),
        ];
        savedOnline = [...seen.values()];
      }
      lists = lists.map((l) =>
        l !== list
          ? l
          : {
              ...l,
              name,
              ids,
              pinned:
                action.pinned === undefined ? !!l.pinned : !!action.pinned,
              folder: String(action.folder ?? l.folder ?? '')
                .trim()
                .slice(0, 20),
            },
      );
      break;
    }
    case 'delete':
      lists = lists.filter((x) => x.id !== listId);
      break;
    case 'add':
    case 'remove':
    case 'move': {
      if (!list) fail('歌单已失效', 404);
      let ids = list.ids;
      if (op === 'add') {
        requireTrack();
        if (!ids.includes(id)) ids = [...ids, id];
      } else if (op === 'remove') ids = ids.filter((x) => x !== id);
      else {
        if (!ids.includes(id) || !ids.includes(action.to))
          fail('歌单已变动，请刷新后重试');
        ids = reorder(ids, id, action.to);
      }
      lists = lists.map((x) => (x === list ? { ...x, ids } : x));
      break;
    }
    default:
      fail('操作无效');
  }
  return {
    likes,
    lists,
    savedOnline: referencedSongs({ likes, lists, savedOnline }),
  };
}
