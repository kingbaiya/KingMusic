import { request } from './client.mjs';
import { readPref, remember } from '../../shared/playback/playback.mjs';
import { chinaDay } from '../discovery/home-feed.mjs';
import pLimit from 'p-limit';
export async function checkArtists(force = false, say) {
  const old = readPref('watch-baseline', {}),
    rows = readPref('updates', []),
    today = chinaDay();
  if (!force && readPref('watch-date', '') === today) return rows;
  const stars = JSON.parse(localStorage.kmArtists || '[]').slice(0, 60),
    limit = pLimit(2);
  let count = 0;
  await Promise.allSettled(
    stars.map((s) =>
      limit(async () => {
        const b = {
          op: 'artistAlbums',
          key: s.key,
          id: s.id,
          name: s.name,
          page: 0,
        };
        const k = s.key + ':' + s.id,
          items = (await request('/explore', b)).items;
        if (!items?.length) return;
        if (old[k])
          for (const x of items) {
            if (!old[k].includes(x.id)) {
              rows.unshift(s.name + ' ' + x.name);
              count++;
            }
          }
        old[k] = items.map((x) => x.id);
      }),
    ),
  );
  remember('watch-date', today);
  remember('watch-baseline', old);
  const updates = [...new Set(rows)].slice(0, 100);
  remember('updates', updates);
  if (count) say?.('收藏歌手有新作品 · 音乐工具 → 音乐发现');
  return updates;
}
