import { get, set, del } from 'idb-keyval';

const key = 'kingmusic.wallpaper';
const valid = (url) =>
  typeof url === 'string' &&
  /^data:image\/(jpeg|png|webp);base64,/.test(url) &&
  url.length <= 8 * 1024 * 1024 + 32;
export async function readWallpaper() {
  const url = await get(key);
  return valid(url) ? url : '';
}
export async function saveWallpaper(url, width, height) {
  if (!valid(url) || !(width > 0 && height > 0 && width * height <= 24000000))
    throw Error('图片格式或尺寸超出限制');
  await set(key, url);
}
export async function removeWallpaper() {
  await del(key);
}
