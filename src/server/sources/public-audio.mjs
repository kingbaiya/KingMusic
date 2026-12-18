export const options = () => ({
  signal: AbortSignal.timeout(6500),
  redirect: 'error',
});
export async function readSmall(request, url, unavailable) {
  const r = await request(url, options());
  if (!r.ok || !r.body) {
    await r.body?.cancel();
    unavailable();
  }
  const parts = [];
  let n = 0;
  for await (const part of r.body) {
    n += part.length;
    if (n > 1024 * 1024) unavailable();
    parts.push(part);
  }
  return Buffer.concat(parts)
    .toString('utf8')
    .replace(/^\uFEFF/, '');
}
export async function checkMp3(
  request,
  url,
  validSize,
  unavailable,
  { requireCors = false } = {},
) {
  const sample = await request(url, {
    ...options(),
    headers: { Range: 'bytes=0-511' },
  });
  const reader = sample.body?.getReader();
  try {
    if (
      !reader ||
      sample.status !== 206 ||
      (requireCors &&
        sample.headers.get('access-control-allow-origin') !== '*') ||
      !validSize(
        Number(
          /^bytes 0-511\/(\d+)$/.exec(sample.headers.get('content-range'))?.[1],
        ),
      ) ||
      !/^audio\/(?:mpeg|mp3)\b/i.test(sample.headers.get('content-type') || '')
    )
      unavailable();
    const { value: b } = await reader.read();
    if (
      !b ||
      !(
        (b[0] === 73 && b[1] === 68 && b[2] === 51) ||
        (b[0] === 255 && (b[1] & 224) === 224)
      )
    )
      unavailable();
  } finally {
    await reader?.cancel().catch(() => {});
  }
}
