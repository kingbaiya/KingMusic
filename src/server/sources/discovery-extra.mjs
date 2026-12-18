import { XMLParser } from 'fast-xml-parser';
import { lookup } from 'node:dns/promises';
import { get } from 'node:https';
import ipaddr from 'ipaddr.js';
import { LRUCache } from 'lru-cache';
import { randomUUID } from 'node:crypto';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseBillboardChart } from '../../../vendor/otter-music/billboard.mjs';
import { normalizeAwardResponse } from '../../../vendor/otter-music/awards.mjs';
const fail = () => {
  throw Object.assign(Error('未能取得公开内容，请检查地址或稍后重试'), {
    status: 422,
  });
};
const audio = new LRUCache({ max: 1000, ttl: 6 * 3600000 }),
  cache = new LRUCache({ max: 60, ttl: 3600000 });
export function publicUrl(s) {
  const u = new URL(s);
  if (
    u.protocol !== 'https:' ||
    u.port ||
    u.username ||
    u.password ||
    s.length > 2000 ||
    ipaddr.isValid(u.hostname.replace(/[\[\]]/g, '')) ||
    !u.hostname.includes('.')
  )
    fail();
  return u;
}
async function podcast(url, range, hop = 0) {
  if (hop > 3) fail();
  const u = publicUrl(url);
  const answers = await lookup(u.hostname, { all: true });
  if (
    !answers.length ||
    answers.some((a) => ipaddr.process(a.address).range() !== 'unicast')
  )
    fail();
  const ip = answers.find((a) => a.family === 4) || answers[0];
  const r = await new Promise((resolve, reject) => {
    const req = get(
      u,
      {
        agent: false,
        family: ip.family,
        lookup: (host, options, cb) => cb(null, ip.address, ip.family),
        headers: {
          'User-Agent': 'KingMusic/1.0',
          ...(range ? { Range: range } : {}),
        },
        signal: AbortSignal.timeout(range !== undefined ? 7200000 : 15000),
      },
      resolve,
    );
    req.on('error', reject);
    req.setTimeout(18000, () => req.destroy(Error('timeout')));
  });
  if (r.statusCode >= 300 && r.statusCode < 400 && r.headers.location) {
    r.destroy();
    return podcast(new URL(r.headers.location, u).href, range, hop + 1);
  }
  if (![200, 206].includes(r.statusCode)) {
    r.destroy();
    fail();
  }
  return r;
}
export async function serveEpisode(req, res, id) {
  const url = audio.get(id);
  if (
    !url ||
    (req.headers.range && !/^bytes=\d{1,14}-\d{0,14}$/.test(req.headers.range))
  )
    fail();
  const r = await podcast(url, req.headers.range || '');
  if (!/^audio\//i.test(r.headers['content-type'] || '')) {
    r.destroy();
    fail();
  }
  for (const k of [
    'content-type',
    'content-length',
    'content-range',
    'accept-ranges',
  ])
    if (r.headers[k]) res.setHeader(k, r.headers[k]);
  res.statusCode = r.statusCode;
  res.setHeader('Cache-Control', 'private, no-store');
  if (req.method === 'HEAD') {
    r.destroy();
    return res.end();
  }
  await pipeline(r, res);
}
async function read(stream, max = 5 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const x of stream) {
    size += x.length;
    if (size > max) fail();
    chunks.push(x);
  }
  return Buffer.concat(chunks).toString('utf8');
}
const text = (s) =>
  String(s || '')
    .slice(0, 220)
    .replaceAll('&amp;', '&');
export function parseFeed(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) fail();
  const d = new XMLParser({
      ignoreAttributes: false,
      processEntities: false,
      parseTagValue: false,
      maxNestedTags: 40,
    }).parse(xml),
    channel = d.rss?.channel;
  if (!channel) fail();
  const rows = [channel.item]
    .flat()
    .slice(0, 150)
    .flatMap((t) => {
      try {
        const url = publicUrl(
          [t.enclosure].flat()[0]['@_url'].replaceAll('&amp;', '&'),
        ).href;
        const id = randomUUID();
        audio.set(id, url);
        return [{ id, title: text(t.title), artist: text(t.pubDate) }];
      } catch {
        return [];
      }
    });
  return { name: text(channel.title), rows };
}
export async function discoverExtra(b) {
  try {
    if (b.op === 'feed') {
      return parseFeed(await read(await podcast(b.url)));
    }
    if (
      !['grammy', 'gma', 'billboard'].includes(b.op) ||
      !Number.isInteger(b.year) ||
      b.year < 1959 ||
      b.year > new Date().getFullYear()
    )
      fail();
    const board = b.op === 'billboard',
      url = board
        ? 'https://www.billboard.com/charts/hot-100/'
        : 'https://chartly-api.pages.dev/api/awards/' + b.op + '/' + b.year;
    if (cache.has(url)) return cache.get(url);
    try {
      const r = await fetch(url, {
        signal: AbortSignal.timeout(15000),
        headers: { 'User-Agent': 'Mozilla/5.0' },
      });
      if (!r.ok) fail();
      const raw = await read(Readable.fromWeb(r.body), 9000000);
      const rows = board
        ? parseBillboardChart(raw).map((t) => ({
            title: t.title,
            artist: t.artist,
            award: '#' + t.rank,
          }))
        : normalizeAwardResponse(JSON.parse(raw), b.op, b.year).categories.map(
            (t) => ({
              title: t.title || t.winner,
              artist: t.title ? t.winner : '',
              award: t.name,
            }),
          );
      if (!rows.length) fail();
      const out = { rows: rows.slice(0, 200) };
      cache.set(url, out);
      return out;
    } catch {
      if (b.op !== 'grammy') fail();
      const out = await grammyBackup(b.year);
      cache.set(url, out);
      return out;
    }
  } catch {
    fail();
  }
}
export async function grammyBackup(year) {
  const n = year - 1958,
    tail =
      n % 100 >= 11 && n % 100 <= 13
        ? 'th'
        : { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] || 'th';
  const url =
    'https://en.wikipedia.org/wiki/' + n + tail + '_Annual_Grammy_Awards';
  const r = await fetch(url, {
    signal: AbortSignal.timeout(13000),
    redirect: 'error',
  });
  if (!r.ok) fail();
  const { load } = await import('cheerio'),
    $ = load(await read(Readable.fromWeb(r.body))),
    rows = [];
  $('td').each((i, v) => {
    const cell = $(v),
      award = cell.find('a[href*="Grammy_Award_for_"]').first().text().trim();
    if (!award || award.length > 120) return;
    cell
      .children('ul')
      .first()
      .children('li')
      .children('b,strong')
      .each((_, el) => {
        const winner = $(el).text().trim();
        if (!winner || winner.length > 280) return;
        const [title, ...artist] = winner.split(/ [–—-] /);
        rows.push({
          award,
          title: title.replace(/^[“"]|["”](?=\s*\(|$)/g, ''),
          artist: artist.join(' '),
        });
      });
  });
  if (!rows.length) fail();
  return {
    rows,
    source: url,
    name: '格莱美奖 · ' + year + ' · 备用资料（部分奖项）',
  };
}
