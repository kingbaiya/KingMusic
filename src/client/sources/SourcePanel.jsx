import { accountTrack } from '../accounts/member-client.mjs';
import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import { bindings } from '../state/bindings.mjs';
import {
  communitySummary,
  isLX,
  isCommunityRoute,
  playbackSource,
  backupName,
  platformOf,
  backups,
} from '../../shared/sources/lx-routes.mjs';
import { SourceIcon } from './SourceIcon.jsx';
import { onlineRecord } from '../../shared/library/collections.mjs';
import {
  resolveSource,
  resolvePlayback,
  nativeSources,
  rememberMatches,
} from '../../shared/library/listening.mjs';
import React, { useEffect, useState } from 'react';
import {
  Globe,
  ArrowUpRight,
  Play,
  Pause,
  LoaderCircle,
  ListEnd,
  ListMusic,
  RefreshCw,
} from 'lucide-react';
import {
  trackLink,
  sameRecording,
  sourceLabel,
  playbackLabel,
} from '../../shared/library/discovery.mjs';
import { readPref } from '../../shared/playback/playback.mjs';

export function savedStreams() {
  const rows = readPref('onlineQueue', []);
  if (!Array.isArray(rows)) return [];
  return rows.map(onlineRecord).filter(Boolean);
}
export function sourceGroup(track, own) {
  const item = {
    key: track.key,
    id: track.sourceId,
    ...(track.key === 'qq' ? { playerId: track.playerId } : {}),
    ...(track.key === 'kugou'
      ? { hash: track.sourceId, free: true, albumId: track.albumId }
      : {}),
    title: track.title,
    artist: track.artist,
    duration: track.duration,
    album: track.album,
  };
  const matches = own.filter((t) => sameRecording(track, t));
  return {
    ...item,
    owner: track,
    items: [item],
    local: matches.length === 1 ? matches[0] : null,
  };
}
export function SourcePanel({
  group,
  request,
  choose,
  p,
  Cover,
  clock,
  errors,
  collectionControls,
  downloadControl,
  inline = false,
  blocked = false,
}) {
  const [extensions, showPlugins] = useState([]);
  const now = useNowPlaying();
  useEffect(() => {
    const ctl = new AbortController();
    request('/route-pool', { op: 'status' }, ctl.signal)
      .then((r) => showPlugins(r.order.filter(isLX)))
      .catch(() => {});
    return () => ctl.abort();
  }, []);
  const Notes = inline ? 'details' : 'div';
  const direct = group.items.find((t) => t.key === 'netease');
  const [qqBusy, checkQQ] = useState(false);
  const [qqError, qqNotice] = useState(errors?.qq || '');
  const active = React.useRef();
  useEffect(() => () => active.current?.abort(), []);
  useEffect(() => {
    if (blocked) {
      active.current?.abort();
      checkQQ(false);
    }
  }, [blocked]);
  async function openQQ() {
    const valid = p.preparePlayback();
    const task = (active.current = new AbortController());
    checkQQ(true);
    qqNotice('');
    try {
      const qq = await resolveSource(group, 'qq', request, task.signal);
      if (!task.signal.aborted && valid()) choose(qq, 'play');
    } catch (e) {
      if (!task.signal.aborted) qqNotice(e.message);
    } finally {
      if (!task.signal.aborted) checkQQ(false);
    }
  }
  function controls(t, selector) {
    const selected =
      now.state !== 'external' && (p.route || p.current).id === t.id;
    const active = selected && p.playing;
    return (
      <div className="streamChoice collectible" {...(selected && now.attrs)}>
        {(inline || selector) && t.online && (
          <SourceIcon source={playbackSource(t)} size={20} />
        )}
        <div className="streamLabel">
          <span>
            {selected && <PlaybackMark compact />}
            {t.online ? playbackLabel(t) : '本地音乐'}
          </span>
          {selector}
          <small>
            {selector
              ? [sourceLabel(t.key), t.pluginName, t.quality]
                  .filter(Boolean)
                  .join(' · ')
              : t.online
                ? t.key === 'netease'
                  ? '公开音源'
                  : '标准音质'
                : t.format}
            {t.duration ? ' · ' + clock(t.duration) : ''}
            {t.online && !t.downloadBytes ? ' · 仅播放' : ''}
          </small>
          {downloadControl(t)}
          {group.owner?.online && t.online && (
            <button
              className="kmPill"
              onClick={(e) => {
                e.currentTarget.textContent = bindings().prefer(group.owner, t)
                  ? '已设为首选'
                  : '版本不符或存储失败';
              }}
            >
              设为首选
            </button>
          )}
        </div>
        {collectionControls(t)}
        <button
          className="primary"
          onClick={() =>
            selected && p.route
              ? p.toggle()
              : choose(rememberMatches(t, group), 'play')
          }
        >
          {active ? <Pause size={14} /> : <Play size={14} />}{' '}
          {active ? '暂停' : '播放'}
        </button>
        <button
          className="icon"
          disabled={selected || p.current.id === t.id}
          onClick={() => choose(t, 'next')}
          title="下一首播放"
          aria-label="下一首播放"
        >
          <ListEnd size={17} />
        </button>
        <button
          className="icon"
          disabled={p.queue.includes(t.id)}
          onClick={() => choose(t, 'queue')}
          title={p.queue.includes(t.id) ? '已在队列中' : '加入播放队列'}
          aria-label="加入播放队列"
        >
          <ListMusic size={17} />
        </button>
      </div>
    );
  }
  return (
    <div className="sourceBody">
      {!inline && (
        <div className="streamSummary">
          {group.local ? (
            <Cover song={group.local} />
          ) : (
            <div className="streamIcon">
              <Globe size={21} />
            </div>
          )}
          <span className="meta">
            <strong title={group.title}>{group.title}</strong>
            <small>
              {group.artist}
              {group.album ? ' · ' + group.album : ''}
            </small>
          </span>
        </div>
      )}
      <div className="streamOptions">
        {group.local && controls(group.local)}
        {nativeSources.map((provider) => (
          <NativeOption
            key={
              provider +
              ':' +
              (group.items.find((t) => t.key === provider)?.id || '')
            }
            inline={inline}
            provider={provider}
            controls={controls}
            request={request}
            group={group}
            errors={errors}
          />
        ))}
        <div className="streamChoice">
          {inline && <SourceIcon source="qq" size={20} />}
          <div className="streamLabel">
            <span>QQ 音乐 · 网页版</span>
            <small>官方播放器 · 点击封面播放或暂停</small>
          </div>
          <button className="soft" disabled={qqBusy} onClick={openQQ}>
            {qqBusy
              ? '检查中…'
              : qqError
                ? '重试'
                : group.items.some((t) => t.key === 'qq')
                  ? '打开播放器'
                  : '查找同版'}
          </button>
        </div>
        <CommunityOption
          key={group.items.map((t) => t.key + ':' + t.id).join('|')}
          group={group}
          extensions={extensions}
          request={request}
          controls={controls}
          errors={errors}
        />
      </div>
      <OfficialPlayback
        key={group.uid || group.title + group.artist}
        group={group}
        request={request}
        player={p}
        choose={choose}
      />
      {qqError && (
        <small className="streamNote" role="status">
          {qqError}
        </small>
      )}
      <Notes>
        {inline && <summary>来源说明与客户端入口</summary>}
        <small className="streamNote">
          社区音源包含第三方直连、备用线路和已启用的 LX
          插件。自动选择会按同版编号、成功率和响应速度依次尝试。查询只发送歌曲信息，不会发送账号信息。可在「设置
          → 社区音源」查看线路表现。
        </small>
        <small className="streamNote">
          点击播放页或搜索结果的「下载」可检查各平台的同版下载权限。下载完成后可在本地音乐离线播放。收藏和添加到歌单只保存链接。咪咕和酷我标准音质支持调节音量和拖动进度，均衡器暂不生效。
        </small>
        <div className="streamWeb">
          {direct && /^[1-9]\d{0,14}$/.test(direct.id) && (
            <div>
              <a
                href={'orpheus://song/' + direct.id}
                onClick={() => p.pauseForFrame()}
              >
                在网易云音乐客户端打开 <ArrowUpRight size={13} />
              </a>
            </div>
          )}
          <small className="streamNote">
            站内播放使用经验证的完整公开音频。官方播放器根据平台账号权限播放。
          </small>
        </div>
      </Notes>
    </div>
  );
}

