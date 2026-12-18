// Use distinct main-line onsets. An overlapping harmony must not end the lead.
export function voiceEnds(lines, duration) {
  const ends = Array(lines.length);
  let main, back;
  for (let i = lines.length - 1; i >= 0; ) {
    const at = lines[i].time;
    let j = i,
      lead = false,
      harmony = false;
    while (j >= 0 && lines[j].time === at) {
      if (lines[j].bg) harmony = true;
      else lead = true;
      ends[j] = lines[j].bg
        ? Math.min(back ?? Infinity, main ?? Infinity)
        : main;
      if (!Number.isFinite(ends[j]))
        ends[j] = duration > at ? duration : at + 30;
      j--;
    }
    if (i === j) {
      ends[i] = duration;
      i--;
      continue;
    }
    if (lead) main = at;
    if (harmony) back = at;
    i = j;
  }
  return ends;
}
export function voiceGroups(lines) {
  const groups = [];
  // Handle each onset together, including files that list harmony before lead.
  for (let i = 0; i < lines.length; ) {
    const time = lines[i].time,
      indices = [];
    let harmony = true;
    do {
      indices.push(i);
      if (!lines[i].bg) harmony = false;
      i++;
    } while (i < lines.length && lines[i].time === time);
    const prev = groups.at(-1);
    if (prev && harmony && time - prev.time < 6) prev.indices.push(...indices);
    else groups.push({ time, indices });
  }
  return groups;
}
export function assignVoices(lines, first, last, role) {
  return lines.map((line, i) => {
    if (i < first || i > last) return line;
    if (role === 'mark') {
      const name =
        /^\s*[【[(（]?\s*(和声|和聲|伴唱|女声?|男声?|合唱?|主唱|vocal [12]|bgv|A|B)\s*(?:[:：]|[】\])）])/iu
          .exec(line.text)?.[1]
          ?.toLowerCase();
      if (!name) return line;
      return {
        ...line,
        bg: ['和声', '和聲', '伴唱', 'bgv'].includes(name),
        duet: ['女', '女声', 'b', 'vocal 2'].includes(name),
      };
    }
    if (!['left', 'right', 'harmony', 'alternate'].includes(role)) return line;
    return {
      ...line,
      bg: role === 'harmony',
      duet:
        role === 'harmony'
          ? !!line.duet
          : role === 'right' || (role === 'alternate' && (i - first) % 2 === 1),
    };
  });
}
export function progressAt(word, ms) {
  return Math.min(
    1,
    Math.max(
      0,
      (ms - word.startTime) / Math.max(1, word.endTime - word.startTime),
    ),
  );
}
export function posterRows(lines, first, count) {
  if (!Number.isInteger(first) || first < 0 || first >= lines.length) return [];
  return lines.slice(
    first,
    first + Math.max(1, Math.min(6, Number(count) || 1)),
  );
}
