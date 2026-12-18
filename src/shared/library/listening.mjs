import { recordingCredits } from './recording-credits.mjs';
import { routeContext, routeCost } from '../sources/routing-strategy.mjs';
import { priorRoute, routeAdjustment } from '../sources/route-memory.mjs';
import { LRUCache } from 'lru-cache';
import {
  scoreCandidate,
  durationOk,
} from '../../../vendor/music-together/trackFallbackService.mjs';
import { selectRecording } from '../../../vendor/any-listen/selectRecording.mjs';
import { isLX, isCommunityRoute, communitySummary } from '../sources/lx-routes.mjs';
import { isBackup, platformOf, routeOf, routeKeys } from '../sources/lx-routes.mjs';
import { artistParts, sameRecording, communitySources } from './discovery.mjs';
import {
  findMusic,
  searchMusic,
} from '../../../vendor/lx-music-desktop/findMusic.mjs';

export const nativeSources = ['netease', 'migu', 'kuwo', 'kugou'];
// Restored Kugou entries keep their verified stream hash as sourceId.
// Sibling routes recheck the current rights and stream on the server.
const restoredKugou = (t) =>
  t.online &&
  /^[A-F0-9]{32}$/.test(t.sourceId) &&
  ['kg-', 'lxkg-'].some((prefix) => t.id === prefix + t.sourceId);
const streamId = (t) =>
  t.key !== 'kugou' ? t.id : restoredKugou(t) ? t.sourceId : t.hash;

// Search metadata may include a soundtrack credit or a stage name. These
// looser comparisons are only for playback and require corroborating metadata.
const soundtrack =
  /\s*\(\s*(?:(?:网络电影|电影|网剧|电视剧|影视剧|动画片?|动漫|纪录片|综艺|游戏)?\s*《[^《》()]{1,70}》\s*(?:动画剧集|动画片?|网剧|电视剧|电影|游戏)?|(?:电影|电视剧|网剧)\s+[^()《》]{1,70}?\s+)\s*(?:中文|国语|英文)?(?:主题曲|片尾曲|片头曲|插曲|推广曲|宣传曲)\s*\)$/u;
