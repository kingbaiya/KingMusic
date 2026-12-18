import React, { useState, useRef, useEffect } from 'react';
import { changeLine, withTranslations } from '../../shared/lyrics/lyric-edit.mjs';
import { validDraft } from '../../shared/lyrics/word-studio.mjs';
export function LanguageTools({ draft, replace, duration, run, index, busy }) {
  const [source, language] = useState('en'),
    [delta, adjust] = useState(100),
    [from, rest] = useState(false),
    [status, show] = useState(''),
    [before, keep] = useState(null),
    [input, write] = useState('');
  const abort = useRef(null);
  useEffect(() => () => abort.current?.abort(), []);
  const apply = (next) => {
    if (next.every((l, i) => l === draft[i])) throw Error('没有需要修改的歌词');
    keep({ old: draft, next });
    replace(next);
    show('已更新草稿，保存后生效');
  };
  const task = (fn) =>
    run(async () => {
      show('');
      try {
        await fn();
      } catch (e) {
        show(e.name === 'AbortError' ? '已停止，歌词保持原样' : e.message);
      }
    });
  async function translate() {
    if (!window.Translator)
      throw Error('当前浏览器未提供本地翻译，可粘贴或导入译文。');
    const config = { sourceLanguage: source, targetLanguage: 'zh' };
    const ctrl = new AbortController();
    abort.current = ctrl;
    let translator;
    try {
      show('正在准备本地语言包…');
      translator = await window.Translator.create({
        ...config,
        signal: ctrl.signal,
      });
      const output = [],
        cache = new Map();
      for (const line of draft) {
        ctrl.signal.throwIfAborted();
        if (!line.text || line.translation) output.push(line);
        else {
          show('正在翻译 ' + (output.length + 1) + ' / ' + draft.length);
          if (!cache.has(line.text))
            cache.set(
              line.text,
              await translator.translate(line.text, { signal: ctrl.signal }),
            );
          output.push({ ...line, translation: cache.get(line.text) });
        }
      }
      ctrl.signal.throwIfAborted();
      apply(output);
    } catch (e) {
      if (!translator && e.name !== 'AbortError')
        throw Error('无法加载本地语言包，请检查浏览器支持或粘贴译文。');
      throw e;
    } finally {
      translator?.destroy();
      abort.current = null;
    }
  }
  return (
    <details className="kmWorkshop kmDeep">
      <summary>双语翻译、注音与批量校时</summary>
      <p>
        翻译使用浏览器提供的本地语言包，首次使用可能需要下载。只补空缺行，原有译文会保留。
      </p>
      <div className="kmTools">
        <select
          aria-label="歌词源语言"
          value={source}
          onChange={(e) => language(e.target.value)}
        >
          <option value="en">英语</option>
          <option value="ja">日语</option>
          <option value="ko">韩语</option>
          <option value="fr">法语</option>
        </select>
        <button
          className="soft"
          disabled={busy}
          onClick={() => task(translate)}
        >
          翻译成中文
        </button>
        {busy && abort.current && (
          <button onClick={() => abort.current.abort()}>停止翻译</button>
        )}
        <button
          className="soft"
          disabled={busy}
          onClick={() =>
            task(async () => {
              const { reading } = await import('./reading.mjs');
              apply(
                draft.map((l) => {
                  const v = reading(l);
                  return v && !l.roman ? { ...l, roman: v } : l;
                }),
              );
            })
          }
        >
          补全拼音与罗马音
        </button>
      </div>
      <textarea
        rows="3"
        value={input}
        aria-label="粘贴译文"
        onChange={(e) => write(e.target.value)}
        placeholder="粘贴逐行译文或带时间轴的 LRC"
      />
      <div className="kmTools">
        <button
          className="soft"
          disabled={busy || !input.trim()}
          onClick={() => task(() => apply(withTranslations(draft, input)))}
        >
          对齐并导入译文
        </button>
      </div>
      <div className="kmTools">
        <label>
          偏移毫秒{' '}
          <input
            type="number"
            value={delta}
            onChange={(e) => adjust(e.target.value)}
            step="50"
            min="-10000"
            max="10000"
          />
        </label>
        <label>
          <input
            type="checkbox"
            checked={from}
            onChange={(e) => rest(e.target.checked)}
          />{' '}
          从当前行开始
        </label>
        <button
          className="soft"
          disabled={busy || !Number(delta) || Math.abs(Number(delta)) > 10000}
          onClick={() =>
            task(() => {
              if (!draft.some((l) => Number.isFinite(l.time)))
                throw Error('请先给歌词打点');
              const next = draft.map((line, i) =>
                !Number.isFinite(line.time) || (from && i < index)
                  ? line
                  : changeLine(line, {
                      time: +(line.time + Number(delta) / 1000).toFixed(3),
                    }),
              );
              validDraft(next, duration);
              apply(next);
            })
          }
        >
          同步调整逐行与逐字时间
        </button>
        {before?.next === draft && (
          <button
            className="soft"
            disabled={busy}
            onClick={() => {
              replace(before.old);
              keep(null);
              show('已撤销');
            }}
          >
            撤销上次批量编辑
          </button>
        )}
      </div>
      <p role="status">{status}</p>
    </details>
  );
}
