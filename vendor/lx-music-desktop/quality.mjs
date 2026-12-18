// Derived from LX Music Desktop (lyswhut and contributors), Apache-2.0. See LICENSE and README.upstream.md.
// https://github.com/lyswhut/lx-music-desktop/blob/84b463818107c13933505d937519f3554225f537/src/renderer/core/music/utils.ts
// KingMusic: getPlayQuality takes plugin capabilities as an argument instead of a Vue global.
const TRY_QUALITYS_LIST = ["flac24bit", "flac", "320k"];
const getPlayQuality = (highQuality, musicInfo, available) => {
  let type = "128k";
  if (TRY_QUALITYS_LIST.includes(highQuality)) {
    let list = available;
    let t = TRY_QUALITYS_LIST.slice(TRY_QUALITYS_LIST.indexOf(highQuality)).find((q) => musicInfo.meta._qualitys[q] && list?.includes(q));
    if (t) type = t;
  }
  return type;
};
export {
  TRY_QUALITYS_LIST,
  getPlayQuality
};

