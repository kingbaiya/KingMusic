export function parseVerses(value = '') {
  const groups = new Map(),
    plain = [];
  const shift =
    Number(value.match(/\[offset:\s*([+-]?\d+)\s*\]/i)?.[1] || 0) / 1000;
  for (const row of value.split(/\r?\n/)) {
    const stamps = [
      ...row.matchAll(/\[(\d{1,4}):(\d{1,2}(?:[.:]\d{1,3})?)\]/g),
    ];
    const text = row
      .replace(
        /\[(?:\d+:[\d.:]+|(?:ar|ti|al|by|offset|re|ve|length|au|id|tool):[^\]]*)\]|<\d+:[\d.:]+>/gi,
        '',
      )
      .trim();
    if (!text) continue;
    if (!stamps.length) plain.push({ text });
    for (const stamp of stamps) {
      const time =
        Number(stamp[1]) * 60 + Number(stamp[2].replace(':', '.')) - shift;
      const lines = groups.get(time) || new Set();
      lines.add(text);
      groups.set(time, lines);
    }
  }
  if (!groups.size) return plain;
  return [...groups]
    .sort(([a], [b]) => a - b)
    .map(([time, items]) => ({ time, text: [...items].join('\n') }));
}

export function alignTranslation(original, translation) {
  const lines = parseVerses(original),
    zh = parseVerses(translation);
  if (!lines.length || !zh.length) return null;
  let count = 0;
  const timed = lines[0].time != null;
  const byTime = timed && zh[0].time != null;
  if (!byTime && lines.length !== zh.length) return null;
  const used = new Set();
  let j = 0;
  const rows = lines.map((line, i) => {
    if (byTime) {
      while (
        j + 1 < zh.length &&
        Math.abs(zh[j + 1].time - line.time) < Math.abs(zh[j].time - line.time)
      )
        j++;
      if (used.has(j) || Math.abs(zh[j].time - line.time) > 0.32) return line;
    } else j = i;
    const translated = zh[j].text;
    used.add(j);
    if (line.text.includes(translated)) return line;
    count++;
    return { ...line, text: line.text + '\n' + translated };
  });
  if (!count || used.size < Math.ceil(Math.min(zh.length, lines.length) * 0.6))
    return null;
  if (!timed)
    return rows.map((row) => row.text.replaceAll('\n', ' // ')).join('\n');
  const shift = Math.max(0, Math.ceil(-rows[0].time * 1000));
  return (
    (shift ? '[offset:+' + shift + ']\n' : '') +
    rows
      .flatMap(({ time, text }) => {
        const ms = Math.round(time * 1000) + shift;
        const stamp =
          '[' +
          String(Math.floor(ms / 60000)).padStart(2, '0') +
          ':' +
          ((ms % 60000) / 1000).toFixed(3).padStart(6, '0') +
          ']';
        return text.split('\n').map((s) => stamp + s);
      })
      .join('\n')
  );
}
export function displayLines(value) {
  return parseVerses(value).map((line) => {
    const [text, ...others] = line.text.split(/\n| \/\/ /);
    return { ...line, text, translation: others.join('\n') };
  });
}
