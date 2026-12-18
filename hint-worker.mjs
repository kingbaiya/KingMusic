export const startHints = () =>
  new Worker(import.meta.url, { type: 'module', name: 'kingmusic-search' });
if (
  typeof WorkerGlobalScope !== 'undefined' &&
  self instanceof globalThis.WorkerGlobalScope
) {
  self.onmessage = async ({ data }) => {
    const { searchHints } = await import('./search-hints.mjs');
    self.postMessage({
      term: data.term,
      hints: searchHints(data.term, data.rows),
    });
  };
}
