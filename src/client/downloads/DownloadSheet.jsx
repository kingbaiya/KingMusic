import { preferredDownload } from '../../shared/transfers.mjs';
import React, { useEffect, useState } from 'react';
import { useStore } from 'zustand';
import {
  Download,
  Check,
  FolderDown,
  LoaderCircle,
  FileText,
  ChevronRight,
  RefreshCw,
} from 'lucide-react';
import { NightSleeve } from '../player/NightSleeve.jsx';
import { Cover } from '../ui/Controls.jsx';
import { sourceLabel, sameRecording } from '../../shared/library/discovery.mjs';
import { SourceIcon } from '../sources/SourceIcon.jsx';
import { AutoFill, jobText } from './DownloadCenter.jsx';
import { pendingJob } from '../../shared/transfers.mjs';
import {
  downloadChoice,
  downloadKeys,
  formatChoice,
  downloadName,
} from './download-choices.mjs';
import { request } from '../state/client.mjs';
import { toText } from '../../shared/lyrics/lyric-edit.mjs';

function saveLyrics(t, lines) {
  const link = document.createElement('a');
  link.download = downloadName(
    t,
    lines.some((l) => l.time != null) ? 'lrc' : 'txt',
  );
  link.href = URL.createObjectURL(
    new Blob(['\ufeff', toText(lines)], { type: 'text/plain;charset=utf-8' }),
  );
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 60000);
}
export function DownloadSheet({ song, group, lines, manager, manage, own }) {
  const [submitted, submit] = useState(null);
  const [results, update] = useState({}),
    [picked, pick] = useState(''),
    [epoch, retry] = useState(0);
  const { jobs, options } = useStore(manager.store);
  const local = group?.local || (!group && song);
  const job =
    !local &&
    jobs.findLast(
      (j) =>
        (submitted && j.input.id === submitted) ||
        (song.online && song.id && j.input.id === song.id) ||
        (group?.uid && j.input.uid === group.uid) ||
        sameRecording(j.input, song),
    );
  const saved =
    local ||
    (job?.local && own.find((t) => t.id === job.local.id)) ||
    own.find((t) => sameRecording(t, song));
  const running = job && pendingJob(job);
  const keys = [...downloadKeys].sort(
    (a, b) => Number(b === song.key) - Number(a === song.key),
  );
  useEffect(() => {
    if (saved || !group || running) return;
    const ctrl = new AbortController();
    update({});
    pick('');
    for (const k of keys) {
      const signal = AbortSignal.any([ctrl.signal, AbortSignal.timeout(12500)]);
      downloadChoice(group, k, request, signal)
        .then((t) => (t ? { t } : { note: '未确认下载权限' }))
        .catch((e) => ({
          note: signal.aborted
            ? '查询超时'
            : /同版|不一致|未找到|版本/.test(e.message)
              ? '未匹配到同版'
              : /权限|付费|限制|会员|试听/.test(e.message)
                ? '未开放免费下载'
                : '暂时无法确认',
          detail: e.message,
        }))
        .then((v) => {
          if (!ctrl.signal.aborted) {
            update((old) => ({ ...old, [k]: v }));
          }
        });
    }
    return () => ctrl.abort();
  }, [group, epoch, saved, !!running]);
  const available = keys.map((k) => results[k]?.t).filter(Boolean);
  const selected =
    results[picked]?.t || preferredDownload(available, options.quality);
  const busy = keys.some((k) => !results[k]);
  return (
    <div className="kmGet">
      <div className="getTrack">
        {(saved || song).cover ? (
          <Cover song={saved || song} />
        ) : (
          <NightSleeve id={song.id || song.uid || song.title} />
        )}
        <div>
          <strong>{song.title}</strong>
          <small>
            {song.artist}
            {song.album && song.album !== '未知专辑' ? ' · ' + song.album : ''}
          </small>
        </div>
      </div>
      {saved ? (
        <>
          <div className="getStatus">
            <Check size={16} />
            {job?.local ? jobText(job) : '已在本地曲库'}
          </div>
          <a
            className="getMain"
            href={'/audio/' + saved.id}
            download={downloadName(saved, saved.format || 'mp3')}
          >
            <Download size={17} />
            下载原文件 · {saved.format || 'MP3'}
          </a>
          <p>保存一份到浏览器下载目录，曲库文件保持不变。</p>
        </>
      ) : running ? (
        <div className="getProgress" role="status">
          <LoaderCircle className="discSpin" size={17} />
          {jobText(job)}
          <progress
            value={job.total ? job.bytes || 0 : undefined}
            max={job.total || 1}
          />
        </div>
      ) : (
        <>
          <div className="getHead">
            <b>选择下载版本</b>
            <button onClick={() => retry(epoch + 1)}>
              <RefreshCw size={13} />
              重新检查
            </button>
          </div>
          {keys.map((k) => {
            const item = results[k],
              t = item?.t;
            return (
              <button
                key={k}
                className="getOption"
                disabled={!t}
                aria-pressed={!!t && t === selected}
                onClick={() => pick(k)}
                title={item?.detail || t?.album}
              >
                <SourceIcon source={k} />
                <span>{sourceLabel(k)}</span>
                <small>{t ? formatChoice(t) : item?.note || '正在查询…'}</small>
                {!item ? (
                  <LoaderCircle className="discSpin" size={15} />
                ) : t && t === selected ? (
                  <Check size={16} />
                ) : (
                  <i />
                )}
              </button>
            );
          })}
          {selected ? (
            <>
              <label className="getFolder">
                <FolderDown size={15} />
                保存至
                <select
                  value={options.folder || 'root'}
                  onChange={(e) => manager.options({ folder: e.target.value })}
                >
                  <option value="root">本地曲库</option>
                  <option value="downloads">本地曲库 / 下载</option>
                  <option value="artist">本地曲库 / 下载 / 歌手</option>
                  {manager.start && (
                    <option value="album">下载 / 歌手 / 专辑</option>
                  )}
                </select>
              </label>
              <AutoFill manager={manager} />
              <button
                className="getMain"
                onClick={() => {
                  submit(selected.id);
                  manager.add([selected]);
                }}
              >
                <Download size={17} />
                下载到曲库 · {sourceLabel(selected.key)}
              </button>
              <p>按所选版本的原始音质保存。下载完成后自动入库。</p>
            </>
          ) : (
            <p role="status">
              {busy
                ? '正在查找允许下载的同版歌曲…'
                : '暂未找到允许下载的同版歌曲。在线播放和文件下载权限可能不同，可换一个版本再试。'}
            </p>
          )}
          {job?.state === 'failed' && <p role="alert">{job.error}</p>}
        </>
      )}
      <div className="getBottom">
        {lines?.length > 0 && (
          <button onClick={() => saveLyrics(song, lines)}>
            <FileText size={15} />
            下载歌词 {lines.some((l) => l.time != null) ? 'LRC' : 'TXT'}
          </button>
        )}
        <button onClick={manage}>
          下载管理
          <ChevronRight size={14} />
        </button>
      </div>
    </div>
  );
}
