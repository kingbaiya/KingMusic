// The desktop shell can implement this contract without exposing the filesystem.
import { artworkURL } from '../../shared/theme.mjs';
export function mediaDevice(
  session = globalThis.navigator?.mediaSession,
  Metadata = globalThis.MediaMetadata,
) {
  const supported = new Set([
    'play',
    'pause',
    'previoustrack',
    'nexttrack',
    'seekto',
    'seekbackward',
    'seekforward',
  ]);
  return {
    publish(track, playing) {
      if (!session) return;
      try {
        const cover = track?.cover || '';
        const src = /^\/(?:art|cover)\/[\w.-]+$/.test(cover)
          ? cover
          : artworkURL(cover);
        session.metadata = track
          ? new Metadata({
              title: track.title,
              artist: track.artist,
              album: track.album,
              artwork: src ? [{ src }] : [],
            })
          : null;
        session.playbackState = track
          ? playing
            ? 'playing'
            : 'paused'
          : 'none';
      } catch {}
    },
    listen(actions) {
      const set = (fn) => {
        for (const key of supported)
          try {
            session?.setActionHandler(key, fn?.[key] || null);
          } catch {}
      };
      set(actions);
      return () => set(null);
    },
  };
}
