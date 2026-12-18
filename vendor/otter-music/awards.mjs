// Adapted from DJChanahCJD/otter-music @ b0e1744d244df8ef3f08068b3b2cd1e22bd0877c (MIT)
const AWARDS_TTL = 7 * 24 * 60 * 60 * 1e3;
function grammyKind(name) {
  if (
    /Album Notes|Recording Package|Engineered Album|Immersive Audio/i.test(name)
  )
    return void 0;
  if (/\bSong\b/i.test(name)) return 'song';
  if (
    /Record of the Year|\bPerformance\b|\bSolo\b|\bCollaboration\b/i.test(name)
  )
    return 'song';
  if (
    /\bRecording\b/i.test(name) &&
    !/Remix|Audio Book|Narration|Storytelling|Opera/i.test(name)
  ) {
    return 'song';
  }
  if (/\bAlbum\b/i.test(name) || /\bSoundtrack\b/i.test(name)) return 'album';
  if (/\bNew [A-Za-z& ]*Artist\b/i.test(name)) return 'artist';
  return void 0;
}
function gmaKind(name) {
  if (/作词|作曲|编曲|制作人|录影带|MV|装帧|包装|录音|特别|评审/.test(name))
    return void 0;
  if (name.includes('\u4E13\u8F91') || name.includes('\u5531\u7247'))
    return 'album';
  if (/歌手|演唱|乐团|新人|组合|团体|演奏人|演奏奖|诠释/.test(name))
    return 'album';
  if (name.includes('\u6B4C\u66F2')) return 'song';
  return void 0;
}
function awardTitleIsAlbum(award, name) {
  if (award === 'gma') return /专辑|唱片|装帧|包装|录音/.test(name);
  return /Album|Soundtrack|Package|Notes|Engineered|Immersive/i.test(name);
}
function awardWinnerIsTechnicalCredit(award, name) {
  if (award === 'gma') return /装帧|包装|录音/.test(name);
  return /Package|Notes|Engineered|Immersive/i.test(name);
}
function awardKind(award, name) {
  return award === 'grammy' ? grammyKind(name) : gmaKind(name);
}
const editionFromUrl = (url) => {
  const m = url?.match(/(\d+)(?:st|nd|rd|th)\b/i);
  const n = m ? Number(m[1]) : NaN;
  return Number.isInteger(n) && n > 0 ? n : void 0;
};
function normalizeAwardResponse(raw, award, fallbackYear) {
  const categories = (raw?.categories ?? [])
    .filter((c) => typeof c?.name === 'string' && typeof c?.winner === 'string')
    .map((c) => ({
      name: c.name,
      winner: c.winner,
      title: typeof c.title === 'string' && c.title ? c.title : null,
      kind: awardKind(award, c.name),
      nominees: Array.isArray(c.nominees)
        ? c.nominees.filter((n) => typeof n === 'string')
        : void 0,
    }));
  return {
    award,
    year: typeof raw?.year === 'number' ? raw.year : fallbackYear,
    edition:
      typeof raw?.edition === 'number' ? raw.edition : editionFromUrl(raw?.url),
    categories,
  };
}
const splitAwardArtists = (winner) =>
  winner
    .split(/\s*[,，、&]\s*|\s+\/\s+/)
    .map((s) => s.trim())
    .filter(Boolean);
const cleanAwardTitle = (title) =>
  title.replace(/\s*[[［][^\]］]*[\]］]\s*/g, '').trim();
function toAwardTracks(data) {
  const tracks = [];
  data.categories.forEach((category, index) => {
    if (category.kind !== 'song' || !category.title) return;
    const id = `award:${data.award}:${data.year}:${index}`;
    tracks.push({
      id,
      name: cleanAwardTitle(category.title),
      artist: splitAwardArtists(category.winner),
      album: category.name,
      pic_id: '',
      url_id: id,
      lyric_id: '',
      source: 'all',
    });
  });
  return tracks;
}
export {
  awardKind,
  awardTitleIsAlbum,
  awardWinnerIsTechnicalCredit,
  cleanAwardTitle,
  editionFromUrl,
  gmaKind,
  grammyKind,
  normalizeAwardResponse,
  splitAwardArtists,
  toAwardTracks,
};
