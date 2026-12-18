import { resolveSource } from '../../shared/library/listening.mjs';
export const downloadKeys = ['netease', 'kuwo', 'qq'];
export async function downloadChoice(group, key, request, signal) {
  if (!downloadKeys.includes(key)) throw Error('该来源没有可用的下载接口');
  const t = await resolveSource(
    group,
    key === 'qq' ? 'qqDirect' : key,
    request,
    signal,
  );
  if (
    !t.online ||
    t.via ||
    t.key !== key ||
    !Number.isSafeInteger(t.downloadBytes) ||
    t.downloadBytes <= 0 ||
    t.downloadBytes > 128 * 1024 * 1024
  )
    return null;
  return t;
}
export function formatChoice(t) {
  const rate =
    t.duration > 0 ? Math.round((t.downloadBytes * 8) / t.duration / 1000) : 0;
  return [
    t.key === 'qq' ? 'M4A' : 'MP3',
    rate ? '约 ' + rate + ' kbps' : '',
    (t.downloadBytes / 1048576).toFixed(1) + ' MB',
  ]
    .filter(Boolean)
    .join(' · ');
}
export function downloadName(t, ext) {
  return (
    (t.artist + ' - ' + t.title)
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .slice(0, 140) +
    '.' +
    ext.toLowerCase()
  );
}
