import { pinyin } from 'pinyin-pro';
import { toRomaji } from 'wanakana';
import { convert } from 'hangul-romanization';
export function reading(line) {
  if (line.roman) return line.roman;
  const t = line.text || '';
  if (/[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(t)) return toRomaji(t);
  if (/\p{Script=Hangul}/u.test(t)) return convert(t);
  if (/\p{Script=Han}/u.test(t)) return pinyin(t, { nonZh: 'consecutive' });
  return '';
}