function shortTitle(title) {
  const text = (title || '').normalize('NFKC').trim();
  const suffix = text.match(soundtrack);
  if (
    !suffix ||
    /live|cover|remix|伴奏|现场|翻唱|混音|改编|纯音乐|演奏版|重制版|DJ版/i.test(
      suffix[0],
    )
  )
    return text;
  return text.slice(0, suffix.index).trim() || text;
}
// An explicit credit alias is usable only with matching album and timing.
// Never drop the Latin part of an arbitrary artist's name.
function creditAliases(artist) {
  return artistParts(artist)
    .map(({ name, text }) =>
      /^Lara\s*梁心颐$/iu.test(name || '') ? '梁心颐' : (name ?? text),
    )
    .join('');
}
function hasStageName(long, short) {
  const parts = long
    .normalize('NFKC')
    .trim()
    .match(/^([^()、,;&/]+)\(([^()、,;&/]{2,48})\)$/u);
  return (
    !!parts &&
    !/翻唱|原唱|伴奏|合唱|现场|乐队版|live|cover|feat\.|remix/i.test(
      parts[2],
    ) &&
    parts[2].trim().toLowerCase() ===
      short.normalize('NFKC').trim().toLowerCase()
  );
}
// LX mutates its input rows. Use detached records and one list per ID so
// duplicate editions on the same platform survive for playback retries.
function lxCandidate(track) {
  const seconds = Math.round(track.duration || 0);
  return {
    name: shortTitle(track.title),
    singer: creditAliases(track.artist),
    albumName: track.album || '',
    interval: seconds
      ? Math.floor(seconds / 60) + ':' + String(seconds % 60).padStart(2, '0')
      : '',
    track,
  };
}
export function matchScore(target, item) {
  const map = (t) => ({
    title: featuredTitle(t),
    artist: artistParts(creditAliases(t.artist || ''))
      .filter((p) => p.name)
      .map((p) => p.name),
    duration: t.duration || 0,
  });
  return durationOk(target, item) ? scoreCandidate(map(target), map(item)) : 0;
}
export function bestDistinct(target, rows) {
  const sorted = rows
    .map((t) => ({ t, score: matchScore(target, t) }))
    .sort((a, b) => b.score - a.score);
  const [first, second] = sorted;
  return first?.score >= 0.82 && (!second || first.score - second.score >= 0.05)
    ? first.t
    : null;
}
function lxOrder(target, rows) {
  const ranked = findMusic(
    lxCandidate(target),
    rows.map((t) => ({ list: [lxCandidate(t)] })),
  ).map((r) => r.track);
  // Any Listen mutates its candidate list. Rank only the version-safe
  // candidates already checked by KingMusic, preserving all remaining IDs.
  if (rows.length > 1) {
    const list = rows.map((track) => ({
      ...lxCandidate(track),
      meta: { albumName: track.album || '' },
    }));
    const pick = selectRecording(lxCandidate(target), {
      list,
      total: list.length,
    })?.track;
    if (pick && !ranked.includes(pick)) ranked.unshift(pick);
    else if (
      pick &&
      ranked.length > 1 &&
      pick.album === target.album &&
      ranked[0].album !== target.album
    ) {
      ranked.splice(ranked.indexOf(pick), 1);
      ranked.unshift(pick);
    }
  }
  const known = new Set(ranked);
  return [...ranked, ...rows.filter((t) => !known.has(t))].sort(
    (a, b) => matchScore(target, b) - matchScore(target, a),
  );
}
function featuredTitle(t) {
  const title = shortTitle(t.title);
  const match = /\s*\((?:feat\.?|ft\.?|featuring)\s+([^()]+)\)$/iu.exec(title);
  if (!match) return title;
  const artists = artistParts(t.artist)
    .filter((p) => p.name)
    .map((p) => p.name.toLowerCase());
  const guests = artistParts(match[1]).filter((p) => p.name);
  return artists.length > guests.length &&
    guests.length &&
    guests.every((p) => artists.includes(p.name.toLowerCase()))
    ? title.slice(0, match.index)
    : title;
}
export function playbackMatch(a, b, preview = false) {
  if (sameRecording(a, b)) return true;
  const bothTimed = a.duration > 0 && b.duration > 0;
  if (
    !bothTimed &&
    !(preview && b.key === 'qq' && !b.duration && a.duration > 0)
  )
    return false;
  if (bothTimed && Math.abs(a.duration - b.duration) > 5) return false;
  const left = { ...a, title: shortTitle(a.title) },
    right = { ...b, title: shortTitle(b.title) };
  if (sameRecording(left, right)) return true;
  if (
    !bothTimed ||
    !a.album ||
    !b.album ||
    [a.album, b.album].includes('未知专辑') ||
    !a.artist ||
    !b.artist
  )
    return false;
  if (
    Math.abs(a.duration - b.duration) <= 2 &&
    a.duration > 60 &&
    b.duration > 60
  ) {
    const x = recordingCredits(left),
      y = recordingCredits(right);
    if (
      sameRecording(
        { ...x, title: featuredTitle(x) },
        { ...y, title: featuredTitle(y) },
      )
    )
      return true;
  }
  // The SDK also accepts partial artist names. For automatic playback,
  // require the complete credits and matching release, even within 5s.
  const l = {
    ...left,
    title: featuredTitle(a),
    artist: creditAliases(a.artist),
  };
  const r = {
    ...right,
    title: featuredTitle(b),
    artist: creditAliases(b.artist),
  };
  if (
    a.duration > 60 &&
    b.duration > 60 &&
    sameRecording(l, { ...r, duration: l.duration }) &&
    findMusic(lxCandidate(l), [{ list: [lxCandidate(r)] }]).length
  )
    return true;
  if (Math.abs(a.duration - b.duration) > 2) return false;
  return (
    sameRecording(
      { ...left, artist: creditAliases(a.artist) },
      { ...right, artist: creditAliases(b.artist) },
    ) ||
    ((hasStageName(a.artist, b.artist) || hasStageName(b.artist, a.artist)) &&
      sameRecording({ ...left, artist: b.artist }, right))
  );
}
export function neteaseEdition(group, rows = [], eligible) {
  const permitted = (t) =>
    t.key === 'netease' && !t.via && (!eligible || eligible.has(String(t.id)));
  const direct = [...group.items, ...(group.backups || [])].find(permitted);
  if (direct) return direct;
  if (!(group.duration > 0 && group.album && group.album !== '未知专辑'))
    return;
  const candidates = rows.filter(
    (t) =>
      permitted(t) &&
      t.album &&
      t.album !== '未知专辑' &&
      t.duration > 0 &&
      fits(group, t),
  );
  return candidates.length === 1 ? candidates[0] : undefined;
}
function fits(group, item, preview = false) {
  return (
    playbackMatch(group, item, preview) &&
    group.items.every((x) =>
      playbackMatch(
        {
          ...x,
          album: x.album || group.album,
          duration: x.duration || group.duration,
        },
        item,
        preview,
      ),
    )
  );
}

