import { TTMLParser, toAmllLyrics } from '@applemusic-like-lyrics/ttml';
import { DOMParser } from '@xmldom/xmldom';
import { parseTTML, parseQRC, parseYRC, parseKRC } from 'lyric-kit';
import { decodeKrc } from '../../../vendor/music-together/kugouLyricService.mjs';
import { payload } from '../sources/together-api.mjs';
import { decodeLrc } from '../../shared/library/music-text.mjs';
import fs from 'node:fs/promises';
import path from 'node:path';
const max = 512 * 1024;
const parser = new TTMLParser({
  domParser: new DOMParser({
    onError(level) {
      if (level !== 'warning') throw Error('TTML');
    },
  }),
});
function ttml(text) {
  const amll = toAmllLyrics(parser.parse(text)).lines;
  if (amll.some((l) => l.words.length > 1)) return amll;
  // Standard W3C documents can omit Apple-specific metadata and line IDs.
  return parseTTML(text, {
    domParser: new DOMParser({
      onError(level) {
        if (level !== 'warning') throw Error('TTML');
      },
    }),
  }).lines;
}
export async function parseTiming(kind, bytes, allowLine = false) {
  if (!bytes?.length || bytes.length > max) return null;
  const text =
    kind === 'krc' && bytes.subarray(0, 4).toString() === 'krc1'
      ? await decodeKrc(bytes)
      : decodeLrc(bytes);
  if (/<!(DOCTYPE|ENTITY)/i.test(text)) return null;
  const raw =
    kind === 'ttml'
      ? ttml(text)
      : kind === 'yrc'
        ? parseYRC(text, { applyOffset: true }).lines
        : kind === 'qrc'
          ? parseQRC(text, { applyOffset: true }).lines
          : parseKRC(text, { applyOffset: true }).lines;
  if (raw.length > 3000) return null;
  const lines = [];
  for (const row of raw) {
    const words = row.words?.map(({ word, startTime, endTime }) => ({
      word,
      startTime,
      endTime,
    }));
    if (
      !words?.length ||
      words.length > 400 ||
      words.some(
        (w) =>
          typeof w.word !== 'string' ||
          !Number.isFinite(w.startTime) ||
          !Number.isFinite(w.endTime) ||
          w.startTime < 0 ||
          w.endTime < w.startTime ||
          w.endTime >= 86400000,
      )
    )
      continue;
    const text = words
      .map((w) => w.word)
      .join('')
      .trim();
    if (!text) continue;
    lines.push({
      time: words[0].startTime / 1000,
      text,
      words,
      translation: row.translatedLyric || '',
      roman: row.romanLyric || '',
      bg: !!row.isBG,
      duet: !!row.isDuet,
    });
  }
  if (
    !lines.length ||
    (!allowLine && !lines.some((l) => l.words.length > 1)) ||
    Buffer.byteLength(JSON.stringify(lines)) > 900 * 1024
  )
    return null;
  lines.sort((a, b) => a.time - b.time);
  return {
    lines,
    source: kind.toUpperCase(),
    text: lines.map((l) => l.text).join('\n'),
  };
}
export async function localTiming(file) {
  if (!file) return null;
  const stem = file.slice(0, -path.extname(file).length);
  for (const kind of ['ttml', 'yrc', 'krc', 'qrc']) {
    try {
      const p = stem + '.' + kind,
        s = await fs.lstat(p);
      if (s.isFile() && !s.isSymbolicLink() && s.size <= max) {
        const result = await parseTiming(kind, await fs.readFile(p));
        if (result) return { ...result, source: '本地 · ' + result.source };
      }
    } catch {}
  }
  return null;
}
export function createTimings(request = fetch) {
  const cache = new Map(),
    pending = new Map();
  async function load(kind, platform, id) {
    const signal = AbortSignal.timeout(6800);
    async function get(url, allowDb = false) {
      for (let i = 0; i < 4; i++) {
        const r = await request(url, {
          signal,
          redirect: 'manual',
          headers: { 'User-Agent': 'Mozilla/5.0' },
        });
        if (allowDb && [301, 302, 303, 307, 308].includes(r.status)) {
          await r.body?.cancel();
          const to = new URL(r.headers.get('location') || '', url);
          if (
            to.protocol !== 'https:' ||
            to.port ||
            to.username ||
            to.password ||
            ![
              'amlldb.bikonoo.com',
              'api.beta.amllhub.bikonoo.com',
              'api.amllhub.bikonoo.com',
            ].includes(to.hostname)
          )
            throw Error();
          url = to.href;
          continue;
        }
        if (r.status === 404) {
          await r.body?.cancel();
          return null;
        }
        return payload(r, allowDb ? max : 1024 * 1024);
      }
    }
    const json = async (url) => JSON.parse((await get(url)).toString('utf8'));
    if (kind === 'ttml') {
      const dir = platform === 'net' ? 'ncm-lyrics' : 'qq-lyrics';
      return parseTiming(
        kind,
        await get(
          'https://amlldb.bikonoo.com/' + dir + '/' + id + '.ttml',
          true,
        ),
      );
    }
    if (kind === 'yrc') {
      const d = await json(
        'https://music.163.com/api/song/lyric/v1?id=' +
          id +
          '&lv=-1&tv=-1&rv=-1&yv=-1&ytv=-1&yrv=-1',
      );
      return d.yrc?.lyric ? parseTiming(kind, Buffer.from(d.yrc.lyric)) : null;
    }
    const base = 'https://lyrics.kugou.com/';
    const d = await json(base + 'search?ver=1&man=yes&client=pc&hash=' + id);
    const c = d.candidates?.find((t) => t.id && t.accesskey);
    if (!c) return null;
    const f = await json(
      base +
        'download?ver=1&client=pc&charset=utf8&fmt=krc&' +
        new URLSearchParams({ id: c.id, accesskey: c.accesskey }),
    );
    return f.fmt === 'krc' && f.content
      ? parseTiming(kind, Buffer.from(f.content, 'base64'))
      : null;
  }
  return async (kind, key) => {
    const valid =
      kind === 'ttml'
        ? /^(net-[1-9]\d{0,14}|qq-[a-zA-Z0-9]{14})$/
        : kind === 'yrc'
          ? /^net-[1-9]\d{0,14}$/
          : kind === 'krc'
            ? /^kg-[A-F0-9]{32}$/
            : null;
    if (!valid?.test(key)) return null;
    const id = kind + key,
      hit = cache.get(id);
    if (hit?.until > Date.now()) return hit.data;
    if (pending.has(id)) return pending.get(id);
    if (pending.size >= 10) return null;
    let failure = false;
    const job = load(kind, ...key.split('-'))
      .catch(() => {
        failure = true;
        return null;
      })
      .then((data) => {
        if (cache.size >= 36) cache.delete(cache.keys().next().value);
        cache.set(id, {
          data,
          until: Date.now() + (failure ? 30000 : data ? 21600000 : 600000),
        });
        return data;
      })
      .finally(() => pending.delete(id));
    pending.set(id, job);
    return job;
  };
}
