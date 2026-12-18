import React, { useState, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';

// Keep a row's tools inside its measured height, including in virtual lists.
export function useWorkspace(stage) {
  const [dialog, change] = useState(null);
  const top = useRef(null),
    trigger = useRef(null);
  const capture = (e) => {
    if (!e.target.closest('.kmInline')) trigger.current = e.target;
  };
  function modal(next) {
    if (!next || typeof next === 'function') return change(next);
    const el = trigger.current;
    const nested =
      dialog && (el === dialog.trigger || el?.closest('.kmInline'));
    const bottom =
      stage ||
      next.type === '队列快照' ||
      (next.type !== '快捷命令' &&
        (nested ? dialog.bottom : !!el?.closest('footer,.queueDock')));
    const row = nested
      ? dialog.host
      : el?.closest(
          '.row,.discRow,.ncmRanks .ncmSong,.kmTrack,.kmDailyOptions,.plusBatch',
        ) || el?.closest('.ncmDaily')?.querySelector('.kmDailyOptions');
    const host =
      !bottom && next.type !== '快捷命令' && row?.isConnected ? row : null;
    const main = document.querySelector('main');
    change({
      ...next,
      host,
      bottom,
      trigger: el,
      scroll: nested ? dialog.scroll : main?.scrollTop || 0,
    });
  }
  return {
    dialog,
    modal,
    top,
    events: { onClickCapture: capture, onContextMenuCapture: capture },
  };
}
export function Workspace({ dialog, top, close, children }) {
  const ref = useRef(null);
  const { bottom, host, type, scroll } = dialog;
  const mount = bottom ? null : host || top.current;
  useLayoutEffect(() => {
    const el = ref.current,
      main = document.querySelector('main');
    if (!el || !main) return;
    if (!bottom && !host) main.scrollTop = 0;
    if (!el.contains(document.activeElement)) el.focus({ preventScroll: true });
    const frame = requestAnimationFrame(() => {
      if (host) {
        const top =
          el.getBoundingClientRect().top - main.getBoundingClientRect().top;
        if (top > main.clientHeight * 0.48 || top < 0)
          main.scrollTop += top - 85;
      }
    });
    const observer =
      host &&
      new MutationObserver(() => {
        if (!host.isConnected) close();
      });
    observer?.observe(main, { subtree: true, childList: true });
    return () => {
      observer?.disconnect();
      cancelAnimationFrame(frame);
    };
  }, [host, bottom, type]);
  const content = (
    <div
      ref={ref}
      className={
        'kmInline ' +
        (bottom ? 'kmDockTools' : host ? 'kmRowTools' : 'kmPageTools')
      }
      tabIndex={-1}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.defaultPrevented) {
          e.preventDefault();
          close(true);
        }
      }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      {children}
    </div>
  );
  return mount ? createPortal(content, mount) : content;
}
