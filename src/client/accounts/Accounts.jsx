import { NativeLogin } from './NativeLogin.jsx';
import {
  invalidateProfile,
  memberProfile,
  preferMember,
} from './member-client.mjs';

import { queryClient } from '../state/queries.mjs';
import { dailyKey } from '../discovery/home-feed.mjs';
import React, { useEffect, useState, useMemo } from 'react';
import {
  ArrowUpRight,
  Disc3,
  RefreshCw,
  ShieldCheck,
  Heart,
  Library,
  Radio,
  Bookmark,
  LogOut,
  ChevronRight,
  QrCode,
} from 'lucide-react';
import { LazyMotion, domAnimation, m, useReducedMotion } from 'motion/react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../ui/Tabs.jsx';
import { accountAccess } from '../../shared/account-access.mjs';

const labels = {
  unconfigured: '待配置',
  connected: '已登录',
  signedOut: '未登录',
  authorizing: '等待授权',
  unknown: '无法确认',
  unavailable: '工具未安装',
};
function Link({ href, children }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer">
      {children}
      <ArrowUpRight size={14} />
    </a>
  );
}
function MemberPanel({ revision }) {
  const [profile, set] = useState(undefined);
  const [preferred, change] = useState(preferMember);
  useEffect(() => {
    let fresh = true;
    memberProfile(true).then((data) => {
      if (fresh) set(data);
    });
    return () => {
      fresh = false;
    };
  }, [revision]);
  return (
    <section className="kmAccountInfo">
      <div className="kmTools">
        {profile?.avatar && (
          <img
            src={profile.avatar}
            alt=""
            width="46"
            height="46"
            style={{ borderRadius: '50%' }}
            referrerPolicy="no-referrer"
          />
        )}
        <strong>{profile?.nickname || '网易云音乐'}</strong>
        <span className={profile?.member ? 'accent' : ''}>
          {profile === undefined
            ? '正在确认权益…'
            : profile?.member
              ? '会员记录有效 · 至 ' +
                new Date(profile.expires).toLocaleDateString('zh-CN')
              : profile?.member === false
                ? '当前无有效会员记录'
                : '会员状态待确认'}
        </span>
      </div>
      <label>
        <input
          type="checkbox"
          checked={preferred}
          onChange={(e) => {
            change(e.target.checked);
            localStorage.setItem(
              'km.neteaseMember',
              e.target.checked ? 'on' : 'off',
            );
          }}
        />{' '}
        优先使用网易云会员播放
      </label>
      <p>
        有效会员点歌时自动核对该版本的播放权限。授权通过后在本机由网易云官方工具播放，底栏可暂停、拖动进度和切歌。独立购买、试听及无版权曲目以单曲授权为准。
      </p>
    </section>
  );
}
const shortcuts = [
  ['daily', '每日推荐', Radio],
  ['favorite', '红心歌单', Heart],
  ['created', '我创建的', Library],
  ['collected', '我收藏的', Bookmark],
];
function AccountTab({
  id,
  title,
  icon: Glyph,
  tone,
  label,
  connected,
  disabled,
}) {
  return (
    <TabsTrigger value={id} disabled={disabled} style={{ '--platform': tone }}>
      <span className="accountMark">
        <Glyph size={22} />
      </span>
      <span className="accountLabel">
        {title}
        <small className={connected ? 'isLinked' : ''}>
          <i />
          {label}
        </small>
      </span>
    </TabsTrigger>
  );
}

