import { useStore } from 'zustand';
import { sizes } from '../../shared/playback/audio-memory.mjs';
import { remember } from '../../shared/playback/playback.mjs';
import { HardDrive } from 'lucide-react';
import React, { useState, useEffect } from 'react';
import { historyOfRoutes, clearRoutes } from '../../shared/sources/route-memory.mjs';
import { queryClient } from '../state/queries.mjs';
import { request } from '../state/client.mjs';
const names = {
  search: '多平台搜索',
  lyrics: '在线歌词',
  cover: '封面取色图片',
  artist: '歌手资料',
  album: '专辑资料',
  directory: '分类目录',
};
export function CachePanel({ say, memory }) {
  const [info, show] = useState(null),
    [history, set] = useState(() => historyOfRoutes());
  async function run(op, extra = {}) {
    try {
      show(await request('/public-cache', { op, ...extra }));
      if (op === 'clear') {
        queryClient.removeQueries({
          type: 'inactive',
          predicate: (q) =>
            ['music-search', 'lyrics', 'explore'].includes(q.queryKey[0]),
        });
        say('已清理所选磁盘缓存');
      }
    } catch (e) {
      say(e.message);
    }
  }
  useEffect(() => {
    run('status');
  }, []);
  const total = info?.rows.reduce((a, x) => a + x.bytes, 0) || 0;
  return (
    <details className="kmCache">
      <summary>
        <HardDrive size={17} />
        缓存与线路记忆 · {(total / 1048576).toFixed(2)} MB
      </summary>
      <MemoryControls memory={memory} />
      <div className="kmTools">
        磁盘上限{' '}
        <select
          aria-label="磁盘缓存上限"
          value={info?.mb ?? 64}
          onChange={(e) => run('limit', { mb: Number(e.target.value) })}
        >
          {[0, 16, 64, 128, 256].map((n) => (
            <option key={n} value={n}>
              {n ? n + ' MB' : '关闭并清空'}
            </option>
          ))}
        </select>
        <button className="soft" onClick={() => run('clear', { kind: 'all' })}>
          清空磁盘缓存
        </button>
      </div>
      {info?.rows.map((x) => (
        <div className="kmTools" key={x.kind}>
          {names[x.kind]} · {x.count} 项 · {(x.bytes / 1048576).toFixed(2)} MB
          <button onClick={() => run('clear', { kind: x.kind })}>清理</button>
        </div>
      ))}
      <p>
        按最近使用时间淘汰。内容大小不含数据库索引。在线音频地址不会写入磁盘。已下载的歌曲独立保留。
      </p>
      <div className="kmTools">
        最近 30 天成功线路 · {history.length} 条
        <button
          className="soft"
          onClick={() => {
            clearRoutes();
            set([]);
          }}
        >
          清除线路记忆
        </button>
      </div>
      {history.slice(0, 6).map((r) => (
        <p key={r.route + r.id}>
          {new Date(r.at).toLocaleString()} · {r.route} · {r.id} {r.quality}
        </p>
      ))}
    </details>
  );
}

function MemoryControls({ memory }) {
  const { limit, count, bytes, hits } = useStore(memory.state);
  return (
    <>
      <label className="kmTools">
        音频回放缓存
        <select
          value={limit}
          onChange={(e) => {
            const n = Number(e.target.value);
            remember('audioLimit', n);
            memory.configure(n);
          }}
        >
          {sizes.map((n) => (
            <option key={n} value={n}>
              {n ? n + ' MB' : '关闭'}
            </option>
          ))}
        </select>
      </label>
      <div className="kmTools">
        {count} 首 · {(bytes / 1048576).toFixed(1)} MB · 命中 {hits} 次
        <button className="soft" onClick={memory.clear}>
          清空音频缓存
        </button>
      </div>
      <p>
        暂存本地及已入库歌曲的解码结果，10
        分钟后释放，容量不足时优先淘汰最久未用的歌曲。当前播放及下一首所需缓冲独立保留，在线授权音频不保存。
      </p>
    </>
  );
}
