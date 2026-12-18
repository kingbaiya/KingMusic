import { sourceLabel } from '../../shared/library/discovery.mjs';
import { randomUUID } from 'node:crypto';
import { decodeLrc, readableLyrics } from '../../shared/library/music-text.mjs';
import { alignTranslation, displayLines } from '../../shared/lyrics/verses.mjs';
import {
  search,
  confidence,
  picture,
  imageFor,
  sourcePicture,
} from '../sources/providers.mjs';
import { sidecars } from './sidecars.mjs';
function fail(message, status = 400) {
  throw Object.assign(new Error(message), { status });
}
export function createMedia({
  get,
  put,
  library,
  root,
  sourceLyrics,
  artwork = sourcePicture,
}) {
  const files = sidecars({ root, get, put });
  const choices = new Map();
  const active = new Map();
  function exclusive(id, perform) {
    const prior = active.get(id) || Promise.resolve();
    const p = prior
      .catch(() => {})
      .then(perform)
      .finally(() => {
        if (active.get(id) === p) active.delete(id);
      });
    active.set(id, p);
    return p;
  }
  function view({ track }) {
    const info = get('artInfo:' + track.id);
    return info
      ? {
          ...track,
          cover: '/art/' + track.id + '?v=' + info.version,
          artSource: info.source,
          artFile: info.filename,
        }
      : track;
  }
  async function local(entry) {
    const { track } = entry;
    if (track.demo != null)
      return { source: '原创器乐', instrumental: true, text: '' };
    const id = track.id;
    const set = get('picked:' + id);
    if (set) return { ...set, custom: true };
    const text = await files.words(entry);
    if (text) return { source: '本地 LRC', text };
    const embedded = readableLyrics(get('track:' + id)?.words);
    if (embedded) return { source: '内嵌歌词', text: embedded };
    const cached = get('lyrics:' + id);
    if (cached)
      return {
        ...cached,
        custom: true,
        instrumental: cached.instrumental || cached.source === '纯音乐',
      };
    return { source: '暂无本地歌词', text: '' };
  }
  async function cached(entry, kind) {
    const id = entry.track.id;
    if (kind === 'cover') {
      const key = 'artInfo:' + id,
        info = get(key);
      if (info)
        return {
          key,
          info,
          item: { ...get('artData:' + id), filename: info.filename },
        };
    } else {
      const key = (get('picked:' + id) ? 'picked:' : 'lyrics:') + id;
      const item = get(key);
      if (item?.text) return { key, info: item, item };
    }
  }
  async function gap(entry) {
    const item = await local(entry),
      exports = [];
    for (const kind of ['lyrics', 'cover']) {
      const v = await cached(entry, kind);
      if (v && !(await files.exists(entry, v.item, kind))) exports.push(kind);
    }
    return {
      id: entry.track.id,
      lyrics: !item.text && !item.instrumental,
      cover: !view(entry).cover,
      exports,
    };
  }
  async function gaps() {
    const rows = [];
    for (const entry of library.values()) {
      if (entry.track.demo != null) continue;
      try {
        rows.push(await gap(entry));
      } catch {
        rows.push({
          id: entry.track.id,
          exports: [],
          error: '无法读取本地文件',
        });
      }
    }
    return rows;
  }
  async function save(entry, kind, item, auto) {
    const { id } = entry.track;
    const pic =
      kind === 'cover' ? item.picture || (await imageFor(item)) : null;
    return exclusive(id, async () => {
      if (library.get(id) !== entry) return false;
      if (auto) {
        if (
          kind === 'cover' &&
          (view(entry).cover || (await files.adjacent(entry)))
        )
          return false;
        if (kind === 'lyrics') {
          const old = await local(entry);
          if (old.text || old.instrumental) return false;
        }
      }
      const filename = await files.write(entry, kind, pic || item);
      if (pic) {
        put('artData:' + id, pic);
        put('artInfo:' + id, {
          source: item.source,
          version: randomUUID(),
          filename,
        });
      } else {
        put((auto ? 'lyrics:' : 'picked:') + id, {
          source: item.source,
          text: item.text,
          instrumental: item.instrumental,
          bilingual: item.bilingual,
          filename,
        });
      }
      return filename || true;
    });
  }
  async function fill(entry, kind, source = 'all', useOriginal = false) {
    const { track } = entry;
    if (kind === 'cover' && view(entry).cover) return 'skip';
    if (kind === 'lyrics') {
      const item = await local(entry);
      if (item.text || item.instrumental) return 'skip';
    }
    const original = useOriginal && entry.downloadSource;
    if (original) {
      const item =
        kind === 'cover'
          ? original.cover &&
            (await artwork(original)
              .then((picture) => ({
                source: sourceLabel(original.key),
                picture,
              }))
              .catch(() => null))
          : await sourceLyrics(original.id).catch(() => null);
      if (item && (item.picture || item.text || item.instrumental))
        return (await save(entry, kind, item, true)) ? 'saved' : 'skip';
    }
    if (!track.artist || track.artist === '未知歌手' || !track.duration)
      return 'none';
    const { results, failed } = await search(
      track,
      kind,
      track.title,
      track.artist,
      source,
      true,
    );
    const matches = results.filter((x) => confidence(track, x) > 0);
    if (!matches.length) return failed.length ? 'partial' : 'none';
    for (const item of matches.slice(0, 3)) {
      if (kind === 'cover') {
        try {
          item.picture = await imageFor(item);
        } catch {
          continue;
        }
      }
      return (await save(entry, kind, item, true)) ? 'saved' : 'skip';
    }
    return 'error';
  }
  async function lyrics(entry, online) {
    let item = await local(entry);
    if (online && !item.text && !item.instrumental) {
      try {
        const status = await fill(entry, 'lyrics', 'LRCLIB');
        item =
          status === 'saved'
            ? await local(entry)
            : { source: '未找到准确匹配', text: '' };
      } catch {
        return { source: '歌词保存或查询失败', text: '' };
      }
    }
    if (item.text) {
      item = await files.translate(entry, item);
      item.bilingual = displayLines(item.text).some((l) => l.translation);
    }
    return item;
  }
  async function preview(token) {
    const match = choices.get(token);
    if (!match || match.kind !== 'cover') fail('预览已过期', 404);
    return imageFor(match.item, 250);
  }

  async function command(entry, body) {
    const { op, kind } = body,
      { id } = entry.track;
    if (entry.track.demo != null) fail('仅支持本地歌曲');
    if (op === 'fill' || op === 'export') {
      const outcome = {};
      await Promise.all(
        ['lyrics', 'cover']
          .filter((k) => body[k] === true)
          .map(async (k) => {
            try {
              if (op === 'fill') {
                outcome[k] = await fill(
                  entry,
                  k,
                  'all',
                  body.fromDownload === true,
                );
                return;
              }
              outcome[k] = await exclusive(id, async () => {
                if (library.get(id) !== entry) return 'skip';
                const data = await cached(entry, k);
                if (!data || (await files.exists(entry, data.item, k)))
                  return 'skip';
                const filename = await files.write(entry, k, data.item);
                put(data.key, { ...data.info, filename });
                return 'saved';
              });
            } catch (e) {
              outcome[k] =
                e.status === 503
                  ? 'offline'
                  : e.code &&
                      /^(?:EACCES|ENOSPC|EPERM|EROFS|ENOENT)$/.test(e.code)
                    ? 'disk'
                    : 'error';
            }
          }),
      );
      return { track: view(entry), outcome, gap: await gap(entry) };
    }
    if (!['cover', 'lyrics'].includes(kind)) fail('未知类型');
    if (op === 'search') {
      const { results, failed } = await search(
        entry.track,
        kind,
        body.title,
        body.artist,
        body.provider || (body.plain ? 'lyrics.ovh' : 'all'),
      );
      const rows = results.map((item) => {
        const token = randomUUID();
        choices.set(token, { item, id, kind });
        if (choices.size > 200) choices.delete(choices.keys().next().value);
        return {
          title: item.title,
          artist: item.artist,
          album: item.album,
          duration: item.duration,
          source: item.source,
          token,
          exact: !!confidence(entry.track, item),
          instrumental: item.instrumental,
          bilingual: item.bilingual,
          text: item.text?.slice(0, 1500),
        };
      });
      return { rows, failed };
    }
    let filename;
    if (op === 'reset') {
      await exclusive(id, async () => {
        for (const k of kind === 'cover'
          ? ['artInfo', 'artData']
          : ['picked', 'lyrics'])
          put(k + ':' + id, null);
      });
    } else {
      let item;
      if (op === 'choose') {
        const match = choices.get(body.token);
        if (!match || match.id !== id || match.kind !== kind)
          fail('候选已过期，请重新搜索');
        item = match.item;
      } else if (op === 'file') {
        const bytes = Buffer.from(body.data || '', 'base64');
        if (kind === 'cover')
          item = { source: '自选封面', picture: picture(bytes) };
        else {
          if (bytes.length > 1048576) fail('歌词不能超过 1 MB');
          const text = readableLyrics(decodeLrc(bytes));
          if (!text || text.includes('\0')) fail('没有可用的歌词');
          item = { source: '自选歌词', text };
          if (body.translation === true) {
            const current = await local(entry);
            if (!current.text) fail('请先添加原文歌词');
            const merged = alignTranslation(current.text, text);
            if (!merged) fail('时间戳或行数不匹配，未保存。请核对译文版本。');
            item = { source: '原文与自选译文', text: merged, bilingual: true };
          }
        }
      } else fail('未知操作');
      try {
        filename = await save(entry, kind, item, false);
      } catch (e) {
        if (e.status) throw e;
        fail('无法保存，请检查图片来源、曲库路径和写入权限', 500);
      }
      if (!filename) fail('曲库已更新，请重试');
    }
    return {
      track: view(entry),
      filename: typeof filename === 'string' ? filename : undefined,
    };
  }
  return { view, command, gaps, lyrics, preview, adjacent: files.adjacent };
}
