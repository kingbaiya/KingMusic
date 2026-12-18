import { LanguageTools } from './LanguageTools.jsx';
import { validDraft } from '../../shared/lyrics/word-studio.mjs';
import { Words, readWords } from './Words.jsx';
import React, { useState, useRef, useEffect } from 'react';

import { useQueries } from '@tanstack/react-query';
import { queryClient } from '../state/queries.mjs';
import { request } from '../state/client.mjs';
import { decodeLrc } from '../../shared/library/music-text.mjs';
import { stageLines } from '../../shared/lyrics/stage-lyrics.mjs';
import {
  activeLine,
  changeLine,
  withTranslations,
  toText,
} from '../../shared/lyrics/lyric-edit.mjs';
import { X, ChevronLeft, ChevronRight, Timer, Download } from 'lucide-react';
function download(blob, name) {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(blob);
  link.download = name.replace(/[\\/:*?"<>|]/g, '_');
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
import { quoteCard } from './LyricPoster.jsx';
import { LyricExtras } from './LyricExtras.jsx';
export function LyricLab({
  library,
  track,
  playing,
  toggle,
  other,
  audio,
  duration,
  offset,
  seek,
  close,
  say,
}) {
  const [version, choose] = useState(library.current.id);
  const [draft, set] = useState(library.current.data?.lines || []);
  const [index, select] = useState(() =>
    activeLine(draft, audio.time + offset),
  );
  const [message, report] = useState(''),
    [name, rename] = useState('我的歌词'),
    [busy, lock] = useState(false);
  const dirty = useRef(false);
  const manual = useRef(false);
  useEffect(() => {
    if (dirty.current || manual.current) return;
    const value = library.current.data?.lines;
    if (!value?.length) return;
    choose(library.current.id);
    set(value);
    select(activeLine(value, audio.time + offset));
  }, [library.current.id, library.current.data?.lines, audio, offset]);
  const extras = useQueries(
    {
      queries: (track.online ? [...new Set(other)] : [])
        .slice(0, 3)
        .map((id) => ({
          queryKey: ['alt-lrc', id],
          queryFn: async ({ signal }) => {
            const data = await request('/lyrics/' + id, {}, signal);
            return { ...data, lines: stageLines(data.text || '') };
          },
          staleTime: 300000,
        })),
    },
    queryClient,
  );
  const versions = [
    ...library.choices,
    ...extras.flatMap((r, i) =>
      r.data?.lines.length
        ? [
            {
              id: 'alt:' + other[i],
              name: '同版 · ' + (r.data.source || other[i]),
              data: r.data,
            },
          ]
        : [],
    ),
  ];
  const line = draft[index],
    chosen = versions.find((v) => v.id === version);
  function replace(lines) {
    set(lines);
    dirty.current = true;
    report('');
  }
  function patch(fields) {
    replace(draft.map((l, i) => (i === index ? changeLine(l, fields) : l)));
  }
  function stamp() {
    patch({ time: +Math.max(0, audio.time + offset).toFixed(3) });
    if (index + 1 < draft.length) select(index + 1);
  }

  const [pending, ask] = useState(null);
  const page = useRef(null);
  function guard(action, deleteCopy = false) {
    if (!deleteCopy && !dirty.current) return action();
    ask({ action, deleteCopy });
    page.current?.scrollTo(0, 0);
  }
  useEffect(() => {
    page.current?.focus();
  }, []);
  useEffect(() => {
    const exit = (e) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      if (pending) ask(null);
      else if (!busy) guard(close);
    };
    document.addEventListener('keydown', exit, true);
    return () => document.removeEventListener('keydown', exit, true);
  }, [pending, busy, close]);

  async function run(fn) {
    if (busy) return;
    lock(true);
    report('');
    try {
      await fn();
    } catch (e) {
      report(e.message || '操作失败');
    } finally {
      lock(false);
    }
  }
  async function save(copy) {
    if (copy || dirty.current || version.startsWith('alt:'))
      await library.save(
        validDraft(draft, duration),
        name.trim() || '自选歌词',
      );
    else await library.select(version);
    dirty.current = false;
    say('已应用歌词版本');
    close();
  }
  return (
    <section
      ref={page}
      tabIndex={-1}
      className="kmLyricLab"
      aria-label="歌词工作台"
      data-lyric-lab=""
    >
      <div className="kmLabHead">
        <div>
          <h2>歌词工作台</h2>
          <p>
            {track.title} · {track.artist}
          </p>
        </div>
        <button
          onClick={() => guard(close)}
          disabled={busy || !!pending}
          className="icon"
          aria-label="关闭歌词工作台"
        >
          <X size={18} />
        </button>
      </div>
      {pending && (
        <div className="kmTools kmConfirm">
          <span role="alert">
            {pending.deleteCopy
              ? '删除此歌词副本并放弃未保存的修改？'
              : '放弃本次未保存的歌词编辑？'}
          </span>
          <button className="soft" autoFocus onClick={() => ask(null)}>
            继续编辑
          </button>
          <button
            className="primary"
            onClick={() => {
              ask(null);
              pending.action();
            }}
          >
            {pending.deleteCopy ? '确认删除' : '放弃修改'}
          </button>
        </div>
      )}
      <div inert={!!pending}>
        <div className="kmTools">
          <select
            value={version}
            aria-label="歌词版本"
            onChange={(e) => {
              const v = versions.find((v) => v.id === e.target.value);
              guard(() => {
                manual.current = true;
                choose(v.id);
                const lines = v.data?.lines || [];
                set(lines);
                select(activeLine(lines, audio.time + offset));
                dirty.current = false;
                report('');
              });
            }}
          >
            {versions.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}{' '}
                {v.createdAt ? new Date(v.createdAt).toLocaleString() : ''} ·{' '}
                {v.data?.lines?.length || 0} 行
              </option>
            ))}
          </select>
          {chosen?.custom && (
            <button
              onClick={() => {
                guard(
                  () =>
                    run(async () => {
                      await library.remove(version);
                      close();
                    }),
                  true,
                );
              }}
            >
              删除副本
            </button>
          )}
          {['导入原文', '导入译文'].map((label, i) => (
            <label className="kmPill" key={label}>
              {label}
              <input
                type="file"
                hidden
                accept={
                  i ? '.lrc,.txt' : '.lrc,.txt,.ttml,.elrc,.yrc,.qrc,.krc'
                }
                onChange={(e) => {
                  const f = e.target.files[0];
                  e.target.value = '';
                  if (!f) return;
                  const load = () =>
                    run(async () => {
                      if (f.size > 1024 * 1024) throw Error('文件超过 1 MB');
                      const text = decodeLrc(
                        new Uint8Array(await f.arrayBuffer()),
                      );
                      const lines = i
                        ? withTranslations(draft, text)
                        : await readWords(f);
                      if (!lines.length) throw Error('歌词为空');
                      replace(lines);
                      select(0);
                    });
                  if (i) load();
                  else guard(load);
                }}
              />
            </label>
          ))}
        </div>
        {!!draft.length && (
          <LanguageTools {...{ draft, replace, duration, run, index, busy }} />
        )}
        <div inert={busy}>
          {line && (
            <LyricExtras
              key={version}
              {...{
                draft,
                index,
                select,
                replace,
                patch,
                duration,
                offset,
                seek,
                track,
                download,
                run,
              }}
            />
          )}
          <Words
            {...{
              draft,
              index,
              patch,
              run,
              seek,
              audio,
              duration,
              offset,
              download,
              library: {
                ...library,
                publish: async (lines) => {
                  await library.publish(lines);
                  dirty.current = false;
                  choose('disk');
                },
              },
              track,
              report,
            }}
          />
          {line && (
            <>
              <div className="kmLabRow">
                <button
                  aria-label="上一行"
                  disabled={index === 0}
                  onClick={() => select(index - 1)}
                >
                  <ChevronLeft />
                </button>
                <select
                  aria-label="选择歌词行"
                  value={index}
                  onChange={(e) => select(Number(e.target.value))}
                >
                  {draft.map((l, i) => (
                    <option key={i} value={i}>
                      {i + 1} · {l.text.slice(0, 46)}
                    </option>
                  ))}
                </select>
                <button
                  aria-label="下一行"
                  disabled={index + 1 === draft.length}
                  onClick={() => select(index + 1)}
                >
                  <ChevronRight />
                </button>
              </div>
              <div className="kmLabFields">
                {[
                  ['text', '原文'],
                  ['translation', '译文'],
                  ['roman', '注音'],
                ].map(([k, label]) => (
                  <label key={k}>
                    {label}
                    <input
                      value={line[k] || ''}
                      maxLength={600}
                      onChange={(e) => patch({ [k]: e.target.value })}
                    />
                  </label>
                ))}
              </div>
              <div className="kmTools">
                <label>
                  秒{' '}
                  <input
                    aria-label="行时间"
                    type="number"
                    min="0"
                    step="0.01"
                    value={line.time ?? ''}
                    onChange={(e) =>
                      patch({
                        time:
                          e.target.value === '' ? null : e.target.valueAsNumber,
                      })
                    }
                  />
                </label>
                <button className="kmPill" onClick={stamp}>
                  <Timer size={14} />
                  打点并下一行
                </button>
                <button
                  disabled={line.time == null}
                  onClick={() => seek(Math.max(0, line.time - offset))}
                >
                  跳到本行
                </button>
                <button onClick={toggle}>{playing ? '暂停' : '播放'}</button>
              </div>
              <div className="kmTools">
                {[
                  ['duet', '对唱右侧'],
                  ['bg', '和声'],
                ].map(([key, label]) => (
                  <label key={key}>
                    <input
                      type="checkbox"
                      checked={!!line[key]}
                      onChange={(e) => patch({ [key]: e.target.checked })}
                    />{' '}
                    {label}
                  </label>
                ))}
                <button
                  className="kmPill"
                  onClick={() => run(() => quoteCard(track, line, download))}
                >
                  保存歌词图片
                </button>
                <button
                  onClick={() =>
                    run(() => {
                      const rows = validDraft(draft, duration);
                      download(
                        new Blob([toText(rows)], {
                          type: 'text/plain;charset=utf-8',
                        }),
                        track.title + (rows[0].time == null ? '.txt' : '.lrc'),
                      );
                    })
                  }
                >
                  <Download size={15} />
                  导出原文和译文
                </button>
              </div>
            </>
          )}
          {!line && <p>可导入 LRC 或逐行文本开始打点。</p>}
          <div className="kmTools">
            <input
              aria-label="歌词副本名称"
              maxLength={36}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
            <button
              className="primary"
              disabled={busy || (!draft.length && version !== 'auto')}
              onClick={() => run(() => save(false))}
            >
              {dirty.current || version.startsWith('alt:')
                ? '保存并应用'
                : '应用版本'}
            </button>
          </div>
        </div>
        <small role="status">
          {message ||
            '本机保留最近 5 个编辑副本，原始文件保持不变。打点时按当前播放位置记录。'}
        </small>
      </div>
    </section>
  );
}
