import Meting from '@meting/core';

// Both .pic() implementations in 1.6.2 only construct URLs. Other providers
// may perform remote lookups, so never accept an arbitrary provider here.
export async function albumArt(platform, album) {
  const qq = platform === 'qq';
  if (!qq && platform !== 'netease') return null;
  const id = qq
    ? album?.mid
    : album?.picId_str || album?.pic_str || album?.picId || album?.pic;
  if (typeof id !== 'string' && !Number.isSafeInteger(id)) return null;
  if (
    qq
      ? typeof id !== 'string' || !/^[A-Za-z0-9]{14}$/.test(id)
      : !/^[1-9]\d{0,19}$/.test(id)
  )
    return null;
  try {
    const client = new Meting(qq ? 'tencent' : 'netease');
    const { url } = JSON.parse(await client.pic(String(id), 500));
    const cover = new URL(url);
    if (
      cover.origin !==
        (qq ? 'https://y.gtimg.cn' : 'https://p3.music.126.net') ||
      cover.username ||
      cover.password
    )
      return null;
    return cover.href;
  } catch {
    return null;
  }
}
