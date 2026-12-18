import React, { useEffect, useState } from 'react';
import { useQueries } from '@tanstack/react-query';
import { queryClient } from '../state/queries.mjs';
export function MusicOptions({ request, say, precise, setPrecise }) {
  const [quality, set] = useState(''),
    [busy, lock] = useState(false);
  useEffect(() => {
    request('/lx-plugins', { op: 'status' })
      .then((d) => set(d.quality))
      .catch(() => say('未能读取音质设置'));
  }, []);
  return (
    <>
      <label className="mtQuality">
        在线音质偏好
        <select
          aria-label="在线音质偏好"
          value={quality}
          disabled={!quality || busy}
          onChange={async (e) => {
            const value = e.target.value;
            lock(true);
            try {
              await request('/lx-plugins', { op: 'quality', value });
              set(value);
              queryClient.invalidateQueries({ queryKey: ['verify-duplicate'] });
              say('音质偏好已保存，下次播放生效');
            } catch (e) {
              say(e.message);
            } finally {
              lock(false);
            }
          }}
        >
          <option value="auto">自动 · 最高可用</option>
          <option value="flac24bit">Hi-Res · 24 bit</option>
          <option value="flac">无损 · FLAC</option>
          <option value="320k">高品质 · 320 kbps</option>
          <option value="192k">均衡 · 192 kbps</option>
          <option value="128k">流畅 · 128 kbps</option>
        </select>
      </label>
      <p>多音质来源在允许的范围内逐档尝试。仅提供标准档的来源保持原音质。</p>
      <label className="switch">
        <input
          type="checkbox"
          checked={precise}
          onChange={(e) => {
            setPrecise(e.target.checked);
            localStorage.kmWordLyrics = e.target.checked ? 'on' : 'off';
          }}
        />
        优先逐字歌词
      </label>
      <p>
        在线歌曲按编号查找 TTML、YRC 或
        KRC。本地只读取歌曲旁的同名逐字文件。缺失时使用原歌词。
      </p>
    </>
  );
}
export function timingRequests(track, other) {
  if (track.key === 'webdav' || track.demo != null) return [];
  if (!track.online) return [['local', track.id]];
  const prefix = { netease: 'net', qq: 'qq', kugou: 'kg' }[track.key];
  const ids = [
    ...new Set(
      [prefix && prefix + '-' + track.sourceId, ...other].filter(Boolean),
    ),
  ];
  const req = [];
  for (const type of ['ttml', 'yrc', 'krc']) {
    const id = ids.find((x) =>
      type === 'ttml'
        ? /^(net|qq)-/.test(x)
        : x.startsWith(type === 'yrc' ? 'net-' : 'kg-'),
    );
    if (id) req.push([type, id]);
  }
  return req;
}
export function useTimedLyrics(
  request,
  track,
  other,
  basic,
  enabled,
  revision,
) {
  const queries = useQueries(
    {
      queries: (enabled ? timingRequests(track, other) : []).map(
        ([kind, id]) => ({
          queryKey: ['timing', kind, id, revision],
          queryFn: ({ signal }) => request('/timing/' + id, { kind }, signal),
          staleTime: 120000,
        }),
      ),
    },
    queryClient,
  );
  const sources = timingRequests(track, other);
  const versions = queries.flatMap((q, i) =>
    q.data?.lines?.length ? [{ id: sources[i].join(':'), data: q.data }] : [],
  );
  const timed = versions[0]?.data;
  const best = React.useMemo(() => {
    if (!timed || basic?.instrumental) return basic;
    if (!basic?.lines?.some((l) => l.translation)) return timed;
    const trans = basic.lines.filter((l) => l.translation && l.time != null);
    return {
      ...timed,
      lines: timed.lines.map((l) =>
        l.translation
          ? l
          : {
              ...l,
              translation:
                trans.find(
                  (b) =>
                    Math.abs(b.time - l.time) < 0.35 &&
                    b.text.trim() === l.text.trim(),
                )?.translation || '',
            },
      ),
    };
  }, [timed, basic]);
  return { best, versions };
}
