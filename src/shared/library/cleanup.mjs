// Offline, conservative suggestions. Never infer a replacement song or artist.
const labels = { title: '歌名', artist: '歌手', album: '专辑' };
const domain =
  /^(?:(?:https?:\/\/|www\.)[a-z0-9.-]+\.[a-z]{2,24}|(?:[a-z0-9-]+\.)+(?:com|cn|net|org|cc|tv|me|info|xyz|vip|io|top|fm|music|co))(?:[/?#][^\s]*)?$/i;
const bracket =
  /(\[[^\[\]]{1,140}\]|【[^【】]{1,140}】|\([^()]{1,140}\)|（[^（）]{1,140}）)/gu;
const ad =
  /^(?:免费下载|无损音乐下载|更多音乐请访问|更多音乐下载|高品质音乐下载|下载地址|音乐下载|下载自|来自|来源|首发于|download(?:ed)? from)\s*[:：]?\s*/i;
const platform =
  /^(?:酷狗音乐|酷我音乐|咪咕音乐|QQ音乐|网易云音乐|虾米音乐|千千音乐|免费下载|无损音乐下载|高品质音乐下载|更多音乐下载|音乐下载)$/i;
const bitrate =
  /^(?:(?:MP3|AAC|FLAC)\s*[-·]?\s*)?(?:96|128|160|192|224|256|320)\s*k(?:b(?:ps|\/s)?)?$/i;
function marker(text) {
  const raw = text.trim();
  const value = raw.replace(ad, '');
  if (domain.test(value)) return '网站地址';
  if (platform.test(value) || platform.test(raw)) return '推广标记';
  if (bitrate.test(raw)) return '码率后缀';
  return '';
}
export function suggestion(input, field) {
  if (typeof input !== 'string' || !input || input.length > 1024) return null;
  const reasons = new Set();
  let value = input
    .replace(/[\u200b\ufeff\u2060]/gu, '')
    .replace(/[\s\u00a0]+/gu, ' ')
    .trim();
  if (input !== value) reasons.add('空格或隐藏字符');
  // Only strip explicitly recognised wrappers. Preserve artist stylings, dates,
  // language notes, movie credits, feat., live versions and remix names.
  value = value
    .replace(bracket, (part, _, pos, all) => {
      const kind = marker(part.slice(1, -1));
      if (!kind) return part;
      reasons.add(kind);
      return pos && pos + part.length < all.length ? ' ' : '';
    })
    .replace(/ +/g, ' ')
    .trim();
  if (
    ['网站地址', '推广标记', '码率后缀'].some((reason) => reasons.has(reason))
  ) {
    value = value.replace(/^(?:[-–—|·]\s+|_)|(?:\s+[-–—|·]|_)$/gu, '').trim();
  }
  // Unbracketed text must be a whole trailing token, never part of a word.
  let last;
  do {
    last = value;
    const tail = value.match(/^(.*?)(?:\s+[-–—|·]\s+|\s+|_)([^\s]+)$/u);
    const kind = tail && marker(tail[2]);
    if (kind && tail[1].trim()) {
      reasons.add(kind);
      value = tail[1].trim();
    }
    if (
      field === 'title' &&
      /\.(?:mp3|flac|m4a|ogg|opus|aac|wav)$/i.test(value)
    ) {
      value = value.replace(/\.[^.]+$/, '').trim();
      reasons.add('音频扩展名');
    }
  } while (value !== last);
  if (
    !value ||
    value === input ||
    value.length > 240 ||
    !/[^\s\p{P}]/u.test(value) ||
    /[\u0000-\u001f]/.test(value)
  )
    return null;
  return { before: input, after: value, reason: [...reasons].join(' · ') };
}
export function cleanupRows(tracks) {
  const result = [];
  for (const t of tracks) {
    if (t.demo != null) continue;
    const changes = [];
    for (const [field, label] of Object.entries(labels)) {
      const fix = suggestion(t[field], field);
      if (fix) changes.push({ ...fix, field, label, key: t.id + ':' + field });
    }
    if (changes.length) result.push({ t, changes });
  }
  return result;
}
export function selectedChanges(rows, selected) {
  return rows.flatMap(({ t, changes }) => {
    const chosen = changes.filter((x) => selected.has(x.key));
    return chosen.length
      ? [
          {
            id: t.id,
            revision: t.revision,
            values: Object.fromEntries(chosen.map((x) => [x.field, x.after])),
            before: Object.fromEntries(chosen.map((x) => [x.field, x.before])),
          },
        ]
      : [];
  });
}
