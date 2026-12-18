// Only these browser settings participate in the shared, local profile.
export const positionKeys = ['track', 'seconds', 'trackDuration'];
export const prefKeys = [
  'volume',
  'lastVolume',
  'dual',
  'lyricSize',
  'kmWordLyrics',
  'kmArtists',
  'kingmusic.appearance',
  'kingmusic.player.scene',
  ...'home.style.v1 neteaseMember roman recent compact tags workspace rules bind.v2 listSync source-wins.v1 searchHistory filters genres savedAlbums closedFolders foldEditions autoSource preload leveling songQueue mode random fade keys eq fx proTone savedEQ playerPreset practice downloadFill downloadOptions watch radio:hidden radio:muted'
    .split(' ')
    .map((k) => 'km.' + k),
];
export const queueKeys = ['km.queue', 'km.onlineQueue', 'km.next'];
export const groups = { position: positionKeys, queue: queueKeys };
export const personalKeys = [...prefKeys, ...Object.keys(groups)];
export const documentKey = (k) =>
  typeof k === 'string' &&
  /^(?:lyrics:edits:[\w-]{1,120}|snap:\d{10,16})$/.test(k);