function CommunityOption({ group, request, controls, extensions, errors }) {
  const [route, setRoute] = useState('');
  const [attempt, retry] = useState(0);
  const [track, setTrack] = useState(null);
  const [report, details] = useState(null);
  const lines = report ?? errors ?? {};
  const failures = Object.entries(lines).filter(([key]) =>
    isCommunityRoute(key),
  );
  const message = route ? lines[route] : communitySummary(lines);
  const [busy, spin] = useState(false);
  useEffect(() => {
    if (!attempt) return;
    const task = new AbortController();
    const { signal } = task;
    const lookup = route
      ? resolveSource(group, route, request, signal)
      : resolvePlayback(group, request, signal, { communityOnly: true });
    lookup
      .then((t) => {
        if (!signal.aborted) setTrack(t);
      })
      .catch((e) => {
        if (!signal.aborted)
          details(e.errors || { [route || 'qqDirect']: e.message });
      })
      .finally(() => {
        if (!signal.aborted) spin(false);
      });
    return () => task.abort();
  }, [attempt, route]);
  function check(next) {
    setRoute(next);
    setTrack(null);
    details({});
    spin(true);
    retry((v) => v + 1);
  }
  const selector = (
    <select
      className="communityLine"
      aria-label="社区音源线路"
      value={route}
      onChange={(e) => check(e.target.value)}
      title={track?.pluginName || '自动查找或手动指定一条线路'}
    >
      <option value="">自动选择</option>
      {['qqDirect', ...backups, ...extensions].map((key) => (
        <option key={key} value={key}>
          {key === 'qqDirect'
            ? 'QQ 音乐 · 轻量直连'
            : isLX(key)
              ? 'LX · ' + sourceLabel(platformOf(key))
              : backupName(key)}
        </option>
      ))}
    </select>
  );
  if (track) return controls(track, selector);
  return (
    <div className="streamChoice communityChoice">
      <SourceIcon source="community" size={20} />
      <div className="streamLabel">
        <span>社区音源</span>
        {selector}
        <small role="status">{busy ? '正在查找同版音频…' : message}</small>
        {!!failures.length && !busy && (
          <details className="dxRoutes">
            <summary>线路详情 · {failures.length}</summary>
            {failures.map(([key, text]) => (
              <div key={key}>
                <strong>
                  {key === 'qqDirect'
                    ? 'QQ 轻量直连'
                    : isLX(key)
                      ? 'LX · ' + sourceLabel(platformOf(key))
                      : backupName(key)}
                </strong>
                <small>{text}</small>
              </div>
            ))}
          </details>
        )}
      </div>
      <button
        className="soft"
        disabled={busy}
        onClick={() => check(route)}
        aria-label="社区音源 查找同版"
      >
        {busy ? (
          <LoaderCircle size={15} className="discSpin" />
        ) : message ? (
          '重试'
        ) : (
          '查找同版'
        )}
      </button>
    </div>
  );
}

