import React, { useState } from 'react';
import { serialize, mergeTracks } from './playlist-files.mjs';
import {
  matchPlaylist,
  sourceLabel,
  identity,
  sameRecording,
} from '../../shared/library/discovery.mjs';
import { request } from '../state/client.mjs';
import { routeOf } from '../../shared/sources/lx-routes.mjs';
import { playbackMatch, alternateStreams } from '../../shared/library/listening.mjs';
import { set } from 'idb-keyval';
function saveAs(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}
function poster(name, songs) {
  const canvas = document.createElement('canvas');
  canvas.width = 960;
  canvas.height = 1180;
  const ctx = canvas.getContext('2d'),
    g = ctx.createLinearGradient(0, 0, 920, 1180);
  g.addColorStop(0, '#144039');
  g.addColorStop(0.68, '#101315');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 960, 1180);
  ctx.fillStyle = '#67edd0';
  ctx.font = 'bold 32px sans-serif';
  ctx.fillText('KingMusic   /   ' + songs.length + ' 首', 64, 92);
  ctx.font = 'bold 52px sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText(name, 64, 190, 820);
  songs.slice(0, 12).forEach((t, i) => {
    ctx.font = '26px sans-serif';
    ctx.fillStyle = '#65e8bf';
    ctx.fillText(String(i + 1).padStart(2, '0'), 64, 298 + 68 * i);
    ctx.fillStyle = 'white';
    ctx.fillText(t.title, 128, 298 + 68 * i, 408);
    ctx.fillStyle = '#bad1ce';
    ctx.fillText(t.artist, 562, 298 + 68 * i, 332);
  });
  canvas.toBlob((blob) => saveAs(blob, name + '.png'));
}
export function ListStudio({
  sync,
  list,
  lists,
  songs,
  own,
  byId,
  act,
  say,
  term,
  filter,
  art,
}) {
  const source = sync.links[list.id],
    syncing = sync.running.includes(list.id);
  const [name, rename] = useState(list.name),
    [folder, group] = useState(list.folder || ''),
    [input, write] = useState(source?.input || ''),
    [busy, spin] = useState(false),
    [message, show] = useState(''),
    [preview, stage] = useState(null),
    [versions, history] = useState([]),
    [repairs, review] = useState([]);
  React.useEffect(() => {
    group(list.folder || '');
  }, [list.folder]);
  React.useEffect(() => {
    stage(null);
    review([]);
    show('');
  }, [list.ids.join(',')]);
  const send = async (patch) => {
    const s = await act('revise', null, {
      listId: list.id,
      base: list.ids,
      ...patch,
    });
    if (s) {
      stage(null);
      history([]);
      say('歌单已更新');
    }
  };
  function plan(rows, label) {
    review([]);
    stage(rows);
    show(
      label +
        ' · 原有 ' +
        list.ids.length +
        ' 首，更新后 ' +
        rows.length +
        ' 首',
    );
  }
  async function run(f) {
    stage(null);
    review([]);
    spin(true);
    show('');
    try {
      await f();
    } catch (e) {
      show(e.message);
    } finally {
      spin(false);
    }
  }
  const missing = list.ids.length - songs.length;
  async function check() {
    const issues = [],
      swaps = new Map();
    for (const t of songs.filter((x) => x.online)) {
      show('正在检查 ' + t.title);
      try {
        if (t.key === 'webdav') throw Error();
        const { track } = await request('/online', {
          op: 'check',
          key: routeOf(t),
          id: t.sourceId,
        });
        if (!track || !playbackMatch(t, track)) throw Error();
      } catch {
        issues.push(t.title);
        if (t.key !== 'webdav') {
          try {
            for await (const replacement of alternateStreams(
              t,
              request,
              AbortSignal.timeout(12000),
              true,
            )) {
              if (playbackMatch(t, replacement)) {
                swaps.set(t.id, replacement);
                break;
              }
            }
          } catch {}
        }
      }
    }
    if (swaps.size && !missing) {
      plan(
        songs.map((t) => swaps.get(t.id) || t),
        '检查未通过 ' +
          issues.length +
          ' 首，找到 ' +
          swaps.size +
          ' 首同版替代。可勾选要替换的歌曲',
      );
      review(
        songs
          .filter((t) => swaps.has(t.id))
          .map((t) => ({ from: t, to: swaps.get(t.id) })),
      );
      return;
    }
    show(
      (issues.length
        ? '当前线路未通过 · ' + issues.join('、')
        : '当前线路检查通过') +
        (missing ? ' · ' + missing + ' 首本地文件未找到' : ''),
    );
  }
  async function cover(file) {
    if (
      !file ||
      file.size > 5000000 ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    )
      throw Error('请选择 5 MB 以内的 JPG、PNG 或 WebP');
    const image = await createImageBitmap(file),
      c = document.createElement('canvas');
    c.width = c.height = 320;
    const side = Math.min(image.width, image.height);
    c.getContext('2d').drawImage(
      image,
      (image.width - side) / 2,
      (image.height - side) / 2,
      side,
      side,
      0,
      0,
      320,
      320,
    );
    image.close();
    const url = c.toDataURL('image/jpeg', 0.87);
    await set('list-art:' + list.id, url);
    art(list.id, url);
  }
  return (
    <details className="kmWorkshop">
      <summary>管理歌单 · 搜索、合并与导出</summary>
      <div className="kmTools">
        <input
          aria-label="歌单内搜索"
          placeholder="歌单内搜索"
          value={term}
          onChange={(e) => filter(e.target.value)}
        />
        <input
          aria-label="歌单名称"
          value={name}
          maxLength={36}
          onChange={(e) => rename(e.target.value)}
        />
        <input
          aria-label="歌单文件夹"
          value={folder}
          placeholder="文件夹"
          maxLength={20}
          onChange={(e) => group(e.target.value)}
        />
        <button className="soft" onClick={() => send({ name, folder })}>
          保存名称与分组
        </button>
        <button className="soft" onClick={() => send({ pinned: !list.pinned })}>
          {list.pinned ? '取消置顶' : '置顶'}
        </button>
        <label className="soft">
          自定封面
          <input
            hidden
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files[0];
              run(() => cover(file));
            }}
          />
        </label>
        <button
          onClick={() =>
            run(async () => {
              await set('list-art:' + list.id, null);
              art(list.id, null);
            })
          }
        >
          恢复拼图
        </button>
      </div>
      <div className="kmTools">
        {['json', 'csv', 'm3u', 'm3u8'].map((f) => (
          <button
            className="soft"
            key={f}
            onClick={() =>
              saveAs(
                new Blob([serialize(songs, f)], {
                  type: 'text/plain;charset=utf-8',
                }),
                list.name + '.' + f,
              )
            }
          >
            导出 {f.toUpperCase()}
          </button>
        ))}
        <button className="soft" onClick={() => poster(list.name, songs)}>
          分享图
        </button>
      </div>
      <div className="kmTools">
        <select
          disabled={!!missing}
          value=""
          aria-label="合并歌单"
          onChange={(e) => {
            const l = lists.find((l) => l.id === e.target.value);
            if (l)
              plan(
                mergeTracks(
                  songs,
                  l.ids.map((i) => byId.get(i)).filter(Boolean),
                ),
                '合并去重',
              );
          }}
        >
          <option value="">合并其他歌单…</option>
          {lists
            .filter((l) => l !== list)
            .map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
        </select>
        <button
          className="soft"
          disabled={!!missing}
          onClick={() => plan(mergeTracks(songs, []), '同版去重')}
        >
          去重
        </button>
        <button
          className="soft"
          disabled={!!missing}
          onClick={() => {
            const local = matchPlaylist(songs, own);
            plan(
              mergeTracks(
                [],
                songs.map((t, i) => (t.online && local[i]) || t),
                true,
              ),
              '替换 ' +
                songs.filter((t, i) => t.online && local[i]).length +
                ' 首',
            );
          }}
        >
          匹配本地副本
        </button>
        <button className="soft" disabled={busy} onClick={() => run(check)}>
          检查并查找同版
        </button>
        <button
          className="soft"
          disabled={busy || !!missing}
          onClick={() => {
            const map = new Map();
            for (const t of own) {
              const k = identity(t);
              if (!map.has(k)) map.set(k, []);
              map.get(k).push(t);
            }
            const count = (t) =>
              (t.quality?.lossless ? 100000 : 0) + (t.quality?.bitrate || 0);
            const seen = new Set(list.ids),
              changes = [];
            const upgraded = songs.map((t) => {
              if (
                t.online ||
                !t.quality?.bitrate ||
                !t.duration ||
                !t.album ||
                t.album === '未知专辑'
              )
                return t;
              const best = (map.get(identity(t)) || [])
                .filter(
                  (x) =>
                    !seen.has(x.id) &&
                    x.duration &&
                    x.album === t.album &&
                    sameRecording(t, x) &&
                    count(x) > count(t),
                )
                .sort((a, b) => count(b) - count(a))[0];
              if (!best) return t;
              seen.add(best.id);
              changes.push({ from: t, to: best });
              return best;
            });
            if (!changes.length) {
              stage(null);
              show('本地未找到同专辑、同版且标称音质更高的候选歌曲');
              return;
            }
            plan(
              upgraded,
              '发现 ' +
                changes.length +
                ' 首本地高音质候选，可按需替换歌单引用，保留全部原文件',
            );
            review(changes);
          }}
        >
          匹配本地高音质版本
        </button>
        <button
          className="soft"
          onClick={() =>
            run(async () => {
              const r = await request('/list-versions', { id: list.id });
              history(r.versions);
              if (!r.versions.length) show('暂无历史版本');
            })
          }
        >
          历史版本
        </button>
      </div>
      <div className="kmTools">
        <input
          aria-label="更新歌单链接"
          readOnly={!!source}
          value={source?.input || input}
          onChange={(e) => write(e.target.value)}
          placeholder="网易云或 QQ 歌单链接"
        />
        <button
          className="soft"
          style={source ? { display: 'none' } : undefined}
          disabled={busy || !input || !!missing || syncing}
          onClick={() =>
            run(async () => {
              const r = await request('/playlist-import', {
                op: 'link',
                input,
              });
              plan(mergeTracks(songs, r.songs, false, true), '仅追加新歌曲');
            })
          }
        >
          增量更新
        </button>

        <button
          className="soft"
          disabled={busy || syncing || !!missing || (!input && !source)}
          onClick={() =>
            run(() => sync.run(list.id, source ? undefined : input))
          }
        >
          {syncing ? '同步中…' : source ? '立即同步' : '开启每日同步'}
        </button>
        {source && (
          <button
            disabled={busy || syncing}
            className="soft"
            onClick={() => sync.stop(list.id)}
          >
            关闭同步
          </button>
        )}
      </div>
      <p role="status">
        {source ? (
          <>
            {source.failed ? '上次同步失败' : '已开启每日同步'} ·{' '}
            {new Date(source.failed || source.at).toLocaleString()} ·{' '}
            {source.message}。{' '}
          </>
        ) : null}
        此浏览器打开网页时每 24
        小时检查一次，只追加新歌，保留现有曲目和顺序。每次最多读取 500 首。
      </p>
      {versions.map((v, i) => (
        <div className="kmTools" key={i}>
          {new Date(v.time).toLocaleString()} · {v.items.length} 首
          <button onClick={() => plan(v.items, '恢复历史曲目')}>
            预览恢复
          </button>
        </div>
      ))}
      {missing > 0 && (
        <p>
          有 {missing} 首曲目未定位，先恢复文件再合并。导出仅含可定位的歌曲。
        </p>
      )}
      <p role="status">{message}</p>
      {preview && (
        <>
          {repairs.length > 0 ? (
            <div className="kmReplacements">
              {repairs.map(({ from, to }) => {
                const index = songs.findIndex((t) => t.id === from.id);
                return (
                  <label key={from.id}>
                    <input
                      type="checkbox"
                      checked={preview[index]?.id === to.id}
                      onChange={(e) =>
                        stage(
                          preview.map((t, i) =>
                            i === index ? (e.target.checked ? to : from) : t,
                          ),
                        )
                      }
                    />
                    <span>
                      {from.title} · {from.artist}
                      <small>
                        {from.online
                          ? sourceLabel(from.key)
                          : from.format +
                            ' ' +
                            from.quality?.bitrate +
                            ' kbps'}{' '}
                        →{' '}
                        {to.online
                          ? sourceLabel(to.key)
                          : to.format +
                            ' ' +
                            to.quality?.bitrate +
                            ' kbps'}{' '}
                        · {to.title} · {to.artist}
                      </small>
                    </span>
                  </label>
                );
              })}
            </div>
          ) : (
            <p>
              {preview
                .slice(0, 10)
                .map((t) => t.title || byId.get(t)?.title || '已移走')
                .join('、')}
            </p>
          )}
          <div className="kmTools">
            <button
              className="primary"
              disabled={
                repairs.length > 0 &&
                preview.every((t, i) => t.id === songs[i]?.id)
              }
              onClick={() =>
                send({
                  items: preview.map((t) =>
                    typeof t === 'string' || t.online ? t : t.id,
                  ),
                })
              }
            >
              确认更新曲目
            </button>
            <button
              onClick={() => {
                stage(null);
                show('');
              }}
            >
              取消
            </button>
          </div>
        </>
      )}
    </details>
  );
}
