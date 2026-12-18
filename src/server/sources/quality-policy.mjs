// Music Together streamUrlResolver's descending ladder, intersected with LX
// declarations and the provider's playable formats. Never upscale a track.
export const tiers = ['flac24bit', 'flac', '320k', '192k', '128k'];
export function qualityPlan(preferred, supported, sizes) {
  const start = preferred === 'auto' ? 0 : tiers.indexOf(preferred);
  return tiers
    .slice(start < 0 ? -1 : start)
    .filter((q) => supported.includes(q) && Object.hasOwn(sizes, q));
}
