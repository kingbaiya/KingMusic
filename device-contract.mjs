// Local-only contract. Intentionally retains no URLs, credentials, local paths or remote transports.
export const deviceFeatures = Object.freeze({
  version: 1,
  remote: false,
  sync: false,
});
export function playbackSnapshot({ current, queue = [], position = 0, mode }) {
  const id = (t) =>
    typeof t === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(t) ? t : null;
  return {
    version: deviceFeatures.version,
    track: id(current?.id),
    queue: queue.map(id).filter(Boolean),
    position: Number.isFinite(position) ? Math.max(0, position) : 0,
    mode: [0, 1, 2].includes(mode) ? mode : 0,
  };
}
