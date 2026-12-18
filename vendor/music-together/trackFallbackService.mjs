/*! Yueby/music-together @ 910fd2a1012dbd6fa34231dd1269fa31631214ee · AGPL-3.0 · see LICENSE
 * packages/server/src/services/trackFallbackService.ts adapted by KingMusic, standalone JS subset. */
function normalizeText(input) {
  return input.toLowerCase().replace(/[\s\u3000]+/g, " ").replace(/[’'"“”]/g, "").replace(/[\(\)\[\]【】]/g, " ").replace(/[\-—_·•:：,，.。/\\|]/g, " ").replace(/\s+/g, " ").trim();
}
function tokenize(input) {
  const t = normalizeText(input);
  if (!t) return [];
  return t.split(" ").filter(Boolean);
}
function jaccard(a, b) {
  if (a.length === 0 || b.length === 0) return 0;
  const A = new Set(a);
  const B = new Set(b);
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  const union = A.size + B.size - inter;
  return union === 0 ? 0 : inter / union;
}
function normalizeArtists(artists) {
  const parts = [];
  for (const a of artists) {
    const s = normalizeText(a);
    if (!s) continue;
    for (const p of s.split(/\s*(?:&|,|\/|×|feat|ft|with)\s*/g)) {
      const v = p.trim();
      if (v) parts.push(v);
    }
  }
  const seen = /* @__PURE__ */ new Set();
  const out = [];
  for (const p of parts) {
    if (seen.has(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}
function hasVersionTag(title) {
  const t = normalizeText(title);
  return /(live|remix|instrumental|伴奏|纯音乐|翻唱|现场|混音)/.test(t);
}
export function durationOk(original, candidate) {
  if (!original.duration || !candidate.duration) return true;
  const diff = Math.abs(original.duration - candidate.duration);
  if (diff > 10) return false;
  return true;
}
export function scoreCandidate(original, candidate) {
  const titleA = tokenize(original.title);
  const titleB = tokenize(candidate.title);
  const titleSim = jaccard(titleA, titleB);
  const artistsA = normalizeArtists(original.artist);
  const artistsB = normalizeArtists(candidate.artist);
  const artistSim = jaccard(artistsA, artistsB);
  let durationSim = 0.5;
  if (original.duration && candidate.duration) {
    const diff = Math.abs(original.duration - candidate.duration);
    durationSim = diff <= 3 ? 1 : diff >= 10 ? 0 : 1 - (diff - 3) / 7;
  }
  const tagA = hasVersionTag(original.title);
  const tagB = hasVersionTag(candidate.title);
  const tagPenalty = !tagA && tagB ? 0.15 : 0;
  const score = 0.5 * titleSim + 0.35 * artistSim + 0.15 * durationSim - tagPenalty;
  return Math.max(0, Math.min(1, score));
}