function AccountContent({ id, children }) {
  const reduced = useReducedMotion();
  return (
    <TabsContent value={id}>
      <m.div
        className="accountCard"
        initial={reduced ? false : { opacity: 0, y: 5 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18 }}
      >
        {children}
      </m.div>
    </TabsContent>
  );
}
import { AccountShelf } from './AccountShelf.jsx';
export function Accounts({ request, own, play, openImport, shelf }) {
  const [state, set] = useState({}),
    [busy, working] = useState(''),
    [error, warn] = useState(''),
    [revision, bump] = useState(0);

  const [confirm, ask] = useState(false);
  const access = useMemo(() => accountAccess(state), [state]);

  async function run(op, args = {}) {
    if (busy) return;
    ask(false);
    working(op);
    warn('');
    try {
      const result = await request('/accounts', { op, ...args });
      const status = result;
      if (
        status.netease &&
        (op === 'netease' ||
          (state.netease && status.netease !== state.netease) ||
          (status.netease === 'connected' &&
            queryClient
              .getQueriesData({ queryKey: dailyKey })
              .some(([, data]) => !data)))
      ) {
        queryClient.resetQueries({ queryKey: dailyKey });
      }
      set((s) => ({ ...s, ...status }));
      invalidateProfile();
      bump((i) => i + 1);
    } catch (e) {
      warn(e.message);
    } finally {
      working('');
    }
  }
  useEffect(() => {
    run('status');
  }, []);
  useEffect(() => {
    if (busy) return;
    const check = () => {
      if (!document.hidden) run('status');
    };
    window.addEventListener('focus', check);
    const timer = setInterval(check, 300000);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', check);
    };
  }, [state.netease, busy]);

  const [nativeProfile, setNative] = useState(null);
  const n = state.netease,
    b = !!busy;
  const signedIn = access.can('logout', 'netease');
  const disconnect = '退出官方工具登录';
  const waiting = busy === 'status';
  return (
    <LazyMotion features={domAnimation}>
      <div className="accountsBody" aria-busy={b}>
        <div className="accountRow accountIntro">
          <span>
            <ShieldCheck size={16} />
            仅在这台电脑上连接
          </span>
          <button onClick={() => run('status')} disabled={b}>
            <RefreshCw className={waiting ? 'discSpin' : ''} size={14} />
            {waiting ? '正在检查' : '检查登录'}
          </button>
        </div>
        <Tabs value="netease">
          <TabsList aria-label="音乐平台">
            <AccountTab
              id="netease"
              title="网易云音乐"
              icon={Disc3}
              tone="#ff8589"
              label={nativeProfile ? '应用内已登录' : labels[n] || '待检查'}
              connected={signedIn || !!nativeProfile}
              disabled={b && !waiting}
            />
          </TabsList>
          <AccountContent id="netease">
            <NativeLogin profile={nativeProfile} update={setNative} />
            <details open={signedIn || undefined}>
              <summary style={{ cursor: 'pointer', padding: '12px 0' }}>
                官方工具 · 歌单和推荐（单独登录）
              </summary>
              {signedIn ? (
                <>
                  <div className="accountRow">
                    <strong>我的音乐</strong>
                    <small>网易云官方工具</small>
                  </div>
                  {!nativeProfile && <MemberPanel revision={revision} />}
                  <AccountShelf
                    {...{ platform: 'netease', request, own, play, ...shelf }}
                  />
                  <div className="accountGrid">
                    {shortcuts
                      .filter(([op]) => access.can(op, 'netease'))
                      .map(([op, label, Glyph]) => (
                        <button
                          key={op}
                          disabled={b}
                          onClick={() => openImport({ op, tab: 1 })}
                        >
                          <Glyph size={18} />
                          {label}
                          <ChevronRight size={14} />
                        </button>
                      ))}
                  </div>
                </>
              ) : !n ? (
                <p>
                  {waiting
                    ? '正在读取账号状态…'
                    : '暂时无法确认账号状态，请重新检查登录。'}
                </p>
              ) : n === 'unavailable' ? (
                <p>没有找到网易云官方工具，请检查项目依赖。</p>
              ) : (
                <>
                  <strong>
                    <QrCode size={18} />
                    网易云扫码登录
                  </strong>
                  {n === 'authorizing' ? (
                    <p>
                      请切换至「KingMusic - NetEase Music」窗口，用网易云音乐
                      App 扫码。完成后回到此页会重新检查登录。
                    </p>
                  ) : n === 'unconfigured' ? (
                    <p>
                      先在{' '}
                      <Link href="https://developer.music.163.com/st/developer/apply/account?type=INDIVIDUAL">
                        网易云音乐开放平台
                      </Link>{' '}
                      申请 App ID
                      和私钥，在官方工具窗口填写后扫码。凭据由官方工具保存在本机。
                    </p>
                  ) : (
                    <p>
                      在弹出的 Windows 窗口中，用网易云音乐 App 扫码完成登录。
                    </p>
                  )}
                  {access.can('configure', 'netease') && (
                    <div className="accountActions">
                      {access.can('login', 'netease') && (
                        <button
                          className="primary"
                          disabled={b}
                          onClick={() => run('netease', { action: 'login' })}
                        >
                          打开扫码窗口
                        </button>
                      )}
                      <button
                        className={n === 'unconfigured' ? 'primary' : 'soft'}
                        disabled={b}
                        onClick={() => run('netease', { action: 'configure' })}
                      >
                        {n === 'unconfigured' ? '配置并扫码登录' : '重新配置'}
                      </button>
                    </div>
                  )}
                  <details
                    className="loginHelp"
                    key={n}
                    open={n === 'authorizing'}
                  >
                    <summary>没有看到窗口？</summary>
                    <p>
                      按 Alt + Tab
                      查找授权窗口，或在项目根目录中双击以下文件。只需在一个窗口中完成配置。
                    </p>
                    <code>NetEase Login.cmd</code>
                  </details>
                </>
              )}
            </details>
          </AccountContent>
        </Tabs>
        {busy && !waiting && (
          <div role="status">
            {busy === 'daily' || busy === 'playlist'
              ? '正在读取歌曲…'
              : '正在更新连接…'}
          </div>
        )}
        {error && <div role="alert">{error}</div>}
        {signedIn && (
          <div className="accountRow accountExit">
            {confirm ? (
              <>
                <span>退出后需重新扫码登录。</span>
                <div>
                  <button disabled={b} onClick={() => ask(false)}>
                    取消
                  </button>
                  <button
                    className="exitConfirm"
                    disabled={b}
                    onClick={() => run('netease', { action: 'logout' })}
                  >
                    确认退出
                  </button>
                </div>
              </>
            ) : (
              <>
                <span>凭据由官方工具在本机管理</span>
                <button disabled={b} onClick={() => ask(true)}>
                  <LogOut size={14} />
                  {disconnect}
                </button>
              </>
            )}
          </div>
        )}
        <p className="accountHint">
          不会上传本地音乐或修改平台收藏。会员播放权限不包含下载授权。
        </p>
      </div>
    </LazyMotion>
  );
}
