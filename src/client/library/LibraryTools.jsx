import { customName } from '../../shared/library/filename.mjs';
import { LibraryReview } from './LibraryReview.jsx';
import React, { useState } from 'react';
export function LibraryTools({
  own,
  ids,
  request,
  refresh,
  disabled,
  act,
  review,
}) {
  const [format, fmt] = useState('flac'),
    [order, naming] = useState('artist'),
    [pattern, editPattern] = useState('{歌手} - {歌名} · {专辑}'),
    [group, folder] = useState('artist'),
    [embed, art] = useState(true),
    [embedLyrics, words] = useState(false),
    [busy, set] = useState(''),
    [rows, results] = useState([]),
    [bin, trash] = useState([]),
    [offset, shift] = useState(0);
  const [matches, matched] = useState(null);
  const selected = new Set(ids);
  const songs = own.filter((t) => selected.has(t.id));
  const template = order === 'custom' ? pattern : undefined;
  let preview = '',
    problem = '';
  if (order === 'custom') {
    try {
      for (const t of songs) {
        const name = customName(t, pattern);
        if (!preview) preview = name + '.' + format;
      }
    } catch (e) {
      problem = e.message;
    }
  }
  const [pending, ask] = useState(null);
  const signature = JSON.stringify([
    ids,
    format,
    order,
    template,
    group,
    embed,
    embedLyrics,
  ]);
  React.useEffect(() => {
    ask(null);
    matched(null);
    results([]);
  }, [signature]);
  async function run(op, key, confirmed = false) {
    if (busy) return;

    if (!confirmed && ['recycle', 'convert'].includes(op)) {
      ask({ op, signature });
      return;
    }
    ask(null);
    set('处理中…');
    try {
      if (op === 'offset') {
        if (await act('offsetMany', null, { ids, seconds: offset }))
          results([{ text: '已更新 ' + ids.length + ' 首歌曲的歌词偏移' }]);
        return;
      }
      const r = await request('/library-tools', {
        op,
        ids: op === 'bin' || op === 'restore' ? [] : ids,
        key,
        format,
        order,
        template,
        group,
        embed,
        embedLyrics,
      });
      matched(op === 'prints' ? r : null);
      results(r.rows || []);
      trash(r.bin || []);
      if (r.changed) await refresh();
    } catch (e) {
      results([{ text: e.message }]);
    } finally {
      set('');
    }
  }
  const locked = disabled || !!busy || !songs.length || songs.length > 500;
  const recycle = pending?.op === 'recycle';
  const confirmation = (
    <div className="kmTools kmConfirm">
      <span role="alert">
        {recycle
          ? '将所选 ' +
            songs.length +
            ' 首音频移到回收站？同名歌词与图片保留在原目录。'
          : '在音乐库的「整理副本」目录生成 ' +
            songs.length +
            ' 首新文件并入库？原文件不变。'}
      </span>
      <button className="soft" onClick={() => ask(null)}>
        取消
      </button>
      <button
        className="primary"
        disabled={locked}
        onClick={() => run(pending.op, undefined, true)}
      >
        {recycle ? '确认移入回收站' : '确认生成副本'}
      </button>
    </div>
  );
  return (
    <details
      className="kmWorkshop"
      onToggle={(e) => {
        if (e.currentTarget.open) run('bin');
      }}
    >
      <summary>音频工具与回收站 · 已选 {songs.length} 首</summary>
      <LibraryReview own={own} request={request} />
      <p>
        勾选下方歌曲再操作。完整解码检查后，在本机比较所选歌曲前 90
        秒的声纹。相似结果和高频提示仅供复核。
      </p>
      <div className="kmTools">
        <button className="soft" disabled={locked} onClick={() => run('audit')}>
          检测损坏与相似录音
        </button>
        <button
          className="soft"
          disabled={locked}
          onClick={() => run('duplicates')}
        >
          检查完全重复文件
        </button>
        <button
          className="soft"
          disabled={locked}
          onClick={() => run('recycle')}
        >
          移入回收站
        </button>
      </div>
      <div className="kmTools">
        <button
          className="soft"
          disabled={locked || songs.length > 50}
          onClick={() => run('prints')}
        >
          声纹识别与跨格式查重
        </button>
        <small>选中 1–50 首，在本地查找时长相近的录音，单次上限 500 对。</small>
      </div>
      {matches && (
        <section className="kmMatchReport">
          <p>
            候选 {matches.examined} 对 · 匹配 {matches.matches.length} 对 ·
            读取失败 {matches.failed} 首{' '}
            {matches.truncated ? ' · 已到上限，请缩小选择范围' : ''}
          </p>
          {matches.matches.map((m) => {
            const a = own.find((t) => t.id === m.id),
              b = own.find((t) => t.id === m.other);
            if (!a || !b) return null;
            const label = (t) =>
              [
                t.relative || t.title,
                t.format,
                t.quality?.bitrate ? t.quality.bitrate + ' kbps' : '',
              ]
                .filter(Boolean)
                .join(' · ');
            return (
              <article key={a.id + b.id}>
                <strong>相似 {m.seconds} 秒</strong>
                <p>{label(a)}</p>
                <p>{label(b)}</p>
                <button
                  className="soft"
                  disabled={locked}
                  onClick={() => review(a, b)}
                >
                  用下方歌曲信息修正上方歌曲
                </button>
              </article>
            );
          })}
        </section>
      )}
      {pending?.signature === signature &&
        pending.op === 'recycle' &&
        confirmation}
      <div className="kmTools">
        <select
          aria-label="副本格式"
          value={format}
          onChange={(e) => fmt(e.target.value)}
        >
          <option value="flac">FLAC</option>
          <option value="mp3">MP3 320k</option>
          <option value="wav">WAV</option>
        </select>
        <select
          aria-label="副本目录"
          value={group}
          onChange={(e) => folder(e.target.value)}
        >
          <option value="year">按年份</option>
          <option value="genre">按流派</option>
          <option value="flat">平铺</option>
          <option value="artist">按歌手</option>
          <option value="album">歌手 / 专辑</option>
        </select>
        <select
          aria-label="命名顺序"
          value={order}
          onChange={(e) => naming(e.target.value)}
        >
          <option value="artist">歌手 - 歌名</option>
          <option value="title">歌名 - 歌手</option>
          <option value="custom">自定义命名模板</option>
        </select>
        {order === 'custom' && (
          <>
            <input
              aria-label="副本命名模板"
              maxLength={112}
              value={pattern}
              onChange={(e) => editPattern(e.target.value)}
            />
            <small>
              {problem || '示例 · ' + preview} · 支持{' '}
              {'{歌手} {歌名} {专辑} {年份}'}
            </small>
          </>
        )}
        {format !== 'wav' && (
          <label>
            <input
              type="checkbox"
              checked={embed}
              onChange={(e) => art(e.target.checked)}
            />
            嵌入现有封面
          </label>
        )}
        {format !== 'wav' && (
          <label>
            <input
              type="checkbox"
              checked={embedLyrics}
              onChange={(e) => words(e.target.checked)}
            />
            嵌入本地歌词
          </label>
        )}
        <button
          disabled={locked || !!problem}
          className="soft"
          onClick={() => run('convert')}
        >
          生成副本并入库
        </button>
      </div>
      {pending?.signature === signature &&
        pending.op === 'convert' &&
        confirmation}
      <p>
        副本写入 Music /
        整理副本，同名跳过。转为无损格式无法恢复已经丢失的音质。
      </p>
      <div className="kmTools">
        歌词偏移{' '}
        <input
          aria-label="批量歌词偏移"
          type="number"
          min="-30"
          max="30"
          step=".1"
          value={offset}
          onChange={(e) => shift(Number(e.target.value))}
        />{' '}
        秒
        <button
          className="soft"
          disabled={locked || Math.abs(offset) > 30}
          onClick={() => run('offset')}
        >
          应用至所选歌曲
        </button>
      </div>
      <div className="kmTools">
        <button
          className="soft"
          disabled={locked || !!problem}
          onClick={() => run('previewCopy')}
        >
          预览整理路径与冲突
        </button>
      </div>
      {busy}
      {rows.map((r, i) => (
        <p key={i}>
          {r.title} · {r.text}
        </p>
      ))}
      {bin.map((x) => (
        <div className="kmTools" key={x.key}>
          {x.relative}
          <button
            className="soft"
            disabled={!!busy}
            onClick={() => run('restore', x.key)}
          >
            恢复至原位置
          </button>
        </div>
      ))}
    </details>
  );
}
