import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import React from 'react';
import { readPref, remember } from '../../shared/playback/playback.mjs';
export const defaults = { year: '', quality: '', omit: [], tree: false };
export function passes(g, f, v) {
  const q = g.local?.quality || v?.quality;
  if (
    f.year &&
    !g.items.some((i) => String(i.year) === f.year) &&
    String(g.local?.year) !== f.year
  )
    return false;
  if (f.quality === '无损' && !(q?.lossless || /flac|无损/i.test(q)))
    return false;
  if (
    f.quality === '高品质' &&
    !(q?.lossless || q?.bitrate >= 320 || /320|flac|无损/i.test(q))
  )
    return false;
  return !f.omit.some((k) =>
    ({
      翻唱: /翻唱|cover/i,
      伴奏: /伴奏|instrumental|karaoke/i,
      DJ: /\bdj|remix|电音版/i,
      现场: /live|现场|演唱会/i,
    })[k]?.test([g.title, g.album, g.artist].join(' ')),
  );
}
export function SearchFilter({
  filter: f,
  set,
  rows,
  term,
  search,
  chooseVersion,
  marked,
}) {
  const now = useNowPlaying();
  const [saved, change] = React.useState(() => readPref('filters', []));
  function save(v) {
    change(v);
    remember('filters', v);
  }
  const groups = new Map();
  if (f.tree)
    for (const r of rows) {
      const k = r.title
        .split(/[（(【\[]/)[0]
        .trim()
        .toLowerCase();
      if (!groups.has(k)) groups.set(k, []);
      groups.get(k).push(r);
    }
  return (
    <div className="kmPlus plusSearch">
      <div className="kmTools">
        <input
          aria-label="发行年份"
          placeholder="发行年份"
          value={f.year}
          inputMode="numeric"
          onChange={(e) =>
            set({ ...f, year: e.target.value.replace(/\D/g, '').slice(0, 4) })
          }
        />
        <select
          aria-label="搜索音质"
          value={f.quality}
          onChange={(e) => set({ ...f, quality: e.target.value })}
        >
          <option value="">全部音质</option>
          <option>高品质</option>
          <option>无损</option>
        </select>
        {['翻唱', '伴奏', 'DJ', '现场'].map((k) => (
          <button
            key={k}
            aria-pressed={f.omit.includes(k)}
            onClick={() =>
              set({
                ...f,
                omit: f.omit.includes(k)
                  ? f.omit.filter((v) => v !== k)
                  : [...f.omit, k],
              })
            }
          >
            排除{k}
          </button>
        ))}
        <button
          aria-pressed={f.tree}
          onClick={() => set({ ...f, tree: !f.tree })}
        >
          版本树
        </button>
        <button onClick={() => set(defaults)}>重置</button>
        <button
          onClick={() =>
            save(
              [{ term, f }, ...saved.filter((x) => x.term !== term)].slice(
                0,
                40,
              ),
            )
          }
        >
          保存搜索
        </button>
      </div>
      <p>
        仅保留已知年份和已验证音质，版本按歌名和专辑标注识别。结果随校验更新。
      </p>
      <div className="kmTools">
        {saved.map((x) => (
          <span key={x.term}>
            <button
              onClick={() => {
                set(x.f);
                if (term !== x.term) {
                  sessionStorage.setItem('pendingFilter', JSON.stringify(x));
                  search(x.term);
                }
              }}
            >
              {x.term}
            </button>
            <button
              aria-label="移除搜索"
              onClick={() => save(saved.filter((i) => i !== x))}
            >
              ×
            </button>
          </span>
        ))}
      </div>
      {[...groups.values()].map((list) => (
        <details key={list[0].uid}>
          <summary>
            {list[0].title} · {list.length} 个候选
          </summary>
          {list.map((t) => (
            <button
              key={t.uid}
              {...(t === marked && now.attrs)}
              onClick={() => chooseVersion(t)}
            >
              {t === marked && <PlaybackMark compact />}
              {t.artist} · {t.title} · {t.album}
            </button>
          ))}
        </details>
      ))}
    </div>
  );
}
