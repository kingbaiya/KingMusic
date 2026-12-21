import React, { useEffect, useState } from 'react';
import { QrCode, LogOut } from 'lucide-react';
import {
  invalidateProfile,
  preferMember,
  sessionRequest,
  sessionChanged,
} from './member-client.mjs';

export function NativeLogin({ profile, update }) {
  const [qr, setQr] = useState(null);
  const [busy, setBusy] = useState(true);
  const [message, note] = useState('');
  const [preferred, change] = useState(preferMember);
  useEffect(() => {
    const ctrl = new AbortController();
    sessionRequest({ op: 'status' }, ctrl.signal)
      .then((r) => {
        if (!ctrl.signal.aborted) {
          update(r.profile);
          note(r.warning || '');
        }
      })
      .catch(() => {
        if (!ctrl.signal.aborted) note('连接失败，请检查本地服务版本');
      })
      .finally(() => {
        if (!ctrl.signal.aborted) setBusy(false);
      });
    return () => ctrl.abort();
  }, [update]);
  useEffect(() => {
    if (!qr) return;
    const ctrl = new AbortController();
    let timer;
    async function poll() {
      try {
        const r = await sessionRequest(
          { op: 'poll', ticket: qr.ticket },
          ctrl.signal,
        );
        if (ctrl.signal.aborted) return;
        if (r.profile) {
          sessionChanged();
          update(r.profile);
          setQr(null);
          note(r.warning || '');
          return;
        }
        note(r.message);
        timer = setTimeout(poll, 2100);
      } catch (e) {
        if (!ctrl.signal.aborted) {
          setQr(null);
          note(e.message);
        }
      }
    }
    timer = setTimeout(poll, 1500);
    return () => {
      clearTimeout(timer);
      ctrl.abort();
    };
  }, [qr, update]);
  async function run(op) {
    setBusy(true);
    setQr(null);
    note('');
    invalidateProfile();
    try {
      const r = await sessionRequest({ op });
      if (op === 'start') {
        setQr(r);
        note('用网易云音乐 App 扫码并确认');
      } else {
        sessionChanged();
        update(null);
      }
    } catch (e) {
      note(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="kmAccountInfo">
      <div className="accountRow">
        <strong>{profile?.nickname || '网易云音乐'} · 应用内播放</strong>
        <button
          disabled={busy}
          onClick={() => run(profile ? 'logout' : 'start')}
        >
          {profile ? <LogOut size={16} /> : <QrCode size={16} />}
          {busy
            ? '处理中…'
            : profile
              ? '退出播放账号'
              : qr
                ? '刷新二维码'
                : '扫码登录'}
        </button>
      </div>
      {qr && (
        <img
          src={qr.image}
          width="194"
          height="194"
          alt="网易云登录二维码"
          style={{ display: 'block', margin: '14px auto', borderRadius: 12 }}
        />
      )}
      <div role="status">
        {message ||
          (profile
            ? profile.member
              ? '网易云 VIP · 已登录'
              : '网易云账号已登录'
            : '登录后可在 KingMusic 内播放账号有权限的歌曲。')}
      </div>
      {profile && (
        <label>
          <input
            type="checkbox"
            checked={preferred}
            onChange={(e) => {
              const v = e.target.checked;
              change(v);
              localStorage.setItem('km.neteaseMember', v ? 'on' : 'off');
            }}
          />{' '}
          优先使用网易云账号播放
        </label>
      )}
      <p>
        登录凭据由 Windows
        加密保存，退出播放账号时清除。仅播放网易云授权的完整版本，单独付费歌曲取决于购买记录。
      </p>
    </section>
  );
}
