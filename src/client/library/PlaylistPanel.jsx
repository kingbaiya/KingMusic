import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import { parseManifest } from './playlist-files.mjs';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '../ui/Tabs.jsx';
import React, { useState, useRef, useMemo, useEffect } from 'react';
import {
  ArrowUpRight,
  Radio,
  Heart,
  Music2,
  Library,
  Disc3,
  Play,
  Link2,
  ArrowLeft,
  ChevronRight,
  LoaderCircle,
  ListPlus,
  Flame,
  TrendingUp,
  Sparkles,
  AudioLines,
} from 'lucide-react';
import { matchPlaylist, sourceLabel } from '../../shared/library/discovery.mjs';

import { hotChartId } from '../discovery/home-feed.mjs';
const charts = [
  ['热歌榜', hotChartId, Flame, '#ff9473'],
  ['飙升榜', '19723756', TrendingUp, '#59e9c2'],
  ['新歌榜', '3779629', Sparkles, '#8dbaff'],
  ['原创榜', '2884035', AudioLines, '#c0a2ff'],
];
const daily = [['网易云每日推荐', { op: 'daily' }, Radio, '#ff817b']];
function Tile({ label, icon: Glyph, color, sub, onClick }) {
  return (
    <button className="mixTile" style={{ '--tint': color }} onClick={onClick}>
      <span className="tileMark">
        <Glyph size={22} />
      </span>
      <span className="tileText">
        <strong>{label}</strong>
        <small>{sub}</small>
      </span>
      <ChevronRight size={15} />
    </button>
  );
}
export function PlaylistPanel({ initial, own, request, play, save, accounts }) {
  const [tab, selectTab] = useState(initial?.tab ?? (initial?.op ? 2 : 0));
  const [key, pick] = useState('netease'),
    [input, write] = useState('');
  const [error, warn] = useState(''),
    [busy, setBusy] = useState(false);
  const [preview, show] = useState(null),
    [lists, catalog] = useState(null);
  const controller = useRef();
  const lastPlatform = useRef('netease');
  function reset(index = tab) {
    lastPlatform.current = 'netease';
    controller.current?.abort();
    controller.current = null;
    setBusy(false);
    selectTab(index);
    show(null);
    warn('');
    catalog(null);
  }
  async function load(body) {
    lastPlatform.current =
      body.op === 'qqDaily' ||
      (body.op === 'link' &&
        (body.key === 'qq' ||
          /https?:\/\/(?:i2?\.)?y\.qq\.com\//i.test(body.input)))
        ? 'qq'
        : 'netease';
    if (lastPlatform.current === 'qq') {
      warn('目前仅接入网易云账号。QQ 歌单可先导出为文件后导入。');
      return;
    }
    controller.current?.abort();
    const task = (controller.current = new AbortController());
    setBusy(true);
    warn('');
    try {
      const result = await request('/playlist-import', body, task.signal);
      if (task.signal.aborted) return;
      if (result.lists) catalog(result);
      else show(result);
    } catch (e) {
      if (!task.signal.aborted) warn(e.message);
    } finally {
      if (!task.signal.aborted) setBusy(false);
    }
  }
  useEffect(() => {
    if (initial?.op) load(initial);
    return () => controller.current?.abort();
  }, []);
  if (preview)
    return (
      <Preview
        list={preview}
        own={own}
        back={() => show(null)}
        play={play}
        save={save}
      />
    );
  return (
    <Tabs
      className="playlistPane"
      value={String(tab)}
      onValueChange={(value) => reset(Number(value))}
    >
      <div className="kmTools">
        <label className="soft">
          导入文件
          <input
            hidden
            type="file"
            accept=".json,.m3u,.m3u8,.csv"
            onChange={async (e) => {
              const file = e.target.files[0];
              if (!file) return;
              e.target.value = '';
              reset();
              try {
                if (file.size > 4000000) throw Error('清单不能大于 4 MB');
                const result = parseManifest(
                  await file.text(),
                  file.name.split('.').pop().toLowerCase(),
                  own,
                );
                if (!result.songs.length)
                  throw Error('没有匹配到已入库的歌曲或有效的平台编号');
                show({
                  ...result,
                  name: file.name.replace(/\.[^.]+$/, ''),
                  partial: result.total > result.songs.length,
                });
              } catch (err) {
                warn(err.message);
              }
            }}
          />
        </label>
        <small>M3U / M3U8 / CSV / JSON · 不读取外部音频链接</small>
      </div>
      <TabsList className="mixTabs" aria-label="导入方式">
        {['粘贴链接', '我的网易云', '榜单与日推'].map((name, i) => (
          <TabsTrigger key={name} value={String(i)}>
            {name}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value={String(tab)}>
        {busy ? (
          <div className="plBusy" role="status">
            <LoaderCircle className="discSpin" size={22} />
            正在读取歌单…
            <button className="textBtn" onClick={() => reset()}>
              取消
            </button>
          </div>
        ) : tab === 0 ? (
          <>
            <div className="plIntro">
              <Link2 size={20} />
              <span>网易云音乐歌单</span>
            </div>
            <form
              className="linkForm"
              onSubmit={(e) => {
                e.preventDefault();
                load({ op: 'link', input, key });
              }}
            >
              <select
                value={key}
                onChange={(e) => pick(e.target.value)}
                aria-label="数字 ID 所属平台"
              >
                <option value="netease">网易云音乐</option>
              </select>
              <input
                autoFocus
                placeholder="粘贴歌单链接或数字 ID"
                aria-label="歌单链接或数字 ID"
                required
                maxLength={2048}
                value={input}
                onChange={(e) => write(e.target.value)}
              />
              <button className="primary" disabled={!input.trim()}>
                读取歌单
              </button>
            </form>
            <p>支持网易云歌单完整链接或数字 ID。其他平台可通过文件导入。</p>
            <button
              className="textBtn"
              onClick={() => {
                selectTab(2);
                load({ op: 'link', input: '3778678' });
              }}
            >
              用网易云热歌榜试试 <ArrowUpRight size={14} />
            </button>
          </>
        ) : tab === 1 ? (
          <>
            <div className="mixChoices">
              {[
                [Heart, '红心歌单', 'favorite'],
                [Library, '我创建的', 'created'],
                [Disc3, '我收藏的', 'collected'],
              ].map(([G, name, op]) => (
                <button
                  key={op}
                  onClick={() => {
                    catalog(null);
                    load({ op });
                  }}
                >
                  <G size={18} />
                  {name}
                </button>
              ))}
            </div>
            {lists ? (
              <div className="mixCatalog">
                {lists.lists.map((l) => (
                  <button
                    key={l.id}
                    onClick={() => load({ op: 'tracks', input: l.id })}
                  >
                    <Music2 size={16} />
                    <strong>{l.name}</strong>
                    <small>{l.count} 首</small>
                    <ChevronRight size={16} />
                  </button>
                ))}
                {!lists.lists.length && <p>暂无可读取的歌单。</p>}
                {lists.total > lists.lists.length && (
                  <p>仅展示前 {lists.lists.length} 个歌单。</p>
                )}
              </div>
            ) : (
              <p>
                通过本机网易云官方工具读取歌单，只保存你选中的曲目，不修改平台数据。
              </p>
            )}
          </>
        ) : (
          <div className="mixGrid">
            {charts.map(([name, id, G, color]) => (
              <Tile
                key={name}
                label={name}
                color={color}
                icon={G}
                sub="网易云音乐"
                onClick={() => load({ op: 'link', input: id })}
              />
            ))}
            {daily.map(([label, source, G, color]) => (
              <Tile
                key={label}
                label={label}
                sub="已连接的账号"
                icon={G}
                color={color}
                onClick={() => load(source)}
              />
            ))}
          </div>
        )}
        {error && (
          <p className="plError" role="alert">
            {error}
          </p>
        )}
        {!busy && (
          <div className="plFoot">
            <span>单次最多 500 首 · 不下载音频</span>
            <button
              className="textBtn"
              onClick={() =>
                accounts(tab === 0 && !error ? key : lastPlatform.current)
              }
            >
              平台账号 <ChevronRight size={14} />
            </button>
          </div>
        )}
      </TabsContent>
    </Tabs>
  );
}
function Preview({ list, own, back, play, save }) {
  const now = useNowPlaying();
  const [name, rename] = useState(list.name.slice(0, 36));
  const [selected, select] = useState(
    () => new Set(list.songs.map((t) => t.id)),
  );
  const [local, prefer] = useState(true),
    [saving, spin] = useState(false);
  const matches = useMemo(() => matchPlaylist(list.songs, own), [list, own]);
  const mapped = list.songs.map((t, i) =>
    local && matches[i] ? matches[i] : t,
  );
  const chosen = [
    ...new Map(
      mapped
        .filter((_, i) => selected.has(list.songs[i].id))
        .map((t) => [t.id, t]),
    ).values(),
  ];
  const nLocal = chosen.filter((t) => !t.online).length;
  const all = selected.size === list.songs.length;
  return (
    <div className="playlistPane">
      <div className="plSummary">
        <button aria-label="返回选择歌单" className="icon" onClick={back}>
          <ArrowLeft size={18} />
        </button>
        <div>
          <strong>{list.name}</strong>
          <small>
            {list.songs.length} 首 · {nLocal} 首本地 · {chosen.length - nLocal}{' '}
            首在线已选
          </small>
        </div>
        <button
          className="soft"
          disabled={!chosen.length || saving}
          onClick={() => play(chosen)}
        >
          <Play size={14} fill="currentColor" />
          播放所选
        </button>
      </div>
      <div className="plChecks">
        <label>
          <input
            type="checkbox"
            checked={all}
            onChange={() =>
              select(new Set(all ? [] : list.songs.map((t) => t.id)))
            }
          />
          全选
        </label>
        <label>
          <input
            type="checkbox"
            checked={local}
            onChange={(e) => prefer(e.target.checked)}
          />
          优先匹配本地版本
        </label>
      </div>
      <div className="plSongs">
        {list.songs.map((t, i) => (
          <label key={t.id} {...now.props(t, mapped[i])}>
            <input
              type="checkbox"
              checked={selected.has(t.id)}
              onChange={() =>
                select((prev) => {
                  const copy = new Set(prev);
                  if (copy.has(t.id)) copy.delete(t.id);
                  else copy.add(t.id);
                  return copy;
                })
              }
            />
            <span>
              {now.props(t, mapped[i]) ? <PlaybackMark compact /> : i + 1}
            </span>
            <div>
              <strong>{t.title}</strong>
              <small>{t.artist}</small>
            </div>
            <small className={mapped[i].online ? '' : 'accent'}>
              {mapped[i].online ? sourceLabel(t.key) : '本地音乐'}
            </small>
          </label>
        ))}
      </div>
      <p>
        {list.total > list.songs.length || list.partial
          ? '已读取 ' +
            list.songs.length +
            ' 首，部分曲目未返回、重复或超过上限。'
          : ''}
        在线播放时检查免费音源，无法保证每首都有可用版本。
      </p>
      <form
        className="saveMix"
        onSubmit={async (e) => {
          e.preventDefault();
          if (saving) return;
          spin(true);
          try {
            await save(name.trim(), chosen);
          } finally {
            spin(false);
          }
        }}
      >
        <input
          required
          maxLength={36}
          aria-label="保存歌单名"
          value={name}
          onChange={(e) => rename(e.target.value)}
        />
        <button
          className="primary"
          disabled={saving || !chosen.length || !name.trim()}
        >
          <ListPlus size={16} />
          {saving ? '保存中…' : '导入 ' + chosen.length + ' 首'}
        </button>
      </form>
    </div>
  );
}
