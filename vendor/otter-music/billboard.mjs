// Adapted from DJChanahCJD/otter-music @ b0e1744d244df8ef3f08068b3b2cd1e22bd0877c (MIT)
const BILLBOARD_CHART_SLUGS = [
  'billboard-global-200',
  'billboard-global-excl-us',
  'hot-100',
  'r-b-hip-hop-songs',
  'rock-songs',
  'country-songs',
  'dance-electronic-songs',
  'latin-songs',
  'billboard-200',
  'top-album-sales',
  'artist-100',
];
const ROW_SPLITTER = '<div class="o-chart-results-list-row-container">';
const decodeEntities = (s) =>
  s
    .replace(/&#(\d+);/g, (_, d) => String.fromCharCode(Number(d)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h) =>
      String.fromCharCode(parseInt(h, 16)),
    )
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#039;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
const stripTags = (s) =>
  s
    .replace(/<[^>]*>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
function parseBillboardChart(html) {
  const parts = html.split(ROW_SPLITTER).slice(1);
  const entries = [];
  for (const part of parts) {
    const chunkEnd = part.indexOf(ROW_SPLITTER);
    const chunk = chunkEnd === -1 ? part : part.slice(0, chunkEnd);
    const rankM = chunk.match(
      /class="c-label[^"]*"[^>]*>\s*(\d{1,3})\s*<\/span>/,
    );
    const titleM = chunk.match(
      /<h3 id="title-of-a-story"[^>]*>([\s\S]*?)<\/h3>/,
    );
    const artistM = chunk.match(
      /<span[^>]*class="[^"]*c-label[^"]*a-no-trucate[^"]*"[^>]*>([\s\S]*?)<\/span>/,
    );
    if (!rankM || !titleM) continue;
    const title = decodeEntities(stripTags(titleM[1]));
    const artist = artistM ? decodeEntities(stripTags(artistM[1])) : title;
    if (!title || !artist) continue;
    const coverM = chunk.match(
      /<img class="c-lazy-image__img[^"]*"[^>]*src="([^"]+)"/,
    );
    const cover = coverM?.[1];
    entries.push({ rank: Number(rankM[1]), title, artist, cover });
  }
  return entries;
}
export { BILLBOARD_CHART_SLUGS, parseBillboardChart };
