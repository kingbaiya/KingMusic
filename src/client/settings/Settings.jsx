import React, { useState } from 'react';
import {
  Palette,
  UserRound,
  SlidersHorizontal,
  Archive,
  Globe,
  Settings2,
  ArrowLeft,
} from 'lucide-react';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../ui/Tabs.jsx';
import { onDemand } from '../ui/AsyncView.jsx';
import { ThemePanel } from '../ui/Theme.jsx';
import { LanPanel } from './LanPanel.jsx';
import { CachePanel } from './CachePanel.jsx';
import { MusicOptions } from '../library/MusicOptions.jsx';
import { Diagnostics } from './Diagnostics.jsx';
import { request } from '../state/client.mjs';

const PlayerPanel = onDemand(() => import('../player/PlayerPanels.jsx'), 'PlayerPanel');
const SourceHealth = onDemand(
  () => import('../sources/SourceHealth.jsx'),
  'SourceHealth',
);
const Accounts = onDemand(() => import('../accounts/Accounts.jsx'), 'Accounts');
const BackupPanel = onDemand(() => import('./BackupPanel.jsx'), 'BackupPanel');
const PlaylistPanel = onDemand(
  () => import('../library/PlaylistPanel.jsx'),
  'PlaylistPanel',
);

const sections = [
  ['常规', Settings2],
  ['外观主题', Palette],
  ['平台账号', UserRound],
  ['播放设置', SlidersHorizontal],
  ['备份与恢复', Archive],
  ['社区音源', Globe],
];

import { strategies } from '../../shared/sources/routing-strategy.mjs';
export function Settings({
  preferences,
  select,
  backupBusy,
  lockBackup,
  restored,
  chooseSource,
  playImported,
  saveImport,
  ...props
}) {
  const { section, platform } = preferences;
  const { p, own, act, go, say } = props;
  return (
    <section className="kmSettings">
      <h2>设置</h2>
      <Tabs
        className="kmSettingTabs"
        value={section}
        onValueChange={(name) => select({ section: name })}
        onKeyDown={(e) => {
          // Let sliders, tab lists and buttons handle their keys before player shortcuts.
          if (e.key === ' ' || e.key.startsWith('Arrow')) e.stopPropagation();
        }}
      >
        <TabsList className="kmShortcuts" aria-label="设置分类">
          {sections.map(([name, Glyph]) => (
            <TabsTrigger
              key={name}
              value={name}
              disabled={backupBusy && section !== name}
            >
              <Glyph size={17} aria-hidden="true" />
              {name}
            </TabsTrigger>
          ))}
        </TabsList>
        <TabsContent className="kmGeneral" value="常规">
          <General {...props} />
        </TabsContent>
        <TabsContent className="kmCard" value="外观主题">
          <ThemePanel layout={props.layout} prefs={props.prefs} />
        </TabsContent>
        <TabsContent className="kmCard" value="平台账号">
          <AccountSettings
            lists={props.db.lists}
            byId={props.byId}
            key={platform}
            {...{
              platform,
              p,
              own,
              act,
              go,
              say,
              chooseSource,
              playImported,
              saveImport,
            }}
          />
        </TabsContent>
        <TabsContent className="kmCard" value="播放设置">
          <PlayerPanel p={p} />
        </TabsContent>
        <TabsContent className="kmCard" value="备份与恢复">
          <BackupPanel
            request={request}
            lock={lockBackup}
            restored={restored}
          />
        </TabsContent>
        <TabsContent className="kmCard" value="社区音源">
          <SourceHealth request={request} />
        </TabsContent>
      </Tabs>
    </section>
  );
}

function AccountSettings({
  lists,
  byId,
  p,
  platform,
  own,
  act,
  go,
  say,
  chooseSource,
  playImported,
  saveImport,
}) {
  const [initial, openImport] = useState(null);
  const [selected, setPlatform] = useState(platform);
  function back(next) {
    setPlatform(next);
    openImport(null);
  }
  if (initial)
    return (
      <div className="mixPanel">
        <button
          className="orgBack"
          onClick={() =>
            back(initial.op === 'qqDaily' ? 'qq' : initial.key || 'netease')
          }
        >
          <ArrowLeft size={16} />
          返回平台账号
        </button>
        <PlaylistPanel
          initial={initial}
          own={own}
          request={request}
          play={playImported}
          save={saveImport}
          accounts={back}
        />
      </div>
    );
  return (
    <Accounts
      shelf={{ p, playImported, saveImport, lists, byId, act }}
      initial={selected}
      openImport={openImport}
      request={request}
      own={own}
      play={(t) => chooseSource(t, 'play')}
      save={async (name, ids) => {
        const result = await act('new', null, { name, ids });
        if (result) {
          go(result.lists.at(-1).id);
          say('已保存 ' + ids.length + ' 首本地歌曲');
        }
      }}
    />
  );
}

