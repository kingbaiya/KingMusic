/*! Yueby/music-together @ 910fd2a1012dbd6fa34231dd1269fa31631214ee · AGPL-3.0 · see LICENSE
 * packages/server/src/services/tencentAuthService.ts adapted by KingMusic, standalone JS subset. */
import * as crypto from "node:crypto";
const PART_1_INDEXES = [23, 14, 6, 36, 16, 40, 7, 19].filter((x) => x < 40);
const PART_2_INDEXES = [16, 1, 32, 12, 19, 27, 8, 5];
const SCRAMBLE_VALUES = [89, 39, 179, 150, 218, 82, 58, 252, 177, 52, 186, 123, 120, 64, 242, 133, 143, 161, 121, 179];
export function createTencentSign(requestData) {
  const jsonStr = JSON.stringify(requestData);
  const hashHex = crypto.createHash("sha1").update(jsonStr).digest("hex").toUpperCase();
  const part1 = PART_1_INDEXES.map((i) => hashHex[i]).join("");
  const part2 = PART_2_INDEXES.map((i) => hashHex[i]).join("");
  const part3 = Buffer.alloc(20);
  for (let i = 0; i < SCRAMBLE_VALUES.length; i++) {
    const v = SCRAMBLE_VALUES[i];
    const hexByteStr = hashHex.substring(i * 2, i * 2 + 2);
    const hashByte = parseInt(hexByteStr, 16);
    part3[i] = v ^ hashByte;
  }
  let b64Part = part3.toString("base64");
  b64Part = b64Part.replace(/[\\/+=]/g, "");
  return `zzc${part1}${b64Part}${part2}`.toLowerCase();
}
