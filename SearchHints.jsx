import React from 'react';

export default function SearchHints({ term, own, results, onPick }) {
  const [hints, show] = React.useState([]);
  React.useEffect(() => {
    let disposed = false,
      worker;
    const rows = [...results, ...own.slice(0, 4000)]
      .slice(0, 4000)
      .map(({ title, artist }) => ({ title, artist }));
    const fallback = async () => {
      const { searchHints } = await import('./search-hints.mjs');
      if (!disposed) show(searchHints(term, rows));
    };
    const run = async () => {
      try {
        const { startHints } = await import('./hint-worker.mjs');
        if (disposed) return;
        worker = startHints();
        worker.onerror = (e) => {
          e.preventDefault();
          worker.terminate();
          if (!disposed) fallback().catch(() => {});
        };
        worker.onmessage = (e) => {
          if (!disposed && e.data.term === term) show(e.data.hints);
          worker.terminate();
        };
        worker.postMessage({ term, rows });
      } catch {
        if (!disposed) fallback().catch(() => {});
      }
    };
    const id = setTimeout(run, 100);
    return () => {
      disposed = true;
      clearTimeout(id);
      worker?.terminate();
    };
  }, [term, results, own]);
  return hints.length ? (
    <div className="kmTools aqHints">
      <small>相关搜索</small>
      {hints.map((s) => (
        <button className="soft" key={s} onClick={() => onPick(s)}>
          {s}
        </button>
      ))}
    </div>
  ) : null;
}