function NativeOption({ provider, group, errors, request, controls, inline }) {
  const label = sourceLabel(provider);
  const direct = group.items.some((t) => t.key === provider);
  const [track, setTrack] = useState(null);
  const [attempt, tryAgain] = useState(direct && !errors ? 1 : 0);
  const [message, notice] = useState(errors?.[provider] || '');
  const [busy, spin] = useState(!!attempt);
  useEffect(() => {
    if (!attempt) return;
    const task = new AbortController();
    spin(true);
    notice('');
    setTrack(null);
    resolveSource(group, provider, request, task.signal)
      .then((t) => {
        if (!task.signal.aborted) setTrack(t);
      })
      .catch((e) => {
        if (!task.signal.aborted) notice(e.message);
      })
      .finally(() => {
        if (!task.signal.aborted) spin(false);
      });
    return () => task.abort();
  }, [attempt]);
  return (
    <>
      {' '}
      {track ? (
        controls(track)
      ) : busy ? (
        <div className="streamHint">
          <LoaderCircle size={16} className="discSpin" />
          正在检查{label}免费音源…
        </div>
      ) : (
        <div className="streamHint">
          {inline && <SourceIcon source={provider} size={20} />}
          <span>
            {message ? label + ' · ' + message : label + ' · 查找同一版本'}
          </span>
          <button
            className="soft"
            aria-label={label + ' 查找同版'}
            onClick={() => tryAgain((v) => v + 1)}
          >
            {attempt ? (
              <>
                <RefreshCw size={13} />
                重试
              </>
            ) : (
              '查找同版'
            )}
          </button>
        </div>
      )}
    </>
  );
}

