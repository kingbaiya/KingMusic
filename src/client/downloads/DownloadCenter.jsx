import { failureGroup } from '../library/music-planner.mjs';
import { sameRecording } from '../../shared/library/discovery.mjs';
import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import React, { useState } from 'react';
import { useStore } from 'zustand';
import {
  Download,
  RefreshCw,
  Trash2,
  Play,
  Pause,
  Check,
  Music2,
  X,
  ChevronRight,
} from 'lucide-react';
import { SourceIcon } from '../sources/SourceIcon.jsx';
import { sourceLabel } from '../../shared/library/discovery.mjs';
import { pendingJob, canRetry } from '../../shared/transfers.mjs';
import { remember } from '../../shared/playback/playback.mjs';

export function AutoFill({ manager }) {
  const auto = useStore(manager.store, (s) => s.auto);
  return (
    <label className="dlAuto">
      <input
        type="checkbox"
        checked={auto}
        onChange={(e) => {
          const auto = e.target.checked;
          manager.store.setState({ auto });
          remember('downloadFill', auto);
        }}
      />
      自动补全歌词和封面
    </label>
  );
}
const mb = (n) => (n / 1048576).toFixed(1) + ' MB';
export function jobText(j) {
  switch (j.state) {
    case 'waiting':
      return j.local ? '等待补全' : '等待下载';
    case 'paused':
      return j.scheduled
        ? '定时 · ' + new Date(j.scheduled).toLocaleString('zh-CN')
        : '已暂停';
    case 'checking':
      return '核对版本和下载权限…';
    case 'saving':
      return j.total && j.bytes >= j.total
        ? '校验文件…'
        : Math.floor(((j.bytes || 0) * 100) / j.total) +
            '% · ' +
            mb(j.bytes || 0) +
            ' / ' +
            mb(j.total);
    case 'filling':
      return '已入库 · 正在补全歌词和封面';
    case 'done':
      return j.existing
        ? '曲库已有此版本'
        : j.missing
          ? '已入库 · 缺少' + j.missing
          : j.auto
            ? '已入库 · 歌词和封面已就绪'
            : '已入库';
    default:
      return j.error;
  }
}
export function DownloadCenter({
  lists,
  manager,
  byId,
  play,
  p,
  Cover,
  search,
}) {
  const {
    jobs,
    options,
    history,
    background,
    offline,
    concurrency = 1,
  } = useStore(manager.store);
  const now = useNowPlaying();
  const [term, find] = useState(''),
    [cause, filterCause] = useState('');
  const includes = (t) =>
    [t?.title, t?.artist, t?.album]
      .join(' ')
      .toLowerCase()
      .includes(term.trim().toLowerCase());
  const types = [...new Set(jobs.map(failureGroup).filter(Boolean))];
  const existing = React.useMemo(() => {
    const index = new Map();
    for (const t of byId.values())
      if (!t.online && t.demo == null && t.duration) {
        const k = t.title.toLowerCase();
        if (!index.has(k)) index.set(k, []);
        index.get(k).push(t);
      }
    return new Set(
      jobs
        .filter((j) => {
          const t = j.source || j.input;
          return (
            !j.local &&
            t?.duration &&
            index.get(t.title.toLowerCase())?.some((x) => sameRecording(x, t))
          );
        })
        .map((j) => j.id),
    );
  }, [byId, jobs]);
  const [filter, select] = useState('all');
  const [at, schedule] = useState('');
  const startTime = new Date(at).getTime();
  const paused = jobs.filter((j) => j.state === 'paused');
  const tabs = [
    ['all', '全部', () => true],
    ['pending', '进行中', pendingJob],
    ['done', '已入库', (j) => j.state === 'done'],
    ['duplicates', '曲库疑似已有', (j) => existing.has(j.id)],
    ['failed', '下载失败', (j) => j.state === 'failed'],
  ];
  const visible = jobs
    .filter(
      (j) =>
        includes(j.source || j.input || j.local) &&
        (!cause || failureGroup(j) === cause),
    )
    .filter(tabs.find((a) => a[0] === filter)[2])
    .sort((a, b) => {
      const rank = (j) =>
        ['saving', 'checking', 'filling'].includes(j.state)
          ? -1
          : pendingJob(j)
            ? 0
            : 1;
      return (
        rank(a) - rank(b) ||
        (pendingJob(a) && pendingJob(b)
          ? (b.priority || 0) - (a.priority || 0)
          : 0)
      );
    });
  const complete = jobs.filter((j) => j.state === 'done' && !j.missing);
  const failed = jobs.filter(canRetry);
  return (
    <section className="dlCenter" aria-label="下载管理">
      <div className="dlTop">
        <h2>下载管理</h2>
        <AutoFill manager={manager} />
      </div>
      <div className="kmTools kmLikedFilters">
        <input
          placeholder="搜索任务和入库历史"
          value={term}
          onChange={(e) => find(e.target.value)}
        />
        <select
          aria-label="失败原因"
          value={cause}
          onChange={(e) => {
            filterCause(e.target.value);
            select(e.target.value ? 'failed' : 'all');
          }}
        >
          <option value="">全部原因</option>
          {types.map((x) => (
            <option value={x} key={x}>
              {x} · {jobs.filter((j) => failureGroup(j) === x).length}
            </option>
          ))}
        </select>
        <small>
          已入库 {history.length} 次 · 已有版本{' '}
          {history.filter((h) => h.existing).length} 次
        </small>
      </div>
      <p className="dlNote">
        {background ? (
          offline ? (
            '本地服务暂时离线，正在重新连接…'
          ) : (
            '后台队列 · 关闭网页后仍会继续下载。服务重启后，未完成任务保留为暂停。支持续传的来源可在 30 分钟内继续。'
          )
        ) : (
          <>
            任务按顺序保存。支持断点的来源在暂停后 30
            分钟内可尝试续传，否则重新下载。刷新后未完成的下载会恢复为暂停，点击继续再下载。
          </>
        )}
      </p>
      {background && paused.length > 0 && (
        <details className="kmWorkshop">
          <summary>定时继续 · 已暂停 {paused.length} 首</summary>
          <div className="kmTools">
            <input
              type="datetime-local"
              aria-label="定时下载时间"
              value={at}
              onChange={(e) => schedule(e.target.value)}
            />
            <button
              className="soft"
              disabled={!(startTime > Date.now())}
              onClick={() => manager.schedule(startTime)}
            >
              为全部暂停任务设置时间
            </button>
            {paused.some((j) => j.scheduled) && (
              <button className="soft" onClick={() => manager.schedule(null)}>
                取消定时
              </button>
            )}
          </div>
          <p>
            按本机时间，最多提前 30
            天。到点时需要本机服务在线，错过后可手动继续。
          </p>
        </details>
      )}
      <details className="kmWorkshop">
        <summary>下载偏好与入库记录 · {history.length}</summary>
        {background && (
          <div className="kmTools">
            <label>
              同时下载{' '}
              <select
                aria-label="同时下载"
                value={concurrency}
                onChange={(e) => manager.setConcurrency(Number(e.target.value))}
              >
                {[1, 2, 3].map((k) => (
                  <option key={k} value={k}>
                    {k} 首
                  </option>
                ))}
              </select>
            </label>
            <small>限速按单个任务计算。减少数量时，已开始的任务会继续。</small>
          </div>
        )}
        <div className="kmTools">
          <label>
            批量下载偏好{' '}
            <select
              aria-label="批量下载偏好"
              value={options.quality || 'first'}
              onChange={(e) => manager.options({ quality: e.target.value })}
            >
              <option value="first">首个可下载版本</option>
              <option value="best">较高码率优先</option>
              <option value="small">较小文件优先</option>
            </select>
          </label>
          <select
            aria-label="下载目录"
            value={options.folder || 'root'}
            onChange={(e) => manager.options({ folder: e.target.value })}
          >
            <option value="root">曲库根目录</option>
            <option value="downloads">下载</option>
            <option value="artist">下载 / 歌手</option>
            {background && <option value="album">下载 / 歌手 / 专辑</option>}
          </select>
          <select
            aria-label="下载命名"
            value={options.order || 'artist'}
            onChange={(e) => manager.options({ order: e.target.value })}
          >
            <option value="artist">歌手 - 歌名</option>
            <option value="title">歌名 - 歌手</option>
          </select>
          <select
            aria-label="下载限速"
            value={options.speed || 0}
            onChange={(e) => manager.options({ speed: Number(e.target.value) })}
          >
            {[0, 128, 256, 512, 1024, 2048].map((x) => (
              <option key={x} value={x}>
                {x ? x + ' KB/s' : '不限速'}
              </option>
            ))}
          </select>
          <select
            aria-label="下载后加入歌单"
            value={options.listId || ''}
            onChange={(e) => manager.options({ listId: e.target.value })}
          >
            <option value="">仅入库</option>
            {lists.map((l) => (
              <option key={l.id} value={l.id}>
                加入 {l.name}
              </option>
            ))}
          </select>
        </div>
        {background && (
          <label className="dlAuto">
            <input
              type="checkbox"
              checked={options.metadata !== false}
              onChange={(e) => manager.options({ metadata: e.target.checked })}
            />
            为兼容的 MP3 新下载文件写入歌名、歌手和专辑
          </label>
        )}
        <p>仅对新任务生效。保存平台明确允许下载的原始音质，不转码。</p>
        {history.length > 0 && (
          <button className="soft" onClick={manager.clearHistory}>
            清除入库记录
          </button>
        )}
        {history.filter(includes).map((h, i) => (
          <p key={i} {...now.props(h)}>
            {!!now.match(h) && <PlaybackMark compact />}{' '}
            {new Date(h.at).toLocaleString()} · {h.artist} − {h.title}
            {h.existing ? ' · 已有' : ''}
          </p>
        ))}
      </details>
      <div className="dlBar">
        <div>
          {tabs.map(([key, title, test]) => (
            <button
              key={key}
              aria-pressed={key === filter}
              onClick={() => {
                select(key);
                filterCause('');
              }}
            >
              {title}
              <small>{jobs.filter(test).length}</small>
            </button>
          ))}
        </div>
        <div>
          {jobs.some((j) =>
            ['checking', 'waiting', 'saving'].includes(j.state),
          ) && <button onClick={manager.pauseAll}>全部暂停</button>}
          {jobs.some((j) => j.state === 'paused') && (
            <button onClick={manager.resumeAll}>全部继续</button>
          )}
          {!!failed.length && (
            <button onClick={() => manager.retry()}>
              <RefreshCw size={14} />
              全部重试
            </button>
          )}
          {!!complete.length && (
            <button title="只清除记录，保留本地歌曲" onClick={manager.clear}>
              <Trash2 size={14} />
              清除已完成
            </button>
          )}
        </div>
      </div>
      {!visible.length && (
        <div className="dlBlank">
          <Download size={32} />
          <strong>
            {!jobs.length ? '还没有下载任务' : '这里暂时没有任务'}
          </strong>
          {!jobs.length && (
            <>
              <p>
                在搜索结果或播放页点击「下载」选择版本，也可以在搜索结果中使用「批量下载」。
              </p>
              <button className="soft" onClick={search}>
                去搜索
                <ChevronRight size={15} />
              </button>
            </>
          )}
        </div>
      )}
      {visible.map((j) => {
        const local = j.local && byId.get(j.local.id),
          t = local || j.source || j.input;
        const playing = local && p.current.id === local.id && p.playing;
        const mark = now.props(t, j.input, j.source);
        return (
          <div className="dlRow" {...mark} key={j.id} data-state={j.state}>
            <div className="dlTrack">
              {local ? (
                <Cover song={local} />
              ) : (
                <div className="dlIcon">
                  {j.source ? (
                    <SourceIcon source={j.source.key} size={22} />
                  ) : (
                    <Music2 size={20} />
                  )}
                </div>
              )}
              <span className="meta">
                <strong title={t.title}>
                  {mark && <PlaybackMark compact />}
                  {t.title}
                </strong>
                <small>
                  {t.artist}
                  {local?.quality?.bitrate
                    ? ' · ' + local.quality.bitrate + ' kbps'
                    : j.source?.downloadBytes && j.source.duration
                      ? ' · 约 ' +
                        Math.round(
                          (j.source.downloadBytes * 8) /
                            j.source.duration /
                            1000,
                        ) +
                        ' kbps'
                      : ''}
                  {j.source ? ' · ' + sourceLabel(j.source.key) : ''}
                  {t.album ? ' · ' + t.album : ''}
                </small>
              </span>
            </div>
            <div className="dlStatus">
              {j.state === 'done' && <Check size={14} />}{' '}
              {failureGroup(j) && failureGroup(j) + ' · '}
              {jobText(j)}
              {existing.has(j.id)
                ? ' · 本地有同版候选，请核对后再下载'
                : !local && history.some((h) => sameRecording(h, t))
                  ? ' · 历史中有同名同歌手记录，请核对版本'
                  : ''}
              {j.priority && ['waiting', 'paused'].includes(j.state)
                ? ' · 优先'
                : ''}
              {j.state === 'saving' && (
                <progress
                  aria-label={t.title + ' 下载进度'}
                  max={j.total}
                  value={Math.min(j.total, j.bytes || 0)}
                />
              )}
            </div>
            <div className="dlButtons">
              {background && ['waiting', 'paused'].includes(j.state) && (
                <button
                  className="discSave"
                  onClick={() => manager.prioritize(j.id)}
                  title="优先安排，保留原暂停状态"
                >
                  优先
                </button>
              )}
              {['waiting', 'checking', 'saving'].includes(j.state) && (
                <button
                  className="discSave"
                  onClick={() => manager.pause(j.id)}
                >
                  暂停
                </button>
              )}
              {j.state === 'paused' && (
                <button
                  className="discSave"
                  onClick={() => manager.resume(j.id)}
                >
                  继续
                </button>
              )}
              {canRetry(j) && (
                <button
                  className="discSave"
                  onClick={() => manager.retry(j.id)}
                >
                  <RefreshCw size={13} />
                  {j.local ? '重试补全' : '重试'}
                </button>
              )}
              {local && (
                <button
                  className="icon"
                  aria-label={(playing ? '暂停 ' : '本地播放 ') + t.title}
                  onClick={() => play(local, 'play')}
                >
                  {playing ? <Pause size={17} /> : <Play size={17} />}
                </button>
              )}
              {(['waiting', 'paused'].includes(j.state) || !pendingJob(j)) && (
                <button
                  className="icon"
                  aria-label={
                    (j.state === 'waiting' ? '取消排队 ' : '移除记录 ') +
                    t.title
                  }
                  title={
                    j.state === 'waiting'
                      ? '取消排队'
                      : '移除记录，保留本地歌曲'
                  }
                  onClick={() => manager.remove(j.id)}
                >
                  <X size={16} />
                </button>
              )}
            </div>
          </div>
        );
      })}
    </section>
  );
}
