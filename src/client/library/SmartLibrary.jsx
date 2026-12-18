import React, { useState, useMemo } from 'react';
import {
  Play,
  Tags,
  BookmarkPlus,
  Download,
  Trash2,
  SlidersHorizontal,
} from 'lucide-react';
import { readPref } from '../../shared/playback/playback.mjs';
import {
  blankRule,
  kinds,
  sorts,
  safeRule,
  readSmartBackup,
  selectSmart,
  changeTag,
} from '../discovery/curation.mjs';
import { exportFile } from '../settings/preferences.mjs';
function store(key, value) {
  try {
    localStorage.setItem('km.' + key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}
export function SmartLibrary({ own, db, play, save, say, rows, tags, onTags }) {
  const [sets, setLists] = useState(() => readPref('rules', []));
  const [rule, set] = useState(blankRule),
    [name, rename] = useState(''),
    [tag, type] = useState('');
  const [selected, pick] = useState(null),
    [confirm, ask] = useState(false),
    [saving, savingTo] = useState(false);
  const update = (key, val) => {
    set((old) => ({ ...old, [key]: val }));
    ask(false);
  };
  function load(entry) {
    pick(entry?.id || null);
    rename(entry?.name || '');
    set(entry?.rule || blankRule);
    ask(false);
  }
  const tracks = useMemo(
    () =>
      selectSmart(own, rule, { likes: db.likes, history: db.history, tags }),
    [own, rule, db.likes, db.history, tags],
  );
  const formats = useMemo(
    () => [...new Set(own.map((t) => t.format).filter(Boolean))].sort(),
    [own],
  );
  const labels = useMemo(
    () => [...new Set(Object.values(tags).flat())].sort(),
    [tags],
  );
  const valid =
    !(rule.min && rule.max && +rule.max < +rule.min) &&
    ['min', 'max', 'days'].every((k) => !rule[k] || /^\d{1,5}$/.test(rule[k]));
  const restore = React.useRef(null);
  async function recover(event) {
    const f = event.target.files?.[0];
    event.target.value = '';
    if (!f) return;
    try {
      if (f.size > 4 * 1024 * 1024) throw Error();
      const data = readSmartBackup(JSON.parse(await f.text()), sets, tags, own);
      if (!commit(data.sets)) return;
      if (!onTags(data.tags)) {
        commit(sets);
        return;
      }
      say(
        '已合并 ' +
          (data.sets.length - sets.length) +
          ' 个新规则、' +
          data.added +
          ' 个标签',
      );
    } catch {
      say('请使用 4 MB 以内的 KingMusic 智能歌单备份');
    }
  }
  function backup() {
    const payload = {
      kind: 'KingMusic.smart',
      version: 1,
      sets: sets.map(({ name, rule }) => ({ name, rule: safeRule(rule) })),
      tags: Object.entries(tags).map(([id, labels]) => ({ id, labels })),
    };
    exportFile('KingMusic.smart.json', payload);
  }
  const commit = (list) => {
    if (!store('rules', list)) {
      say('浏览器存储空间不足');
      return false;
    }
    setLists(list);
    return true;
  };
  function persist(fork) {
    const label = name.trim();
    if (!label) return;
    const id = (!fork && selected) || crypto.randomUUID();
    if (sets.some((s) => s.id !== id && s.name === label))
      return say('请使用不同的智能歌单名');
    const entry = { id, name: label, rule: safeRule(rule) };
    if (commit([...sets.filter((x) => x.id !== id), entry])) {
      load(entry);
      say('智能歌单已保存');
    }
  }
  function applyTag(remove) {
    const value = tag.trim();
    if (!value || !tracks.length) return;
    if (
      onTags(
        changeTag(
          tags,
          tracks.map((t) => t.id),
          value,
          remove,
        ),
      )
    ) {
      say('已处理 ' + tracks.length + ' 首歌曲');
      type('');
    }
  }
  const field = (key, title, props = {}) => (
    <label>
      {title}
      <input
        {...props}
        value={rule[key]}
        onChange={(e) => update(key, e.target.value)}
      />
    </label>
  );
  const combo = (key, title, options) => (
    <label>
      {title}
      <select value={rule[key]} onChange={(e) => update(key, e.target.value)}>
        {Object.entries(options).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <section className="kmWorkspace smartSpace">
      <div>
        <h2>智能歌单</h2>
        <p>
          手动刷新曲库后自动更新匹配结果。规则和标签保存在本机，可单独备份。
        </p>
      </div>
      <div className="kmTools">
        <input
          type="file"
          hidden
          ref={restore}
          accept=".json,application/json"
          onChange={recover}
        />
        <button
          className="kmPill"
          title="保存所有智能规则与歌曲标签，不包含音频"
          onClick={backup}
        >
          备份规则和标签
        </button>
        <button
          className="kmPill"
          title="仅新增不同名规则和本机已有歌曲的标签"
          onClick={() => restore.current.click()}
        >
          合并备份
        </button>
        <button
          className="kmPill"
          aria-pressed={!selected}
          onClick={() => load(null)}
        >
          ＋ 新规则
        </button>
        {sets.map((x) => (
          <button
            className="kmPill"
            key={x.id}
            aria-pressed={x.id === selected}
            onClick={() => load(x)}
          >
            {x.name}
          </button>
        ))}
      </div>
      <section className="kmCard">
        <div className="smartFields">
          {field('text', '关键词', {
            placeholder: '歌名、歌手或专辑',
            maxLength: 100,
          })}
          {field('artist', '歌手', { placeholder: '不限', maxLength: 100 })}
          {combo('kind', '歌曲范围', kinds)}
          {combo(
            'format',
            '文件格式',
            Object.fromEntries([
              ['', '全部格式'],
              ...formats.map((x) => [x, x]),
            ]),
          )}
          {combo(
            'tag',
            '自定义标签',
            Object.fromEntries([
              ['', '全部标签'],
              ...[...new Set([...labels, rule.tag].filter(Boolean))].map(
                (x) => [x, x],
              ),
            ]),
          )}
          {field('min', '最短时长（秒）', {
            type: 'number',
            min: 0,
            max: 86400,
            placeholder: '不限',
          })}
          {field('max', '最长时长（秒）', {
            type: 'number',
            min: 0,
            max: 86400,
            placeholder: '不限',
          })}
          {field('days', '最近修改（天）', {
            type: 'number',
            min: 1,
            max: 36500,
            placeholder: '不限',
          })}
          {combo('sort', '排序方式', sorts)}
        </div>
        {!valid && (
          <p role="alert">请输入有效的非负整数，最长时长不能小于最短时长。</p>
        )}
        <div className="kmTools">
          <input
            placeholder="智能歌单名"
            maxLength={36}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
          <button
            className="kmPill"
            disabled={!name.trim() || !valid}
            onClick={() => persist(false)}
          >
            <SlidersHorizontal size={14} />
            {selected ? '更新规则' : '保存规则'}
          </button>
          {selected && (
            <>
              <button
                className="kmPill"
                disabled={!name.trim() || !valid}
                onClick={() => persist(true)}
              >
                另存为
              </button>
              <button
                className="kmPill"
                onClick={() => {
                  if (!confirm) return ask(true);
                  if (commit(sets.filter((x) => x.id !== selected))) load(null);
                }}
              >
                <Trash2 size={14} />
                {confirm ? '确认移除规则' : '移除规则'}
              </button>
            </>
          )}
        </div>
      </section>
      <div className="kmTools">
        <strong>{tracks.length} 首</strong>
        <button
          className="primary"
          disabled={!tracks.length}
          onClick={() => play(tracks)}
        >
          <Play size={14} fill="currentColor" />
          播放全部
        </button>
        <button
          className="kmPill"
          title="按当前名称创建普通歌单，最多 500 首"
          disabled={
            saving || !tracks.length || tracks.length > 500 || !name.trim()
          }
          onClick={async () => {
            savingTo(true);
            try {
              await save(name.trim(), tracks);
            } finally {
              savingTo(false);
            }
          }}
        >
          <BookmarkPlus size={15} />
          存为普通歌单
        </button>
        <button
          className="kmPill"
          disabled={!tracks.length}
          onClick={() =>
            exportFile('KingMusic.playlist.json', {
              version: 1,
              name: name.trim(),
              rule: safeRule(rule),
              songs: tracks.map(
                ({ title, artist, album, duration, format, id }) => ({
                  title,
                  artist,
                  album,
                  duration,
                  format,
                  tags: tags[id] || [],
                }),
              ),
            })
          }
        >
          <Download size={14} />
          导出清单
        </button>
      </div>
      <details className="kmTagBox">
        <summary>
          <Tags size={16} />
          批量标签 · 匹配到的 {tracks.length} 首
        </summary>
        <div className="kmTools">
          <input
            list="tags"
            placeholder="输入标签"
            value={tag}
            maxLength={24}
            onChange={(e) => type(e.target.value)}
          />
          <datalist id="tags">
            {labels.map((x) => (
              <option value={x} key={x} />
            ))}
          </datalist>
          <button
            className="kmPill"
            disabled={!tag.trim() || !tracks.length}
            onClick={() => applyTag(false)}
          >
            添加标签
          </button>
          <button
            className="kmPill"
            disabled={!labels.includes(tag.trim()) || !tracks.length}
            onClick={() => applyTag(true)}
          >
            移除标签
          </button>
        </div>
      </details>
      {rule.kind === 'duplicates' && (
        <p>按同名、同歌手、时长相差不超过 3 秒筛选，未删除任何文件。</p>
      )}
      {tracks.length ? rows(tracks, 'smart') : <p>没有符合当前条件的歌曲。</p>}
    </section>
  );
}
export function SongTags({ track, tags, onTags }) {
  const [value, type] = useState('');
  return (
    <div className="kmWorkspace">
      <strong>
        {track.title} · {track.artist}
      </strong>
      <div className="kmTools">
        {(tags[track.id] || []).map((tag) => (
          <button
            key={tag}
            className="kmPill"
            title="移除标签"
            onClick={() => onTags(changeTag(tags, [track.id], tag, true))}
          >
            {tag} ×
          </button>
        ))}
      </div>
      <form
        className="kmTools"
        onSubmit={(e) => {
          e.preventDefault();
          if (value.trim() && onTags(changeTag(tags, [track.id], value)))
            type('');
        }}
      >
        <input
          maxLength={24}
          value={value}
          onChange={(e) => type(e.target.value)}
          placeholder="如 夜跑、通勤"
        />
        <button className="primary" disabled={!value.trim()}>
          添加标签
        </button>
      </form>
      <p>添加后可在智能歌单中按标签筛选，不改动音频文件。</p>
    </div>
  );
}
