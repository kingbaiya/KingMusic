import React, { useMemo, useState, useRef, useEffect } from 'react';
import { Disc3, Folder, Download, UserRound } from 'lucide-react';
import {
  libraryGroups,
  related,
  downloadBatch,
  collectPages,
} from './catalog-views.mjs';
import { readPref, remember } from '../../shared/playback/playback.mjs';
export function LibraryViews({
  all,
  view,
  select,
  setSongs,
  save,
  play,
  search,
}) {
  const [term, edit] = useState(''),
    [limit, more] = useState(24),
    [quality, pick] = useState('all');
  const filtered = useMemo(
    () =>
      all.filter(
        (t) =>
          quality === 'all' ||
          (quality === 'lossless'
            ? t.quality?.lossless
            : quality === 'lossy'
              ? t.quality?.lossless === false
              : quality === 'cover'
                ? !t.cover
                : t.format === quality),
      ),
    [all, quality],
  );
  const groups = useMemo(
    () => (view === 'tracks' ? [] : libraryGroups(filtered, view)),
    [view, filtered],
  );
  const shown = groups.filter((g) =>
    (g.name + ' ' + (g.by || ''))
      .toLowerCase()
      .includes(term.trim().toLowerCase()),
  );
  const [key, open] = useState(null);
  const group = groups.find((g) => g.key === key);
  const Glyph =
    view === 'folders' ? Folder : view === 'artists' ? UserRound : Disc3;
  useEffect(() => {
    setSongs(
      view === 'tracks'
        ? quality === 'all'
          ? null
          : filtered.map((t) => t.id)
        : group
          ? group.tracks.map((t) => t.id)
          : [],
    );
  }, [group, filtered, view, quality]);
  return (
    <div className="kmCatalog">
      <div className="kmTools">
        {Object.entries({
          tracks: '歌曲',
          albums: '专辑墙',
          artists: '歌手墙',
          folders: '文件夹',
          versions: '多版本',
        }).map(([id, label]) => (
          <button
            className="kmPill"
            key={id}
            aria-pressed={view === id}
            onClick={() => {
              open(null);
              edit('');
              select(id);
              more(24);
            }}
          >
            {label}
          </button>
        ))}
        <select
          aria-label="筛选曲库"
          value={quality}
          onChange={(e) => {
            open(null);
            pick(e.target.value);
          }}
        >
          <option value="all">全部格式</option>
          <option value="lossless">无损</option>
          <option value="lossy">有损</option>
          <option value="cover">缺少封面</option>
          {[...new Set(all.map((t) => t.format).filter(Boolean))].map((k) => (
            <option key={k}>{k}</option>
          ))}
        </select>
      </div>
      {view !== 'tracks' &&
        (group ? (
          <>
            <div className="kmTools">
              <button className="soft" onClick={() => open(null)}>
                返回分组
              </button>
              <strong>{group.name}</strong>
              <span>{group.by}</span>
              <button
                className="soft"
                onClick={() => save(group.name.slice(0, 36), group.tracks)}
              >
                存为歌单
              </button>
              {view !== 'folders' && (
                <button className="soft" onClick={() => search(group.name)}>
                  在线查找
                </button>
              )}
            </div>
            {view === 'versions' &&
              group.tracks.map((t, i) => (
                <button
                  key={t.id}
                  className="kmShelfLink"
                  onClick={() => play(t)}
                >
                  {i === 0 ? '优先试听 · ' : ''}
                  {t.format} · {t.quality?.bitrate || '未知'} kbps ·{' '}
                  {t.relative || t.filename}
                </button>
              ))}
          </>
        ) : (
          <>
            <div className="kmTools">
              <input
                aria-label="查找分组"
                placeholder="查找分组"
                value={term}
                onChange={(e) => edit(e.target.value)}
              />
              <span>{shown.length} 组</span>
              {view === 'versions' && shown.length > 0 && (
                <button
                  className="soft"
                  onClick={() =>
                    save(
                      '高音质候选',
                      shown.slice(0, 500).map((g) => g.tracks[0]),
                    )
                  }
                >
                  收藏优先版本
                </button>
              )}
            </div>
            {view === 'versions' && (
              <p>
                同名同歌手的文件按无损标记和码率排列。收藏只新建候选歌单，不修改文件。不同录音请先试听。
              </p>
            )}
            <div className={'kmCrates ' + view}>
              {shown.slice(0, limit).map((g) => (
                <button key={g.key} onClick={() => open(g.key)}>
                  {g.art ? (
                    <img alt="" src={g.art} loading="lazy" />
                  ) : (
                    <i>
                      <Glyph size={34} />
                    </i>
                  )}
                  <strong title={g.name}>{g.name}</strong>
                  <small>
                    {g.by ? g.by + ' · ' : ''}
                    {g.tracks.length} 首
                  </small>
                </button>
              ))}
            </div>
            {shown.length > limit && (
              <button className="soft" onClick={() => more(limit + 48)}>
                加载更多分组
              </button>
            )}
          </>
        ))}
    </div>
  );
}
export function BatchButton({
  songs,
  enqueue,
  label = '下载歌单',
  body,
  data,
  request,
}) {
  const [busy, set] = useState(false),
    [note, info] = useState(''),
    ctl = useRef(null);
  useEffect(() => () => ctl.current?.abort(), []);
  if (!enqueue || !songs?.some((s) => s.online)) return null;
  async function load() {
    if (busy) return;
    const controller = new AbortController();
    ctl.current = controller;
    set(true);
    try {
      const all = body
        ? await collectPages(data, body, request, controller.signal)
        : songs;
      const batch = downloadBatch(all).slice(0, 500);
      if (!batch.length) throw Error('没有受支持的在线下载来源');
      if (!controller.signal.aborted) enqueue(batch, all.length - batch.length);
    } catch (e) {
      info(e.message);
    } finally {
      set(false);
    }
  }
  return (
    <>
      <button
        className="soft"
        disabled={busy}
        onClick={load}
        title="仅保存平台允许下载的歌曲，每批最多 500 首"
      >
        <Download size={15} />
        {busy ? '读取曲目…' : label}
      </button>
      {note && <span role="status">{note}</span>}
    </>
  );
}
export function RelatedArtists({ name, top, collections, detail }) {
  const people = useMemo(
    () => related(name, [top, ...collections]),
    [name, top, collections],
  );
  return (
    <div className="kmTools">
      <span>关联歌手</span>
      {people.length ? (
        people.map((n) => (
          <button
            key={n}
            className="kmPill"
            onClick={() => detail({ op: 'lookup', name: n })}
          >
            {n}
          </button>
        ))
      ) : (
        <small>还没有共同作品或歌单</small>
      )}
    </div>
  );
}
export function ArchiveAlbum({ body, data }) {
  const [saved, set] = useState(() => readPref('savedAlbums', []));
  const item = {
    op: 'album',
    id: body.id,
    key: body.key || 'netease',
    name: data.name,
    cover: body.cover || data.cover,
    by: body.by,
  };
  const same = (x) => x.id === item.id && x.key === item.key;
  const active = saved.some(same);
  return (
    <button
      className="soft"
      aria-pressed={active}
      onClick={() => {
        const next = active
          ? saved.filter((x) => !same(x))
          : [item, ...saved].slice(0, 500);
        remember('savedAlbums', next);
        set(next);
      }}
    >
      {active ? '已收藏专辑' : '收藏专辑'}
    </button>
  );
}
export function MusicLanes({ categories, choose, detail }) {
  const [saved, set] = useState(() =>
    readPref('genres', ['流行', '民谣', '轻音乐']),
  );
  const [edit, toggle] = useState(false);
  return (
    <div className="kmLanes">
      <div className="kmTools">
        <strong>常听流派与场景</strong>
        {!edit &&
          saved.map((n) => (
            <button key={n} className="kmPill" onClick={() => choose(n)}>
              {n}
            </button>
          ))}
        <button className="soft" onClick={() => toggle(!edit)}>
          {edit ? '完成选择' : '编辑偏好'}
        </button>
      </div>
      {edit && (
        <div className="kmTools">
          {categories.slice(1).map((n) => (
            <button
              className="kmPill"
              key={n}
              aria-pressed={saved.includes(n)}
              onClick={() => {
                const next = saved.includes(n)
                  ? saved.filter((x) => x !== n)
                  : [...saved, n];
                remember('genres', next);
                set(next);
              }}
            >
              {n}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
