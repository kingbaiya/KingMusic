import { OfficialPlayback } from './SourcePanel.jsx';
import { Diagnostics, Audit } from './PluginDiagnostics.jsx';
import React, { useEffect, useRef, useState } from 'react';
import {
  RefreshCw,
  FileUp,
  Link2,
  Blocks,
  Folder,
  Trash2,
  Check,
  Plus,
  AudioLines,
  ShieldCheck,
  ChevronDown,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../ui/Tabs.jsx';
import { sourceLabel } from '../../shared/library/discovery.mjs';
import { lxPlatforms } from '../../shared/sources/lx-routes.mjs';
import { queryClient } from '../state/queries.mjs';
const routeLabel = (key) =>
  sourceLabel(lxPlatforms[key]).replace('音乐', '').trim();
const repo = 'https://raw.githubusercontent.com/pdone/lx-music-source/main/';
export function PluginCenter({ request, Health }) {
  return (
    <Tabs className="kmLX" defaultValue="plugins">
      <OfficialPlayback request={request} />
      <TabsList className="plugTabs" aria-label="社区音源管理">
        <TabsTrigger value="plugins">
          <Blocks size={15} />
          音源插件
        </TabsTrigger>
        <TabsTrigger value="health">
          <AudioLines size={16} />
          线路检测
        </TabsTrigger>
        <TabsTrigger value="diagnostics">调用记录</TabsTrigger>
        <TabsTrigger value="audit">兼容检测</TabsTrigger>
      </TabsList>
      <TabsContent value="diagnostics">
        <Diagnostics request={request} />
      </TabsContent>
      <TabsContent value="audit">
        <Audit request={request} />
      </TabsContent>
      <TabsContent value="plugins">
        <Manager request={request} />
      </TabsContent>
      <TabsContent value="health">
        <Health request={request} />
      </TabsContent>
    </Tabs>
  );
}
function Manager({ request }) {
  const [data, set] = useState(null),
    [catalog, list] = useState([]),
    [mode, edit] = useState(''),
    [url, link] = useState(''),
    [domains, grant] = useState(''),
    [name, group] = useState(''),
    [filter, view] = useState(''),
    [confirm, ask] = useState(''),
    [busy, wait] = useState(''),
    [msg, note] = useState(null);
  const file = useRef(),
    task = useRef();
  async function run(body, success = '') {
    if (task.current) return;
    const ctl = new AbortController();
    task.current = ctl;
    wait(body.op);
    note(null);
    try {
      const r = await request('/lx-plugins', body, ctl.signal);
      if (ctl.signal.aborted) return;
      set(r);
      ask('');
      if (body.op === 'import') {
        edit('');
        link('');
        grant('');
        group('');
        view('');
      }
      if (
        ['toggle', 'first', 'update', 'remove', 'quality'].includes(body.op)
      ) {
        for (const key of ['route-pool', 'verify-duplicate'])
          queryClient.invalidateQueries({ queryKey: [key] });
      }
      if (body.op === 'group' || body.op === 'remove') view('');
      if (success || r.sample)
        note({
          text: r.sample
            ? '样本《' +
              r.sample +
              '》校验通过' +
              (r.sampleQuality ? ' · ' + r.sampleQuality : '')
            : success,
        });
    } catch (e) {
      if (!ctl.signal.aborted) {
        note({ error: true, text: e.message });
        if (body.op === 'probe')
          request('/lx-plugins', { op: 'status' })
            .then(set)
            .catch(() => {});
      }
    } finally {
      if (task.current === ctl) {
        task.current = null;
        wait('');
      }
    }
  }
  useEffect(() => {
    run({ op: 'status' });
    request('/source-health', { op: 'status' })
      .then((s) => list(s.report?.rows?.map((x) => x.key) || []))
      .catch(() => {});
    return () => {
      task.current?.abort();
      task.current = null;
    };
  }, []);
  const items = data?.list || [],
    groups = [...new Set(items.map((p) => p.group))],
    enabled = items.filter((p) => p.enabled);
  function changeMode(m) {
    edit(mode === m ? '' : m);
    note(null);
    link('');
    grant('');
    group('');
  }
  async function add() {
    const body = { op: 'import', group: name, domains };
    if (mode === 'file') {
      const f = file.current?.files?.[0];
      if (!f || !f.name.toLowerCase().endsWith('.js') || f.size > 1048576)
        return note({ error: true, text: '请选择不超过 1 MB 的 .js 文件' });
      try {
        body.script = new TextDecoder('utf-8', { fatal: true }).decode(
          await f.arrayBuffer(),
        );
      } catch {
        return note({ error: true, text: '请检查文件是否为 UTF-8 编码' });
      }
    } else body.url = url.trim();
    await run(body, '已注册，建议先检测各平台样本，再启用。');
  }
  return (
    <div className="plugManager">
      <div className="plugSummary">
        <div>
          <strong>{enabled.length} 个已启用</strong>
          <small>
            共 {items.length} 个插件 · 覆盖 {data?.routes.length || 0} 个平台
          </small>
        </div>
        <button
          className="soft"
          disabled={!!busy || !items.some((x) => x.host)}
          onClick={() =>
            run({ op: 'refresh' }, '已检查在线插件，更新需手动应用。')
          }
        >
          <RefreshCw
            size={14}
            className={busy === 'refresh' ? 'discSpin' : ''}
          />
          检查更新
        </button>
      </div>
      <div className="plugActions">
        {[
          ['repo', Blocks, '社区目录'],
          ['file', FileUp, '本地导入'],
          ['link', Link2, '链接导入'],
        ].map(([id, I, label]) => (
          <button
            key={id}
            aria-pressed={mode === id}
            disabled={!!busy}
            onClick={() => changeMode(id)}
          >
            <I size={15} />
            {label}
          </button>
        ))}
      </div>
      {mode && (
        <div className="plugForm">
          {mode === 'repo' ? (
            <select
              aria-label="社区脚本"
              value={url}
              onChange={(e) => link(e.target.value)}
            >
              <option value="">选择 pdone / lx-music-source 脚本</option>
              {catalog.map((k) => (
                <option key={k} value={repo + k + '/latest.js'}>
                  {k}
                </option>
              ))}
            </select>
          ) : mode === 'file' ? (
            <input
              type="file"
              aria-label="选择 LX 脚本"
              accept=".js"
              ref={file}
            />
          ) : (
            <input
              aria-label="脚本链接"
              value={url}
              onChange={(e) => link(e.target.value)}
              placeholder="HTTPS 脚本直链或 GitHub 文件地址"
            />
          )}
          <input
            value={name}
            aria-label="导入分组"
            maxLength={16}
            list="plugGroups"
            onChange={(e) => group(e.target.value)}
            placeholder="分组名称（可选）"
          />
          <details>
            <summary>额外网络授权（可选）</summary>
            <p>
              仅为可信脚本添加需要访问的公网域名。默认仅允许已配置的音乐接口和音频域名。
            </p>
            <input
              aria-label="额外允许的域名"
              value={domains}
              onChange={(e) => grant(e.target.value)}
              placeholder="api.example.com，多个域名用逗号分隔"
            />
          </details>
          <div className="plugTools">
            <small>支持 LX 桌面版 JS · UTF-8 · ≤ 1 MB</small>
            <button
              className="primary"
              disabled={!!busy || (mode !== 'file' && !url.trim())}
              onClick={add}
            >
              <Plus size={15} />
              导入并验证
            </button>
          </div>
        </div>
      )}
      <datalist id="plugGroups">
        {groups.map((g) => (
          <option key={g} value={g} />
        ))}
      </datalist>
      {busy && (
        <p role="status">
          <RefreshCw size={13} className="discSpin" />{' '}
          {busy === 'probe'
            ? '正在验证音频样本…'
            : busy === 'import'
              ? '正在隔离环境中注册插件…'
              : '处理中…'}
        </p>
      )}
      {msg && (
        <p className={msg.error ? 'plugError' : 'plugOK'} role="status">
          {msg.text}
        </p>
      )}
      {data && (
        <div className="plugTools">
          <label>
            <input
              type="checkbox"
              disabled={!!busy}
              checked={data.first}
              onChange={(e) => run({ op: 'first', enabled: e.target.checked })}
            />
            同版优先使用插件
          </label>
          <label>
            在线音质偏好
            <select
              aria-label="在线音质偏好"
              disabled={!!busy}
              value={data.quality || '128k'}
              onChange={(e) =>
                run(
                  { op: 'quality', value: e.target.value },
                  '已保存，下次解析音频时生效。',
                )
              }
            >
              <option value="auto">自动 · 可用最高音质</option>
              <option value="192k">均衡 · 192 kbps</option>
              <option value="128k">标准 · 128 kbps</option>
              <option value="320k">高品质 · 320 kbps</option>
              <option value="flac">无损 · FLAC</option>
              <option value="flac24bit">Hi-Res · 24 bit</option>
            </select>
          </label>
          <select
            value={filter}
            aria-label="筛选分组"
            onChange={(e) => view(e.target.value)}
          >
            <option value="">全部分组</option>
            {groups.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>
        </div>
      )}
      {data && !items.length && (
        <div className="plugEmpty">
          <Blocks size={28} />
          <strong>添加你的第一个音源</strong>
          <small>从社区目录选择，或使用本地脚本与 HTTPS 链接。</small>
        </div>
      )}
      {items
        .filter((p) => !filter || filter === p.group)
        .map((p) => (
          <article key={p.id} className="plugItem">
            <div className="plugTools">
              <div className="plugName">
                <strong>{p.name}</strong>
                <small>
                  {[p.version, p.author, p.host || '本地导入']
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              </div>
              <button
                role="switch"
                aria-label={'启用 ' + p.name}
                aria-checked={p.enabled}
                className="plugToggle"
                disabled={!!busy}
                onClick={() =>
                  run({ op: 'toggle', id: p.id, enabled: !p.enabled })
                }
              >
                <i />
              </button>
            </div>
            <div className="plugChips">
              {Object.entries(p.sources).map(([k, qs]) => {
                const route = 'lx' + k,
                  s = p.stats[route];
                return (
                  <button
                    key={k}
                    title={
                      qs.join(' / ') + ' · ' + (s?.reason || '点击检测可用音质')
                    }
                    disabled={!!busy || !qs.includes('128k')}
                    data-result={s ? (s.ok ? 'ok' : 'bad') : ''}
                    aria-label={'检测 ' + p.name + ' ' + routeLabel(route)}
                    onClick={() => run({ op: 'probe', key: route, id: p.id })}
                  >
                    {s?.ok ? <Check size={12} /> : null}
                    {routeLabel(route)} ·{' '}
                    {!qs.includes('128k')
                      ? '未支持'
                      : !s
                        ? '检测'
                        : s.ok
                          ? s.ms + ' ms'
                          : '未通过'}
                  </button>
                );
              })}
            </div>
            {p.error && <p className="plugError">{p.error}</p>}
            {p.update && (
              <button
                className="soft"
                disabled={!!busy}
                onClick={() =>
                  run(
                    { op: 'update', id: p.id, hash: p.update.hash },
                    '新版本已验证并替换。',
                  )
                }
              >
                应用更新 {p.update.version} · {p.update.hash.slice(0, 8)}
              </button>
            )}
            <div className="plugTools">
              <div className="plugGroup">
                <Folder size={14} />
                {confirm === 'group' + p.id ? (
                  <>
                    <input
                      aria-label="修改分组"
                      list="plugGroups"
                      maxLength={16}
                      defaultValue={p.group}
                      onChange={(e) => group(e.target.value)}
                    />
                    <button
                      disabled={!!busy}
                      onClick={() =>
                        run({ op: 'group', id: p.id, group: name })
                      }
                    >
                      保存
                    </button>
                  </>
                ) : (
                  <button
                    onClick={() => {
                      group(p.group);
                      edit('');
                      ask('group' + p.id);
                    }}
                  >
                    {p.group}
                    <ChevronDown size={12} />
                  </button>
                )}
              </div>
              {confirm === p.id ? (
                <div className="plugGroup">
                  <button onClick={() => ask('')}>取消</button>
                  <button
                    disabled={!!busy}
                    className="plugError"
                    onClick={() =>
                      run({ op: 'remove', id: p.id }, '插件已移除')
                    }
                  >
                    确认删除
                  </button>
                </div>
              ) : (
                <button
                  className="icon"
                  aria-label={'删除 ' + p.name}
                  onClick={() => ask(p.id)}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          </article>
        ))}
      <p className="plugNote">
        <ShieldCheck size={15} />
        插件在隔离环境运行，最多同时尝试两个插件。网易云按平台权限和插件支持的音质选择，校验失败会尝试较低音质。其他平台使用标准档。点击平台可检测样本。
      </p>
    </div>
  );
}
