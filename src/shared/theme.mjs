export const colors = {
  薄荷: '#62e6c3',
  晴空: '#7dc5ff',
  紫藤: '#bca1ff',
  桃花: '#ff97bb',
  夕照: '#ff9975',
  琥珀: '#ffd16c',
};
export const defaults = {
  color: colors.薄荷,
  follow: false,
  mode: 'ambient',
  opacity: 28,
  blur: 20,
};
export function settings(obj) {
  const input = obj || {},
    result = { ...defaults };
  if (/^#[0-9a-f]{6}$/i.test(input.color)) result.color = input.color;
  if (['ambient', 'plain', 'cover', 'custom'].includes(input.mode))
    result.mode = input.mode;
  result.follow = input.follow === true;
  for (const k of ['opacity', 'blur'])
    if (Number.isFinite(input[k]))
      result[k] = Math.round(
        Math.max(0, Math.min(k === 'blur' ? 60 : 65, input[k])),
      );
  return result;
}
// Keep text and button fills bright enough on the dark shell. Preserve hue.
export function accent(hex) {
  const rgb = hex
    .slice(1)
    .match(/../g)
    .map((c) => parseInt(c, 16));
  const lum = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  if (lum >= 0.64) return hex;
  const amount = (0.64 - lum) / (1 - lum);
  return (
    '#' +
    rgb
      .map((v) =>
        Math.round(v + (255 - v) * amount)
          .toString(16)
          .padStart(2, '0'),
      )
      .join('')
  );
}
export function artworkURL(value) {
  if (typeof value !== 'string' || value.length > 1900) return '';
  try {
    const url = new URL(value);
    if (
      url.protocol !== 'https:' ||
      url.username ||
      url.password ||
      url.port ||
      !/^(?:p[a-z0-9-]+\.music\.126\.net|y\.gtimg\.cn|qpic\.y\.qq\.com|d\.musicapp\.migu\.cn|img1\.kuwo\.cn|imge\.kugou\.com)$/.test(
        url.hostname,
      )
    )
      return '';
    return url.href;
  } catch {
    return '';
  }
}