export function qqFrame(id) {
  return typeof id === 'string' && /^[1-9]\d{0,14}$/.test(id)
    ? 'https://i.y.qq.com/n2/m/outchain/player/index.html?songid=' +
        id +
        '&songtype=0'
    : null;
}
export function isCurrent(group, current, qq) {
  if (qq && group.items.some((t) => t.key === 'qq'))
    return group.items.some(
      (t) => t.key === 'qq' && t.playerId === qq.playerId,
    );
  if (qq) return fits(group, qq);
  if (group.local?.id === current.id) return true;
  if (!current.online) return false;
  const direct = group.items.find((t) => t.key === current.key);
  if (direct)
    return [direct, ...(group.backups || [])].some(
      (t) => t.key === current.key && streamId(t) === current.sourceId,
    );
  if (
    !group.duration &&
    group.items.length === 1 &&
    group.items[0].key === 'qq'
  )
    return !!current.matchQQ && group.items[0].playerId === current.matchQQ;
  return fits(group, current);
}
function cancelled(signal) {
  if (signal?.aborted) throw new DOMException('播放请求已取消', 'AbortError');
}
async function find(group, key, request, signal) {
  const direct = group.items.find((t) => t.key === key);
  if (direct) {
    const choices = [
      direct,
      ...(group.backups || []).filter(
        (t) =>
          t.key === key &&
          t.duration > 0 &&
          direct.duration > 0 &&
          sameRecording(t, direct) &&
          fits(group, t),
      ),
    ];
    const saved = priorRoute(choices);
    return saved
      ? choices.sort(
          (a, b) =>
            Number(streamId(b) === saved.id) - Number(streamId(a) === saved.id),
        )
      : choices;
  }
  const term = (shortTitle(group.title) + ' ' + group.artist)
    .trim()
    .slice(0, 120);
  let data;
  try {
    data = await request('/music-search', { key, term }, signal);
  } catch (err) {
    cancelled(signal);
    // The first click can overlap the 450 ms per-provider search cooldown.
    if (err.message !== '搜索过于频繁，请稍后重试') throw err;
    await new Promise((resolve) => setTimeout(resolve, 500));
    cancelled(signal);
    data = await request('/music-search', { key, term }, signal);
  }
  cancelled(signal);
  const rows =
    key === 'kugou' ? data.rows.filter((t) => t.free && t.hash) : data.rows;
  const compatible = rows.filter((t) => fits(group, t, true));
  const confirmed = compatible.filter(
    (t) =>
      t.duration > 0 &&
      group.duration > 0 &&
      t.album &&
      t.album !== '未知专辑' &&
      group.album &&
      group.album !== '未知专辑',
  );
  const pool = confirmed.length ? confirmed : compatible;
  const exact = pool.filter(
    (t) =>
      sameRecording(t, group) && group.items.every((x) => sameRecording(x, t)),
  );
  const matches = exact.length ? exact : pool;
  if (!matches.length) throw Error('未找到同一歌手的相同版本。');
  // A cross-platform lookup may return several IDs. Only retry duplicates
  // with known album and mutually consistent timings, not ambiguous versions.
  if (
    matches.length > 1 &&
    (!group.duration ||
      !group.album ||
      group.album === '未知专辑' ||
      !confirmed.length ||
      !matches.every((t) => matches.every((other) => playbackMatch(t, other))))
  ) {
    const choice = bestDistinct(group, matches);
    if (choice && group.duration && choice.duration && fits(group, choice))
      return [choice];
    throw Error('有多个版本，请在对应平台的搜索结果中选择。');
  }
  return lxOrder(group, matches);
}

