import { platformOf, isBackup, backups, lxKeys } from './lx-routes.mjs';
export const providers = {
  webdav: ['dav-', /^[a-f0-9]{32}$/, /^(?!)$/],
  qq: [
    'qq-',
    /^[a-zA-Z0-9]{14}$/,
    /^https:\/\/y\.gtimg\.cn\/music\/photo_new\//,
  ],
  netease: ['net-', /^[1-9]\d{0,14}$/, /^https:\/\/[\w-]+\.music\.126\.net\//i],
  kugou: ['kg-', /^[A-F0-9]{32}$/, /^https:\/\/imge\.kugou\.com\/stdmusic\//],
  kuwo: [
    'kw-',
    /^[1-9]\d{0,11}$/,
    /^https:\/\/img1\.kuwo\.cn\/star\/albumcover\//,
  ],
  migu: ['mg-', /^[1-9]\d{17}$/, /^https:\/\/d\.musicapp\.migu\.cn\/data\//],
};
export const sources = [
  { key: 'netease', label: '网易云音乐', tone: '#ff797e' },
  { key: 'qq', label: 'QQ 音乐', tone: '#65db98' },
  { key: 'kugou', label: '酷狗音乐', tone: '#62bafb' },
  { key: 'kuwo', label: '酷我音乐', tone: '#eac766' },
  { key: 'migu', label: '咪咕音乐', tone: '#f396ca' },
];
// Community endpoints index existing catalogues. A hit is not a new platform vote.
export const communitySources = ['netease', 'kuwo', 'migu'].map((platform) => ({
  key: 'lx-' + platform,
  platform,
  label: '社区 · ' + sources.find((s) => s.key === platform).label,
}));
export const searchSources = [...sources, ...communitySources];
export const downloadPlatforms = ['netease', 'kuwo', 'qq'];
const registry = new Map(
  sources.map((s) => [
    s.key,
    {
      ...s,
      prefix: providers[s.key][0],
      pattern: providers[s.key][1],
      member: s.key === 'netease',
      download: downloadPlatforms.includes(s.key),
    },
  ]),
);
const catalogs = new Map(
  searchSources.map((s) => [s.key, s.platform || s.key]),
);
const prefixes = new Map(
  [...registry.values()].map((s) => [s.prefix.slice(0, -1), s.key]),
);
export function searchPlatform(key) {
  return catalogs.get(key);
}
export function sourceSpec(key) {
  if (typeof key !== 'string') return;
  return registry.get(platformOf(key));
}
export function trackRef(route, id) {
  const spec = sourceSpec(route);
  if (!spec || typeof id !== 'string' || !spec.pattern.test(id)) return null;
  const via = isBackup(route);
  return {
    platform: spec.key,
    id,
    route: route === 'qqDirect' ? 'qq' : route,
    trackId: (via ? route + '-' : spec.prefix) + id,
    canonical: spec.prefix + id,
  };
}
export function parseTrackRef(id) {
  if (typeof id !== 'string') return null;
  const i = id.indexOf('-'),
    prefix = id.slice(0, i);
  if (i < 1) return null;
  return trackRef(
    isBackup(prefix) ? prefix : prefixes.get(prefix),
    id.slice(i + 1),
  );
}
export function capabilities() {
  return [...registry.values()].map(({ key, label, member, download }) => ({
    key,
    label,
    member,
    download,
    catalogs: [...catalogs.keys()].filter((k) => catalogs.get(k) === key),
    routes: [key, ...backups, ...lxKeys].filter((k) => platformOf(k) === key),
  }));
}
