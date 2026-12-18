import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import { LibraryTools } from './LibraryTools.jsx';
import CleanupPanel from './CleanupPanel.jsx';
import { standardName } from '../../shared/library/filename.mjs';
import React, { useState, useRef, useEffect } from 'react';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  CopyCheck,
  PenLine,
  Check,
  FilePenLine,
  FileSearch,
  Sparkles,
  Globe,
  AudioLines,
  Undo2,
} from 'lucide-react';
const missing = (t) =>
  t.artist === '未知歌手' || t.album === '未知专辑' || /^\d{5,}$/.test(t.title);
const fields = ['title', 'artist', 'album'],
  labels = ['歌名', '歌手', '专辑'];
const summary = (t) => [t.title, t.artist, t.album].filter(Boolean).join(' · ');
const matchLabel = (v) =>
  v.delta == null
    ? '无时长信息'
    : v.delta === 0
      ? '时长一致'
      : '时长相差 ' + v.delta + ' 秒';
import { qualityText } from '../sources/quality-text.mjs';

function defaults(t) {
  const hint = t.suggestion || t;
  return {
    title: hint.title,
    artist: hint.artist === '未知歌手' ? '' : hint.artist,
  };
}
function valuesOf(t) {
  return { title: t.title, artist: t.artist, album: t.album };
}
function withMatch(t, v) {
  return {
    ...valuesOf(t),
    title: v.title,
    artist: v.artist,
    album: v.album || t.album,
  };
}
const privacy =
  '查询只发送歌名和歌手到 Deezer、MusicBrainz、VocaDB 和 LRCLIB。只有数字编号且歌手未知时，按编号查网易云公开歌曲页。不会上传音频。';