export async function resolveSource(group, provider, request, signal) {
  const key = platformOf(provider);
  cancelled(signal);
  if (key !== 'qq' && !nativeSources.includes(key))
    throw Error('未接入该播放来源');
  const candidates = await find(group, key, request, signal);
  let failure, pluginFailure;
  const tried = new Set();
  for (const item of candidates) {
    cancelled(signal);
    if (tried.size >= 4) break;
    const id = streamId(item);
    if (!id || tried.has(id)) continue;
    if (key === 'kugou' && !item.free && !restoredKugou(item)) continue;
    tried.add(id);
    try {
      return await checkCandidate(group, provider, key, item, request, signal);
    } catch (err) {
      cancelled(signal);
      if (err.name === 'AbortError' || err.status === 429) throw err;
      failure = err;
      if (isLX(provider) && /个插件已调用|插件响应超时/.test(err.message))
        pluginFailure = err;
    }
  }
  if (!tried.size && key === 'kugou')
    throw Error('酷狗未标明完整免费音源，请尝试其他来源。');
  if (isLX(provider) && failure) throw pluginFailure || failure;
  if (candidates.length > 1 && !group.items.some((t) => t.key === key))
    throw Error('有多个版本，未能验证可播放的同版音源。');
  throw failure || Error('未找到可用的歌曲编号。');
}

async function checkCandidate(group, provider, key, item, request, signal) {
  if (item.key !== key) throw Error('来源不一致');
  cancelled(signal);
  if (provider === 'qq') {
    if (!qqFrame(item.playerId)) throw Error('这首歌没有可用的 QQ 播放器。');
    const { duration } = await request(
      '/qq-player',
      { id: item.playerId },
      signal,
    );
    cancelled(signal);
    const track = { ...item, duration };
    if (!fits(group, track))
      throw Error('QQ 音乐的版本或时长不同，请在 QQ 音乐搜索结果中单独选择。');
    return track;
  }
  const id = streamId(item);
  const { track } = await request(
    '/online',
    { op: 'check', key: isBackup(provider) ? provider : key, id },
    signal,
  );
  if (isBackup(provider) && track?.via !== provider)
    throw Error('备用音源不一致');
  if (key === 'qq' && item.playerId && item.playerId !== track?.playerId)
    throw Error('QQ 歌曲编号不一致');
  cancelled(signal);
  if (track?.key !== key || track.sourceId !== id || !fits(group, track))
    throw Error('歌曲版本不一致，已停止匹配。');
  if (key === 'kugou' && item.album && item.albumId === track.albumId)
    return { ...track, album: item.album };
  return track;
}

