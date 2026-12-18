import { aggregate } from '../../shared/library/discovery.mjs';
import {
  previewRecording,
  resolvePlayback,
  neteaseEdition,
} from '../../shared/library/listening.mjs';
import { routeOf } from '../../shared/sources/lx-routes.mjs';
import pLimit from 'p-limit';
const providers = ['netease', 'qq', 'kuwo', 'kugou', 'migu'];
const gate = pLimit(3);
export const probeModes = {
  start: '快速起播',
  steady: '连续 30 秒',
  full: '播至结尾',
};
export function checkAudio(url, signal, mode = 'start', expected = 0) {
  const u = new URL(url, location.origin);
  if (u.origin !== location.origin && u.protocol !== 'https:')
    throw Error('无效播放地址');
  return new Promise((resolve, reject) => {
    const el = new Audio();
    el.muted = true;
    el.preload = 'auto';
    let done = false,
      startMs,
      watch,
      last = 0,
      wall = performance.now(),
      elapsed = 0;
    const begin = wall;
    const stop = (error) => {
      if (done) return;
      done = true;
      clearTimeout(watch);
      signal.removeEventListener('abort', abort);
      el.onended = el.ontimeupdate = el.onerror = null;
      el.pause();
      el.removeAttribute('src');
      el.load();
      if (error) reject(error);
      else resolve({ mode, seconds: Math.floor(elapsed), startMs });
    };
    const reset = () => {
      clearTimeout(watch);
      watch = setTimeout(
        () =>
          stop(Error(startMs == null ? '音频起播超时' : '播放中断或网络超时')),
        15000,
      );
    };
    const abort = () => stop(signal.reason || Error('已停止'));
    signal.addEventListener('abort', abort, { once: true });
    if (signal.aborted) return abort();
    el.ontimeupdate = () => {
      const now = performance.now(),
        pos = el.currentTime,
        dp = pos - last;
      if (dp > 0 && !el.seeking) {
        elapsed = Math.min(
          pos,
          elapsed + Math.min(dp, (now - wall) / 1000 + 0.015),
          (now - begin) / 1000,
        );
        reset();
      }
      last = pos;
      wall = now;
      if (pos > 0.2) {
        startMs ??= Math.round(now - begin);
        if (mode === 'start' || (mode === 'steady' && elapsed >= 30)) stop();
      }
    };
    el.onended = () => {
      const length = Number(el.duration);
      if (
        !Number.isFinite(length) ||
        length <= 0 ||
        startMs == null ||
        elapsed < length - 1 ||
        el.currentTime < length - 0.5 ||
        (expected > 0 && length < expected - 5)
      )
        return stop(Error('提前结束，可能仅提供试听或音频不完整'));
      if (mode === 'steady' && elapsed < 30)
        return stop(Error('曲目不足 30 秒，未达到持续播放标准'));
      stop();
    };
    el.onerror = () =>
      stop(Error(el.error?.code === 2 ? '网络传输中断' : '音频加载或解码失败'));
    reset();
    el.src = u.href;
    el.play().catch((e) =>
      stop(
        Error(
          e.name === 'NotAllowedError' ? '浏览器禁止自动播放' : '音频未起播',
        ),
      ),
    );
  });
}
export async function probeSong(
  term,
  request,
  signal,
  audition = checkAudio,
  mode = 'start',
  checkRights = false,
) {
  const begin = performance.now();
  const rows = {},
    reasons = new Set();
  let answered = 0;
  await Promise.all(
    providers.map((key) =>
      gate(async () => {
        if (signal.aborted) return;
        try {
          const data = await request(
            '/music-search',
            { key, term },
            AbortSignal.any([signal, AbortSignal.timeout(7000)]),
          );
          rows[key] = data.rows || [];
          answered++;
        } catch {}
      }),
    ),
  );
  signal.throwIfAborted();
  const groups = aggregate(rows, [], term);
  const result = { term, count: groups.length, answered };
  if (!groups.length)
    return { ...result, error: answered ? '未找到曲目' : '搜索接口均未响应' };
  const pool = await request('/route-pool', { op: 'status' }, signal).catch(
    () => ({}),
  );
  const group = groups[0];
  result.title = group.title;
  result.artist = group.artist;
  if (checkRights) {
    const song = neteaseEdition(group, rows.netease);
    result.rights = '无同版网易云编号';
    if (song)
      try {
        const { allowed } = await request(
          '/account-player',
          {
            op: 'check',
            id: String(song.id),
            term: song.title.slice(0, 120),
            artist: (song.artist || '').slice(0, 100),
          },
          AbortSignal.any([signal, AbortSignal.timeout(12000)]),
        );
        result.rights = allowed ? '已确认整曲权限' : '未确认整曲权限';
      } catch (e) {
        signal.throwIfAborted();
        result.rights = /试听|未授予|未获完整/.test(e.message)
          ? '未获整曲授权'
          : /登录/.test(e.message)
            ? '请检查登录'
            : /匹配/.test(e.message)
              ? '编号未匹配'
              : '授权检查未完成';
      }
  }
  const start = performance.now();
  let track = await previewRecording(group, request, signal, pool, (r) =>
    reasons.add(r),
  );
  if (!track)
    try {
      track = await resolvePlayback(group, request, signal, {
        nativeOnly: true,
        usePool: true,
      });
    } catch (e) {
      signal.throwIfAborted();
      for (const msg of Object.values(e.errors || {}))
        if (/超时|繁忙|连接/.test(msg)) reasons.add('线路超时或繁忙');
    }
  if (!track)
    return { ...result, error: [...reasons].join('、') || '未匹配可用版本' };
  const key = routeOf(track);
  try {
    const { url } = await request(
      '/online',
      { op: 'play', key, id: track.sourceId },
      signal,
    );
    const resolved = performance.now();
    const metrics = await audition(
      url,
      signal,
      mode,
      track.duration || group.duration,
    );
    return {
      ...result,
      key,
      ...metrics,
      mode,
      ms: Math.round(resolved - start + (metrics?.startMs ?? 0)),
      total: Math.round(performance.now() - begin),
    };
  } catch (e) {
    signal.throwIfAborted();
    return { ...result, key, error: e.message };
  }
}
