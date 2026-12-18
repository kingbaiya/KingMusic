import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import React, { useState, useRef, useEffect } from 'react';
import { Cover, Icon, clock } from '../ui/Controls.jsx';
import { request } from '../state/client.mjs';
import {
  Upload,
  Plus,
  Search,
  ChevronLeft,
  Download,
  RefreshCw,
} from 'lucide-react';
export function Editor({ song, kind, change, apply }) {
  const words = kind === 'lyrics',
    label = words ? '歌词' : '封面';
  const [title, setTitle] = useState(song.title),
    [artist, setArtist] = useState(
      song.artist === '未知歌手' ? '' : song.artist,
    );
  const [provider, source] = useState('all'),
    [items, results] = useState(null),
    [error, warn] = useState(''),
    [busy, setBusy] = useState(false);
  const [local, setLocal] = useState(null);
  const picker = useRef(),
    translated = useRef();
  const providers = words
    ? ['LRCLIB', 'VocaDB', 'lyrics.ovh']
    : ['Deezer', 'MusicBrainz', 'VocaDB'];
  useEffect(() => {
    if (words)
      request('/lyrics/' + song.id + '?local', {})
        .then(setLocal)
        .catch((e) => warn(e.message));
  }, []);
  async function send(op, extra = {}) {
    warn('');
    setBusy(true);
    try {
      if (op === 'search') results(null);
      const r = await request('/media/' + song.id, { op, kind, ...extra });
      if (op === 'search') {
        results(r.rows);
        if (r.failed?.length)
          warn(r.failed.join('、') + ' 暂不可用，已保留其他来源的结果');
      } else
        apply(
          r.track,
          label +
            (op === 'reset'
              ? '已恢复默认，已导出的文件仍会保留'
              : r.filename
                ? '已另存为 ' + r.filename
                : '已保存'),
        );
    } catch (e) {
      warn(e.message);
    } finally {
      setBusy(false);
    }
  }
  function file(e, translation = false) {
    const f = e.target.files[0];
    e.target.value = '';
    if (!f) return;
    if (f.size > (words ? 1 : 4) * 1048576)
      return warn(words ? '歌词最大 1 MB' : '图片最大 4 MB');
    const reader = new FileReader();
    reader.onload = () =>
      send('file', { translation, data: reader.result.split(',')[1] });
    reader.onerror = () => warn('文件读取失败');
    reader.readAsDataURL(f);
  }
  const custom = words ? local?.custom : song.artSource;
  return (
    <div className="editor">
      <div className="editTop">
        <Cover song={song} />
        <div className="meta">
          <strong>{song.title}</strong>
          <small>
            {song.artist} · {clock(song.duration)}
          </small>
        </div>
        <div className="tabs">
          {['lyrics', 'cover'].map((k, i) => (
            <button
              key={k}
              disabled={busy}
              className={kind === k ? 'selected' : ''}
              onClick={() => change(k)}
            >
              {i ? '封面' : '歌词'}
            </button>
          ))}
        </div>
      </div>
      <div className="currentInfo">
        <span>
          {words
            ? local?.source || '读取中…'
            : song.artSource || (song.cover ? '本地封面' : '暂无封面')}
        </span>
        {(words ? local?.filename : song.artFile) && (
          <small
            className="savedFile"
            title={words ? local.filename : song.artFile}
          >
            {words ? local.filename : song.artFile}
          </small>
        )}
        {custom && (
          <button
            disabled={busy}
            onClick={() => send('reset')}
            title="恢复原有资源，已导出的文件会保留"
          >
            恢复默认
          </button>
        )}
        <button
          className="accent"
          disabled={busy}
          onClick={() => picker.current.click()}
        >
          <Upload size={15} />
          选择本地{label}
        </button>
        {words && local?.text && !local.bilingual && (
          <>
            <button disabled={busy} onClick={() => translated.current.click()}>
              <Plus size={15} />
              添加译文
            </button>
            <input
              hidden
              type="file"
              ref={translated}
              accept=".lrc,.txt"
              onChange={(e) => file(e, true)}
            />
          </>
        )}
        <input
          ref={picker}
          type="file"
          hidden
          accept={words ? '.lrc,.txt' : '.jpg,.jpeg,.png,.webp'}
          onChange={file}
        />
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send('search', { artist, title, provider });
        }}
      >
        <input
          aria-label="歌名"
          placeholder="歌名"
          value={title}
          required
          maxLength={160}
          onChange={(e) => setTitle(e.target.value)}
        />
        <input
          aria-label="歌手"
          placeholder="歌手"
          value={artist}
          required={provider === 'lyrics.ovh'}
          maxLength={160}
          onChange={(e) => setArtist(e.target.value)}
        />
        <select
          aria-label="匹配来源"
          value={provider}
          disabled={busy}
          onChange={(e) => {
            source(e.target.value);
            results(null);
            warn('');
          }}
        >
          <option value="all">全部来源</option>
          {providers.map((p) => (
            <option key={p}>{p}</option>
          ))}
        </select>
        <button className="primary" disabled={busy}>
          <Search size={16} />
          {busy ? '请稍候' : '搜索'}
        </button>
      </form>
      <p>
        搜索时向 {provider === 'all' ? providers.join('、') : provider}{' '}
        查询歌名或歌手。选用后另存到歌曲旁，同名文件保留。
        {words && local?.text && ' 可添加带时间戳或行数相同的中文译文。'}
      </p>
      {error && <div role="alert">{error}</div>}
      {items && !items.length && (
        <p>没有找到结果，可以简化歌名或直接选择本地文件。</p>
      )}
      <div className="results">
        {items?.map((v) => (
          <div className="candidate" key={v.token}>
            {!words && (
              <img alt="候选封面" loading="lazy" src={'/preview/' + v.token} />
            )}
            <div className="matchDetails">
              <strong>
                {v.title}
                {v.exact && <small className="accent">　匹配</small>}
              </strong>
              <small>
                {[v.source, v.artist, v.album, v.duration && clock(v.duration)]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              {words &&
                (v.instrumental ? (
                  <small>纯音乐</small>
                ) : (
                  <details>
                    <summary>
                      {/\[\d+:/.test(v.text) ? '同步歌词' : '纯文本'}
                      {v.bilingual ? ' · 双语' : ''} · 预览
                    </summary>
                    <div>{v.text}</div>
                  </details>
                ))}
            </div>
            <button
              className="soft"
              disabled={busy}
              onClick={() => send('choose', { token: v.token })}
            >
              使用
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}

export function Complete({ own, patch, say, setHeading }) {
  const now = useNowPlaying();
  const [gaps, setGaps] = useState(null),
    [status, info] = useState(null),
    [error, warn] = useState('');
  const [running, run] = useState(false),
    [stopping, halt] = useState(false);
  const [focus, select] = useState('all'),
    [term, filter] = useState(''),
    [editing, edit] = useState(null);
  const [outcomes, report] = useState({});
  const live = useRef(true),
    stop = useRef(false);
  const titles = {
    all: '全部缺项',
    lyrics: '缺歌词',
    cover: '缺封面',
    exports: '待导出',
  };
  const names = {
    none: '未匹配',
    error: '请求失败',
    disk: '写入失败',
    partial: '部分来源忙',
    offline: '来源不可用',
  };
  const rows = new Map(own.map((t) => [t.id, t]));
  const refresh = () =>
    request('/gaps', {})
      .then(setGaps)
      .catch((e) => warn(e.message));
  useEffect(() => {
    refresh();
    return () => {
      live.current = false;
      stop.current = true;
    };
  }, []);
  const pending = (g, k) =>
    k === 'all'
      ? g.lyrics || g.cover || g.error
      : k === 'exports'
        ? g.exports.length > 0
        : g[k];
  const exporting = focus === 'exports';
  const count = (k) => gaps?.filter((g) => pending(g, k)).length ?? '…';
  const visible = (gaps || []).filter((g) => {
    const t = rows.get(g.id);
    return (
      t &&
      pending(g, focus) &&
      (t.title + ' ' + t.artist)
        .toLowerCase()
        .includes(term.trim().toLowerCase())
    );
  });
  const build = (g, k) => ({
    id: g.id,
    lyrics: exporting
      ? g.exports.includes('lyrics')
      : g.lyrics && k !== 'cover',
    cover: exporting ? g.exports.includes('cover') : g.cover && k !== 'lyrics',
  });
  const todo = visible.filter((g) => !g.error).map((g) => build(g, focus));
  async function start(jobs) {
    if (!jobs.length || running) return;
    run(true);
    stop.current = false;
    halt(false);
    warn('');
    const result = {
      total: jobs.length,
      done: 0,
      lyrics: 0,
      cover: 0,
      none: 0,
      error: 0,
    };
    let fails = 0;
    try {
      for (const job of jobs) {
        if (stop.current) break;
        const { id } = job,
          song = rows.get(id);
        info({ ...result, title: song.title });
        const r = await request('/media/' + id, {
          op: exporting ? 'export' : 'fill',
          ...job,
        });
        if (r.track.cover !== song.cover || r.track.artFile !== song.artFile)
          patch(r.track);
        if (!live.current) return;
        setGaps((old) => old.map((g) => (g.id === id ? r.gap : g)));
        report((last) => ({ ...last, [id]: { ...last[id], ...r.outcome } }));
        for (const [k, v] of Object.entries(r.outcome)) {
          if (v === 'saved') result[k]++;
          else if (v === 'none') result.none++;
          else if (v !== 'skip') result.error++;
        }
        result.done++;
        fails = Object.values(r.outcome).every((v) =>
          ['offline', 'disk', 'error'].includes(v),
        )
          ? fails + 1
          : 0;
        if (fails >= 3)
          throw new Error(
            '连续三首处理失败，已暂停。请检查来源状态或文件权限。',
          );
      }
    } catch (e) {
      warn(e.message);
    } finally {
      if (live.current) {
        run(false);
        info({
          ...result,
          title:
            result.done === result.total
              ? exporting
                ? '导出完成'
                : '补全完成'
              : '已停止',
        });
      }
    }
  }
  const open = (id, kind) => {
    edit({ id, kind });
    setHeading('匹配歌词与封面');
  };
  const back = () => {
    edit(null);
    setHeading('曲库补全');
  };
  if (editing)
    return (
      <>
        <button className="returnGaps" onClick={back}>
          <ChevronLeft size={16} />
          返回缺项列表
        </button>
        <Editor
          key={editing.kind}
          song={rows.get(editing.id)}
          kind={editing.kind}
          change={(k) => open(editing.id, k)}
          apply={(song, message) => {
            patch(song);
            back();
            say(message);
            refresh();
          }}
        />
      </>
    );
  return (
    <div className="batch">
      <div className="categories">
        {Object.entries(titles).map(([k, label]) => (
          <button
            key={k}
            aria-pressed={focus === k}
            disabled={running}
            onClick={() => {
              select(k);
              info(null);
              warn('');
            }}
          >
            {label}
            <b>{count(k)}</b>
          </button>
        ))}
      </div>
      <p>
        {exporting
          ? '只导出已缓存的歌词和封面，不联网。每首歌的资源会保存在音频文件旁。'
          : '按缺项查询歌词（LRCLIB、VocaDB）和封面（Deezer、MusicBrainz / CAA、VocaDB），仅发送歌名和歌手。自动匹配要求歌名、歌手一致且时长相差不超过 3 秒，优先同专辑。'}{' '}
        遇到重名会另存为「歌名.KingMusic.lrc」等，原文件保留。
      </p>
      <div className="jobBar">
        <label>
          <Search size={16} />
          <input
            value={term}
            disabled={running}
            placeholder="筛选歌名或歌手"
            aria-label="筛选歌名或歌手"
            onChange={(e) => filter(e.target.value)}
          />
        </label>
        {running ? (
          <button
            className="soft"
            disabled={stopping}
            onClick={() => {
              stop.current = true;
              halt(true);
            }}
          >
            {stopping ? '当前歌曲处理完即停' : '停止'}
          </button>
        ) : (
          <button
            className="primary"
            disabled={!todo.length}
            onClick={() => start(todo)}
          >
            {exporting ? '导出文件' : '开始补全'} · {todo.length} 首
          </button>
        )}
      </div>
      {status && (
        <div className="report" role="status">
          <div>
            {status.done} / {status.total}　{status.title}
          </div>
          <progress value={status.done} max={status.total} />
          <small>
            已存歌词 {status.lyrics} 首 · 封面 {status.cover} 首 · 未匹配{' '}
            {status.none} 项 · 异常 {status.error} 项
            {running && ' · 关闭将停止后续任务'}
          </small>
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      <div className="gapList" key={focus}>
        {!gaps && !error && <p>正在核对已入库的 {own.length} 首歌曲…</p>}
        {gaps && !visible.length && (
          <p>
            {term
              ? '没有符合筛选的歌曲'
              : exporting
                ? '已有缓存均已导出'
                : '当前没有缺项'}
          </p>
        )}
        {visible.map((g) => {
          const t = rows.get(g.id);
          return (
            <div key={g.id} className="gapRow" {...now.props(t)}>
              <Cover song={t} />
              <div className="meta">
                <strong title={t.title}>
                  {!!now.match(t) && <PlaybackMark compact />}
                  {t.title}
                </strong>
                <small>{t.artist}</small>
              </div>
              {g.error ? (
                <small>{g.error}</small>
              ) : (
                <>
                  <div className="missing">
                    {['lyrics', 'cover'].map((k) => {
                      const need = exporting ? g.exports.includes(k) : g[k];
                      const type = k === 'lyrics' ? '歌词' : '封面';
                      const outcome = names[outcomes[g.id]?.[k]];
                      if (!need) return null;
                      return (
                        <button
                          className={outcome ? 'attention' : ''}
                          key={k}
                          disabled={running}
                          title={(exporting ? '导出' : '手动匹配') + type}
                          onClick={() =>
                            exporting
                              ? start([{ id: g.id, [k]: true }])
                              : open(g.id, k)
                          }
                        >
                          {exporting ? '导出' : '缺'}
                          {type}
                          {outcome && <small>{outcome}</small>}
                        </button>
                      );
                    })}
                  </div>
                  <Icon
                    label={
                      (exporting ? '单首导出' : '单首重试') + ' · ' + t.title
                    }
                    icon={exporting ? Download : RefreshCw}
                    disabled={running}
                    size={16}
                    onClick={() => start([build(g, focus)])}
                  />
                </>
              )}
            </div>
          );
        })}
      </div>
      <small className="gapNote">
        {exporting
          ? '待导出按歌曲计数，已保存的同一份文件不会重复导出。'
          : '点缺项手动选择，点右侧刷新图标单首重试。只处理当前筛选结果。'}
      </small>
    </div>
  );
}

// Search rows need independent playback and artist controls, never nested buttons.