// Hold only recent catalog matches in memory. A restored queue can always
// rediscover a song, but a live recovery should reuse verified catalog IDs.
const recentGroups = new LRUCache({ max: 40 });
export function rememberMatches(track, group) {
  if (!track?.online || !group?.items || !fits(group, track)) return track;
  recentGroups.delete(track.id);
  recentGroups.set(track.id, { items: group.items, backups: group.backups });
  return track;
}
// A playback route and its lyrics need not come from the same provider.
// Reuse only already-matched public catalog IDs, never a local or DAV title.
export function lyricSources(audible, original) {
  if (!audible?.online || audible.key === 'webdav') return [];
  const prefixes = {
    netease: 'net-',
    kuwo: 'kw-',
    qq: 'qq-',
    kugou: 'kg-',
    migu: 'mg-',
  };
  const ids = new Set([audible.id, prefixes[audible.key] + audible.sourceId]);
  const related = [];
  const saved = recentGroups.get(original?.id);
  const add = (row, id) => {
    if (!row?.online && row === original) return;
    if (
      !Object.hasOwn(prefixes, row.key) ||
      !id ||
      !row.duration ||
      !audible.duration ||
      Math.abs(row.duration - audible.duration) > 3 ||
      !playbackMatch(audible, row)
    )
      return;
    const key = prefixes[row.key] + id;
    if (!ids.has(key) && /^[a-z]{2,3}-[a-zA-Z0-9]{1,32}$/.test(key)) {
      ids.add(key);
      related.push(key);
    }
  };
  if (original?.online) add(original, original.sourceId);
  for (const item of saved?.items || []) add(item, streamId(item));
  return related.slice(0, 2);
}
export function planRoutes(group, pool = {}, exclude) {
  const known = new Set(group.items.map((t) => t.key));
  const cooled = new Set(pool.rows?.filter((r) => r.cooling).map((r) => r.key));
  const items = [...group.items, ...(group.backups || [])];
  const saved = priorRoute(items);
  const stats = new Map(pool.rows?.map((r) => [r.key, r]));
  const context = routeContext();
  const tier = (k) =>
    routeCost(k, context, stats.get(k)) +
    routeAdjustment(k, items, stats.get(k)) +
    (k === saved?.route && !cooled.has(k)
      ? context.signals.get(k)?.breaks
        ? -0.25
        : -1.5
      : 0) +
    (known.has(platformOf(k)) ? 0 : 2) +
    (cooled.has(k) ? 4 : 0) -
    (pool.pluginFirst && isLX(k) ? 1 : 0);
  return [...new Set([...(pool.order || []), ...routeKeys])]
    .filter((k) => (routeKeys.includes(k) || isLX(k)) && k !== exclude)
    .sort((a, b) => tier(a) - tier(b));
}
// A preview is limited to the selected catalog. Never expand the search while typing.
export async function verifyMatch(group, key, request, signal, pool) {
  const choices = planRoutes(group, pool).filter((k) => platformOf(k) === key);
  const first = choices[0] || key;
  try {
    return await resolveSource(group, first, request, signal);
  } catch (error) {
    cancelled(signal);
    if (first === key || error.status === 429) throw error;
    return resolveSource(group, key, request, signal);
  }
}
async function* pooled(
  group,
  request,
  signal,
  errors,
  exclude,
  onlyPlatform,
  communityOnly,
) {
  let pool = {};
  try {
    pool = (await request('/route-pool', { op: 'status' }, signal)) || {};
  } catch {
    cancelled(signal);
  }
  const cache = new Map();
  // Reuse catalog lookups across alternate adapters for the same platform.
  const shared = async (path, body, abort) => {
    if (path !== '/music-search') return request(path, body, abort);
    const id = body.key;
    if (!cache.has(id))
      cache.set(
        id,
        (async () => {
          const extra = communitySources.find((s) => s.platform === id);
          let data;
          try {
            data = await request(path, body, abort);
          } catch (e) {
            if (!extra || abort?.aborted || e.status === 429) throw e;
          }
          const found = (result) =>
            result?.rows.some((item) => fits(group, item, true));
          // Some catalogs interpret the duet separator as part of a name.
          // Reuse the title search if possible, but match all credits below.
          const title = shortTitle(group.title).slice(0, 120);
          if (
            data &&
            !found(data) &&
            title &&
            title !== body.term &&
            group.duration > 0 &&
            (!extra ||
              data.rows.length ||
              artistParts(group.artist).filter((p) => p.name).length > 1)
          ) {
            try {
              // The same catalog has a 450 ms cooldown. Don't immediately
              // repeat the failed request with a different query.
              await new Promise((r) => setTimeout(r, 460));
              cancelled(abort);
              const byTitle = await request(
                path,
                { ...body, term: title },
                abort,
              );
              if (found(byTitle)) return byTitle;
            } catch {
              cancelled(abort);
            }
          }
          if (!extra || found(data)) return data;
          const fallback = await request(
            path,
            { ...body, key: extra.key },
            abort,
          );
          return { rows: fallback.rows.filter((item) => item.key === id) };
        })().catch((e) => {
          cache.delete(id);
          throw e;
        }),
      );
    return cache.get(id);
  };
  const order = planRoutes(group, pool, exclude).filter(
    (k) =>
      (!communityOnly || isCommunityRoute(k)) &&
      (!onlyPlatform || platformOf(k) === onlyPlatform),
  );
  // Start with known IDs and one on-demand lookup. After a miss, use LX's
  // parallel fallback for the remaining catalogs. Keep all duplicate IDs
  // in shared(), and only change the order in which unknown platforms run.
  const known = new Set(group.items.map((t) => t.key));
  let expanded = false;
  let spent = 0;
  while (order.length) {
    cancelled(signal);
    const start = Date.now();
    if (spent >= 22000) break;
    if (
      !expanded &&
      cache.size &&
      !known.has(platformOf(order[0])) &&
      !cache.has(platformOf(order[0]))
    ) {
      expanded = true;
      const remaining = [...new Set(order.map(platformOf))].filter(
        (id) => !known.has(id) && !cache.has(id),
      );
      if (remaining.length > 1) {
        const timeout = AbortSignal.timeout(Math.min(2600, 22000 - spent));
        const step = signal ? AbortSignal.any([signal, timeout]) : timeout;
        const adapters = { sources: remaining.map((id) => ({ id })) };
        for (const id of remaining)
          adapters[id] = {
            musicSearch: {
              search: async (term) => {
                const data = await shared(
                  '/music-search',
                  { key: id, term: term.slice(0, 120) },
                  step,
                );
                return {
                  list: data.rows
                    .filter((t) => fits(group, t, true))
                    .map(lxCandidate),
                };
              },
            },
          };
        const query = { ...lxCandidate(group), singer: group.artist };
        const lists = await searchMusic(adapters, query);
        cancelled(signal);
        const found = findMusic(query, lists).map((row) => row.track.key);
        const rank = (k) => {
          const id = platformOf(k);
          return known.has(id)
            ? -1
            : found.includes(id)
              ? found.indexOf(id)
              : found.length;
        };
        order.sort((a, b) => rank(a) - rank(b));
        spent += Date.now() - start;
        continue;
      }
    }
    const provider = order.shift();
    const timeout = AbortSignal.timeout(Math.min(5500, 22000 - spent));
    const step = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let t;
    try {
      t = await resolveSource(group, provider, shared, step);
    } catch (e) {
      cancelled(signal);
      errors[provider] = timeout.aborted ? '该线路响应超时' : e.message;
    }
    spent += Math.max(0, Date.now() - start);
    if (t) {
      yield t;
      spent = 0;
    }
  }
}

