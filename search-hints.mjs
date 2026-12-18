import Fuse from 'fuse.js';
import { pinyin } from 'pinyin-pro';
import { Converter } from 'opencc-js/t2cn';
const simplified = Converter({ from: 'tw', to: 'cn' });
const normalize = (s) => simplified(s.normalize('NFKC')).trim().toLowerCase();
export function searchHints(term, rows) {
  const raw = term.trim(),
    q = normalize(raw);
  if (!q) return [];
  const labels = [
    ...new Set(
      rows
        .flatMap((t) => [t.artist, t.title])
        .filter((s) => s && s.length < 64 && s !== '未知歌手'),
    ),
  ].slice(0, 4000);
  const keys = ['text'];
  const entries = labels.map((label) => ({ label, text: normalize(label) }));
  if (/^[a-z ]{2,}$/i.test(q)) {
    keys.push('full', 'abbr');
    for (const e of entries) {
      const syllables = pinyin(e.text, {
        toneType: 'none',
        type: 'array',
        nonZh: 'consecutive',
      });
      e.full = syllables.join('').replaceAll(' ', '');
      e.abbr = syllables.map((x) => x[0]).join('');
    }
  }
  const matches = new Fuse(entries, {
    keys,
    threshold: q.length <= 2 ? 0.1 : 0.35,
    ignoreLocation: true,
  }).search(q.replaceAll(' ', ''), { limit: 6 });
  return [...new Set([simplified(raw), ...matches.map((x) => x.item.label)])]
    .filter((x) => x !== raw)
    .slice(0, 4);
}
