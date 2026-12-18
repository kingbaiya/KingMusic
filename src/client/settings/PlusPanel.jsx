import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import { SongOptions } from '../library/SongMenu.jsx';
import React, { useState } from 'react';
import { Command } from 'cmdk';
import { useHomeStyle } from '../discovery/HomeStyle.jsx';
import {
  DndContext,
  TouchSensor,
  MouseSensor,
  useSensor,
  useSensors,
  closestCenter,
} from '@dnd-kit/core';
import {
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
  arrayMove,
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import { documentChanged } from '../state/profile-client.mjs';
import { get, set, del, keys } from 'idb-keyval';
import { useQuery } from '@tanstack/react-query';
import { queryClient } from '../state/queries.mjs';
import { onlineRecord } from '../../shared/library/collections.mjs';
import { useTheme } from '../ui/Theme.jsx';
import { clock, Cover } from '../ui/Controls.jsx';
function Sort({ id, children }) {
  const d = useSortable({ id });
  return (
    <div
      className="plusRow"
      style={{
        transform: CSS.Transform.toString(d.transform),
        transition: d.transition,
        position: 'relative',
        zIndex: d.isDragging ? 1 : 0,
      }}
      ref={d.setNodeRef}
    >
      <button
        style={{ touchAction: 'none', cursor: 'grab' }}
        {...d.attributes}
        {...d.listeners}
        aria-label={'拖动 ' + id}
      >
        ⠿
      </button>
      {children}
    </div>
  );
}
export function Arrange({ items, move, render }) {
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 5 } }),
    useSensor(TouchSensor, {
      activationConstraint: { delay: 120, tolerance: 6 },
    }),
  );
  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragEnd={({ active, over }) => {
        if (over && active.id !== over.id)
          move(
            arrayMove(items, items.indexOf(active.id), items.indexOf(over.id)),
          );
      }}
    >
      <SortableContext items={items} strategy={verticalListSortingStrategy}>
        {items.map((k, i) => (
          <Sort key={k} id={k}>
            <span className="plusGrow">{render(k)}</span>
            <button
              disabled={!i}
              onClick={() => move(arrayMove(items, i, i - 1))}
            >
              ↑
            </button>
            <button
              disabled={i === items.length - 1}
              onClick={() => move(arrayMove(items, i, i + 1))}
            >
              ↓
            </button>
          </Sort>
        ))}
      </SortableContext>
    </DndContext>
  );
}
export function HomeOrder() {
  const h = useHomeStyle();
  return (
    <Arrange
      items={
        h.order === 'chart' || h.order === 'onlyChart'
          ? ['热歌榜', '每日推荐']
          : ['每日推荐', '热歌榜']
      }
      render={(k) => k}
      move={(v) => h.change('order', v[0] === '热歌榜' ? 'chart' : 'daily')}
    />
  );
}
export function Layout({ prefs, change, nav }) {
  const names = Object.fromEntries(nav.map(([k, n]) => [k, n])),
    hidden = prefs.hidden || [];
  return (
    <>
      <section>
        <h2>布局与配色</h2>
        <div className="kmTools">
          {['紧凑', '标准', '宽松'].map((v) => (
            <button
              key={v}
              aria-pressed={(prefs.space || '标准') === v}
              onClick={() => change({ space: v })}
            >
              {v}
            </button>
          ))}
        </div>
        <div className="kmTools">
          {[
            ['夜航', '#62e6c3'],
            ['星紫', '#c2afff'],
            ['琥珀', '#ffc879'],
            ['深海', '#7acfff'],
          ].map(([n, color]) => (
            <button
              key={n}
              aria-pressed={(prefs.theme || '夜航') === n}
              onClick={() => {
                change({ theme: n });
                useTheme.setState({ color, follow: false, mode: 'ambient' });
              }}
            >
              <span style={{ color }}>●　</span>
              {n}
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2>首页模块</h2>
        <HomeOrder />
      </section>
      <section>
        <h2>侧栏顺序</h2>
        <p>拖动左侧手柄调整顺序。隐藏的入口可以通过 Ctrl + K 打开。</p>
        <Arrange
          items={nav.map(([k]) => k)}
          render={(k) => (
            <label>
              <input
                type="checkbox"
                checked={!hidden.includes(k)}
                disabled={k === 'home' || k === 'studio'}
                onChange={(e) =>
                  change({
                    hidden: e.target.checked
                      ? hidden.filter((x) => x !== k)
                      : [...hidden, k],
                  })
                }
              />
              　{names[k]}
            </label>
          )}
          move={(order) => change({ order })}
        />
        <button
          onClick={() => change({ order: [], space: '标准', hidden: [] })}
        >
          还原布局
        </button>
      </section>
    </>
  );
}
export function Commands({
  playSong,
  playAll,
  p,
  own,
  nav,
  go,
  modal,
  closeStage,
  searchArtist,
  setMini,
  showStage,
  initial,
  tab,
}) {
  const now = useNowPlaying();
  const [value, change] = useState(initial || '');
  const term = value.trim().replace(/^播放\s*/, '');
  const rows = [
    ...nav.map(([id, title]) => [title, () => go(id)]),
    ...[
      '音源修复',
      '逐字匹配',
      '界面布局',
      '听歌报告',
      '音乐发现',
      '专业音效',
    ].map((k) => [k, () => tab(k)]),
    ['切换主题', () => go('settings', '外观主题')],
    ['打开均衡器', () => go('settings', '播放设置')],
    ['保存与恢复队列', () => modal({ type: '队列快照' })],
    ['迷你播放器', () => setMini((v) => !v)],
    ['打开播放页', () => showStage(true)],
    ['播放或暂停', () => p.toggle()],
    ['下一首', () => p.skip(1)],
    ['上一首', () => p.skip(-1)],
  ];
  const songs = term
    ? own.filter((t) =>
        (t.title + ' ' + t.artist).toLowerCase().includes(term.toLowerCase()),
      )
    : [];
  function run(f) {
    closeStage();
    modal(null);
    f();
  }
  return (
    <Command className="plusCommand" shouldFilter={false}>
      <Command.Input
        autoFocus
        placeholder="命令、歌曲、歌手…"
        value={value}
        onValueChange={change}
      />
      <Command.List>
        {rows
          .filter(([k]) => k.includes(value.trim()))
          .map(([k, f]) => (
            <Command.Item key={k} value={k} onSelect={() => run(f)}>
              {k}
            </Command.Item>
          ))}
        {songs.length > 1 && (
          <Command.Item
            value="播放匹配曲目"
            onSelect={() => run(() => playAll(songs))}
          >
            播放匹配曲目 · {songs.length} 首
          </Command.Item>
        )}
        {songs.slice(0, 15).map((t) => (
          <Command.Item
            key={t.id}
            {...now.props(t)}
            value={t.id}
            onSelect={() => run(() => playSong(t, songs))}
          >
            {!!now.match(t) && <PlaybackMark compact />}
            {t.title} · {t.artist}
          </Command.Item>
        ))}
        {term && (
          <Command.Item
            value="online"
            onSelect={() => run(() => searchArtist(term))}
          >
            搜索本地与五平台　{term}
          </Command.Item>
        )}
      </Command.List>
    </Command>
  );
}
export function Snapshots({ p, byId, load, say, modal }) {
  const [name, rename] = useState(''),
    [busy, lock] = useState(false);
  const list = useQuery(
    {
      queryKey: ['snapshots'],
      queryFn: async () =>
        Promise.all(
          (await keys())
            .filter((k) => String(k).startsWith('snap:'))
            .reverse()
            .map((k) => get(k)),
        ),
    },
    queryClient,
  );
  async function modify(fn) {
    lock(true);
    try {
      await fn();
      await list.refetch();
    } catch {
      say('队列保存失败，请检查浏览器存储空间');
    } finally {
      lock(false);
    }
  }
  return (
    <div className="kmPlus">
      <div className="kmTools">
        <input
          aria-label="队列名称"
          maxLength={32}
          value={name}
          onChange={(e) => rename(e.target.value)}
          placeholder="快照名称"
        />
        <button
          disabled={busy || !p.queueSongs.length}
          onClick={() =>
            modify(async () => {
              const key = 'snap:' + Date.now();
              await set(key, {
                key,
                title: name.trim() || new Date().toLocaleString(),
                tracks: p.queueSongs
                  .filter((t) => t.key !== 'webdav')
                  .map((t) => (t.online ? onlineRecord(t) : t.id))
                  .filter(Boolean),
              });
              documentChanged(key);
            })
          }
        >
          保存当前队列
        </button>
      </div>
      <p>
        快照保存在本机，排除远程目录。恢复时跳过已移走的歌曲，不中断当前播放。
      </p>
      {(list.data || []).filter(Boolean).map((x) => (
        <div className="plusRow" key={x.key}>
          <b className="plusGrow">
            {x.title} · {x.tracks.length} 首
          </b>
          <button
            onClick={() => {
              const items = x.tracks
                .map((t) =>
                  typeof t === 'string' ? byId.get(t) : onlineRecord(t),
                )
                .filter(Boolean);
              if (!items.length) return say('没有可恢复的歌曲');
              load(items);
              modal(null);
              say('恢复 ' + items.length + ' 首');
            }}
          >
            恢复
          </button>
          <button
            onClick={() => {
              if (confirm('删除这份队列快照？'))
                modify(async () => {
                  await del(x.key);
                  documentChanged(x.key);
                });
            }}
          >
            删除
          </button>
        </div>
      ))}
    </div>
  );
}
export function Info({ song, searchArtist, modal, p }) {
  return (
    <div className="kmPlus">
      <div style={{ width: 160, height: 160, margin: 'auto' }}>
        <Cover song={song} />
      </div>
      <h2>{song.title}</h2>
      {[
        ['歌手', song.artist],
        ['专辑', song.album],
        ['长度', clock(song.duration || 0)],
        ['音频格式', song.format],
        ['采样率', song.sampleRate || song.quality?.sampleRate],
        ['位深', song.bitsPerSample || song.quality?.bits],
        ['码率', song.bitrate || song.quality?.bitrate],
        ['位置', song.relative || song.key],
      ]
        .filter(([, x]) => x)
        .map(([k, v]) => (
          <div key={k} className="plusRow">
            <small>{k}</small>
            <span className="plusGrow">{String(v)}</span>
          </div>
        ))}
      <div className="kmTools">
        <button
          onClick={() => {
            modal(null);
            searchArtist(song.artist);
          }}
        >
          搜歌手
        </button>
        <SongOptions song={song} text="更多选项" label="更多选项" />
      </div>
    </div>
  );
}