export async function resolvePlayback(
  group,
  request,
  signal,
  { nativeOnly = false, usePool = false, communityOnly = false } = {},
) {
  cancelled(signal);
  if (group.local && !communityOnly) return group.local;
  // QQ suggestions lack duration. Check the public player metadata before
  // substituting any recording; an old mix and a reissue can share a title.
  const errors = {};
  if (communityOnly || (usePool && nativeOnly)) {
    let target = group;
    let only;
    const qq = group.items.find((t) => t.key === 'qq');
    if (
      !group.duration &&
      qq &&
      !group.items.some((t) => t.key === 'netease')
    ) {
      try {
        const timing = await request(
          '/online',
          { op: 'timing', key: 'qq', id: qq.id },
          signal,
        );
        if (
          timing?.duration > 0 &&
          (!qq.playerId || qq.playerId === timing.playerId)
        )
          target = { ...group, duration: timing.duration };
      } catch {
        cancelled(signal);
      }
      // Without timing, only the exact QQ ID is safe. Both the plugin and
      // direct route can still verify that ID independently.
      if (!target.duration) only = 'qq';
    }
    for await (const t of pooled(
      target,
      request,
      signal,
      errors,
      undefined,
      only,
      communityOnly,
    )) {
      cancelled(signal);
      return rememberMatches(
        target !== group ? { ...t, matchQQ: qq.playerId } : t,
        group,
      );
    }
    throw Object.assign(
      Error(
        communityOnly
          ? communitySummary(errors) || '暂未找到可播放的社区音源'
          : '未找到可直接播放的同版音源。',
      ),
      { errors },
    );
  }
  let checkedQQ;
  // An explicit QQ selection gets a native attempt before the iframe fallback.
  if (
    group.items.some((t) => t.key === 'qq' && /^[a-zA-Z0-9]{14}$/.test(t.id)) &&
    !group.items.some((t) => nativeSources.includes(t.key))
  ) {
    try {
      return await resolveSource(group, 'qqDirect', request, signal);
    } catch (e) {
      cancelled(signal);
      errors.qqDirect = e.message;
    }
  }
  const untimedQQ =
    !group.duration &&
    group.items.some((t) => t.key === 'qq') &&
    !group.items.some((t) => t.key === 'netease');
  if (untimedQQ) {
    try {
      checkedQQ = await resolveSource(group, 'qq', request, signal);
    } catch (e) {
      cancelled(signal);
      errors.qq = e.message;
    }
  }
  const target = checkedQQ ? { ...group, duration: checkedQQ.duration } : group;
  const native = nativeSources;
  const order = [
    ...native.filter((k) => target.items.some((t) => t.key === k)),
    ...(target.items.some((t) => t.key === 'netease' && t.community)
      ? ['ql', 'gd']
      : []),
    ...native.filter((k) => !target.items.some((t) => t.key === k)),
  ];
  for (const key of order) {
    try {
      const track = await resolveSource(target, key, request, signal);
      return checkedQQ ? { ...track, matchQQ: checkedQQ.playerId } : track;
    } catch (e) {
      cancelled(signal);
      errors[key] = e.message;
    }
  }
  if (
    !errors.qqDirect &&
    group.items.some((t) => t.key === 'qq' && /^[a-zA-Z0-9]{14}$/.test(t.id))
  ) {
    try {
      return await resolveSource(target, 'qqDirect', request, signal);
    } catch (e) {
      cancelled(signal);
      errors.qqDirect = e.message;
    }
  }
  if (
    nativeOnly &&
    !group.items.some((t) => t.key === 'qq') &&
    target.duration
  ) {
    try {
      return await resolveSource(target, 'qqDirect', request, signal);
    } catch (e) {
      cancelled(signal);
      errors.qqDirect = e.message;
    }
  }
  if (nativeOnly) {
    throw Object.assign(Error('未找到可直接播放的同版音源。'), { errors });
  }
  if (checkedQQ) return checkedQQ;
  if (!errors.qq) {
    try {
      return await resolveSource(group, 'qq', request, signal);
    } catch (e) {
      cancelled(signal);
      errors.qq = e.message;
    }
  }
  throw Object.assign(Error('没有找到可以直接播放的相同版本。'), { errors });
}

