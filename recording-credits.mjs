import { ConverterFactory } from 'opencc-js/core';
import toCN from 'opencc-js/to/cn';
import { LRUCache } from 'lru-cache';
const memo = new LRUCache({ max: 2048 });
let convert;
const aliases = new Map([
  ['jay chou', '周杰伦'],
  ['eason chan', '陈奕迅'],
  ['g.e.m. 邓紫棋', '邓紫棋'],
  ['g.e.m.邓紫棋', '邓紫棋'],
  ['lara梁心颐', '梁心颐'],
  ['林俊杰 jj lin', '林俊杰'],
]);
function fold(v) {
  const value = String(v || '')
    .normalize('NFKC')
    .trim()
    .toLowerCase();
  if (!/\p{Script=Han}/u.test(value) || value.length > 500) return value;
  const hit = memo.get(value);
  if (hit) return hit;
  convert ??= ConverterFactory(...toCN);
  const cn = convert(value);
  memo.set(value, cn);
  return cn;
}
export function recordingCredits(t) {
  const artist = fold(t.artist)
    .replace(/\\+u0026/gi, '&')
    .split(
      /\s*(?:[&、,;|]|\s+\/\s+|(?<=\p{Script=Han})\/|\/(?=\p{Script=Han})|\s+(?:feat\.?|ft\.?|featuring|×)\s+)\s*/iu,
    )
    .map((x) => aliases.get(x) || x)
    .join('、');
  let album = fold(t.album);
  // Some album titles repeat the entire performer credit after a multi-part name.
  if (artist.length >= 2 && album.endsWith(artist)) {
    const base = album.slice(0, -artist.length).trim();
    if (base.length >= 5 && /[·‧]/.test(base) && base.endsWith(fold(t.title)))
      album = base;
  }
  return { ...t, title: fold(t.title), artist, album };
}
