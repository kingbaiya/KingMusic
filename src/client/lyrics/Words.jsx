import { voiceEnds } from '../../shared/lyrics/voices.mjs';
import React, { useState, useEffect } from 'react';
import { request } from '../state/client.mjs';
import {
  changeWord,
  splitWords,
  validDraft,
  convertLyrics,
} from '../../shared/lyrics/word-studio.mjs';
import { decodeLrc } from '../../shared/library/music-text.mjs';
import { stageLines } from '../../shared/lyrics/stage-lyrics.mjs';
import { zipSync, strToU8 } from 'fflate';
export async function readWords(f) {
  if (f.size > 1024 * 1024) throw Error('文件超过 1 MB');
  const bytes = new Uint8Array(await f.arrayBuffer()),
    kind = f.name.split('.').pop().toLowerCase();
  if (['lrc', 'txt', 'elrc'].includes(kind))
    return stageLines(decodeLrc(bytes));
  let raw = '';
  for (let i = 0; i < bytes.length; i += 16384)
    raw += String.fromCharCode(...bytes.subarray(i, i + 16384));
  return (await request('/word-import', { kind, data: btoa(raw) })).lines;
}
export function Words({
  draft,
  index,
  patch,
  run,
  seek,
  audio,
  duration,
  offset,
  download,
  library,
  track,
  report,
}) {
  const [i, set] = useState(0),
    [ms, input] = useState(''),
    [end, finish] = useState(''),
    [pos, progress] = useState(0),
    [format, choose] = useState('ttml'),
    [compare, select] = useState('auto'),
    [show, expand] = useState(false);
  const line = draft[index],
    words = line?.words || [],
    w = words[i];
  useEffect(() => set(0), [index]);
  useEffect(() => {
    input(w?.startTime ?? '');
    finish(w?.endTime ?? '');
  }, [w]);
  useEffect(() => {
    if (!show) return;
    const timer = setInterval(() => progress((audio.time + offset) * 1000), 65);
    return () => clearInterval(timer);
  }, [show, audio, offset]);
  function put(a) {
    patch({ words: a, time: a[0].startTime / 1000 });
    set(Math.min(i, a.length - 1));
  }
  const other =
    library.choices.find((x) => x.id === compare)?.data?.lines || [];
  const changes = Array.from(
    { length: Math.max(other.length, draft.length) },
    (_, i) => i,
  ).filter((i) => JSON.stringify(other[i]) !== JSON.stringify(draft[i]));
  const ext = format === 'elrc' ? 'enhanced.lrc' : format;
  return (
    <details className="kmWords" onToggle={(e) => expand(e.currentTarget.open)}>
      <summary>逐字打点 · 版本对比 · 格式转换</summary>
      {show && (
        <>
          {line && (
            <>
              <div className="kmTools">
                <button
                  className="kmPill"
                  onClick={() =>
                    run(() => {
                      put(
                        splitWords(
                          line,
                          voiceEnds(
                            draft,
                            Math.min(duration || Infinity, line.time + 5),
                          )[index],
                        ),
                      );
                      set(0);
                    })
                  }
                >
                  按字拆分
                </button>
                <button
                  onClick={() => seek(Math.max(0, (line.time || 0) - offset))}
                >
                  预览本行
                </button>
                <small>选中字词，起止时间以毫秒计</small>
              </div>
              <div className="wordStrip">
                {words.map((v, j) => (
                  <button
                    key={j}
                    className={
                      pos >= v.startTime && pos < v.endTime ? 'lit' : ''
                    }
                    aria-pressed={j === i}
                    onClick={() => set(j)}
                  >
                    {v.word}
                    <small>{v.startTime}</small>
                  </button>
                ))}
              </div>
              {w && (
                <div className="kmTools">
                  <input
                    aria-label="字词起点"
                    type="number"
                    value={ms}
                    onChange={(e) => input(e.target.value)}
                  />
                  <input
                    aria-label="字词终点"
                    type="number"
                    value={end}
                    onChange={(e) => finish(e.target.value)}
                  />
                  <button
                    onClick={() =>
                      run(() =>
                        put(
                          changeWord(
                            changeWord(words, i, 'start', +ms),
                            i,
                            'end',
                            +end,
                          ),
                        ),
                      )
                    }
                  >
                    应用时间
                  </button>
                  <button
                    onClick={() =>
                      run(() => {
                        put(
                          changeWord(
                            words,
                            i,
                            'start',
                            Math.round((audio.time + offset) * 1000),
                          ),
                        );
                        set(Math.min(i + 1, words.length - 1));
                      })
                    }
                  >
                    打点并下一字
                  </button>
                  <button
                    disabled={i === words.length - 1}
                    onClick={() => run(() => put(changeWord(words, i, 'join')))}
                  >
                    合并后一个
                  </button>
                  <button
                    onClick={() =>
                      run(() => put(changeWord(words, i, 'split')))
                    }
                  >
                    拆开
                  </button>
                </div>
              )}
            </>
          )}
          <div className="kmTools">
            <select
              aria-label="对比版本"
              value={compare}
              onChange={(e) => select(e.target.value)}
            >
              {library.choices.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
            <small>差异 {changes.length} 行</small>
          </div>
          <div className="wordDiff">
            {changes.slice(0, 100).map((n) => (
              <div key={n}>
                {n + 1}　{other[n]?.time} {other[n]?.text}{' '}
                {other[n]?.translation} → {draft[n]?.time} {draft[n]?.text}{' '}
                {draft[n]?.translation}
                {draft[n]?.words && ' · 逐字 ' + draft[n].words.length}
              </div>
            ))}
          </div>
          <div className="kmTools">
            <select
              aria-label="转换格式"
              value={format}
              onChange={(e) => choose(e.target.value)}
            >
              {['ttml', 'lrc', 'elrc', 'srt'].map((x) => (
                <option key={x} value={x}>
                  {x.toUpperCase()}
                </option>
              ))}
            </select>
            <button
              disabled={!line}
              onClick={() =>
                run(() =>
                  download(
                    new Blob([convertLyrics(draft, format, duration)]),
                    track.title + '.' + ext,
                  ),
                )
              }
            >
              导出当前版本
            </button>
            <label className="kmPill">
              批量转 ZIP
              <input
                hidden
                type="file"
                multiple
                accept=".lrc,.elrc,.ttml,.krc,.yrc,.qrc"
                onChange={(e) => {
                  const files = [...e.target.files];
                  e.target.value = '';
                  if (files.length)
                    run(async () => {
                      if (
                        files.length > 50 ||
                        files.reduce((n, f) => n + f.size, 0) > 10 * 1024 * 1024
                      )
                        throw Error('每批最多 50 个文件、10 MB');
                      const zip = {},
                        fail = [];
                      for (const [j, f] of files.entries())
                        try {
                          zip[
                            j +
                              1 +
                              '-' +
                              f.name
                                .replace(/\.[^.]+$/, '')
                                .replace(/[\\/]/g, '_') +
                              '.' +
                              ext
                          ] = strToU8(
                            convertLyrics(await readWords(f), format),
                          );
                        } catch {
                          fail.push(f.name);
                        }
                      if (!Object.keys(zip).length)
                        throw Error('没有成功转换的歌词');
                      download(new Blob([zipSync(zip)]), 'KingMusic-歌词.zip');
                      report(
                        fail.length
                          ? '失败文件 ' + fail.join('、')
                          : '转换完成',
                      );
                    });
                }}
              />
            </label>
            <button
              disabled={!line}
              onClick={() =>
                run(async () => {
                  await library.publish(validDraft(draft, duration));
                  report('已保存到本机曲库数据库，原文件不变');
                })
              }
            >
              存为曲库版
            </button>
          </div>
        </>
      )}
    </details>
  );
}