// Preserve queue identity and ask only for a verified same recording. Never
// replace an item in a saved list, auto-open an iframe or retry a route twice.
export async function* alternateStreams(
  track,
  request,
  signal,
  usePool = false,
) {
  if (!track?.online || track.key === 'webdav') return;
  const original = routeOf(track);
  let duration = track.duration;
  if (!duration && track.key === 'qq') {
    const timing = await request(
      '/online',
      { op: 'timing', key: 'qq', id: track.sourceId },
      signal,
    );
    duration = timing.duration;
  }
  if (!(duration > 0)) return;
  const item = {
    ...track,
    id: track.key === 'kugou' ? track.id : track.sourceId,
    duration,
  };
  const group = { ...item, items: [item] };
  if (usePool) {
    const saved = recentGroups.get(track.id);
    if (saved && saved.items.every((x) => playbackMatch(item, x))) {
      // The playable ID may have been discovered by a second lookup, or
      // may itself be a backup. Its sibling adapters must keep that ID.
      group.items.push(...saved.items.filter((t) => t.key !== item.key));
      group.backups = [...saved.items, ...(saved.backups || [])].filter((t) =>
        t.key === item.key
          ? streamId(t) !== track.sourceId
          : !group.items.includes(t),
      );
    }
    for await (const t of pooled(group, request, signal, {}, original)) {
      cancelled(signal);
      if (
        t.online &&
        t.duration > 0 &&
        t.id !== track.id &&
        Math.abs(t.duration - duration) <= 5
      )
        yield t;
    }
    return;
  }
  const order = [
    ...(track.key === 'netease' ? ['gd', 'ql'] : []),
    ...nativeSources,
    'qqDirect',
  ];
  for (const key of order) {
    cancelled(signal);
    if (key === original) continue;
    try {
      const candidate = await resolveSource(group, key, request, signal);
      if (
        candidate.online &&
        candidate.duration > 0 &&
        candidate.id !== track.id &&
        Math.abs(candidate.duration - duration) <= 5
      )
        yield candidate;
    } catch {
      cancelled(signal);
    }
  }
}

// Only check existing provider IDs. Never treat an iframe as verified audio.
export function duplicateChecks(groups) {
  const checks = [];
  for (const group of groups.slice(0, 10)) {
    if (group.local) continue;
    const key = group.backups?.find(
      (t) => nativeSources.includes(t.key) && (t.key !== 'kugou' || t.free),
    )?.key;
    if (!key) continue;
    checks.push({ group, key });
    if (checks.length === 2) break;
  }
  // Reserve two slots in the streaming service for explicit playback.
  for (const group of groups.slice(0, 8)) {
    if (checks.length >= 3) break;
    if (
      group.local ||
      !group.community ||
      checks.some((c) => c.group === group)
    )
      continue;
    const item = group.items.find(
      (t) => t.community && nativeSources.includes(t.key),
    );
    if (item) checks.push({ group, key: item.key });
  }
  return checks;
}

// Several catalogues round duration differently. A verified provider track may
// bridge two result rows only if it fits every credit, edition and duration.
export function reuseVerified(groups, verified) {
  const result = new Map(verified);
  const confirmed = [...verified.values()].filter(
    (t) => t?.online && t.duration && t.album && t.album !== '未知专辑',
  );
  for (const group of groups) {
    if (
      result.get(group.uid) ||
      !group.duration ||
      !group.album ||
      group.album === '未知专辑'
    )
      continue;
    const item = confirmed.find(
      (t) =>
        Math.abs(group.duration - t.duration) <= 3 &&
        sameRecording(group, t) &&
        fits(group, t),
    );
    if (item) result.set(group.uid, item);
  }
  return result;
}
export function prioritizePlayable(groups, verified) {
  // Stable within the existing relevance and original-artist tiers.
  const playable = (g) => {
    const track = g.local || verified.get(g.uid);
    const duration = track?.duration || g.duration;
    return duration > 0 && duration < 60 ? -1 : Number(!!track);
  };
  return [...groups].sort(
    (a, b) =>
      b.relevance - a.relevance ||
      Number(!!b.originalSources.length) - Number(!!a.originalSources.length) ||
      playable(b) - playable(a),
  );
}

