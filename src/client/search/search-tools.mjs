export function updateHistory(history, term) {
  const q = term.trim();
  if (!q || q.length > 120 || /^(?:>|https?:|qmk-)/i.test(q)) return history;
  return [
    q,
    ...history.filter((x) => x.toLowerCase() !== q.toLowerCase()),
  ].slice(0, 16);
}
// Fold for display only. Every edition retains its own IDs and validation.
export function editions(rows, expanded, marked) {
  const groups = new Map(),
    heads = new Map(),
    result = [];
  for (const row of rows) {
    const key = row.title
      .normalize('NFKC')
      .replace(
        /\s*[(【\[][^(【\[]*(?:live|remix|cover|instrumental|现场|翻唱|演唱会|伴奏|混音|版|demo|纯音乐|acoustic)[^)]*[)】\]]\s*$/i,
        '',
      )
      .trim()
      .toLowerCase();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }
  for (const [key, list] of groups) {
    const lead = list.includes(marked) ? marked : list[0];
    if (list.length > 1)
      heads.set(lead.uid, { key, count: list.length, open: expanded.has(key) });
    result.push(lead);
    if (expanded.has(key)) result.push(...list.filter((x) => x !== lead));
  }
  return { rows: result, heads };
}
