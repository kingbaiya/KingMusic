import PQueue from 'p-queue';
import { fullPlayback, createAccountPlayer } from './account-player.mjs';
const fail = (message, status = 422) => {
  throw Object.assign(Error(message), { status });
};
export function profileOf(user, now = Date.now()) {
  const rows = [
    ...(Array.isArray(user?.vipDetail) ? user.vipDetail : []),
    ...(Array.isArray(user?.fullVipDetail) ? user.fullVipDetail : []),
  ];
  const current = rows.filter(
    (r) =>
      Number(r?.expireTime) > now && Number(r.expireTime) < 8640000000000000,
  );
  const avatar =
    typeof user?.avatarUrl === 'string' &&
    /^https?:\/\/[\w-]+\.music\.126\.net\//i.test(user.avatarUrl)
      ? user.avatarUrl
          .replace(/^http:/, 'https:')
          .split('?')[0]
          .slice(0, 512)
      : null;
  return {
    nickname:
      typeof user?.nickname === 'string'
        ? user.nickname.slice(0, 48)
        : '网易云用户',
    avatar,
    member: current.length
      ? true
      : rows.length && rows.every((r) => Number(r?.expireTime) > 0)
        ? false
        : null,
    expires: current.length
      ? Math.max(...current.map((r) => Number(r.expireTime)))
      : null,
  };
}
// The CLI owns the player. Serialize changes and bind every command to one play attempt.
export function memberService({
  invoke,
  clock = Date.now,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  const queue = new PQueue({ concurrency: 1 });
  const recent = new Map();
  const lookup = (id) => {
    const row = recent.get(id);
    return row?.until > clock() ? row.song : null;
  };
  const index = (rows) => {
    if (!Array.isArray(rows)) return;
    for (const item of rows.slice(0, 500)) {
      if (
        !item ||
        typeof item.playFlag !== 'boolean' ||
        item.userMaxBr == null ||
        !/^[1-9]\d{0,14}$/.test(String(item.originalId))
      )
        continue;
      const {
        originalId,
        id,
        name,
        playFlag,
        userMaxBr,
        freeTrailFlag,
        freeTrialFlag,
        noCopyrightRcmd,
      } = item;
      const key = String(originalId);
      recent.delete(key);
      recent.set(key, {
        song: {
          originalId,
          id,
          name,
          playFlag,
          userMaxBr,
          freeTrailFlag,
          freeTrialFlag,
          noCopyrightRcmd: !!noCopyrightRcmd,
        },
        until: clock() + 45000,
      });
      if (recent.size > 600) recent.delete(recent.keys().next().value);
    }
  };
  let live = null,
    cache,
    player = createAccountPlayer({ invoke, clock, wait, lookup });
  async function profile(refresh) {
    if (!refresh && cache?.until > clock()) return cache.value;
    let value = null;
    try {
      const u = await invoke(['user', 'info']);
      if (u?.code === 200 && u.data) value = profileOf(u.data, clock());
    } catch {}
    cache = { value, until: clock() + (value ? 120000 : 20000) };
    return value;
  }
  async function state() {
    return (await invoke(['state']))?.state;
  }
  function owns(s) {
    return (
      live &&
      typeof s?.title === 'string' &&
      (s.title === live.title || s.title.startsWith(live.title + ' - ')) &&
      (!s.duration ||
        !live.duration ||
        Math.abs(s.duration - live.duration) <= 4)
    );
  }
  function view(s) {
    return {
      position: Math.max(0, Number(s.position) || 0),
      duration: Number(s.duration) || live.duration,
      paused: s.status === 'paused' || s.status === 'stopped',
      ended: false,
    };
  }
  async function stop() {
    if (!live) return;
    const s = await state();
    if (
      owns(s) &&
      (s.status === 'playing' || s.status === 'paused' || live.paused)
    )
      await command(['stop']);
    live = null;
  }
  async function command(args) {
    const r = await invoke(args);
    if (r?.success !== true) fail('网易云未确认控制操作，请重试');
  }
  function numeric(n, max) {
    if (!Number.isFinite(n) || n < 0 || n > max) fail('播放参数无效', 400);
    return String(Math.round(n));
  }
  async function run(b) {
    const { op, token } = b || {};
    if (op === 'profile') return { profile: await profile(b.refresh === true) };
    if (op === 'discover') {
      if (
        typeof b.term !== 'string' ||
        !b.term.trim() ||
        b.term.length > 120 ||
        /[\x00-\x1f]/.test(b.term) ||
        b.term.trim().startsWith('-')
      )
        fail('无效搜索内容', 400);
      if (!(await profile())?.member) return { ids: [] };
      const result = await invoke([
        'search',
        'song',
        '--keyword',
        b.term.trim(),
        '--limit',
        '30',
      ]);
      if (result?.code !== 200 || !Array.isArray(result.data?.records))
        return { ids: [] };
      index(result.data.records);
      return {
        ids: result.data.records
          .filter(fullPlayback)
          .map((t) => String(t.originalId))
          .filter((id) => /^[1-9]\d{0,14}$/.test(id))
          .slice(0, 30),
      };
    }
    if (op === 'reset') {
      await stop();
      cache = null;
      recent.clear();
      player = createAccountPlayer({ invoke, clock, wait, lookup });
      return {};
    }
    if (op === 'status')
      return { active: live ? { id: live.id, title: live.title } : null };
    if (op === 'stop' && live && b.id === live.id) {
      await stop();
      return { active: null };
    }
    if (['check', 'play', 'stop'].includes(op)) {
      if (live && op === 'play') fail('请先暂停当前播放');
      return player(b);
    }
    if (typeof token !== 'string' || !/^[a-f0-9-]{36}$/i.test(token))
      fail('播放会话无效', 400);
    if (op === 'open') {
      const volume = numeric(b.volume, 100),
        from = numeric(b.from, 86400);
      b.signal?.throwIfAborted();
      await player({ ...b, op: 'check' });
      b.signal?.throwIfAborted();
      if (live) await stop();
      const before = await state();
      if (!before || ['playing', 'paused'].includes(before.status))
        fail('网易云工具正在播放其他歌曲，请先停止');
      b.signal?.throwIfAborted();
      const { active } = await player({ op: 'play', id: b.id });
      live = { ...active, token, duration: 0, paused: false };
      try {
        let s;
        for (let i = 0; i < 6; i++) {
          if (i) await wait(320);
          s = await state();
          if (owns(s) && s.status === 'playing' && s.duration > 0) break;
        }
        if (!owns(s) || s.status !== 'playing' || !(s.duration > 0))
          fail('网易云未确认该版本起播');
        live.duration = s.duration;
        if (Number(b.duration) > 0 && s.duration + 5 < b.duration)
          fail('网易云返回片段或不同版本，已停止');
        b.signal?.throwIfAborted();
        await command(['volume', volume]);
        if (Number(from) > 0 && Number(from) < s.duration - 1) {
          await command(['seek', from]);
          s = await state();
        }
        if (!owns(s)) fail('网易云曲目已变更');
        return view(s);
      } catch (e) {
        await stop().catch(() => {});
        throw e;
      }
    }
    if (!live || token !== live.token) return { ended: true, replaced: true };
    if (op === 'close') {
      await stop();
      return { ended: true };
    }
    const s = await state();
    if (!s) fail('暂时无法读取网易云播放进度', 502);
    if (!owns(s) || (!live.paused && s.status === 'stopped')) {
      live = null;
      return { ended: true, replaced: s.status === 'playing' };
    }
    if (op === 'sync') return view(s);
    if (op === 'volume') await command(['volume', numeric(b.value, 100)]);
    else if (op === 'seek')
      await command(['seek', numeric(b.value, Math.ceil(live.duration))]);
    else if (op === 'pause' || op === 'resume') {
      await command([op]);
      live.paused = op === 'pause';
    } else fail('未知控制操作', 400);
    return { ok: true };
  }
  const service = (b) =>
    queue.size > 16
      ? Promise.reject(Object.assign(Error('请稍后再试'), { status: 429 }))
      : queue.add(() => run(b));
  service.index = index;
  return service;
}
