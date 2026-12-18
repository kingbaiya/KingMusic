export function suitableTiming(lines, duration) {
  if (!Array.isArray(lines) || !lines.length) return false;
  let last = -1;
  for (const l of lines) {
    if (!Number.isFinite(l.time) || l.time < 0 || l.time < last) return false;
    if (duration > 0 && l.time > duration + 2) return false;
    if (
      duration > 0 &&
      l.words?.some(
        (w) => Number.isFinite(w.endTime) && w.endTime > duration * 1000 + 4000,
      )
    )
      return false;
    last = l.time;
  }
  return lines.some(
    (l) => l.text?.trim() || l.words?.some((w) => w.word?.trim()),
  );
}
export function timingScore(track, candidate, score) {
  const delta = Math.abs(track.duration - candidate.duration);
  return (
    score +
    (candidate.album &&
    candidate.album === track.album?.trim() &&
    candidate.album !== '未知专辑'
      ? 0.12
      : 0) +
    (Number.isFinite(delta) && delta <= 1 ? 0.08 : 0)
  );
}
