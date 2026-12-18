export const fullPlayback = (song) =>
  !!song &&
  !(
    song.playFlag !== true ||
    song.freeTrailFlag === true ||
    song.freeTrialFlag === true ||
    song.noCopyrightRcmd ||
    !(song.userMaxBr > 0) ||
    typeof song.id !== 'string' ||
    !/^[a-f0-9]{32}$/i.test(song.id)
  );
// The official player owns both authorization and playback. No audio URLs, payment
// operations, account identifiers or encrypted IDs are exposed to the browser.
const fail = (message, status = 422) => {
  throw Object.assign(Error(message), { status });
};
export function createAccountPlayer({
  invoke,
  lookup = () => null,
  clock = Date.now,
  wait = (ms) => new Promise((r) => setTimeout(r, ms)),
}) {
  let busy = false,
    active = null;
  const grants = new Map();
  const matches = async (title) => {
    const { state } = await invoke(['state']);
    return (
      ['playing', 'paused'].includes(state?.status) &&
      typeof state.title === 'string' &&
      (state.title === title || state.title.startsWith(title + ' - '))
    );
  };
  return async (body) => {
    const { op, id, term } = body || {};
    if (op === 'status') return { active };
    if (busy) fail('官方播放器正在处理请求', 429);
    if (
      op !== 'stop' &&
      (!['check', 'play'].includes(op) ||
        typeof id !== 'string' ||
        !/^\d{1,15}$/.test(id))
    )
      fail('无效歌曲编号', 400);
    busy = true;
    try {
      if (op === 'stop') {
        if (!active || id !== active.id) fail('没有对应的官方播放任务');
        if (!(await matches(active.title))) {
          active = null;
          return { active };
        }
        if ((await invoke(['stop']))?.success !== true)
          fail('请在网易云官方播放器中停止');
        active = null;
        return { active };
      }
      if (op === 'check') {
        grants.delete(id);
        if (
          typeof term !== 'string' ||
          term.length > 120 ||
          !term.trim() ||
          /[\x00-\x1f]/.test(term) ||
          term.trim().startsWith('-')
        )
          fail('无效的歌曲名', 400);
        const search = async (term) =>
          invoke(['search', 'song', '--keyword', term.trim(), '--limit', '30']);
        const known = lookup(id);
        const found = known
          ? { code: 200, data: { records: [known] } }
          : await search(term);
        if (found?.code !== 200 || !Array.isArray(found.data?.records))
          fail('无法读取账号权限，请检查网易云登录');
        let song = found.data.records.find((t) => String(t.originalId) === id);
        if (
          !song &&
          typeof body.artist === 'string' &&
          /^[^\x00-\x1f]{1,100}$/.test(body.artist)
        ) {
          const other = await search(
            (term.trim() + ' ' + body.artist).slice(0, 180),
          );
          if (other?.code === 200 && Array.isArray(other.data?.records))
            song = other.data.records.find((t) => String(t.originalId) === id);
        }
        if (!song) fail('账号搜索中未匹配到相同编号');
        if (!fullPlayback(song))
          fail(
            song.freeTrailFlag || song.freeTrialFlag
              ? '网易云仅提供试听，当前账号未获完整播放权限'
              : '网易云未授予该版本完整播放权限，请检查会员或单曲购买状态',
          );
        if (grants.size >= 24) grants.delete(grants.keys().next().value);
        grants.set(id, {
          encrypted: song.id,
          until: clock() + 60000,
          title: String(song.name || term).slice(0, 100),
        });
        return { allowed: true };
      }
      const g = grants.get(id);
      grants.delete(id);
      if (!g || g.until <= clock()) fail('请重新检查账号权限');
      const result = await invoke([
        'play',
        '--song',
        '--encrypted-id',
        g.encrypted,
        '--original-id',
        id,
      ]);
      // ncm-cli on Windows can finish successfully with an empty stdout.
      // Use the official playback state, never the process exit code alone.
      let started = result?.success === true;
      // Cold starts may return before mpv has loaded the selected track.
      for (let attempt = 0; !started && attempt < 5; attempt++) {
        if (attempt) await wait(350);
        started = await matches(g.title);
      }
      if (!started) fail('官方播放器未确认启动，请检查网易云播放设置');
      active = { id, title: g.title };
      return { active };
    } finally {
      busy = false;
    }
  };
}
