export function playlistId(input) {
  const raw = typeof input === 'string' ? input.trim() : '';
  let id = raw;
  if (!/^\d+$/.test(raw)) {
    try {
      const u = new URL(raw);
      if (
        u.protocol !== 'https:' ||
        !['y.qq.com', 'i2.y.qq.com', 'i.y.qq.com'].includes(u.hostname) ||
        u.username ||
        u.password ||
        u.port
      )
        throw Error();
      id =
        u.pathname.match(/\/(?:playlist|playsquare|taoge)\/(\d+)\/?$/i)?.[1] ||
        u.searchParams.get('id') ||
        u.searchParams.get('dissid') ||
        '';
    } catch {
      id = '';
    }
  }
  if (!/^[1-9]\d{0,15}$/.test(id) || !Number.isSafeInteger(Number(id)))
    fail('请填写 QQ 音乐歌单数字 ID 或含 ID 的官方歌单链接');
  return Number(id);
}
const fail = (message, status = 400) => {
  throw Object.assign(new Error(message), { status });
};
const digits = /^[1-9]\d{0,14}$/;
export function parsePlaylist(input, key) {
  if (typeof input !== 'string' || input.length > 2048)
    fail('请粘贴网易云或 QQ 音乐歌单链接');
  let raw = input.trim();
  if (digits.test(raw))
    return { key: key === 'qq' ? 'qq' : 'netease', id: raw };
  const match = raw.match(/https?:\/\/[^\s，。】）”"<>]+/i);
  if (match) raw = match[0];
  let u;
  try {
    u = new URL(raw);
  } catch {
    fail('链接格式不正确，请使用含歌单编号的完整链接');
  }
  if (
    !['https:', 'http:'].includes(u.protocol) ||
    u.username ||
    u.password ||
    u.port
  )
    fail('不支持该链接');
  if (
    [
      'music.163.com',
      'www.music.163.com',
      'y.music.163.com',
      'm.music.163.com',
    ].includes(u.hostname)
  ) {
    const route = u.hash.startsWith('#/')
      ? new URL(u.hash.slice(1), 'https://music.163.com')
      : u;
    const path = route.pathname.match(
      /^\/(?:m\/)?(?:playlist|discover\/toplist)(?:\/(\d+))?\/?$/i,
    );
    const id = path && (path[1] || route.searchParams.get('id'));
    if (!digits.test(id)) fail('请使用含 ID 的网易云歌单或榜单链接');
    return { key: 'netease', id };
  }
  if (
    !['y.qq.com', 'i2.y.qq.com', 'i.y.qq.com'].includes(u.hostname) ||
    !/(?:playlist|playsquare|taoge|dissid)/i.test(u.pathname + u.search)
  )
    fail('请使用网易云或 QQ 音乐含编号的歌单链接');
  u.protocol = 'https:';
  return { key: 'qq', id: String(playlistId(u.href)) };
}
export function playlistLink(input) {
  const { key, id } = parsePlaylist(input);
  return key === 'qq'
    ? 'https://y.qq.com/n/ryqq/playlist/' + id
    : 'https://music.163.com/playlist?id=' + id;
}
