/*! Any Listen · cbc6abc7af5760d048f7107b459cb9bd14614aa5 · packages/shared/app/modules/resources/search/music.ts + versionChars.ts · see LICENSE
 * Adapted by KingMusic: synchronous candidate input, local credit separators, TS compiled to JS. */
export const versionChars = [
  // 伴奏 / 无人声
  // instrumental: [
  "instrumental",
  "inst",
  "karaoke",
  "backing track",
  "minus one",
  "minus vocal",
  "no vocal",
  "off vocal",
  "vocal removed",
  "伴奏",
  "伴唱",
  "卡拉ok",
  "纯音乐",
  "无人声",
  "去人声",
  "消音",
  "オフボーカル",
  "インスト",
  "반주",
  "노래방",
  // ],
  // 现场
  // live: [
  "live",
  "concert",
  "tour",
  "festival",
  "stage",
  "session",
  "现场",
  "演唱会",
  "巡演",
  "音乐会",
  "ライブ",
  "공연",
  "라이브",
  // ],
  // 翻唱
  // cover: [
  "cover",
  "tribute",
  "rendition",
  "remake",
  "翻唱",
  "致敬",
  "改编",
  "カバー",
  "커버",
  // ],
  // 混音
  // remix: [
  "remix",
  "mix",
  "club",
  "dance",
  "extended",
  "house",
  "edm",
  "dj",
  "dub",
  "trap",
  "混音",
  "重混",
  "电音",
  "リミックス",
  "리믹스",
  // ],
  // 原声 / 不插电
  // acoustic: [
  "acoustic",
  "unplugged",
  "stripped",
  "原声",
  "不插电",
  "アコースティック",
  "어쿠스틱",
  // ],
  // Demo
  // demo: [
  "demo",
  "小样",
  "试听",
  "デモ",
  "데모",
  // ],
  // 速度变化
  // speed: [
  "slowed",
  "slowed reverb",
  "sped up",
  "speed up",
  "nightcore",
  "慢速",
  "加速",
  "变速",
  "ナイトコア",
  // ],
  // 特殊乐器版
  // special_instrumental: [
  "piano",
  "guitar",
  "orchestra",
  "symphony",
  "violin",
  "钢琴",
  "吉他",
  "管弦乐",
  "小提琴",
  "ピアノ",
  "ギター",
  "피아노",
  "기타"
  // ]
];
const SINGERS_RXP = /[、,，;&|]|\s+\/\s+/u;
export function selectRecording({ name, singer, albumName, interval }, list) {
  const sortSingle = (singer2) => SINGERS_RXP.test(singer2) ? singer2.split(SINGERS_RXP).map((s) => s.trim()).filter((s) => s).sort((a, b) => a.localeCompare(b)).join("、") : singer2 || "";
  const sortMusic = (arr, callback) => {
    const tempResult = [];
    for (let i = arr.length - 1; i > -1; i--) {
      const item = arr[i];
      if (callback(item)) {
        delete item.fSinger;
        delete item.fMusicName;
        delete item.fAlbumName;
        delete item.fInterval;
        tempResult.push(item);
        arr.splice(i, 1);
      }
    }
    tempResult.reverse();
    return tempResult;
  };
  const getIntv = (interval2) => {
    if (!interval2) return 0;
    const intvArr = interval2.split(":");
    let intv = 0;
    let unit = 1;
    while (intvArr.length) {
      intv += parseInt(intvArr.pop()) * unit;
      unit *= 60;
    }
    return intv;
  };
  const trimStr = (str) => typeof str == "string" ? str.trim() : str || "";
  const filterStr = (str) => typeof str == "string" ? str.replace(/\s|'|\.|,|，|&|"|、|\(|\)|（|）|`|~|-|<|>|\||\/|\]|\[|!|！/g, "") : String(str || "");
  const fMusicName = filterStr(name).toLowerCase();
  const fSinger = filterStr(sortSingle(singer)).toLowerCase();
  const fAlbumName = filterStr(albumName).toLowerCase();
  const fInterval = getIntv(interval);
  const isEqualsInterval = (intv) => Math.abs((fInterval || intv) - (intv || fInterval)) <= 5;
  const isEqualsVersionMusicNameChar = (name2) => {
    for (const char of versionChars) {
      if (name2.includes(char) != fMusicName.includes(char)) return false;
    }
    return true;
  };
  const isIncludesName = (name2) => (fMusicName.includes(name2) || name2.includes(fMusicName)) && isEqualsVersionMusicNameChar(name2);
  const isIncludesSinger = (singer2) => fSinger ? fSinger.includes(singer2) || singer2.includes(fSinger) : true;
  const isEqualsAlbum = (album) => fAlbumName ? fAlbumName == album : true;
  const handleSource = (source) => {
    for (const _item of source.list) {
      const item = _item;
      item.name = trimStr(item.name);
      item.singer = trimStr(item.singer);
      item.fSinger = filterStr(sortSingle(item.singer).toLowerCase());
      item.fMusicName = filterStr(String(item.name ?? "").toLowerCase());
      item.fAlbumName = filterStr(String(item.meta.albumName ?? "").toLowerCase());
      item.fInterval = getIntv(item.interval);
      if (!isEqualsInterval(item.fInterval)) {
        item.name = null;
        continue;
      }
      if (item.fMusicName == fMusicName && isIncludesSinger(item.fSinger)) return item;
    }
    for (const item of source.list) {
      if (item.name == null) continue;
      if (item.fSinger == fSinger && isIncludesName(item.fMusicName)) return item;
    }
    for (const item of source.list) {
      if (item.name == null) continue;
      if (isEqualsAlbum(item.fAlbumName) && isIncludesSinger(item.fSinger) && isIncludesName(item.fMusicName)) return item;
    }
    return null;
  };
  const result = [handleSource(list)].filter((s) => s != null);
  const newResult = [];
  if (result.length) {
    newResult.push(
      ...sortMusic(result, (item) => item.fSinger == fSinger && item.fMusicName == fMusicName && item.interval == interval)
    );
    newResult.push(
      ...sortMusic(result, (item) => item.fMusicName == fMusicName && item.fSinger == fSinger && item.fAlbumName == fAlbumName)
    );
    newResult.push(...sortMusic(result, (item) => item.fSinger == fSinger && item.fMusicName == fMusicName));
    newResult.push(...sortMusic(result, (item) => item.fMusicName == fMusicName && item.interval == interval));
    newResult.push(...sortMusic(result, (item) => item.fSinger == fSinger && item.interval == interval));
    newResult.push(...sortMusic(result, (item) => item.interval == interval));
    newResult.push(...sortMusic(result, (item) => item.fMusicName == fMusicName));
    newResult.push(...sortMusic(result, (item) => item.fSinger == fSinger));
    newResult.push(...sortMusic(result, (item) => item.fAlbumName == fAlbumName));
    for (const item of result) {
      delete item.fSinger;
      delete item.fMusicName;
      delete item.fAlbumName;
      delete item.fInterval;
    }
    newResult.push(...result);
  }
  return newResult[0] ?? null;
}
