import {
  trackRef,
  parseTrackRef,
  capabilities,
  searchPlatform,
  sourceSpec,
} from '../../shared/sources/source-spec.mjs';
import { isolate, playbackRequest } from '../../shared/work-control.ts';
function fail(message, status = 400) {
  throw Object.assign(Error(message), { status });
}
// One service boundary for the UI, diagnostics and background queue. A catalog
// identifier is not necessarily a media identifier (e.g. Kugou audio hashes).
export function sourceService({
  streaming,
  musicSearch,
  disk,
  accountPlayer,
  remote,
}) {
  const execute = isolate();
  async function search(input) {
    const { key, term, page = 1 } = input || {};
    const platform = searchPlatform(key);
    if (
      !platform ||
      typeof term !== 'string' ||
      term.length > 120 ||
      !term.trim() ||
      /[\x00-\x1f]/.test(term) ||
      !term.isWellFormed() ||
      !Number.isInteger(page) ||
      page < 1 ||
      page > 20
    )
      fail('无效搜索');
    const query = { key, term: term.trim(), page };
    const result = await disk.load('search', query, async () => {
      const result = await execute('search:' + key, () => musicSearch(query));
      if (
        result?.key !== key ||
        !Array.isArray(result.rows) ||
        result.rows.some(
          (row) => row?.key !== platform || !row.id || !row.title,
        )
      )
        fail('音源返回了不匹配的搜索结果', 502);
      return result;
    });
    return result;
  }
  async function online(input) {
    const { key, id, op } = input || {};
    if (key === 'webdav' && op === 'play') {
      remote.resolve(id);
      return { url: '/dav-audio/' + id };
    }
    const ref = trackRef(key, id);
    if (
      !ref ||
      !['check', 'play', 'timing'].includes(op) ||
      (op === 'timing' && key !== 'qq')
    )
      fail('不支持的播放来源或歌曲编号');
    const result = await execute('stream:' + ref.route, () =>
      streaming.command(playbackRequest(op, ref.route, id)),
    );
    if (op === 'timing') return result;
    if (op === 'play') return { url: result.url };
    const t = result?.track;
    if (
      !t?.online ||
      t.key !== ref.platform ||
      t.id !== ref.trackId ||
      t.sourceId !== id
    )
      fail('音源返回的歌曲编号不一致', 502);
    const track = { ...t };
    for (const k of ['url', 'token', 'cookie', 'streamUrl', 'accountPlaying'])
      delete track[k];
    if (!sourceSpec(key).download || ref.route !== ref.platform)
      delete track.downloadBytes;
    return { track };
  }
  async function lyrics(id) {
    if (id?.startsWith('dav-')) return remote.lyrics(id.slice(4));
    const ref = parseTrackRef(id);
    if (!ref) fail('无效歌曲编号');
    return disk.load('lyrics', ref.canonical, () =>
      execute('lyrics:' + ref.platform, () => streaming.lyrics(ref.canonical)),
    );
  }
  function account(platform, body) {
    if (platform !== 'netease' || !sourceSpec(platform)?.member)
      fail('此来源未接入账号授权');
    return accountPlayer(body);
  }
  return { search, online, lyrics, account, capabilities };
}
