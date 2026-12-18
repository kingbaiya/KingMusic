import { Ability } from '@casl/ability';

// Derived only from the current session. Never infer subscription or playback rights.
export function accountAccess({ netease, qq } = {}) {
  const rules = [];
  if (netease === 'connected')
    rules.push({
      subject: 'netease',
      action: ['daily', 'favorite', 'created', 'collected', 'logout'],
    });
  if (['unconfigured', 'unknown', 'signedOut'].includes(netease))
    rules.push({ subject: 'netease', action: 'configure' });
  if (['unknown', 'signedOut'].includes(netease))
    rules.push({ subject: 'netease', action: 'login' });
  if (qq === true)
    rules.push({ subject: 'qq', action: ['daily', 'playlist', 'disconnect'] });
  if (qq === false) rules.push({ subject: 'qq', action: 'connect' });
  return new Ability(rules);
}
export const validQQKey = (value) =>
  typeof value === 'string' &&
  /^qmk-[A-Za-z0-9._~+\/=-]{8,1024}$/.test(value.trim());
