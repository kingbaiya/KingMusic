import React, { useContext, createContext } from 'react';
import { createPortal } from 'react-dom';
import { create } from 'zustand';
import { artistParts } from '../../shared/library/discovery.mjs';

import {
  ChevronUp,
  X,
  Heart,
  ListEnd,
  ListPlus,
  Play,
  Pause,
  Radio,
  Search,
  MoreHorizontal,
} from 'lucide-react';
export const SongActions = createContext(null);
export function SongMenu({ song, children, searchRow, list }) {
  const api = useContext(SongActions);
  const target = React.useRef(null);
  const id = React.useId(),
    panel = React.useRef(null);
  const open = useExpanded((state) => state.id === id);
  const hide = () => {
    if (useExpanded.getState().id === id) useExpanded.setState({ id: null });
  };
  React.useEffect(() => {
    if (!open) return;
    const outside = (e) => {
      if (!panel.current?.contains(e.target)) hide();
    };
    const key = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        hide();
        target.current?.querySelector('button')?.focus({ preventScroll: true });
      }
    };
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', key, true);
    const f = requestAnimationFrame(() =>
      panel.current?.querySelector('button')?.focus(),
    );
    return () => {
      cancelAnimationFrame(f);
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', key, true);
      hide();
    };
  }, [open, song.id]);
  if (!api || !song) return children;
  const singers = artistParts(song.artist)
    .filter((a) => a.name)
    .map((a) => a.name);
  const running = song.id === api.active && api.playing;
  const liked = api.likes.includes(song.id);
  return (
    <>
      {React.cloneElement(children, {
        onContextMenu: (e) => {
          if (
            e.defaultPrevented ||
            e.target.closest('input,textarea,a,.kmInline,.kmSongOptions')
          )
            return;
          e.preventDefault();
          target.current = e.currentTarget;
          useExpanded.setState({ id: open ? null : id });
        },
      })}
      {open &&
        target.current &&
        createPortal(
          <section
            className="kmSongOptions"
            aria-label={song.title + '的快捷操作'}
            data-km-context=""
            ref={panel}
            onClick={(e) => {
              e.stopPropagation();
              if (e.target.closest('button')) hide();
            }}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <div className="kmOptionTitle">
              <span>
                {song.title} · {song.artist}
              </span>
              <button aria-label="收起快捷操作" onClick={hide}>
                <X size={16} />
              </button>
            </div>
            <div className="kmOptionGrid">
              {(searchRow
                ? [
                    [searchRow.label, Play, searchRow.play],
                    ['播放来源', ListEnd, searchRow.sources],
                    ['听相似歌曲', Radio, () => api.similar(song)],
                  ]
                : [
                    [
                      running ? '暂停' : '播放',
                      running ? Pause : Play,
                      () => api.choose(song, 'play', list),
                    ],
                    ['下一首播放', ListEnd, () => api.choose(song, 'next')],
                    ['加入播放队列', ListPlus, () => api.choose(song, 'queue')],
                    [liked ? '取消喜欢' : '喜欢', Heart, () => api.like(song)],
                    ['添加到歌单', ListPlus, () => api.add(song)],
                    ...(song.key === 'webdav'
                      ? []
                      : [
                          ['听相似歌曲', Radio, () => api.similar(song)],
                          ['搜索歌手', Search, () => api.artist(song.artist)],
                        ]),
                    ['歌曲详情', Search, () => api.info(song)],
                    [
                      '更多操作',
                      MoreHorizontal,
                      () =>
                        target.current
                          ?.querySelector('[data-song-toggle]')
                          ?.click(),
                    ],
                  ]
              )
                .concat(
                  song.key === 'webdav'
                    ? []
                    : singers
                        .slice(0, 3)
                        .map((name) => [
                          '歌手主页 · ' + name,
                          Search,
                          () => api.profile(name),
                        ]),
                )
                .map(([title, Glyph, run], i) => (
                  <button key={title + i} onClick={run}>
                    <Glyph
                      size={16}
                      fill={title === '取消喜欢' ? 'currentColor' : 'none'}
                    />
                    {title}
                  </button>
                ))}
            </div>
          </section>,
          target.current
            .closest('.ncmDaily')
            ?.querySelector('.kmDailyOptions') || target.current,
        )}
    </>
  );
}

// Keep a single disclosure open, even when the same recording occurs in
// different lists. A virtual row can unmount without affecting its neighbors.
const useExpanded = create(() => ({ id: null }));
export function SongOptions({
  song,
  kind = 'home',
  radio,
  slot,
  label = '歌曲选项',
  className = '',
  text,
}) {
  const api = useContext(SongActions);
  const id = React.useId();
  const open = useExpanded((s) => s.id === id);
  const button = React.useRef(null),
    panel = React.useRef(null);
  function close(focus = false) {
    if (useExpanded.getState().id !== id) return;
    useExpanded.setState({ id: null });
    if (focus) button.current?.focus({ preventScroll: true });
  }
  React.useEffect(() => {
    if (!open) return;
    const outside = (e) => {
      if (
        !button.current?.contains(e.target) &&
        !panel.current?.contains(e.target)
      )
        close();
    };
    const key = (e) => {
      if (
        e.key !== 'Escape' ||
        e.defaultPrevented ||
        document.querySelector('[data-km-context]')
      )
        return;
      e.preventDefault();
      e.stopPropagation();
      close(true);
    };
    const frame = requestAnimationFrame(() => {
      const el = panel.current;
      const host = el?.closest('main,.panel');
      if (!host) return;
      const bottom = el.getBoundingClientRect().bottom + 12;
      const bounds = host.getBoundingClientRect();
      const high = button.current.getBoundingClientRect().top - bounds.top - 8;
      if (bottom > bounds.bottom && high > 0)
        host.scrollTop += Math.min(high, bottom - bounds.bottom);
    });
    document.addEventListener('click', outside, true);
    document.addEventListener('keydown', key, true);
    return () => {
      cancelAnimationFrame(frame);
      document.removeEventListener('click', outside, true);
      document.removeEventListener('keydown', key, true);
      close();
    };
  }, [open, song.id]);
  if (!api) return null;
  const content = open && (
    <section
      className="kmSongOptions"
      role="group"
      id={id}
      ref={panel}
      aria-label={song.title + '的歌曲选项'}
      onClick={(e) => {
        e.stopPropagation();
        if (e.target.closest('button')) close();
      }}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
      draggable={false}
    >
      {slot && (
        <div className="kmOptionTitle">
          <span>
            {song.title} · {song.artist}
          </span>
          <button aria-label="收起歌曲选项" onClick={() => close(true)}>
            <X size={16} />
          </button>
        </div>
      )}
      <div className="kmOptionGrid">
        {api.options({ song, kind, ...radio })}
      </div>
    </section>
  );
  return (
    <>
      <button
        type="button"
        ref={button}
        data-song-toggle=""
        title={open ? '收起歌曲选项' : '歌曲选项'}
        className={text ? 'kmTextToggle' : 'icon kmOptionToggle ' + className}
        aria-label={label}
        aria-expanded={open}
        aria-controls={open ? id : undefined}
        onClick={(e) => {
          if (open) close();
          else {
            useExpanded.setState({ id });
            if (!e.detail && slot)
              requestAnimationFrame(() =>
                panel.current
                  ?.querySelector('.kmOptionGrid button')
                  ?.focus({ preventScroll: true }),
              );
          }
        }}
      >
        {text ||
          (open ? <ChevronUp size={18} /> : <MoreHorizontal size={18} />)}
      </button>
      {open && (slot?.current ? createPortal(content, slot.current) : content)}
    </>
  );
}