export function Organizer({
  refresh,
  act,
  own,
  initial,
  request,
  replace,
  say,
  Cover,
  clock,
}) {
  const [report, setReport] = useState(null);
  const now = useNowPlaying();
  const [marked, mark] = useState(new Set());
  const [scope, setScope] = useState('全部异常');
  const [syncFiles, setSyncFiles] = useState(true);
  const [problems, setProblems] = useState([]);
  const [mode, page] = useState(initial ? 'single' : 'list'),
    [focus, choose] = useState(initial?.id);
  const [tab, filter] = useState('全部'),
    [term, find] = useState(''),
    [selected, setSelected] = useState(initial ? [initial.id] : []);
  const [draft, write] = useState(initial ? valuesOf(initial) : {}),
    [lookup, query] = useState(initial ? defaults(initial) : {});
  const [matches, show] = useState(null),
    [busy, spin] = useState(''),
    [error, warn] = useState(''),
    [notice, notify] = useState('');
  const [groups, group] = useState(null),
    [plan, preview] = useState(null),
    [staged, stage] = useState([]);
  const [inspecting, status] = useState('读取音质中'),
    [bad, unreadable] = useState([]);
  const stop = useRef(false),
    live = useRef(true),
    scroll = useRef(null);
  const api = (body) => request('/catalog', body);
  const byId = new Map(own.map((t) => [t.id, t]));
  const current = byId.get(focus);
  const checked = new Set(selected),
    picked = selected.map((id) => byId.get(id)).filter(Boolean);
  const duplicate = new Map();
  groups?.forEach((g, i) =>
    g.ids.forEach((id) => {
      if (!duplicate.has(id)) duplicate.set(id, { ...g, n: i + 1 });
    }),
  );
  const options = {
    全部: own,
    信息不全: own.filter(missing),
    已修改: own.filter((t) => t.modified),
    重复歌曲: Array.from(duplicate.keys(), (id) => byId.get(id)).filter(
      Boolean,
    ),
  };
  const visible = options[tab].filter((t) =>
    (summary(t) + ' ' + t.relative)
      .toLowerCase()
      .includes(term.trim().toLowerCase()),
  );
  const all = visible.length > 0 && visible.every((t) => checked.has(t.id));
  useEffect(() => {
    live.current = true;
    const items = initial ? [initial] : own;
    (async () => {
      try {
        const errors = [];
        for (let n = 0; n < items.length && live.current; n += 12) {
          status('读取音质 ' + n + ' / ' + items.length);
          const data = await api({
            op: 'inspect',
            ids: items.slice(n, n + 12).map((t) => t.id),
          });
          if (!live.current) return;
          replace(data.tracks);
          errors.push(...data.errors);
          if (initial && data.tracks[0]) query(defaults(data.tracks[0]));
        }
        if (live.current) unreadable(errors);
      } catch (e) {
        if (live.current) warn(e.message);
      } finally {
        if (live.current) status('');
      }
    })();
    return () => {
      live.current = false;
      stop.current = true;
    };
  }, []);
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
  }, [mode, tab, term]);
  function go(next) {
    if (next === 'list') setReport(null);
    setProblems([]);
    warn('');
    notify('');
    show(null);
    page(next);
  }
  function single(t) {
    choose(t.id);
    query(defaults(t));
    write(valuesOf(t));
    go('single');
  }
  function changeTab(k) {
    setProblems([]);
    filter(k);
    find('');
    setSelected([]);
    warn('');
    notify('');
  }
  function toggle(id) {
    setSelected(
      checked.has(id) ? selected.filter((k) => k !== id) : [...selected, id],
    );
  }
  async function perform(title, fn) {
    if (busy) return;
    spin(title);
    warn('');
    notify('');
    try {
      await fn();
    } catch (e) {
      warn(e.message);
    } finally {
      spin('');
    }
  }
  function commit(changes, cleanTags) {
    const cleaning = typeof cleanTags === 'boolean';
    return perform(cleaning ? '正在清洗选中信息' : '保存中', async () => {
      const sync = cleaning
        ? cleanTags
        : syncFiles && !changes.some((x) => x.reset);
      const data = await api(
        cleaning
          ? { op: 'cleanup', changes, syncTags: sync }
          : { op: 'edit', changes, syncFiles: sync },
      );
      replace(data.tracks);
      setSelected([]);
      group(null);
      filter('全部');
      go('list');
      find('');
      const issues = data.issues || [];
      const failed = issues.filter((x) => !x.saved);
      setSelected(failed.map((x) => x.id));
      setProblems(issues);
      const message = cleaning
        ? '已清洗 ' +
          data.tracks.length +
          ' 首歌曲' +
          (!sync ? '，仅更新曲库' : '') +
          (issues.length ? ' · ' + issues.length + ' 首需检查' : '')
        : sync
          ? (data.tracks.length === 1
              ? '已保存 ' + data.tracks[0].filename
              : '已保存 ' + data.tracks.length + ' 首歌曲') +
            (failed.length ? '，另有 ' + failed.length + ' 首未保存' : '')
          : '仅更新了曲库中的 ' + data.tracks.length + ' 首歌曲';
      notify(message);
      say(message);
    });
  }
  function edit(t, values, reset = false) {
    return { id: t.id, revision: t.revision, values, reset };
  }
  function detect() {
    return perform('正在比对本地文件', async () => {
      const data = await api({ op: 'duplicates', ids: own.map((t) => t.id) });
      group(data.groups);
      changeTab('重复歌曲');
      notify(
        '完全相同 ' +
          data.groups.filter((g) => g.type === 'exact').length +
          ' 组 · 信息相似 ' +
          data.groups.filter((g) => g.type === 'similar').length +
          ' 组' +
          (data.errors.length
            ? ' · ' + data.errors.length + ' 首未能读取'
            : '') +
          '。仅列出结果，未删除文件。',
      );
    });
  }
  function identify() {
    return perform('在线识别中', async () => {
      show(null);
      const r = await api({ op: 'identify', id: focus, ...lookup });
      show(r.rows);
      if (r.failed.length) notify('部分来源暂不可用，已显示其余结果');
    });
  }
  function batch() {
    const data = picked.map((t) => ({ t, values: valuesOf(t), use: false }));
    stage(data);
    go('batch');
    write({ artist: '', album: '' });
  }
  async function matchMany() {
    stop.current = false;
    return perform('批量识别中', async () => {
      const jobs = staged.filter((x) => !x.use);
      for (let i = 0; i < jobs.length && !stop.current; i++) {
        const t = jobs[i].t;
        spin('在线识别 ' + (i + 1) + ' / ' + jobs.length);
        let candidate, reason;
        try {
          const r = await api({ op: 'identify', id: t.id, ...defaults(t) });
          candidate = r.rows[0];
          if (!candidate) reason = '未找到候选';
        } catch {
          reason = '来源暂不可用';
        }
        if (!live.current) return;
        stage((old) =>
          old.map((x) =>
            x.t.id !== t.id
              ? x
              : {
                  ...x,
                  reason,
                  candidate,
                  values: candidate ? withMatch(t, candidate) : valuesOf(t),
                  use: !!candidate?.exact,
                },
          ),
        );
      }
      notify('已勾选高匹配结果。请核对后再保存，未勾选的歌曲不会修改。');
    });
  }
  function audit() {
    return perform('正在检查全库文件名', async () => {
      const data = await api({ op: 'auditNames' });
      if (!live.current) return;
      mark(new Set());
      setScope('全部异常');
      setReport(data);
      go('audit');
      scroll.current?.scrollTo(0, 0);
    });
  }
  function rename() {
    return perform('生成预览中', async () => {
      const result = await api({
        op: 'preview',
        ids: report ? [...marked] : selected,
        fromAudit: !!report,
      });
      result.items = result.items.map((x) => ({
        ...x,
        previous: byId.get(x.id)?.relative,
      }));
      preview(result);
      go('rename');
    });
  }
  function execute() {
    return perform('正在更新文件名', async () => {
      const result = await api({ op: 'apply', token: plan.token });
      replace(result.tracks);
      preview({ ...plan, finished: true, issues: result.issues });
      setSelected([]);
      notify(
        '已重命名 ' +
          result.tracks.length +
          ' 首 · 跳过或需检查 ' +
          result.issues.length +
          ' 首',
      );
    });
  }
  const backToReport =
    report && mode !== 'audit' && !(mode === 'rename' && plan?.finished);
  const back = (
    <button
      className="orgBack"
      disabled={!!busy}
      onClick={() => go(backToReport ? 'audit' : 'list')}
    >
      <ChevronLeft size={16} />
      {backToReport ? '返回检查结果' : '返回列表'}
    </button>
  );
  const hints = <div className="orgHint">{privacy}</div>;
  const change = (id, patch) =>
    stage((old) => old.map((x) => (x.t.id === id ? { ...x, ...patch } : x)));
  const stagedCount = staged.filter((x) => x.use).length;
  const ready = plan?.items.filter((i) => !i.error).length || 0;
  function fieldsFor(obj, update, from = 0) {
    return (
      <div className="orgFields">
        {fields.slice(from).map((k, i) => (
          <label key={k}>
            {labels[i + from]}
            <input
              maxLength={240}
              value={obj[k] || ''}
              disabled={!!busy}
              placeholder={from ? '留空则保持原值' : labels[i + from]}
              onChange={(e) => update({ ...obj, [k]: e.target.value })}
            />
          </label>
        ))}
      </div>
    );
  }
  function fileOption(single) {
    let hint = '只更新 KingMusic 曲库';
    if (syncFiles) {
      hint = '关联歌词、译文和封面会一起改名。写入标签前会备份音频。';
      if (single) {
        try {
          const ext = current.filename.slice(current.filename.lastIndexOf('.'));
          hint = standardName(draft) + ext + ' · ' + hint;
        } catch (err) {
          hint = err.message + '，也可取消同步，仅保存到曲库。';
        }
      }
    }
    return (
      <div className="orgSync">
        <label>
          <input
            type="checkbox"
            checked={syncFiles}
            disabled={!!busy}
            onChange={(e) => setSyncFiles(e.target.checked)}
          />
          同步文件名和歌曲标签（MP3 / FLAC）
        </label>
        <small>{hint}</small>
      </div>
    );
  }
  return (
    <div className="organizer">
      {mode !== 'list' && (
        <div className="orgSub">
          {back}
          <b>
            {
              {
                single: '编辑歌曲',
                batch: '批量修正',
                rename: '文件名预览',
                audit: '全库文件名检查',
                cleanup: '智能清洗',
              }[mode]
            }
          </b>
        </div>
      )}
      {error && <div role="alert">{error}</div>}
      {notice && (
        <div className="orgNotice" role="status">
          {notice}
        </div>
      )}
      {problems.length > 0 && (
        <details className="orgIssues" open>
          <summary>{problems.length} 首歌曲需要检查</summary>
          {problems.map((x) => (
            <div key={x.id}>
              {x.filename} · {x.error}
            </div>
          ))}
        </details>
      )}
      {busy && (
        <div className="orgBusy">
          <AudioLines size={17} />
          {busy}
          {mode === 'batch' && busy.startsWith('在线识别') && (
            <button
              onClick={() => {
                stop.current = true;
              }}
            >
              停止识别
            </button>
          )}
        </div>
      )}
      {mode === 'list' && (
        <>
          <LibraryTools
            review={(a, b) => {
              single(a);
              write(withMatch(a, b));
              setSyncFiles(false);
              notify(
                '声纹相似不保证版本相同。请核对信息后保存，默认只更新曲库。',
              );
            }}
            own={own}
            ids={selected}
            disabled={!!busy}
            request={request}
            refresh={refresh}
            act={act}
          />
          <div className="orgTabs">
            {Object.entries(options).map(([k, l]) => (
              <button
                key={k}
                aria-pressed={tab === k}
                disabled={!!busy || (k === '重复歌曲' && !!inspecting)}
                onClick={() =>
                  k === '重复歌曲' && !groups ? detect() : changeTab(k)
                }
              >
                {k}
                <span>{k === '重复歌曲' && !groups ? '查重' : l.length}</span>
              </button>
            ))}
          </div>
          <div className="orgSearch">
            <label>
              <Search size={16} />
              <input
                placeholder="搜索歌名、歌手、专辑或文件名"
                value={term}
                onChange={(e) => {
                  find(e.target.value);
                  setSelected([]);
                }}
              />
            </label>
            <button
              className="soft"
              disabled={!!busy || !own.length}
              onClick={() => go('cleanup')}
              title="检查全库歌名、歌手与专辑中的网站广告和多余字符"
            >
              <Sparkles size={16} />
              智能清洗
            </button>
            <button
              className="soft"
              disabled={!!busy || !own.length}
              onClick={audit}
              title="检查全部已入库歌曲的文件名"
            >
              <FileSearch size={16} />
              检查文件名
            </button>
            <button
              className="soft"
              disabled={!!busy || !!inspecting || !own.length}
              onClick={detect}
            >
              <CopyCheck size={16} />
              {groups ? '重新查重' : '检测重复'}
            </button>
          </div>
          <div className="orgHead">
            <label>
              <input
                type="checkbox"
                checked={all}
                disabled={!!busy || !visible.length}
                onChange={() =>
                  setSelected(all ? [] : visible.map((t) => t.id))
                }
              />
              全选当前 {visible.length} 首
            </label>
            <span>
              {inspecting ||
                (bad.length
                  ? '有 ' + bad.length + ' 首无法读取音质'
                  : '只读取已入库的歌曲')}
            </span>
          </div>
          <div className="orgSongs" ref={scroll}>
            {!visible.length && (
              <p>
                {tab === '重复歌曲' && !term
                  ? '未发现重复歌曲'
                  : '没有符合条件的歌曲'}
              </p>
            )}
            {visible.map((t) => {
              const d = duplicate.get(t.id);
              return (
                <div
                  {...now.props(t)}
                  className={'orgRow ' + (checked.has(t.id) ? 'picked' : '')}
                  key={t.id}
                >
                  <input
                    type="checkbox"
                    aria-label={'选择 ' + t.title}
                    disabled={!!busy}
                    checked={checked.has(t.id)}
                    onChange={() => toggle(t.id)}
                  />
                  <button
                    onClick={() => single(t)}
                    disabled={!!busy}
                    title={t.relative}
                  >
                    <Cover song={t} />
                    <div className="meta">
                      <strong>
                        {!!now.match(t) && <PlaybackMark compact />}
                        {t.title}
                      </strong>
                      <small>
                        {t.artist} · {t.album}
                      </small>
                      {tab === '重复歌曲' && <small>{t.relative}</small>}
                    </div>
                    <div className="orgSpec">
                      <span>
                        {tab === '重复歌曲' && d
                          ? '第 ' +
                            d.n +
                            ' 组 · ' +
                            (d.type === 'exact' ? '完全相同' : '可能重复')
                          : t.modified
                            ? '已修改'
                            : missing(t)
                              ? '信息不全'
                              : clock(t.duration)}
                      </span>
                      <small>{qualityText(t)}</small>
                    </div>
                    <ChevronRight size={15} />
                  </button>
                </div>
              );
            })}
          </div>
          <div className="orgFoot">
            <span>已选 {selected.length} 首</span>
            <button
              className="soft"
              disabled={!!busy || !!inspecting || !selected.length}
              onClick={rename}
            >
              <FilePenLine size={16} />
              规范文件名
            </button>
            <button
              className="primary"
              disabled={!!busy || !!inspecting || !selected.length}
              onClick={batch}
            >
              <PenLine size={16} />
              批量修正
            </button>
          </div>
        </>
      )}

      {mode === 'single' && current && (
        <>
          <div className="orgTrack">
            <Cover song={current} />
            <div className="meta">
              <strong title={current.relative}>{current.relative}</strong>
              <small>
                {clock(current.duration)} · {qualityText(current, true)}
              </small>
            </div>
          </div>
          {fieldsFor(draft, write)}
          {fileOption(true)}
          <div className="lookupTitle">在线识别</div>
          <form
            className="orgLookup"
            onSubmit={(e) => {
              e.preventDefault();
              identify();
            }}
          >
            <input
              aria-label="识别歌名"
              value={lookup.title}
              disabled={!!busy}
              placeholder="歌名或网易云编号"
              required
              maxLength={160}
              onChange={(e) => query({ ...lookup, title: e.target.value })}
            />
            <input
              aria-label="识别歌手"
              value={lookup.artist}
              disabled={!!busy}
              placeholder="歌手（可选）"
              maxLength={160}
              onChange={(e) => query({ ...lookup, artist: e.target.value })}
            />
            <button className="soft" disabled={!!busy}>
              <Globe size={15} />
              在线识别
            </button>
          </form>
          {hints}
          {matches && (
            <div className="orgMatches">
              {!matches.length && (
                <p>未找到候选。可简化歌名，或手动填写上方信息。</p>
              )}
              {matches.map((v, i) => (
                <div key={i}>
                  <div className="meta">
                    <strong title={summary(v)}>{summary(v)}</strong>
                    <small>
                      {v.source} · {matchLabel(v)}
                      {v.exact ? ' · 高匹配' : ''}
                    </small>
                  </div>
                  <button
                    disabled={!!busy}
                    onClick={() => {
                      write(withMatch(current, v));
                      notify('已填入候选，确认后点击保存');
                      show(null);
                    }}
                  >
                    填入
                    <ChevronRight size={15} />
                  </button>
                </div>
              ))}
            </div>
          )}
          <div className="orgFoot">
            {current.modified && (
              <button
                className="restoreInfo"
                disabled={!!busy}
                onClick={() => commit([edit(current, null, true)])}
              >
                <Undo2 size={15} />
                仅还原曲库信息
              </button>
            )}
            <button
              className="primary"
              disabled={!!busy || !draft.title.trim()}
              onClick={() => commit([edit(current, draft)])}
            >
              <Check size={16} />
              保存信息
            </button>
          </div>
        </>
      )}
      {mode === 'batch' && (
        <>
          <BulkReplace staged={staged} stage={stage} disabled={!!busy} />
          <div className="orgBulk">
            {fieldsFor(draft, write, 1)}
            <button
              className="soft"
              disabled={!!busy || (!draft.artist.trim() && !draft.album.trim())}
              onClick={() => {
                const common = Object.fromEntries(
                  Object.entries(draft).filter(([k, v]) => v.trim()),
                );
                stage(
                  staged.map((x) => ({
                    ...x,
                    values: {
                      ...(x.use ? x.values : valuesOf(x.t)),
                      ...common,
                    },
                    use: true,
                    candidate: null,
                    reason: '统一填入',
                  })),
                );
                notify('已填入本批全部歌曲，保存前可以取消勾选。');
              }}
            >
              统一填入
            </button>
          </div>
          <div className="orgBulk">
            <div>{hints}</div>
            <button
              className="soft"
              disabled={!!busy || stagedCount === staged.length}
              onClick={matchMany}
            >
              <Globe size={15} />
              识别未勾选歌曲
            </button>
          </div>
          <div className="orgStaged" ref={scroll}>
            {staged.map((x) => (
              <div key={x.t.id}>
                <label>
                  <input
                    type="checkbox"
                    checked={x.use}
                    disabled={!!busy}
                    onChange={() => change(x.t.id, { use: !x.use })}
                  />
                  <span title={summary(x.t)}>{summary(x.t)}</span>
                  <small>
                    {x.candidate
                      ? x.candidate.source + ' · ' + matchLabel(x.candidate)
                      : x.reason || '待核对'}
                  </small>
                </label>
                {fieldsFor(x.values, (values) =>
                  change(x.t.id, { values, use: true }),
                )}
              </div>
            ))}
          </div>
          <div className="orgFoot">
            {fileOption(false)}
            <button
              className="primary"
              disabled={
                !!busy ||
                !stagedCount ||
                staged.some((x) => x.use && !x.values.title.trim())
              }
              onClick={() =>
                commit(
                  staged.filter((x) => x.use).map((x) => edit(x.t, x.values)),
                )
              }
            >
              保存 {stagedCount} 首
            </button>
          </div>
        </>
      )}
      {mode === 'cleanup' && (
        <CleanupPanel own={own} busy={busy} save={commit} />
      )}
      {mode === 'audit' && report && (
        <NameReport
          {...{
            report,
            marked,
            mark,
            scope,
            setScope,
            scroll,
            busy,
            rename,
            audit,
            byId,
            single,
          }}
        />
      )}
      {mode === 'rename' && plan && (
        <>
          <div className="orgHint">
            按「歌手 -
            歌名」在原目录改名，同时更新同名歌词、译文与封面。遇到冲突会跳过。收藏、歌单和播放记录保留。
          </div>
          <div className="orgStaged" ref={scroll}>
            {plan.items.map((x) => {
              const issue =
                plan.issues?.find((y) => y.id === x.id)?.error || x.error;
              return (
                <div key={x.id}>
                  <strong>{x.previous}</strong>
                  {issue ? (
                    <small className="orgSkip">跳过或需检查 · {issue}</small>
                  ) : (
                    <>
                      <div className="orgTarget">
                        {plan.finished ? '已改为' : '将改为'}　{x.pairs[0].to}
                      </div>
                      {x.pairs.length > 1 && (
                        <details>
                          <summary>关联文件 {x.pairs.length - 1} 个</summary>
                          {x.pairs.slice(1).map((p) => (
                            <small key={p.from}>
                              {p.from} → {p.to}
                            </small>
                          ))}
                        </details>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <div className="orgFoot">
            <span>{plan.finished ? '处理完成' : '预览有效期 5 分钟'}</span>
            {plan.finished && report && (
              <button className="soft" disabled={!!busy} onClick={audit}>
                重新检查
              </button>
            )}
            {plan.finished ? (
              <button className="primary" onClick={() => go('list')}>
                完成
              </button>
            ) : (
              <button
                className="primary"
                disabled={!!busy || !ready}
                onClick={execute}
              >
                确认重命名 {ready} 首
              </button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

function NameReport({
  report,
  marked,
  mark,
  scope,
  setScope,
  scroll,
  busy,
  rename,
  audit,
  byId,
  single,
}) {
  const { total, matched, items } = report;
  const eligible = items.filter((x) => !x.error);
  const groups = {
    全部异常: items,
    可修复: eligible,
    需核对: items.filter((x) => x.error),
  };
  const rows = groups[scope];
  const all = eligible.length > 0 && marked.size === eligible.length;
  function toggle(id) {
    const next = new Set(marked);
    if (!next.delete(id)) next.add(id);
    mark(next);
  }
  return (
    <>
      <div className="orgAuditSummary">
        <div>
          <strong>已检查 {total} 首</strong>
          <span>{matched} 首文件名与曲库一致</span>
        </div>
        <button className="soft" disabled={!!busy} onClick={audit}>
          <FileSearch size={15} />
          重新检查
        </button>
      </div>
      {!items.length ? (
        <div className="orgAuditEmpty">
          <CopyCheck size={26} />
          全部匹配，无需修复
        </div>
      ) : (
        <>
          <div className="orgTabs">
            {Object.entries(groups).map(([key, list]) => (
              <button
                key={key}
                aria-pressed={scope === key}
                disabled={!!busy}
                onClick={() => {
                  setScope(key);
                  scroll.current?.scrollTo(0, 0);
                }}
              >
                {key}
                <span>{list.length}</span>
              </button>
            ))}
          </div>
          <div className="orgAuditTools">
            {scope !== '需核对' && eligible.length > 0 && (
              <label>
                <input
                  type="checkbox"
                  checked={all}
                  ref={(el) => {
                    if (el) el.indeterminate = marked.size > 0 && !all;
                  }}
                  disabled={!!busy}
                  onChange={() =>
                    mark(all ? new Set() : new Set(eligible.map((x) => x.id)))
                  }
                />
                全选可修复项
              </label>
            )}
            <span>
              {scope === '需核对'
                ? '这些歌曲不会批量改名，可逐首核对信息。'
                : '按「歌手 - 歌名」核对，仅修改文件名。'}
            </span>
          </div>
          <div className="orgStaged orgAuditRows" ref={scroll}>
            {!rows.length && (
              <div className="orgAuditEmpty">没有{scope}的歌曲</div>
            )}
            {rows.map((x) => (
              <div key={x.id} className={marked.has(x.id) ? 'chosen' : ''}>
                <label>
                  <input
                    type="checkbox"
                    disabled={!!busy || !!x.error}
                    checked={marked.has(x.id)}
                    aria-label={'选择 ' + x.from}
                    onChange={() => toggle(x.id)}
                  />
                  <span title={x.artist + ' - ' + x.title}>
                    {x.artist} · {x.title}
                  </span>
                </label>
                {byId.has(x.id) && (
                  <button
                    className="orgBack"
                    disabled={!!busy}
                    onClick={() => single(byId.get(x.id))}
                    aria-label={'编辑 ' + x.title}
                  >
                    <PenLine size={13} />
                    编辑
                  </button>
                )}
                <div className="orgAuditFile">
                  <small>当前　{x.from}</small>
                  {x.to && x.to !== byId.get(x.id)?.filename && (
                    <small className={x.error ? '' : 'orgSuggested'}>
                      {x.error ? '曲库' : '建议'}　{x.to}
                      {x.associated > 0 &&
                        '　· 另有 ' + x.associated + ' 个关联文件'}
                    </small>
                  )}
                  {x.error && <small className="orgSkip">{x.error}</small>}
                </div>
              </div>
            ))}
          </div>
          <div className="orgFoot">
            <span>已选 {marked.size} 首 · 确认前不会改名</span>
            <button
              className="primary"
              disabled={!!busy || !marked.size}
              onClick={rename}
            >
              预览修复 {marked.size} 首<ChevronRight size={16} />
            </button>
          </div>
        </>
      )}
    </>
  );
}

function BulkReplace({ staged, stage, disabled }) {
  const [field, select] = useState('title'),
    [before, find] = useState(''),
    [after, replace] = useState('');
  const rows = staged.map((x) => {
    const old = x.use ? x.values : valuesOf(x.t);
    const v = String(old[field] || '');
    if (!before || before === after || !v.includes(before)) return x;
    const next = v.split(before).join(after).trim();
    if (!next || next.length > 120) return x;
    return {
      ...x,
      use: true,
      values: { ...old, [field]: next },
      candidate: null,
      reason: '批量替换',
    };
  });
  const count = rows.filter((x, i) => x !== staged[i]).length;
  return (
    <details className="kmDeep">
      <summary>查找与替换标签</summary>
      <div className="kmTools">
        <select
          aria-label="标签字段"
          value={field}
          onChange={(e) => select(e.target.value)}
        >
          <option value="title">歌名</option>
          <option value="artist">歌手</option>
          <option value="album">专辑</option>
        </select>
        <input
          placeholder="查找文字"
          value={before}
          onChange={(e) => find(e.target.value)}
        />
        <input
          placeholder="替换为"
          value={after}
          onChange={(e) => replace(e.target.value)}
        />
        <button
          className="soft"
          disabled={!count || disabled}
          onClick={() => {
            stage(rows);
            find('');
          }}
        >
          加入预览 · {count} 首
        </button>
      </div>
      <p>只修改下方预览，保留之前的勾选。替换后为空或过长的标签会跳过。</p>
    </details>
  );
}
