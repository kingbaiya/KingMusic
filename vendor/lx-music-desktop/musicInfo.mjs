// Derived from LX Music Desktop (lyswhut and contributors), Apache-2.0. See LICENSE and README.upstream.md.
// https://github.com/lyswhut/lx-music-desktop/blob/84b463818107c13933505d937519f3554225f537/src/common/utils/tools.ts
// KingMusic: toOldMusicInfo, extracted from TypeScript.
const toOldMusicInfo = (minfo) => {
  const oInfo = {
    name: minfo.name,
    singer: minfo.singer,
    source: minfo.source,
    songmid: minfo.meta.songId,
    interval: minfo.interval,
    albumName: minfo.meta.albumName,
    img: minfo.meta.picUrl ?? "",
    typeUrl: {}
  };
  if (minfo.source == "local") {
    oInfo.filePath = minfo.meta.filePath;
    oInfo.ext = minfo.meta.ext;
    oInfo.albumId = "";
    oInfo.types = [];
    oInfo._types = {};
  } else {
    oInfo.albumId = minfo.meta.albumId;
    oInfo.types = minfo.meta.qualitys;
    oInfo._types = minfo.meta._qualitys;
    switch (minfo.source) {
      case "kg":
        oInfo.hash = minfo.meta.hash;
        oInfo.albumAudioId = minfo.meta.albumAudioId;
        break;
      case "tx":
        oInfo.strMediaMid = minfo.meta.strMediaMid;
        oInfo.albumMid = minfo.meta.albumMid;
        oInfo.songId = minfo.meta.id;
        break;
      case "mg":
        oInfo.copyrightId = minfo.meta.copyrightId;
        oInfo.lrcUrl = minfo.meta.lrcUrl;
        oInfo.mrcUrl = minfo.meta.mrcUrl;
        oInfo.trcUrl = minfo.meta.trcUrl;
        break;
    }
  }
  return oInfo;
};
export {
  toOldMusicInfo
};

