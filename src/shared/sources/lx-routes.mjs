// The remote catalog alone never activates a plugin.
export const lxPlatforms = {
  lxwy: 'netease',
  lxkw: 'kuwo',
  lxmg: 'migu',
  lxkg: 'kugou',
  lxtx: 'qq',
};
export const isLX = (key) =>
  typeof key === 'string' && Object.hasOwn(lxPlatforms, key);
export const lxKeys = Object.keys(lxPlatforms);
export const lxKeyFor = (platform) =>
  lxKeys.find((k) => lxPlatforms[k] === platform);
const routes = {
  ...Object.fromEntries(
    Object.entries(lxPlatforms).map(([key, platform]) => [
      key,
      [platform, 'LX 插件'],
    ]),
  ),
  ql: ['netease', '轻量 · QJQQ'],
  sy: ['kuwo', '溯音 · OIAPI'],
  gd: ['netease', 'GD 音乐台'],
};
export const backups = Object.keys(routes).filter((k) => !isLX(k));
export const isBackup = (key) =>
  typeof key === 'string' && Object.hasOwn(routes, key);
export const backupName = (key) => (isBackup(key) ? routes[key][1] : '');
export const platformOf = (key) =>
  isBackup(key) ? routes[key][0] : key === 'qqDirect' ? 'qq' : key;
export const routeKeys = [
  'netease',
  'migu',
  'kuwo',
  'kugou',
  'qqDirect',
  ...backups,
];
export const routeOf = (t) =>
  isBackup(t.via) ? t.via : t.key === 'qq' ? 'qqDirect' : t.key;
// The QQ web player is official. Native QQ audio uses a community resolver.
export const isCommunityRoute = (key) => key === 'qqDirect' || isBackup(key);
export const playbackSource = (track) =>
  track.online && isCommunityRoute(routeOf(track)) ? 'community' : track.key;

export function communitySummary(errors = {}) {
  const routes = Object.keys(errors || {}).filter(isCommunityRoute);
  if (!routes.length) return '';
  const lx = routes.filter(isLX).map((k) => errors[k]);
  const invoked = lx.filter((m) =>
    /个插件已调用|插件响应超时|已调用插件/.test(m),
  );
  if (invoked.length) return '已调用插件，未取得完整同版音频';
  if (lx.some((m) => /未调用插件/.test(m))) {
    if (lx.some((m) => /付费|试听|会员/.test(m)))
      return '部分平台有播放限制，相关插件未调用';
    return '部分线路在调用插件前停止';
  }
  if (lx.some((m) => /超时/.test(m))) return '部分线路响应超时';
  if (lx.length && lx.every((m) => /版本|同版|未标明/.test(m)))
    return '缺少匹配版本或公开播放权限';
  return '社区线路未能确认播放，展开查看原因';
}
