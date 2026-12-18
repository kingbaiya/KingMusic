import React, { useState } from 'react';
import { planAccountMerge } from '../library/music-planner.mjs';
export function AccountMerge({ lists, byId, act, songs, load, busy }) {
  const [id, set] = useState(''),
    [note, say] = useState(''),
    [pending, work] = useState(false);
  const list = lists.find((l) => l.id === id);
  let plan, error;
  try {
    plan = planAccountMerge(list, byId, songs);
  } catch (e) {
    error = e.message;
  }
  return (
    <details className="kmDeep">
      <summary>同步到现有本地歌单</summary>
      <p>仅追加本次读取的新歌，保留原顺序。不会删除歌曲或修改网易云账号。</p>
      <div className="kmTools">
        <select
          aria-label="同步目标歌单"
          value={id}
          disabled={pending}
          onChange={(e) => {
            set(e.target.value);
            say('');
          }}
        >
          <option value="">选择本地歌单</option>
          {lists.map((l) => (
            <option value={l.id} key={l.id}>
              {l.name}
            </option>
          ))}
        </select>
        <button
          className="soft"
          disabled={pending || busy}
          onClick={() => {
            say('');
            load();
          }}
        >
          重新读取来源
        </button>
        <button
          className="primary"
          disabled={pending || busy || !plan?.added}
          onClick={async () => {
            work(true);
            try {
              say(
                (await act('revise', null, plan.payload))
                  ? '已追加 ' + plan.added + ' 首'
                  : '保存失败，请重新核对歌单',
              );
            } finally {
              work(false);
            }
          }}
        >
          确认追加 {plan?.added || 0} 首
        </button>
      </div>
      <p role="status">
        {error ||
          note ||
          (plan && !plan.added ? '歌单已包含本次读取的歌曲' : '')}
      </p>
      {plan?.newSongs.slice(0, 20).map((t) => (
        <p key={t.id}>
          {t.title} · {t.artist}
        </p>
      ))}
      {plan?.added > 20 && <small>仅展示前 20 首</small>}
    </details>
  );
}
