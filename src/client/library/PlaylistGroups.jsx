import React, { useState, useRef, useEffect } from 'react';
import { Folder, ChevronDown } from 'lucide-react';
import { request } from '../state/client.mjs';
import { readPref, remember } from '../../shared/playback/playback.mjs';
import { playlistLink } from '../../shared/library/playlist-link.mjs';

export function ListGroups({ lists, children }) {
  const [closed, toggle] = useState(() => readPref('closedFolders', []));
  const groups = new Map(),
    root = [];
  for (const l of lists) {
    if (l.pinned || !l.folder) {
      root.push(l);
      continue;
    }
    if (!groups.has(l.folder)) groups.set(l.folder, []);
    groups.get(l.folder).push(l);
  }
  return (
    <>
      {root
        .sort((a, b) => Number(!!b.pinned) - Number(!!a.pinned))
        .map(children)}
      {[...groups]
        .sort(([a], [b]) => a.localeCompare(b, 'zh'))
        .map(([name, rows]) => {
          const folded = closed.includes(name);
          return (
            <React.Fragment key={'group-' + name}>
              <button
                className="kmFolder"
                title={name}
                aria-expanded={!folded}
                aria-label={'文件夹 ' + name}
                onClick={() => {
                  const next = folded
                    ? closed.filter((n) => n !== name)
                    : closed.concat(name);
                  toggle(next);
                  remember('closedFolders', next);
                }}
              >
                <Folder size={16} />
                <span>{name}</span>
                <small>{rows.length}</small>
                <ChevronDown size={14} />
              </button>
              {!folded && rows.map(children)}
            </React.Fragment>
          );
        })}
    </>
  );
}

export function ManageLists({ lists, act }) {
  const [selected, choose] = useState([]),
    [folder, write] = useState(''),
    [busy, spin] = useState(false),
    [message, show] = useState('');
  const folders = [...new Set(lists.map((l) => l.folder).filter(Boolean))];
  async function move(target) {
    spin(true);
    let n = 0;
    try {
      for (const l of lists.filter((x) => selected.includes(x.id))) {
        if (
          l.folder !== target &&
          !(await act('revise', null, {
            listId: l.id,
            base: l.ids,
            folder: target,
          }))
        )
          break;
        n++;
        choose((prev) => prev.filter((id) => id !== l.id));
      }
      show(
        '已整理 ' +
          n +
          ' 个歌单' +
          (n < selected.length ? '，其余歌单请重试' : ''),
      );
    } finally {
      spin(false);
    }
  }
  return (
    <div className="kmListEdit">
      <div className="kmTools">
        <button
          className="soft"
          disabled={busy}
          onClick={() =>
            choose(
              selected.length === lists.length ? [] : lists.map((l) => l.id),
            )
          }
        >
          {selected.length === lists.length ? '取消全选' : '全选'}
        </button>
        <span>
          已选 {selected.length} / {lists.length}
        </span>
        <input
          maxLength={20}
          aria-label="目标文件夹"
          placeholder="选择或新建文件夹"
          value={folder}
          onChange={(e) => write(e.target.value)}
          list="kmFolders"
        />
        <datalist id="kmFolders">
          {folders.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
        <button
          className="primary"
          disabled={busy || !folder.trim() || !selected.length}
          onClick={() => move(folder.trim())}
        >
          移入文件夹
        </button>
        <button
          className="soft"
          disabled={busy || !selected.length}
          onClick={() => move('')}
        >
          移出文件夹
        </button>
      </div>
      <p role="status">
        {message || '置顶歌单会保留在列表顶部。整理只改变歌单分组。'}
      </p>
      <div>
        {lists.map((l) => (
          <label key={l.id}>
            <input
              type="checkbox"
              checked={selected.includes(l.id)}
              disabled={busy}
              onChange={(e) =>
                choose(
                  e.target.checked
                    ? [...selected, l.id]
                    : selected.filter((id) => id !== l.id),
                )
              }
            />
            <span>
              {l.name}
              <small>
                {l.folder || '未分组'} · {l.ids.length} 首
              </small>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

const key = 'listSync';
export function useListSync(lists, byId, act) {
  const [links, set] = useState(() => readPref(key, {})),
    [running, status] = useState([]);
  const live = useRef(),
    jobs = useRef(new Set());
  live.current = { lists, byId, act, links };
  function update(id, value) {
    const next = { ...readPref(key, live.current.links) };
    if (value) next[id] = value;
    else delete next[id];
    live.current.links = next;
    remember(key, next);
    set(next);
  }
  async function run(id, input) {
    const old = live.current.links[id];
    if (jobs.current.has(id) || (!input && !old)) return;
    jobs.current.add(id);
    status([...jobs.current]);
    let url;
    try {
      url = playlistLink(input || old.input);
      const [{ syncTracks }, result] = await Promise.all([
        import('./playlist-files.mjs'),
        request('/playlist-import', { op: 'link', input: url }),
      ]);
      const state = live.current,
        list = state.lists.find((l) => l.id === id);
      if (!list || state.links[id]?.input !== old?.input) return;
      const base = list.ids.map((k) => state.byId.get(k));
      const { rows, seen, added } = syncTracks(base, result.songs, old?.seen);
      if (
        added &&
        !(await state.act('revise', null, {
          listId: id,
          base: list.ids,
          items: rows.map((t) => (t.online ? t : t.id)),
        }))
      )
        throw Error('未能保存，请检查歌单后重试');
      update(id, {
        input: url,
        seen,
        at: Date.now(),
        message:
          '新增 ' +
          added +
          ' 首' +
          (result.total > result.songs.length
            ? ' · 已读取前 ' + result.songs.length + ' 首'
            : ''),
      });
    } catch (e) {
      if (old && live.current.links[id]?.input === old.input)
        update(id, { ...old, failed: Date.now(), message: e.message });
      else throw e;
    } finally {
      jobs.current.delete(id);
      status([...jobs.current]);
    }
  }
  useEffect(() => {
    const check = async () => {
      if (document.hidden) return;
      for (const [id, source] of Object.entries(live.current.links)) {
        if (!live.current.lists.some((l) => l.id === id)) {
          update(id, null);
          continue;
        }
        if (
          Date.now() - (source.failed || source.at || 0) >=
          (source.failed ? 3600000 : 86400000)
        )
          await run(id);
      }
    };
    const refresh = () => {
      live.current.links = readPref(key, {});
      set(live.current.links);
      check();
    };
    const storage = (e) => {
      if (e.key === 'km.' + key) refresh();
    };
    const timer = setInterval(check, 60000 * 15);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('storage', storage);
    check();
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('storage', storage);
    };
  }, []);
  return { links, running, run, stop: (id) => update(id, null) };
}
