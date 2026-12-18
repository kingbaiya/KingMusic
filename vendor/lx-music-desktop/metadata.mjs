// Derived from LX Music Desktop (lyswhut and contributors), Apache-2.0. See LICENSE and README.upstream.md.
// https://github.com/lyswhut/lx-music-desktop/blob/84b463818107c13933505d937519f3554225f537/src/main/modules/userApi/utils.ts
// KingMusic: extracted metadata & compression functions, transpiled to ESM, removed Electron storage.
import zlib from "node:zlib";
const INFO_NAMES = {
  name: 24,
  description: 36,
  author: 56,
  homepage: 1024,
  version: 36
};
const matchInfo = (scriptInfo) => {
  const infoArr = scriptInfo.split(/\r?\n/);
  const rxp = /^\s?\*\s?@(\w+)\s(.+)$/;
  const infos = {};
  for (const info of infoArr) {
    const result = rxp.exec(info);
    if (!result) continue;
    const key = result[1];
    if (INFO_NAMES[key] == null) continue;
    infos[key] = result[2].trim();
  }
  for (const [key, len] of Object.entries(INFO_NAMES)) {
    infos[key] ||= "";
    if (infos[key] == null) infos[key] = "";
    else if (infos[key].length > len) infos[key] = infos[key].substring(0, len) + "...";
  }
  return infos;
};
const parseScriptInfo = (script) => {
  const result = /^\/\*[\S|\s]+?\*\//.exec(script);
  if (!result) throw new Error("\u65E0\u6548\u7684\u81EA\u5B9A\u4E49\u6E90\u6587\u4EF6");
  let scriptInfo = matchInfo(result[0]);
  scriptInfo.name ||= `user_api_${(/* @__PURE__ */ new Date()).toLocaleString()}`;
  return scriptInfo;
};
const deflateScript = async (script) => new Promise((resolve, reject) => {
  zlib.deflate(Buffer.from(script, "utf8"), (err, buf) => {
    if (err) {
      reject(err);
      return;
    }
    resolve("gz_" + buf.toString("base64"));
  });
});
const inflateScript = async (script) => new Promise((resolve, reject) => {
  if (script.startsWith("gz_")) {
    zlib.inflate(Buffer.from(script.substring(3), "base64"), (err, buf) => {
      if (err) {
        reject(err);
        return;
      }
      resolve(buf.toString("utf8"));
    });
  } else resolve(script);
});
export {
  deflateScript,
  inflateScript,
  parseScriptInfo
};
