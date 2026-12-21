import { randomUUID } from 'node:crypto';
import { factory as auth } from '../../vendor/music-together/neteaseAuthService.mjs';
import { factory as playback } from '../../vendor/music-together/neteasePlayback.mjs';

// The device vault only holds the login credential. Recheck the profile and
// permissions with NetEase after restarting. Never persist a VIP flag or stream URL.
export function createSession(sdk, vault) {
  const login = auth(sdk),
    player = playback(sdk);
  let current,
    pending,
    epoch = 0,
    restoring,
    loaded = !vault,
    warning = '';
  const expired = { error: '请重新扫码登录网易云', expired: true };
  const transient = '暂时无法确认账号，已保留登录，联网后会自动重试';
  const profileOf = (info) => ({
    native: true,
    nickname: String(info.data.nickname).slice(0, 60),
    member: Number(info.data.vipType) > 0,
  });
  const status = () => ({
    profile: current?.profile ?? null,
    ...(warning ? { warning } : {}),
  });
  // Serialize disk mutations, including a logout arriving while a login is being saved.
  let tail = Promise.resolve();
  function storage(job) {
    const done = tail.then(job);
    tail = done.catch(() => {});
    return done;
  }
  async function forget() {
    ++epoch;
    current = pending = restoring = null;
    loaded = true;
    warning = '';
    const version = epoch;
    if (vault)
      try {
        await storage(() => vault.clear());
      } catch {
        if (version === epoch) warning = '未能清除设备上的登录，请重试退出';
        return { error: '未能清除设备上的登录，请重试退出' };
      }
    return { profile: null };
  }
  async function restore() {
    if (restoring) return restoring;
    if (loaded && !current?.profile.unverified) return;
    const version = epoch;
    const attempt = (async () => {
      let cookie = current?.cookie;
      if (!loaded) {
        try {
          cookie = await storage(() => vault.read());
          if (version !== epoch) return;
          if (
            cookie !== null &&
            (typeof cookie !== 'string' ||
              cookie.length > 65536 ||
              !/(?:^|;\s*)MUSIC_U=[^;\s]+/.test(cookie))
          )
            throw Error();
        } catch {
          if (version === epoch) warning = '无法读取加密登录，请重试或重新扫码';
          return;
        }
        loaded = !cookie;
        warning = '';
        if (!cookie) return;
      }
      const info = await login.getUserInfo(cookie);
      if (version !== epoch) return;
      if (!info.ok && info.reason === 'expired') {
        const removed = await forget();
        if (!removed.error && !current)
          warning = '网易云授权已过期，请重新扫码';
        return;
      }
      loaded = true;
      warning = info.ok ? '' : transient;
      current = {
        cookie,
        profile: info.ok
          ? profileOf(info)
          : {
              native: true,
              member: false,
              unverified: true,
              nickname: '网易云音乐',
            },
      };
    })();
    restoring = attempt;
    try {
      await attempt;
    } finally {
      if (restoring === attempt) restoring = null;
    }
  }
  return async function session(body) {
    const { op, ticket, id, quality } = body || {};
    if (op === 'logout') return forget();
    if (op === 'status' || op === 'play') await restore();
    if (op === 'status') return status();
    if (op === 'start') {
      const version = ++epoch;
      pending = null;
      const qr = await login.generateQrCode();
      if (version !== epoch) return expired;
      if (!qr?.qrimg?.startsWith('data:image/png;base64,'))
        return { error: '二维码获取失败，请重试' };
      pending = {
        key: qr.key,
        ticket: randomUUID(),
        until: Date.now() + 180000,
      };
      return { ticket: pending.ticket, image: qr.qrimg };
    }
    if (op === 'poll') {
      const p = pending;
      if (!p || p.ticket !== ticket || Date.now() >= p.until) return expired;
      if (p.checking) return { message: '正在确认账号' };
      p.checking = true;
      try {
        const result = await login.checkQrStatus(p.key);
        if (p !== pending || Date.now() >= p.until) return expired;
        if (result.status === 801 || result.status === 802)
          return { message: result.message };
        if (result.status !== 803 || !result.cookie) {
          pending = null;
          return expired;
        }
        const info = await login.getUserInfo(result.cookie);
        if (p !== pending || Date.now() >= p.until) return expired;
        pending = null;
        if (!info.ok) return { error: '无法确认网易云账号，请重新扫码' };
        const version = ++epoch;
        restoring = null;
        loaded = true;
        warning = '';
        const profile = profileOf(info);
        current = { profile, cookie: result.cookie };
        if (vault) {
          try {
            await storage(async () => {
              try {
                await vault.write(result.cookie);
              } catch (e) {
                await vault.clear();
                throw e;
              }
            });
          } catch {
            if (version === epoch)
              warning = '设备加密保存失败，本次登录仅在运行期间有效';
          }
        }
        if (version !== epoch) return expired;
        return status();
      } finally {
        p.checking = false;
      }
    }
    if (op === 'play') {
      const account = current;
      if (!account) return expired;
      if (typeof id !== 'string' || !/^[1-9]\d{0,17}$/.test(id))
        return { error: '网易云歌曲编号无效' };
      const bitrate = [128, 192, 320, 999].includes(quality) ? quality : 320;
      let url = await player.getNeteasePlaybackUrl(id, bitrate, account.cookie);
      if (!url && current === account && bitrate !== 128)
        url = await player.getNeteasePlaybackUrl(id, 128, account.cookie);
      if (current !== account) return expired;
      if (url) return { url };
      const info = await login.getUserInfo(account.cookie);
      if (current !== account) return expired;
      if (!info.ok && info.reason === 'expired') {
        await forget();
        return expired;
      }
      return { error: '网易云未返回可用的完整音频，请检查单曲权限或稍后再试' };
    }
    return { error: '无效操作' };
  };
}
