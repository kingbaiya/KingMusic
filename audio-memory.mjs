import { LRUCache } from 'lru-cache';
import { createStore } from 'zustand/vanilla';
export const sizes = [0, 32, 64, 128, 256];
export function createAudioMemory(initial = 64) {
  const state = createStore(() => ({ limit: 64, bytes: 0, count: 0, hits: 0 }));
  let cache,
    version = 0;
  function update() {
    state.setState({
      bytes: cache?.calculatedSize || 0,
      count: cache?.size || 0,
    });
  }
  function configure(limit) {
    if (!sizes.includes(limit)) return;
    version++;
    cache?.clear();
    cache = limit
      ? new LRUCache({
          maxSize: limit * 1048576,
          ttl: 600000,
          ttlAutopurge: true,
          disposeAfter: () => queueMicrotask(update),
        })
      : null;
    state.setState({ limit, hits: 0 });
    update();
  }
  configure(sizes.includes(initial) ? initial : 64);
  return {
    state,
    configure,
    get version() {
      return version;
    },
    clear() {
      configure(state.getState().limit);
    },
    take(track) {
      if (!track || track.online) return;
      const entry = cache?.get(track.id);
      if (!entry || entry.track !== track) return;
      state.setState((s) => ({ hits: s.hits + 1 }));
      return entry.audio;
    },
    save(track, audio, stamp) {
      if (
        stamp !== version ||
        !cache ||
        !track?.id ||
        track.online ||
        track.accountChoice
      )
        return;
      const size = audio?.length * audio?.numberOfChannels * 4;
      if (!Number.isSafeInteger(size) || size <= 0 || size > cache.maxSize)
        return;
      cache.set(track.id, { track, audio }, { size });
      update();
    },
  };
}
