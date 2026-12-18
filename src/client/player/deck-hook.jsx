import { useEffect, useRef } from 'react';
import { request } from '../state/client.mjs';
export function useCompanion(
  p,
  db,
  setDB,
  lines,
  playSong,
  showLyrics,
  offset,
) {
  const ref = useRef();
  ref.current = { p, db, setDB, lines, playSong, offset };
  useEffect(() => {
    let stop = false,
      clock,
      stamp = 0,
      tab = crypto.randomUUID();
    const local = () => ref.current.db.tracks.filter((t) => t.demo == null);
    const run = (c) => {
      const { p } = ref.current;
      switch (c.kind) {
        case 'daily':
          ref.current.playSong({ ...c.song, accountChoice: true });
          break;
        case 'prev':
          p.skip(-1);
          break;
        case 'next':
          p.skip(1);
          break;
        case 'toggle':
          p.toggle();
          break;
        case 'pause':
          if (p.playing) p.toggle();
          break;
        case 'volume':
          p.setVolume(c.value);
          break;
        case 'seek':
          p.seek(c.value);
          break;
        case 'queue':
          p.setQueue(c.ids);
          break;
        case 'settings':
          p.shuffle(c.random);
          p.repeat(c.mode);
          break;
        case 'handoff':
        case 'play': {
          const t = local().find((t) => t.id === c.id);
          if (t) {
            p.playOne(t);
            if (c.seconds > 0) {
              let tries = 50;
              const timer = setInterval(() => {
                const d = ref.current.p;
                if (stop || !--tries) clearInterval(timer);
                else if (d.current.id === t.id && d.playing) {
                  d.seek(Math.min(t.duration || c.seconds, c.seconds));
                  clearInterval(timer);
                }
              }, 180);
            }
          }
          break;
        }
      }
    };
    const snapshot = () => {
      const { p, lines } = ref.current,
        position = p.audio.time || 0;
      return {
        id: p.current.id,
        relative: p.current.relative,
        title: p.current.title,
        artist: p.current.artist,
        playing: p.playing,
        position,
        duration: p.duration,
        volume: p.volume,
        mode: p.mode,
        random: p.random,
        lyric:
          lines?.findLast?.(
            (l) =>
              l.time != null && l.time <= position + (ref.current.offset || 0),
          )?.text || '',
      };
    };
    window.kingDesktop = {
      snapshot,
      showLyrics,
      file: (name, add) => {
        const { db, p } = ref.current;
        const song = db.tracks.find(
          (t) => t.relative?.toLowerCase() === name.toLowerCase(),
        );
        if (!song) return false;
        if (add) p.setQueue([...new Set([...p.queue, song.id])]);
        else p.playOne(song);
        return true;
      },
      run,
      open: async (id, append = false) => {
        const fresh = await request('/library');
        const song = fresh.tracks.find((t) => t.id === id);
        if (song) {
          ref.current.setDB(fresh);
          if (append)
            ref.current.p.setQueue([...new Set([...ref.current.p.queue, id])]);
          else ref.current.p.playOne(song);
        }
      },
    };
    async function poll() {
      if (stop) return;
      let ms = 5000;
      try {
        const p = ref.current.p;
        const r = await request('/lan-deck', {
          ...snapshot(),
          relative: undefined,
          title: undefined,
          artist: undefined,
          lyric: undefined,
          queue: p.queue.slice(0, 2000),
          tab,
          focused: document.hasFocus(),
        });
        if (stop) return;
        if (r.active) {
          ms = 780;
          if (r.stamp && r.stamp !== stamp) {
            stamp = r.stamp;
            ref.current.setDB(await request('/library'));
          }
          for (const c of r.commands || []) run(c);
        } else stamp = 0;
      } catch {}
      if (!stop) clock = setTimeout(poll, ms);
    }
    poll();
    return () => {
      stop = true;
      clearTimeout(clock);
      delete window.kingDesktop;
    };
  }, []);
}
