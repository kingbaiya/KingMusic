import React from 'react';
import { request } from '../state/client.mjs';
import { searchable } from '../../shared/work-control.ts';
export function SearchTrack({ children, onClick, 'aria-label': label }) {
  return (
    <div className="track searchTrack">
      {children}
      <button className="searchPlay" aria-label={label} onClick={onClick} />
    </div>
  );
}
export function useLocalSearch(tracks, query) {
  const [result, set] = React.useState(null);
  const indexed =
    tracks.length >= 5000 && query.length > 0 && query.length <= 120;
  React.useEffect(() => {
    if (!indexed) {
      set(null);
      return;
    }
    let stale = false;
    const timer = setTimeout(async () => {
      try {
        const ids = new Set();
        let rev;
        for (let offset = 0; offset <= tracks.length && !stale; offset += 500) {
          const page = await request('/library-search', {
            query,
            offset,
            limit: 500,
          });
          if (rev !== undefined && rev !== page.revision) throw Error();
          rev = page.revision;
          for (const id of page.ids) ids.add(id);
          if (!page.more) break;
        }
        if (!stale) set({ query, tracks, ids });
      } catch {
        if (!stale) set({ query, tracks, ids: null });
      }
    }, 150);
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [tracks, query, indexed]);
  return React.useMemo(() => {
    if (!query) return [];
    if (indexed) {
      if (result?.query !== query || result.tracks !== tracks) return [];
      if (result.ids) return tracks.filter((t) => result.ids.has(t.id));
    }
    const words = query.toLowerCase().split(/\s+/);
    return tracks.filter((t) => {
      const name = searchable(t);
      return words.every((w) => name.includes(w));
    });
  }, [tracks, query, indexed, result]);
}
