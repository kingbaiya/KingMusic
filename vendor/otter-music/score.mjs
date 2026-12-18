// Adapted from DJChanahCJD/otter-music src/lib/audio-match.ts. See LICENSE.
// The normalization helpers receive KingMusic's pre-split artist names.
import { Converter } from 'opencc-js/t2cn';
const simplified = Converter({ from: 'tw', to: 'cn' });
const convertT2SOnly = (x) =>
  simplified(x.normalize('NFKC')).trim().toLowerCase();
const normalizeText = (x) => convertT2SOnly(x).replace(/[\p{P}\p{S}\s]+/gu, '');
const normalizeArtists = (artists) => artists.map(normalizeText).sort();
function scoreAutoMatchCandidate(target, candidate, originalIndex) {
  let score = 0;
  const sameArtistSet =
    normalizeArtists(target.artist).join('/') ===
    normalizeArtists(candidate.artist).join('/');
  if (sameArtistSet) {
    score += 100;
  } else {
    const tSet = new Set(normalizeArtists(target.artist));
    const cSet = new Set(normalizeArtists(candidate.artist));
    for (const a of tSet) {
      if (cSet.has(a)) {
        score += 40;
        break;
      }
    }
  }
  if (normalizeText(target.name) === normalizeText(candidate.name))
    score += 100;
  if (convertT2SOnly(target.name) === convertT2SOnly(candidate.name)) {
    score += 50;
  }
  score += Math.max(0, 20 - originalIndex);
  return score;
}
export { scoreAutoMatchCandidate };
