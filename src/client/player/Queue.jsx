import { useNowPlaying, TrackTitle } from './Playing.jsx';
import { playbackLabel } from '../../shared/library/discovery.mjs';
import React, { useRef, useEffect, useState } from 'react';
import {
  GripVertical,
  ChevronUp,
  ChevronDown,
  X,
  ListEnd,
  Trash2,
  Disc3,
  Search,
} from 'lucide-react';
import { reorder } from '../../shared/playback/playback.mjs';
import { useVirtualizer } from '@tanstack/react-virtual';
export function Queue({
  snapshots,
  p,
  Cover,
  Icon,
  clock,
  close,
  collectionControls,
}) {
  const [over, hover] = useState(null),
    drag = useRef(null);
  const [confirm, ask] = useState(false),
    [term, find] = useState('');
  const { queue, queueSongs, current, forced, planned } = p;
  const now = useNowPlaying();
  const shown = queueSongs.filter((x) =>
    (x.title + ' ' + x.artist)
      .toLowerCase()
      .includes(term.trim().toLowerCase()),
  );
  const list = useRef();
  const positions = React.useMemo(
    () => new Map(queue.map((id, i) => [id, i])),
    [queue],
  );
  const large = shown.length >= 80;
  const virtual = useVirtualizer({
    enabled: large,
    count: shown.length,
    getItemKey: (i) => shown[i].id,
    getScrollElement: () => list.current,
    estimateSize: () => 58,
    overscan: 7,
  });
  const locate = () => {
    if (large) {
      const i = shown.findIndex((t) => t.id === current.id);
      if (i >= 0) virtual.scrollToIndex(i, { align: 'center' });
    } else
      list.current
        ?.querySelector('[aria-current=true]')
        ?.scrollIntoView({ block: 'center' });
  };
  const [jump, go] = useState(0);
  useEffect(() => {
    const id = requestAnimationFrame(locate);
    return () => cancelAnimationFrame(id);
  }, [jump]);
  useEffect(() => {
    if (term && list.current) list.current.scrollTop = 0;
  }, [term]);
  function move(a, b) {
    if (!a || !b || a === b) return;
    p.setQueue(reorder(queue, a, b));
    p.setForced(null);
  }
  function drop(e, id) {
    if (!drag.current) return;
    e.stopPropagation();
    e.preventDefault();
    move(drag.current, id);
    drag.current = null;
    hover(null);
  }
  return (
    <div className="playQueue">
      <div className="qTop">
        <h3>播放队列</h3>
        <span>
          {queue.length} 首 · 共{' '}
          {Math.ceil(queueSongs.reduce((a, t) => a + t.duration, 0) / 60)} 分钟
        </span>
        {!!queue.length &&
          (confirm ? (
            <>
              <button onClick={() => ask(false)}>取消</button>
              <button
                className="accent"
                onClick={() => {
                  p.setQueue([]);
                  ask(false);
                  find('');
                }}
              >
                确认清空
              </button>
            </>
          ) : (
            <button onClick={() => ask(true)}>
              <Trash2 size={15} />
              清空队列
            </button>
          ))}
        <Icon label="收起播放队列" icon={ChevronDown} onClick={close} />
      </div>
      {confirm && <p>当前歌曲会保留在播放器中，曲库文件不受影响。</p>}
      {!!queue.length && (
        <div className="qSearch">
          <Search size={15} />
          <input
            placeholder="搜索队列"
            value={term}
            onChange={(e) => find(e.target.value)}
          />
          <button
            onClick={() => {
              find('');
              go((n) => n + 1);
            }}
            disabled={!queue.includes(current.id)}
          >
            定位当前
          </button>
        </div>
      )}
      <div className="qList" ref={list}>
        <div
          style={
            large
              ? { position: 'relative', height: virtual.getTotalSize() }
              : undefined
          }
        >
          {(large
            ? virtual.getVirtualItems()
            : shown.map((_, index) => ({ index }))
          ).map(({ index, start }) => {
            const t = shown[index];
            const i = positions.get(t.id),
              active = current.id === t.id;
            return (
              <div
                key={t.id}
                ref={large ? virtual.measureElement : null}
                data-index={index}
                style={
                  large
                    ? {
                        position: 'absolute',
                        width: '100%',
                        top: 0,
                        transform: 'translateY(' + start + 'px)',
                      }
                    : undefined
                }
                className={'qRow ' + (t.id === over ? 'over' : '')}
                {...(active && now.attrs)}
                onDragOver={(e) => {
                  if (drag.current) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.dataTransfer.dropEffect = 'move';
                    hover(t.id);
                  }
                }}
                onDrop={(e) => drop(e, t.id)}
              >
                <button
                  draggable
                  title="拖动排序"
                  aria-label={'拖动排序 ' + t.title}
                  className="qGrip"
                  onDragStart={(e) => {
                    drag.current = t.id;
                    e.dataTransfer.setData('text/plain', t.id);
                    e.dataTransfer.effectAllowed = 'move';
                    e.dataTransfer.setDragImage(
                      e.currentTarget.parentElement,
                      15,
                      20,
                    );
                  }}
                  onDragEnd={() => {
                    drag.current = null;
                    hover(null);
                  }}
                >
                  <GripVertical size={17} />
                </button>
                <button
                  className="qSong"
                  onClick={() => {
                    if (active) p.toggle();
                    else p.start(t);
                  }}
                >
                  <Cover song={t} />
                  <span className="meta">
                    <TrackTitle active={active} compact>
                      <strong>{t.title}</strong>
                    </TrackTitle>
                    <small>
                      {t.artist}
                      {t.online ? ' · ' + playbackLabel(t) : ''}
                    </small>
                  </span>
                  {!active && planned === t.id && (
                    <small className="accent">
                      {forced === t.id ? '已指定下一首' : '下一首'}
                    </small>
                  )}
                </button>
                <span className="qDuration">
                  {t.duration
                    ? clock(t.duration)
                    : active && p.duration
                      ? clock(p.duration)
                      : '—'}
                </span>
                <div className="qSave">{collectionControls(t)}</div>
                <Icon
                  icon={ListEnd}
                  size={16}
                  label={'下一首播放 ' + t.title}
                  disabled={active}
                  onClick={() => p.enqueue(t, true)}
                />
                <Icon
                  icon={ChevronUp}
                  size={16}
                  label={'上移 ' + t.title}
                  disabled={!i}
                  onClick={() => move(t.id, queue[i - 1])}
                />
                <Icon
                  icon={ChevronDown}
                  size={16}
                  label={'下移 ' + t.title}
                  disabled={i === queue.length - 1}
                  onClick={() => move(t.id, queue[i + 1])}
                />
                <Icon
                  icon={X}
                  size={16}
                  label={'移出队列 ' + t.title}
                  onClick={() => p.remove(t.id)}
                />
              </div>
            );
          })}
        </div>
        {!shown.length && (
          <div className="qEmpty">
            <Disc3 size={34} />
            {queue.length ? '队列中没有找到这首歌' : '队列已清空'}
            <button className="soft" onClick={close}>
              返回播放器
            </button>
          </div>
        )}
      </div>
      <div className="qHelp">
        <button className="kmPill" onClick={snapshots}>
          队列快照
        </button>
        <button className="kmPill" onClick={p.undoQueue}>
          撤销
        </button>
        <button className="kmPill" onClick={p.redoQueue}>
          重做
        </button>
      </div>
    </div>
  );
}
