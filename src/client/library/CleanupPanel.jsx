import React, { useState } from 'react';
import { ArrowRight, Check, CopyCheck } from 'lucide-react';
import { cleanupRows, selectedChanges } from '../../shared/library/cleanup.mjs';

function CheckGroup({ keys, selection, setSelection, busy, children }) {
  const count = keys.filter((k) => selection.has(k)).length;
  const all = count === keys.length;
  return (
    <label className="tidySelect">
      <input
        type="checkbox"
        disabled={busy}
        checked={all}
        ref={(el) => {
          if (el) el.indeterminate = count > 0 && !all;
        }}
        onChange={() => {
          const next = new Set(selection);
          for (const key of keys)
            if (all) next.delete(key);
            else next.add(key);
          setSelection(next);
        }}
      />
      {children}
    </label>
  );
}
function showSpaces(value) {
  return value
    .replace(/[\u200b\ufeff\u2060]/gu, '〔隐藏字符〕')
    .replace(/[^\S ]/gu, '␣')
    .replace(/ {2,}|^ | $/gu, (s) => '·'.repeat(s.length));
}
export default function CleanupPanel({ own, busy, save }) {
  // Hold the exact before/after snapshot the listener saw, including revisions.
  const [rows] = useState(() => cleanupRows(own));
  const [selection, setSelection] = useState(() => new Set());
  const [syncTags, setSyncTags] = useState(true);
  const props = { selection, setSelection, busy: !!busy };
  const keys = rows.flatMap((r) => r.changes.map((x) => x.key));
  const changes = selectedChanges(rows, selection);
  if (!rows.length)
    return (
      <div className="orgAuditEmpty">
        <CopyCheck size={24} />
        已检查 {own.length} 首，未发现可清洗的信息
      </div>
    );
  return (
    <>
      <div className="orgAuditSummary tidySummary">
        <div>
          <strong>
            {rows.length} 首歌曲 · {keys.length} 处建议
          </strong>
          已检查全库 {own.length} 首。只清理选中的歌名、歌手或专辑信息。
        </div>
        <CheckGroup {...props} keys={keys}>
          全选建议
        </CheckGroup>
      </div>
      <div className="orgStaged tidyRows">
        {rows.map(({ t, changes: items }) => (
          <div key={t.id}>
            <CheckGroup {...props} keys={items.map((x) => x.key)}>
              <span title={t.relative}>
                {t.relative || t.filename || t.title}
              </span>
            </CheckGroup>
            {items.map((x) => (
              <label
                className={
                  'tidyField' + (selection.has(x.key) ? ' chosen' : '')
                }
                key={x.key}
              >
                <input
                  type="checkbox"
                  checked={selection.has(x.key)}
                  disabled={!!busy}
                  aria-label={'清洗' + x.label + ' ' + (t.filename || t.title)}
                  onChange={() => {
                    const next = new Set(selection);
                    if (!next.delete(x.key)) next.add(x.key);
                    setSelection(next);
                  }}
                />
                <b>{x.label}</b>
                <small className="tidyBefore">{showSpaces(x.before)}</small>
                <ArrowRight size={14} aria-label="改为" />
                <small className="tidyAfter">{x.after}</small>
                <small className="tidyReason">{x.reason}</small>
              </label>
            ))}
          </div>
        ))}
      </div>
      <div className="orgFoot tidyFoot">
        <div className="orgSync">
          <label>
            <input
              type="checkbox"
              checked={syncTags}
              disabled={!!busy}
              onChange={(e) => setSyncTags(e.target.checked)}
            />
            同步写入 MP3 / FLAC 标签
          </label>
          <small>
            {syncTags
              ? '写入前备份原音频。文件名、歌词和封面保持不变。'
              : '仅更新 KingMusic 曲库。'}
          </small>
        </div>
        <button
          className="primary"
          disabled={!changes.length || !!busy}
          onClick={() => save(changes, syncTags)}
        >
          <Check size={15} />
          确认清洗 {changes.length} 首 · {selection.size} 处
        </button>
      </div>
    </>
  );
}
