// ID3's Latin-1 marker is also used by older encoders for GBK or UTF-8 bytes.
// Require a filename match or strong byte evidence before changing a tag.
const strictUTF8 = new TextDecoder('utf-8', { fatal: true });
const strictGB = new TextDecoder('gb18030', { fatal: true });
const asian = /[\p{Script=Han}\p{Script=Katakana}\p{Script=Hiragana}\p{Script=Hangul}]/u;

function tagCandidate(value) {
  if (!value || /[^\x00-\xff]/.test(value) || !/[\x80-\xff]{2}/.test(value))
    return;
  const bytes = Uint8Array.from(value, (char) => char.charCodeAt(0));
  for (const decoder of [strictUTF8, strictGB]) {
    try {
      const decoded = decoder.decode(bytes);
      if (asian.test(decoded)) return decoded;
    } catch {
      // Try the next encoding only when the full byte sequence is valid.
    }
  }
}

export function displayTags(track, basename = '') {
  const fields = ['title', 'artist', 'album'];
  const candidates = fields.map((key) => tagCandidate(track[key]));
  const sameSource = candidates.slice(0, 2).some((s) => s && basename.includes(s));
  const result = { ...track };
  for (const [index, field] of fields.entries()) {
    const value = track[field];
    const decoded = candidates[index];
    if (!decoded) continue;
    const highBytes = value.match(/[\x80-\xff]/g)?.length || 0;
    if (sameSource || (highBytes >= 4 && highBytes >= value.length * 0.6)) {
      result[field] = decoded;
    }
  }
  // When a broken tag differs from a same-artist filename by one character,
  // use the local spelling so the track can be found under its file name.
  const prefix = result.artist + ' - ';
  if (result.title !== track.title && basename.startsWith(prefix)) {
    const title = basename.slice(prefix.length);
    if (title.length === result.title.length && asian.test(title) &&
        Array.from(title).filter((char, i) => char !== result.title[i]).length === 1)
      result.title = title;
  }
  return result;
}

export function decodeLrc(bytes) {
  if (bytes[0] === 0xff && bytes[1] === 0xfe)
    return new TextDecoder('utf-16le').decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff)
    return new TextDecoder('utf-16be').decode(bytes);
  try {
    return strictUTF8.decode(bytes);
  } catch {
    return new TextDecoder('gb18030').decode(bytes);
  }
}

function creditLine(row) {
  if (!row.trimStart().startsWith('{')) return row;
  let info;
  try {
    info = JSON.parse(row);
  } catch {
    return row;
  }
  if (!Number.isSafeInteger(info?.t) || !Array.isArray(info.c))
    return row;
  const credit = info.c.map((part) => typeof part?.tx === 'string' ? part.tx : '').join('').trim();
  if (!credit) return '';
  // Pre-roll credits can be timestamped before the audio begins.
  const time = Math.max(0, info.t);
  const minutes = String(Math.floor(time / 60000)).padStart(2, '0');
  const seconds = ((time % 60000) / 1000).toFixed(3).padStart(6, '0');
  return '[' + minutes + ':' + seconds + ']' + credit;
}

export function readableLyrics(value) {
  if (typeof value !== 'string') return '';
  const rows = value.trim().split(/\r\n?|\n/).map(creditLine);
  const hasWords = rows.some((row) => {
    const words = row.replace(/^(?:\s*\[[^\]]*\])+\s*/, '').trim();
    return words && !/^(暂无歌词|暂无歌词信息|暂时没有歌词|暂无滚动歌词)[。！!]?$/u.test(words);
  });
  return hasWords ? rows.join('\n') : '';
}

