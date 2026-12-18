import React, { useLayoutEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';

export function LibraryRows({ items, children }) {
  if (items.length < 50)
    return <div className="rows">{items.map(children)}</div>;
  return <WindowedRows items={items}>{children}</WindowedRows>;
}

function WindowedRows({ items, children }) {
  const list = useRef(null);
  const [margin, setMargin] = useState(0);
  const getScrollElement = () => list.current?.closest('main');
  useLayoutEffect(() => {
    const node = list.current;
    const main = getScrollElement();
    const update = () =>
      setMargin(
        Math.round(
          node.getBoundingClientRect().top -
            main.getBoundingClientRect().top +
            main.scrollTop,
        ),
      );
    update();
    const observer = new ResizeObserver(update);
    observer.observe(main);
    observer.observe(node.parentElement);
    return () => observer.disconnect();
  }, []);
  const rows = useVirtualizer({
    count: items.length,
    getScrollElement,
    scrollMargin: margin,
    getItemKey: (i) => items[i].id,
    estimateSize: () => 64,
    overscan: 6,
  });
  return (
    <div
      ref={list}
      className="rows"
      role="list"
      style={{ height: rows.getTotalSize(), position: 'relative' }}
    >
      {rows.getVirtualItems().map(({ key, index, start }) => (
        <div
          key={key}
          ref={rows.measureElement}
          data-index={index}
          role="listitem"
          aria-setsize={items.length}
          aria-posinset={index + 1}
          style={{
            position: 'absolute',
            top: 0,
            left: 0,
            width: '100%',
            transform: 'translateY(' + (start - margin) + 'px)',
          }}
        >
          {children(items[index], index)}
        </div>
      ))}
    </div>
  );
}
