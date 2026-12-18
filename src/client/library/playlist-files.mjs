import Papa from 'papaparse';
import { onlineRecord } from '../../shared/library/collections.mjs';
import { sameRecording } from '../../shared/library/discovery.mjs';
const clean = (x) => String(x || '').replace(/[\r\n]/g, ' ');
export function serialize(songs, format) {
  const rows = songs.map((t) => ({
    id: t.id,
    artist: t.artist,
    title: t.title,
    album: t.album,
    duration: t.duration,
    relative: t.online ? '' : t.relative || '',
    ...(t.online ? { key: t.key, sourceId: t.sourceId, via: t.via || '' } : {}),
  }));
  if (format === 'json')
    return JSON.stringify(
      {
        version: 1,
        tracks: songs.map((t, i) => (t.online ? onlineRecord(t) : rows[i])),
      },
      null,
      2,
    );
  if (format === 'csv')
    return (
      '\uFEFF' +
      Papa.unparse(rows, {
        columns: [
          'id',
          'artist',
          'title',
          'album',
          'duration',
          'relative',
          'key',
          'sourceId',
          'via',
        ],
        escapeFormulae: true,
      })
    );
  return (
    '#EXTM3U\n' +
    rows
      .map(
        (t) =>
          '#EXTINF:' +
          Math.floor(t.duration || 0) +
          ',' +
          clean(t.artist) +
          ' - ' +
          clean(t.title) +
          '\n' +
          (t.relative
            ? './' + clean(t.relative).replaceAll('\\', '/')
            : '#KINGMUSIC:' + JSON.stringify(t) + '\nkingmusic:' + t.id),
      )
      .join('\n') +
    '\n'
  );
}
const norm = (x) =>
  String(x || '')
    .normalize('NFKC')
    .toLowerCase()
    .trim();
export function parseManifest(text, format, own) {
  text = text.replace(/^\uFEFF/, '');
  let rows = [];
  if (format === 'json') {
    const obj = JSON.parse(text);
    rows = Array.isArray(obj) ? obj : obj.tracks || obj.songs;
  } else if (format === 'csv') {
    const parsed = Papa.parse(text, { header: true, skipEmptyLines: 'greedy' });
    if (parsed.errors.length) throw Error('CSV 行列不一致，请检查文件');
    rows = parsed.data;
  } else {
    let label = {};
    for (const line of text.split(/\r?\n/)) {
      const s = line.trim();
      if (s.startsWith('#EXTINF:')) {
        const name = s.slice(s.indexOf(',') + 1),
          i = name.indexOf(' - ');
        label =
          i > 0 ? { artist: name.slice(0, i), title: name.slice(i + 3) } : {};
      } else if (s.startsWith('#KINGMUSIC:')) {
        const t = JSON.parse(s.slice(11));
        label = {
          ...label,
          key: t.key,
          sourceId: t.sourceId,
          via: t.via,
          artist: t.artist,
          title: t.title,
          duration: t.duration,
          album: t.album,
        };
      } else if (s && !s.startsWith('#')) {
        rows.push({
          ...label,
          ...(s.startsWith('kingmusic:')
            ? { id: s.slice(10) }
            : { relative: s }),
        });
        label = {};
      }
    }
  }
  if (!Array.isArray(rows) || rows.length > 5000)
    throw Error('只支持最多 5000 行的清单');
  const result = new Map();
  let missed = 0;
  for (const row of rows) {
    if (!row || typeof row !== 'object') {
      missed++;
      continue;
    }
    let t = own.find((x) => x.id === row.id);
    const rel = norm(row.relative).replaceAll('\\', '/').replace(/^\.\//, '');
    if (!t && rel)
      t = own.find((x) => norm(x.relative).replaceAll('\\', '/') === rel);
    if (!t && row.key && row.key !== 'webdav')
      t = onlineRecord({
        ...row,
        online: true,
        duration: Number(row.duration),
      });
    if (!t) {
      const filename = rel.split('/').at(-1);
      const matches = own.filter(
        (x) =>
          (filename && norm(x.filename) === filename) ||
          (row.title &&
            row.artist &&
            norm(x.title) === norm(row.title) &&
            norm(x.artist) === norm(row.artist) &&
            (!row.duration ||
              Math.abs(x.duration - Number(row.duration)) <= 3)),
      );
      if (matches.length === 1) t = matches[0];
    }
    if (t) result.set(t.id, t);
    else missed++;
  }
  return {
    songs: [...result.values()].slice(0, 500),
    missed,
    total: rows.length,
  };
}
export function mergeTracks(left, right, local = false, preserve = false) {
  const chosen = preserve ? [...left] : [];
  for (const song of preserve ? right : [...left, ...right]) {
    const i = chosen.findIndex(
      (t) =>
        t.id === song.id ||
        (t.duration &&
          song.duration &&
          sameRecording(t, song) &&
          (!t.album || !song.album || t.album === song.album)),
    );
    if (i < 0) chosen.push(song);
    else if (local && chosen[i].online && !song.online) chosen[i] = song;
  }
  return chosen;
}

export function syncTracks(base, incoming, seen = []) {
  if (base.some((t) => !t)) throw Error('歌单中有未定位的歌曲，请恢复后再同步');
  if (!incoming?.length) throw Error('未读取到歌曲，请检查来源');
  const known = new Set(seen);
  const rows = mergeTracks(
    base,
    incoming.filter((t) => !known.has(t.id)),
    false,
    true,
  );
  if (rows.length > 2000) throw Error('同步后将超过 2000 首，请先整理歌单');
  return {
    rows,
    added: rows.length - base.length,
    seen: [...new Set([...known, ...incoming.map((t) => t.id)])].slice(-2000),
  };
}
