import { displayTags } from '../../shared/library/music-text.mjs';
import { transport } from '../../shared/runtime.mjs';
export async function request(url, body, signal) {
  if (!/^\/[a-z0-9-]+(?:[/?][^\\\s]*)?$/i.test(url) || url.includes('..'))
    throw Error('请求路径无效');
  const config = body
    ? {
        method: 'POST',
        headers: { 'X-King': '1', 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }
    : {};
  const res = await transport(url, {
    ...config,
    signal,
    mode: 'same-origin',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
  });
  const result = await res.json();
  if (!res.ok)
    throw Object.assign(new Error(result.error), { status: res.status });
  // Existing local servers can keep running until Windows restarts.
  if (Array.isArray(result.tracks) && !result.textVersion)
    result.tracks = result.tracks.map((track) => displayTags(track));
  return result;
}