function sameTitle(a, b) {
  const title = (t) => shortTitle(t.title).toLowerCase().replace(/\s+/gu, '');
  return Boolean(title(a)) && title(a) === title(b);
}

// Suggestions require an explicit click. Allow a little more variation for
// long recordings without widening the automatic matching window.
function similarLength(a, b) {
  return (
    a > 0 &&
    b > 0 &&
    Math.abs(a - b) <= Math.min(15, Math.max(5, Math.min(a, b) * 0.05))
  );
}
export async function otherEdition(
  group,
  groups,
  request,
  signal,
  verified = new Map(),
  pool,
) {
  if (!(group.duration > 0)) return null;
  const choices = groups.filter(
    (g) =>
      g.uid !== group.uid &&
      similarLength(g.duration, group.duration) &&
      sameTitle(group, g) &&
      sameRecording(
        { ...group, album: '', duration: g.duration },
        { ...g, album: '' },
      ),
  );
  choices.sort(
    (a, b) =>
      Number(!!b.album && b.album === group.album) -
        Number(!!a.album && a.album === group.album) ||
      Number(!!b.backups) - Number(!!a.backups) ||
      Math.abs(a.duration - group.duration) -
        Math.abs(b.duration - group.duration),
  );
  let count = 0;
  for (const g of lxOrder(group, choices)) {
    cancelled(signal);
    if (g.local) return g.local;
    const warm = verified.get(g.uid);
    if (
      warm?.online &&
      fits(g, warm) &&
      similarLength(group.duration, warm.duration)
    )
      return warm;
    const keys = [
      ...new Set([...(g.backups || []), ...g.items].map((t) => t.key)),
    ];
    for (const key of keys) {
      if (!nativeSources.includes(key)) continue;
      if (++count > 3) return null;
      try {
        const t = pool
          ? await verifyMatch(g, key, request, signal, pool)
          : await resolveSource(g, key, request, signal);
        if (t.online && similarLength(group.duration, t.duration)) return t;
      } catch (err) {
        cancelled(signal);
        if (err.name === 'AbortError' || err.status === 429) throw err;
      }
    }
  }
  return null;
}

// Preview only IDs in the existing result, never initiate another text search.
export function previewPlan(groups, limit = 6) {
  return groups
    .filter(
      (g) =>
        !g.local &&
        [...g.items, ...(g.backups || [])].some(
          (item) =>
            (nativeSources.includes(item.key) || item.key === 'qq') &&
            (item.key !== 'kugou' || item.free) &&
            streamId(item),
        ),
    )
    .slice(0, limit);
}

export async function previewRecording(
  group,
  request,
  signal,
  pool = {},
  reason = () => {},
) {
  const cooled = new Set(
    (pool.rows || []).filter((r) => r.cooling).map((r) => r.key),
  );
  const routes = planRoutes(group, pool).filter((r) => !cooled.has(r));
  const direct = new Set(
    group.items.filter((t) => streamId(t)).map((t) => t.key),
  );
  const keys = [...new Set(routes.map(platformOf))].filter(
    (key) =>
      direct.has(key) &&
      (key !== 'kugou' || group.items.some((t) => t.key === key && t.free)),
  );
  // resolveSource keeps the same-recording backups. Guard against expanding
  // to new catalog searches while a user is still viewing the result list.
  for (const key of keys.slice(0, 2)) {
    const choices = routes.filter((r) => platformOf(r) === key);
    for (const route of choices.slice(0, 2)) {
      cancelled(signal);
      try {
        const track = await resolveSource(group, route, request, signal);
        if (track?.online) return track;
      } catch (e) {
        cancelled(signal);
        if (e.status === 429) throw e;
        const restricted = /会员|付费|收费|标记为片段|未标明完整免费/.test(
          e.message,
        );
        reason(
          restricted
            ? '片段或权限限制'
            : /版本|歌手|时长/.test(e.message)
              ? '版本不符'
              : /超时|连接|插件|繁忙/.test(e.message)
                ? '线路暂不可用'
                : '未取得完整音频',
        );
        if (restricted || !isLX(route)) break;
      }
    }
  }
  return null;
}