function ScanFilters({ db, say, updateFolders }) {
  const [text, edit] = useState((db.scanFolders || []).join('\n'));
  return (
    <details className="kmDeep">
      <summary>手动刷新时排除文件夹</summary>
      <p>
        每行填写一个文件夹名称。下次手动刷新跳过各层级的同名目录，已入库的歌曲将暂时隐藏，原文件保持不变。清空并保存后再刷新可恢复。
      </p>
      <textarea
        aria-label="排除的文件夹"
        rows={3}
        value={text}
        onChange={(e) => edit(e.target.value)}
        placeholder="例如 整理副本"
      />
      <button
        className="soft"
        onClick={async () => {
          try {
            const r = await request('/scan-folders', {
              folders: text
                .split('\n')
                .map((n) => n.trim())
                .filter(Boolean),
            });
            updateFolders(r.folders);
            edit(r.folders.join('\n'));
            say('已保存，下次手动刷新生效');
          } catch (e) {
            say(e.message);
          }
        }}
      >
        保存排除项
      </button>
    </details>
  );
}
function General({
  syncTracks,
  prefs,
  layout,
  updateFolders,
  say,
  precise,
  setPrecise,
  p,
  db,
  own,
  act,
  go,
}) {
  return (
    <div className="kmBlocks">
      <article>
        <h4>播放引擎与音源</h4>
        <EngineStatus audio={p.audio} />
        <label className="mtQuality">
          自动选源策略
          <select
            aria-label="自动选源策略"
            value={prefs.routeMode || 'balanced'}
            onChange={(e) => layout({ routeMode: e.target.value })}
          >
            {Object.entries(strategies).map(([key, name]) => (
              <option key={key} value={key}>
                {name}
              </option>
            ))}
          </select>
        </label>
        <p>
          自动选择同版候选时，参考最近 7
          天的起播耗时、中断和音质。保留你指定的首选线路，账号播放仍按网易云授权处理。
        </p>
        <label className="switch">
          <input
            type="checkbox"
            checked={p.preload}
            onChange={(e) => p.preloadNext(e.target.checked)}
          />
          提前准备下一首
        </label>
        <p>
          本地歌曲提前解码。在线歌曲在结束前 22 秒内解析，最后 7
          秒开始缓冲，交叉淡化时可更早。省流量模式跳过在线预载。
        </p>
        <label className="switch">
          <input
            type="checkbox"
            checked={p.leveling}
            onChange={(e) => p.level(e.target.checked)}
          />
          柔化音量突变
        </label>
        <p>
          使用动态压缩降低响亮片段的峰值。平台直连和外部播放器不受此设置影响。
        </p>
        <MusicOptions
          request={request}
          say={say}
          precise={precise}
          setPrecise={setPrecise}
        />
        <label className="switch">
          <input
            type="checkbox"
            checked={p.autoSource}
            onChange={(e) => p.changeAuto(e.target.checked)}
          />
          播放失败时自动换源
        </label>
        <p>
          保留原歌单和进度，按歌名、歌手、版本及时长查找其他免费音源。查询可能向其他平台发送在线歌曲名称、歌手或编号。
        </p>
      </article>
      <div className="kmSettingSide">
        <article>
          <h4>播放队列</h4>
          <label className="mtQuality">
            点击单曲时
            <select
              aria-label="点击单曲时"
              value={p.songQueue}
              onChange={(e) => p.changeSongQueue(e.target.value)}
              aria-describedby="songQueueHint"
            >
              <option value="after">插到当前歌曲后</option>
              <option value="tail">追加到队尾</option>
              <option value="list">切换到所在列表</option>
            </select>
          </label>
          <p id="songQueueHint" style={{ marginBottom: 0 }}>
            {p.songQueue === 'list'
              ? '用歌曲所在的列表替换队列并立即播放。单独点播搜索结果时保留队列。'
              : '保留原队列并立即播放。已在队列中的歌曲直接跳转，不重复添加。'}
            「播放全部」会替换队列。
          </p>
        </article>
        <article>
          <h4>本地曲库</h4>
          <LanPanel syncTracks={syncTracks} />
          <p>
            项目同级的 Music 文件夹 · {own.length} 首歌曲
            <br />
            文件夹有变动时，点击右上角的「刷新曲库」手动更新。
          </p>
          <label className="switch">
            <input
              type="checkbox"
              checked={db.online}
              onChange={(e) =>
                act('online', null, { enabled: e.target.checked })
              }
            />
            自动匹配在线歌词
          </label>
          <p>
            打开歌词页时优先读取本地歌词。缺失时向 LRCLIB
            发送歌名和歌手，匹配结果会保存到歌曲旁。
          </p>
          {db.jobsVersion && (
            <ScanFilters updateFolders={updateFolders} db={db} say={say} />
          )}
        </article>
        <CachePanel say={say} memory={p.audio.memory} />
        <Diagnostics />
      </div>
    </div>
  );
}

function EngineStatus({ audio }) {
  const status = () => audio.status();
  const [value, set] = React.useState(status);
  React.useEffect(() => {
    const timer = setInterval(() => set(status()), 800);
    return () => clearInterval(timer);
  }, [audio]);
  return (
    <div className="kmEngineStatus">
      <strong>{value.engine}</strong>
      <span>{value.next}</span>
      <small>{value.detail}</small>
    </div>
  );
}
