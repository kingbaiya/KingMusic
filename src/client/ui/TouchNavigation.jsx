import React from 'react';
import { House, Compass, Library, Heart, Settings2 } from 'lucide-react';
export function TouchNavigation({ page, go }) {
  return (
    <div className="kmTouchNav" role="navigation" aria-label="移动导航">
      {[
        [House, 'home', '首页'],
        [Compass, 'explore', '发现'],
        [Library, 'library', '曲库'],
        [Heart, 'likes', '喜欢'],
        [Settings2, 'settings', '设置'],
      ].map(([Icon, key, name]) => (
        <button
          key={key}
          aria-current={page === key ? 'page' : undefined}
          onClick={() => go(key)}
        >
          <Icon size={19} />
          {name}
        </button>
      ))}
    </div>
  );
}
export function useSwipe(move) {
  const start = React.useRef(null),
    last = React.useRef(0);
  return {
    onTouchStart: (e) => {
      start.current = e.touches.length === 1 ? e.touches[0] : null;
    },
    onTouchCancel: () => {
      start.current = null;
    },
    onTouchEnd: (e) => {
      const p = start.current,
        q = e.changedTouches[0];
      start.current = null;
      if (!p || !q || e.touches.length) return;
      const dx = q.clientX - p.clientX,
        dy = q.clientY - p.clientY;
      if (Math.abs(dx) > 55 && Math.abs(dx) > 2 * Math.abs(dy)) {
        last.current = Date.now();
        move(dx > 0 ? -1 : 1);
      }
    },
    onClickCapture: (e) => {
      if (Date.now() - last.current < 300 && e.detail) {
        e.preventDefault();
        e.stopPropagation();
      }
    },
  };
}
