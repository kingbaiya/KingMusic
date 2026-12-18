/*! Yueby/music-together @ 910fd2a1012dbd6fa34231dd1269fa31631214ee · AGPL-3.0 · see LICENSE
 * packages/server/src/services/kugouLyricService.ts adapted by KingMusic, standalone JS subset. */
import { promisify } from "node:util";
import { unzip } from "node:zlib";
const unzipAsync = promisify(unzip);
const KRC_ENCODE_KEY = Buffer.from([64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105]);
export async function decodeKrc(content) {
  if (content.length <= 4) throw new Error("Invalid KRC content");
  const encrypted = content.subarray(4);
  const decoded = Buffer.alloc(encrypted.length);
  for (let i = 0; i < encrypted.length; i++) {
    decoded[i] = encrypted[i] ^ KRC_ENCODE_KEY[i % KRC_ENCODE_KEY.length];
  }
  return (await unzipAsync(decoded, { maxOutputLength: 1048576 })).toString("utf8");
}
