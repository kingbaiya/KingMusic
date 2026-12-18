import { rankedChoices } from '../../shared/sources/routing-strategy.mjs';
import { onlineRecord } from '../../shared/library/collections.mjs';
import { playbackMatch } from '../../shared/library/listening.mjs';
import { routeOf } from '../../shared/sources/lx-routes.mjs';
const key = 'km.bind.v2';
export function diagnosis(e) {
  const msg = String(e?.message || e || '');
  return /超时|网络|fetch|timeout|abort|连接/i.test(msg)
    ? '网络或超时'
    : /授权|权限|会员|VIP|付费|限制|登录|403/i.test(msg)
      ? '授权或平台限制'
      : /版本|时长|歌手|匹配/.test(msg)
        ? '版本不符'
        : /格式|解码|播放失败/.test(msg)
          ? '解码或起播失败'
          : '暂无可用资源';
}
export function bindings(store = globalThis.localStorage) {
  let raw, parsed;
  const read = () => {
    try {
      const v = store?.getItem(key) || '{}';
      if (v !== raw) {
        parsed = JSON.parse(v) || {};
        raw = v;
      }
      return parsed;
    } catch {
      return {};
    }
  };
  const get = (t) => read()[t?.id] || {};
  const save = (t, f) => {
    if (!onlineRecord(t) || t.key === 'webdav') return false;
    const data = { ...read() },
      row = data[t.id] || {};
    delete data[t.id];
    const next = f(row);
    if (next)
      data[t.id] = {
        ...next,
        title: t.title,
        artist: t.artist,
        at: Date.now(),
      };
    try {
      store.setItem(
        key,
        JSON.stringify(Object.fromEntries(Object.entries(data).slice(-1500))),
      );
      return true;
    } catch {
      return false;
    }
  };
  const allowed = (t, r) =>
    r && r.key !== 'webdav' && (t.id === r.id || playbackMatch(t, r));
  const choices = (t) => {
    const x = get(t);
    const eligible = [...(x.items || []).map(onlineRecord), t].filter(
      (v, i, a) =>
        allowed(t, v) &&
        !x.bad?.[v.id] &&
        a.findIndex((q) => q?.id === v.id) === i,
    );
    return rankedChoices(eligible, x.pinned);
  };
  return {
    get,
    read,
    choices,
    prefer: (t, v, manual = true) => {
      const r = onlineRecord(v);
      return (
        !!r &&
        allowed(t, r) &&
        save(t, (x) => {
          const bad = { ...x.bad };
          delete bad[r.id];
          return {
            ...x,
            bad,
            pinned: manual ? r.id : x.pinned,
            error: '',
            items: [r, ...(x.items || []).filter((i) => i.id !== r.id)]
              .sort(
                (a, b) => Number(b.id === x.pinned) - Number(a.id === x.pinned),
              )
              .slice(0, 4),
          };
        })
      );
    },
    reject: (t, v, why) =>
      allowed(t, v) &&
      save(t, (x) => ({
        ...x,
        bad: { ...x.bad, [v.id]: why },
        pinned: x.pinned === v.id ? undefined : x.pinned,
        items: x.items?.filter((i) => i.id !== v.id),
      })),
    forget: (t) => save(t, () => null),
    fail: (t, v, e) =>
      save(t, (x) => ({
        ...x,
        error: diagnosis(e),
        route: routeOf(v),
        items: x.items?.filter((i) => i.id !== v.id),
      })),
  };
}
export async function* recovery(t, request, signal, find, used) {
  const b = bindings();
  const seen = new Set([used]);
  for (const v of b.choices(t)) {
    if (signal.aborted) return;
    if (!seen.has(v.id)) {
      seen.add(v.id);
      yield v;
    }
  }
  for await (const v of find(t, request, signal, true)) {
    if (!seen.has(v.id) && !b.get(t).bad?.[v.id]) {
      seen.add(v.id);
      yield v;
    }
  }
}
