import { createDiagnostics, pluginProblem } from './lx-diagnostics.mjs';
import { createHash, randomUUID } from 'node:crypto';
import pLimit from 'p-limit';
import {
  parseScriptInfo,
  deflateScript,
  inflateScript,
} from '../../../vendor/lx-music-desktop/metadata.mjs';
import { runLX } from './lx-exec.mjs';
import { publicURL, fetchScript, rejectLX } from './lx-request.mjs';
import { toOldMusicInfo } from '../../../vendor/lx-music-desktop/musicInfo.mjs';
import { qualityPlan, tiers } from '../sources/quality-policy.mjs';
import { lxPlatforms } from '../../shared/sources/lx-routes.mjs';

const table = 'lx:plugins:1';
const digest = (s) => createHash('sha256').update(s).digest('hex');
const word = (s, n = 28) =>
  typeof s === 'string'
    ? s
        .replace(/[\u0000-\u001f\u202a-\u202e]/g, '')
        .trim()
        .slice(0, n)
    : '';
const groupName = (s) => word(s, 16) || '我的音源';
const supports = (p, route) => p.sources[route.slice(2)]?.includes('128k');
const pluginLimit = pLimit(4);
export const lxSamples = {
  lxwy: '30031040',
  lxkw: '681988851',
  lxtx: '001al98243E0Lx',
  lxkg: 'E4C838FC7EDE9278436066A7935429ED',
  lxmg: '600902000008854761',
};
const qualities = [...tiers, 'auto'];
export function musicInfo(source, id, t, type = '128k', allowed = ['128k']) {
  const interval = [Math.floor(t.duration / 60), t.duration % 60]
    .map((n) => String(n).padStart(2, '0'))
    .join(':');
  const types = allowed.map((q) => ({
    type: q,
    ...(t.sizes?.[q] ? { size: t.sizes[q] } : {}),
  }));
  const row = toOldMusicInfo({
    source,
    name: t.title,
    singer: t.artist,
    interval,
    meta: {
      songId: id,
      albumName: t.album || '',
      albumId: t.albumId || '',
      picUrl: t.img || '',
      hash: id,
      albumAudioId: t.albumAudioId,
      strMediaMid: t.mediaMid,
      albumMid: t.albumMid,
      id: t.songId,
      copyrightId: t.copyrightId,
      qualitys: types,
      _qualitys: Object.fromEntries(types.map((q) => [q.type, q])),
    },
  });
  return {
    source,
    action: 'musicUrl',
    info: {
      type,
      musicInfo: {
        ...row,
        id,
        ...(source === 'kw'
          ? { rid: id }
          : source === 'mg'
            ? { contentId: id }
            : {}),
      },
    },
  };
}
export function createLXPlugins({
  get,
  put,
  load = fetchScript,
  execute = runLX,
  clock = Date.now,
}) {
  const diagnostics = createDiagnostics(clock);
  let data = get(table) || { list: [], first: true };
  let revision = 0,
    updating;
  const save = (next) => {
    put(table, next);
    data = next;
    revision++;
  };
  const find = (id) => data.list.find((p) => p.id === id);
  const replace = (id, patch) =>
    save({
      ...data,
      list: data.list.map((p) => (p.id === id ? { ...p, ...patch } : p)),
    });
  const routes = () =>
    Object.keys(lxPlatforms).filter((route) =>
      data.list.some((p) => p.enabled && supports(p, route)),
    );
  const status = () => ({
    first: data.first,
    quality: data.quality || '128k',
    updating: !!updating,
    routes: routes(),
    list: data.list.map((p) => ({
      id: p.id,
      name: p.name,
      author: p.author,
      version: p.version,
      group: p.group,
      enabled: p.enabled,
      sources: p.sources,
      domains: p.domains,
      catalogKey: p.url?.match(
        /^https:\/\/raw\.githubusercontent\.com\/pdone\/lx-music-source\/main\/([a-z0-9_-]+)\/latest\.js$/,
      )?.[1],
      host: p.url ? new URL(p.url).hostname : '',
      checked: p.checked,
      update: p.update,
      error: p.error,
      stats: get('lx:stats:' + p.id) || {},
    })),
  });
  async function prepare(raw) {
    if (typeof raw !== 'string' || Buffer.byteLength(raw) > 1048576)
      rejectLX('脚本不得超过 1 MB');
    const script = raw.trimStart();
    if (script.includes('\uFFFD') || !script.isWellFormed())
      rejectLX('脚本需要使用 UTF-8 编码');
    if (!/^\/\*[\s\S]{1,8192}?\*\//.test(script))
      rejectLX('缺少 LX 脚本说明，请导入 UTF-8 编码的 .js 文件');
    const info = parseScriptInfo(script);
    const meta = {
      name: word(info.name),
      author: word(info.author, 56),
      version: word(info.version, 36),
    };
    const registered = await execute({ script, meta });
    const sources = {};
    for (const route of Object.keys(lxPlatforms)) {
      const key = route.slice(2),
        s = registered?.[key];
      if (
        Array.isArray(s?.actions) &&
        s.actions.includes('musicUrl') &&
        Array.isArray(s.qualitys)
      ) {
        const q = tiers.filter((t) => s.qualitys.includes(t));
        if (q.length) sources[key] = q;
      }
    }
    if (!Object.values(sources).some((q) => q.includes('128k')))
      rejectLX('没有支持标准音质的五平台 musicUrl 接口');
    return {
      ...meta,
      sources,
      hash: digest(script),
      script: await deflateScript(script),
    };
  }
  async function check(p) {
    let patch;
    try {
      const raw = (await load(p.url)).trimStart();
      const hash = digest(raw);
      patch = {
        error: '',
        update:
          hash === p.hash
            ? null
            : { hash, version: word(parseScriptInfo(raw).version, 36) },
      };
    } catch {
      patch = { error: '检查更新失败' };
    }
    if (find(p.id)?.hash === p.hash)
      replace(p.id, { ...patch, checked: clock() });
  }
  function refresh() {
    if (updating) return updating;
    const limit = pLimit(2);
    updating = Promise.allSettled(
      data.list.filter((p) => p.url).map((p) => limit(() => check(p))),
    ).finally(() => {
      updating = null;
    });
    return updating;
  }
  async function command(body) {
    const { op, id } = body || {};
    const p = find(id);
    if (op === 'status') return status();
    if (op === 'diagnostics' || op === 'clearDiagnostics') {
      if (op === 'clearDiagnostics') diagnostics.clear();
      return { recent: diagnostics.recent() };
    }
    if (op === 'quality' && qualities.includes(body.value))
      save({ ...data, quality: body.value });
    else if (op === 'first' && typeof body.enabled === 'boolean')
      save({ ...data, first: body.enabled });
    else if (op === 'refresh') await refresh();
    else if (op === 'import') {
      const url = body.url ? publicURL(body.url).href : null;
      const domains = [
        ...new Set(
          word(body.domains, 520)
            .split(/[\s,，]+/)
            .filter(Boolean)
            .map((h) => {
              if (!/^[a-z\d.-]+$/i.test(h))
                rejectLX('仅可填写 HTTPS 域名，用逗号分开');
              return publicURL('https://' + h).hostname;
            }),
        ),
      ];
      if (domains.length > 8) rejectLX('额外授权域名不能超过 8 个');
      const file = await prepare(url ? await load(url) : body.script);
      if (data.list.some((x) => x.hash === file.hash || (url && x.url === url)))
        rejectLX('该脚本已导入，可在列表中检查更新');
      if (data.list.length >= 32) rejectLX('最多保留 32 个音源插件');
      const item = {
        ...file,
        url,
        domains,
        id: randomUUID(),
        group: groupName(body.group),
        enabled: false,
      };
      save({ ...data, list: [item, ...data.list] });
      return { ...status(), imported: item.id };
    } else if (!p) rejectLX('找不到该插件', 404);
    else if (op === 'toggle' && typeof body.enabled === 'boolean')
      replace(id, { enabled: body.enabled });
    else if (op === 'group') replace(id, { group: groupName(body.group) });
    else if (op === 'remove') {
      save({ ...data, list: data.list.filter((x) => x.id !== id) });
      put('lx:stats:' + id, {});
    } else if (
      op === 'update' &&
      p.update &&
      p.url &&
      p.update.hash === body.hash
    ) {
      const file = await prepare(await load(p.url));
      if (file.hash !== p.update.hash || find(id)?.hash !== p.hash)
        rejectLX('脚本已再次变动，请重新检查更新');
      if (data.list.some((x) => x.id !== id && x.hash === file.hash))
        rejectLX('已有相同脚本');
      replace(id, { ...file, update: null, error: '', checked: clock() });
      put('lx:stats:' + id, {});
    } else rejectLX('无效的插件操作', 400);
    return status();
  }
  function record(p, route, ok, ms, reason) {
    if (find(p.id)?.hash !== p.hash) return;
    const key = 'lx:stats:' + p.id;
    const stats = get(key) || {};
    const old = stats[route] || {};
    const results = [...(old.results || []), Number(ok)].slice(-16);
    stats[route] = {
      results,
      reason,
      ms,
      ok,
      at: clock(),
      rate: results.reduce((n, x) => n + x, 0) / results.length,
    };
    try {
      put(key, stats);
    } catch {}
  }
  async function race(route, start, only, external, sample = false) {
    if (!Object.hasOwn(lxPlatforms, route)) rejectLX('无效插件平台');
    const preferred = data.quality || '128k';
    const priority = (p) => {
      const row = get('lx:stats:' + p.id)?.[route];
      return row ? row.rate - Math.min(row.ms, 6000) / 30000 : 0.5;
    };
    const items = data.list
      .filter((p) => (only ? p.id === only : p.enabled) && supports(p, route))
      .sort((a, b) => priority(b) - priority(a));
    if (!items.length) rejectLX('此平台没有已启用的兼容插件');
    const trace = diagnostics.start(route, items, only || sample);
    let precheckError;
    const limit = pLimit(2),
      ctrl = new AbortController(),
      deadline = AbortSignal.timeout(5100);
    const signal = AbortSignal.any([
      ctrl.signal,
      deadline,
      ...(external ? [external] : []),
    ]);
    const attempt = async (p) => {
      signal.throwIfAborted();
      const begin = clock();
      if (precheckError) throw precheckError;
      const row = trace.row(p);
      row.state = 'running';
      let requested = false,
        phase = 'catalog';
      try {
        let chosen = '128k';
        const result = await start(async (id, track, validate) => {
          signal.throwIfAborted();
          trace.title(track.title);
          phase = 'prepare';
          const script = await inflateScript(p.script);
          const { name, version, author, description, homepage } =
            parseScriptInfo(script);
          const source = route.slice(2);
          const supported = p.sources[source];
          const offered = validate ? Object.keys(track.sizes) : ['128k'];
          const ladder = qualityPlan(
            preferred,
            supported,
            validate ? track.sizes : { '128k': true },
          );
          for (const type of ladder) {
            signal.throwIfAborted();
            try {
              row.quality = type;
              const onInvoke = () => {
                requested = row.called = true;
              };
              if (execute !== runLX) onInvoke();
              phase = 'plugin';
              const raw = await execute({
                onInvoke,
                script,
                meta: { name, version, author, description, homepage },
                domains: p.domains,
                request: musicInfo(source, id, track, type, offered),
                signal,
              });
              phase = 'verify';
              if (typeof raw !== 'string' || raw.length > 2048)
                rejectLX('地址无效');
              const link = publicURL(
                raw.replace(/^http:\/\//i, 'https://'),
              ).href;
              if (validate) await validate(link, type);
              chosen = type;
              return link;
            } catch (err) {
              if (type === '128k' || err.status === 429 || signal.aborted)
                throw err;
              continue;
            }
          }
          rejectLX('插件没有可用音质');
        }, signal);
        signal.throwIfAborted();
        const current = find(p.id);
        if (
          !requested ||
          !result?.track ||
          current?.hash !== p.hash ||
          (!only && !current.enabled)
        )
          throw Error();
        Object.assign(row, {
          state: 'ok',
          ms: clock() - begin,
          reason: '校验通过',
        });
        record(p, route, true, row.ms);
        result.track.pluginName = p.name;
        result.track.quality = chosen;
        result.track.format =
          'LX 插件 · ' +
          {
            '128k': '标准',
            '192k': '192 kbps',
            '320k': '320 kbps',
            flac: 'FLAC',
            flac24bit: 'Hi-Res',
          }[chosen];
        return result;
      } catch (e) {
        if (!signal.aborted) {
          if (phase === 'catalog') {
            precheckError = e;
            trace.title(e?.trackTitle);
          }
          const reason = pluginProblem(e, phase);
          Object.assign(row, {
            state: phase === 'catalog' ? 'blocked' : 'failed',
            reason,
            ms: clock() - begin,
          });
          if (requested) record(p, route, false, row.ms, reason);
        }
        throw e;
      }
    };
    try {
      const result = await Promise.any(
        items.map((p) =>
          limit(() =>
            signal.aborted
              ? Promise.reject(signal.reason)
              : pluginLimit(() => attempt(p)),
          ),
        ),
      );
      trace.finish(true, false);
      return result;
    } catch {
      const reason = trace.finish(false, deadline.aborted);
      rejectLX(
        reason,
        precheckError?.status === 429
          ? 429
          : precheckError && !precheckError.status
            ? 502
            : 422,
      );
    } finally {
      ctrl.abort();
    }
  }
  return {
    command,
    refresh,
    status,
    routes,
    race,
    get quality() {
      return data.quality || '128k';
    },
    get revision() {
      return revision;
    },
    get first() {
      return data.first;
    },
  };
}
