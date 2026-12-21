/*! Yueby/music-together @ 910fd2a1012dbd6fa34231dd1269fa31631214ee · AGPL-3.0 · see LICENSE
 * packages/server/src/services/neteaseAuthService.ts adapted by KingMusic. Inject SDK, omit logging and unrelated features, memory-only state. */
const QR_STATUS = { EXPIRED: 800, WAITING_SCAN: 801, SUCCESS: 803 };
const getCookieValue = (cookie, key) =>
  cookie
    .split(';')
    .map((v) => v.trim())
    .find((v) => v.startsWith(key + '='))
    ?.slice(key.length + 1);
async function withTimeout(promise) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(null), 15000);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}
export function factory(ncmApi) {
  const NETEASE_TIMEOUT_MS = 15e3;
  async function generateQrCode() {
    try {
      const keyRes = await withTimeout(
        ncmApi.login_qr_key({ timestamp: Date.now() }),
      );
      const key = keyRes?.body?.data?.unikey;
      if (!key) {
        return null;
      }
      const qrRes = await withTimeout(
        ncmApi.login_qr_create({ key, qrimg: true, timestamp: Date.now() }),
      );
      const qrimg = qrRes?.body?.data?.qrimg;
      if (!qrimg) {
        return null;
      }
      return { key, qrimg };
    } catch {
      return null;
    }
  }
  async function checkQrStatus(key) {
    try {
      const res = await withTimeout(
        ncmApi.login_qr_check({ key, timestamp: Date.now() }),
      );
      if (res === null) {
        return {
          status: QR_STATUS.WAITING_SCAN,
          message: '\u7B49\u5F85\u626B\u7801',
        };
      }
      const code = res?.body?.code;
      if (code == null)
        return {
          status: QR_STATUS.WAITING_SCAN,
          message:
            '\u6682\u65F6\u65E0\u6CD5\u68C0\u67E5\u767B\u5F55\u72B6\u6001\uFF0C\u8BF7\u7A0D\u5019',
        };
      const cookie = res?.body?.cookie;
      if (
        code === QR_STATUS.SUCCESS &&
        (typeof cookie !== 'string' || !getCookieValue(cookie, 'MUSIC_U'))
      ) {
        return {
          status: QR_STATUS.EXPIRED,
          message:
            '\u672A\u83B7\u53D6\u5230\u6709\u6548\u767B\u5F55\u51ED\u636E\uFF0C\u8BF7\u91CD\u65B0\u626B\u7801',
        };
      }
      const messages = {
        800: '\u4E8C\u7EF4\u7801\u5DF2\u8FC7\u671F\uFF0C\u8BF7\u91CD\u65B0\u83B7\u53D6',
        801: '\u7B49\u5F85\u626B\u7801',
        802: '\u5DF2\u626B\u7801\uFF0C\u7B49\u5F85\u786E\u8BA4',
        803: '\u767B\u5F55\u6210\u529F',
      };
      return {
        status: code,
        message: messages[code] ?? `\u672A\u77E5\u72B6\u6001 (${code})`,
        cookie: code === QR_STATUS.SUCCESS ? cookie : void 0,
      };
    } catch {
      return {
        status: QR_STATUS.WAITING_SCAN,
        message:
          '\u6682\u65F6\u65E0\u6CD5\u68C0\u67E5\u767B\u5F55\u72B6\u6001\uFF0C\u8BF7\u7A0D\u5019',
      };
    }
  }
  async function getUserInfo(cookie) {
    try {
      const res = await withTimeout(
        ncmApi.login_status({ cookie, timestamp: Date.now() }),
      );
      if (res === null) {
        return { ok: false, reason: 'error' };
      }
      const profile = res?.body?.data?.profile;
      if (!profile) {
        // Only an explicit logged-out response invalidates a saved session.
        const data = res?.body?.data;
        const expired =
          (data?.profile === null &&
            (data.code == null || data.code === 200)) ||
          res?.body?.code === 301 ||
          data?.code === 301;
        return { ok: false, reason: expired ? 'expired' : 'error' };
      }
      const vipType = profile.vipType ?? 0;
      return {
        ok: true,
        data: {
          nickname: profile.nickname || 'Unknown',
          vipType,
          userId: profile.userId ?? 0,
        },
      };
    } catch (err) {
      return {
        ok: false,
        reason: err?.body?.code === 301 ? 'expired' : 'error',
      };
    }
  }
  return { generateQrCode, checkQrStatus, getUserInfo };
}
