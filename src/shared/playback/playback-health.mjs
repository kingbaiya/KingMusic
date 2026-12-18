import { createStore } from 'zustand/vanilla';
import { metric } from '../runtime.mjs';
export function issue(value) {
  const msg =
    String(value?.name || '') + ' ' + String(value?.message || value || '');
  if (/提前结束|片段或权限限制/.test(msg))
    return '整曲未验证 · 仅取得片段或播放权限受限';
  if (/不足 30 秒/.test(msg)) return '曲目过短 · 请使用播至结尾验证';
  if (/登录|会话无效|身份过期/.test(msg) || value?.status === 401)
    return '登录失效 · 请在平台账号重新登录';
  if (
    /试听|片段|版权|会员|权限限制|付费|收费|未授予|未获完整|授权不足|VIP/i.test(
      msg,
    )
  )
    return '播放权限受限 · 请检查该版本的整曲授权';
  if (/NotAllowed|浏览器禁止/.test(msg))
    return '浏览器限制 · 请点击播放并允许音频';
  if (/版本|歌手|时长|未匹配|未找到曲目/.test(msg))
    return '匹配失败 · 请核对歌手及版本';
  if (/网络|连接|超时|响应|timeout|fetch/i.test(msg))
    return '网络异常 · 请检查连接后重试';
  if (/解码|格式|decode/i.test(msg)) return '音频异常 · 请尝试其他格式或线路';
  if (/繁忙|限流/.test(msg) || value?.status === 429)
    return '请求频繁 · 请稍后再试';
  return '音源不可用 · 请展开播放来源尝试其他线路';
}
export const healthStore = createStore(() => ({
  events: [],
  playing: false,
  route: null,
  switching: false,
}));
export function noteIssue(value, route = '') {
  const label = issue(value);
  const entry = {
    label,
    at: Date.now(),
    route: /^[a-zA-Z0-9_-]{1,48}$/.test(route) ? route : '',
  };
  healthStore.setState((s) => ({ events: [entry, ...s.events].slice(0, 40) }));
  metric('播放异常', 0, label.split(' · ')[0]);
  return label;
}
export function healthRows(rows, results, stats) {
  const map = new Map(stats.map((x) => [x.route, x]));
  return rows.map((r) => {
    const history = map.get(r.key),
      probe = results.find((x) => x.key === r.key);
    const attempts = r.starts || r.checks,
      ok = r.starts ? r.played : r.passed;
    const status = r.cooling
      ? '冷却中'
      : probe?.error
        ? '实测失败'
        : probe
          ? '实测通过'
          : attempts === 0
            ? '待验证'
            : ok === 0
              ? '未通过'
              : ok === attempts
                ? '正常'
                : '有波动';
    const past = r.trend?.filter((d) => d.n).slice(-2);
    return {
      ...r,
      status,
      ratio: attempts ? Math.round((ok * 100) / attempts) + '%' : '—',
      kind: r.starts ? '起播' : '校验',
      recovered: past?.length === 2 && past[0].ok === 0 && past[1].ok > 0,
      broken: history?.broken || 0,
    };
  });
}
