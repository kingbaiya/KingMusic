import { QueryClient } from '@tanstack/react-query';
import { stageLines } from '../../shared/lyrics/stage-lyrics.mjs';

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 180000,
      retry: false,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      networkMode: 'always',
    },
  },
});

export function lyricsQuery(request, id, online, revision, alternatives = []) {
  return {
    queryKey: ['lyrics', id, !!online, revision, ...alternatives],
    queryFn: async ({ signal }) => {
      let first, error;
      for (const key of [id, ...alternatives]) {
        if (signal?.aborted) throw signal.reason;
        try {
          const result = await request('/lyrics/' + key, {}, signal);
          first ??= result;
          if (result.instrumental || result.text?.trim())
            return { ...result, lines: stageLines(result.text || '') };
        } catch (e) {
          error ??= e;
        }
      }
      if (!first) throw error;
      return { ...first, lines: [] };
    },
    staleTime: 60000,
  };
}

function uniqueTracks({ pages }) {
  const byId = new Map();
  for (const { rows } of pages)
    for (const row of rows) if (!byId.has(row.id)) byId.set(row.id, row);
  const rows = Array.from(byId.values());
  if (pages[0]?.suggestions) rows.suggestions = true;
  return rows;
}

export function searchQuery(request, term, key, enabled = true) {
  // Share one idle key per platform while typing or composing with an IME.
  return {
    queryKey: ['music-search', key, enabled ? term : ''],
    enabled,
    // Enter may beat the server's 450 ms per-platform cooldown.
    retry: (attempt, error) => attempt === 0 && error?.status === 429,
    retryDelay: 500,
    staleTime: (q) => (q.state.data?.pages?.[0]?.suggestions ? 0 : 180000),
    initialPageParam: 1,
    queryFn: ({ pageParam, signal }) =>
      request('/music-search', { term, key, page: pageParam }, signal),
    select: uniqueTracks,
    getNextPageParam(last, pages, page) {
      if (
        !last.more ||
        !last.rows.length ||
        (key === 'qq' && !last.paged) ||
        page >= 20
      )
        return;
      const seen = new Set(
        pages.slice(0, -1).flatMap((p) => p.rows.map((row) => row.id)),
      );
      if (last.rows.some((row) => !seen.has(row.id))) return page + 1;
    },
  };
}