export function OfficialPlayback({ group, request, player, choose }) {
  const ncm = group?.items.find(
    (t) => t.key === 'netease' && /^[1-9]\d{0,14}$/.test(t.id),
  );
  const rows =
    group?.items.filter((t) =>
      ['qq', 'netease', 'kuwo', 'migu', 'kugou'].includes(t.key),
    ) || [];
  const [active, show] = useState(null),
    [busy, lock] = useState(''),
    [grant, allow] = useState(''),
    [message, notify] = useState('');
  useEffect(() => {
    let live = true;
    request('/account-player', { op: 'status' })
      .then((d) => {
        if (live) show(d.active);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  async function run(op) {
    if (op === 'play' && choose) {
      const track = accountTrack(ncm, true);
      if (!track) {
        notify('歌曲信息不完整');
        return;
      }
      choose(track, 'play');
      return;
    }
    lock(op);
    notify('');
    allow('');
    try {
      const result = await request(
        '/account-player',
        op === 'stop'
          ? { op, id: active.id }
          : {
              op,
              id: String(ncm.id),
              term: ncm.title.slice(0, 120),
              artist: ncm.artist,
            },
      );
      if (op === 'check' && result.allowed) {
        allow(ncm.id);
        notify('该账号已获完整播放权限，可在底栏控制。');
      }
      if (op === 'play') {
        player.pauseForFrame();
        notify('已提交给网易云官方播放器，站内队列已暂停。');
      }
      if (op !== 'check') show(result.active);
    } catch (e) {
      notify(e.message);
    } finally {
      lock('');
    }
  }
  if (!rows.length && !active && !message) return null;
  return (
    <section className="dxAccount">
      {rows.length > 0 && (
        <>
          <div>
            <strong>平台账号收听</strong>
            {rows.map((t) => (
              <a
                key={t.key}
                href={trackLink(t)}
                target="_blank"
                rel="noreferrer"
              >
                {sourceLabel(t.key)}
                <ArrowUpRight size={12} />
              </a>
            ))}
          </div>
          <small>前往平台使用已登录账号，完整播放以平台授权为准。</small>
        </>
      )}
      {ncm && (
        <div>
          <button
            className="soft"
            disabled={!!busy}
            onClick={() => run(grant === ncm.id ? 'play' : 'check')}
          >
            {busy && busy !== 'stop'
              ? '处理中…'
              : grant === ncm.id
                ? '网易云账号播放'
                : '检查网易云账号播放权限'}
          </button>
        </div>
      )}
      {active && (
        <div>
          <span>网易云已接收《{active.title}》</span>
          <button
            className="soft"
            disabled={!!busy}
            onClick={() => run('stop')}
          >
            停止官方播放
          </button>
        </div>
      )}
      {message && <small role="status">{message}</small>}
    </section>
  );
}
