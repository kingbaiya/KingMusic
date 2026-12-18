import { useNowPlaying, PlaybackMark } from '../player/Playing.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { readPref, remember } from '../../shared/playback/playback.mjs';
import { request } from '../state/client.mjs';
import { checkArtists } from '../state/watch.mjs';
export function Market({ p, searchArtist, byId, playSong, say }) {
  const now = useNowPlaying();
  const [term, type] = useState(''),
    [hits, found] = useState([]),
    [busy, spin] = useState(false),
    [kind, tab] = useState('billboard'),
    [year, select] = useState(new Date().getFullYear()),
    [data, fill] = useState(),
    [url, input] = useState(''),
    [subs, save] = useState(() => readPref('feeds', [])),
    [error, report] = useState(''),
    [episode, listen] = useState(),
    [follow, watch] = useState(() => readPref('watch', false)),
    [updates, notify] = useState(() => readPref('updates', [])),
    audio = useRef(null);
  useEffect(() => {
    if (p.playing) audio.current?.pause();
  }, [p.playing]);
  async function run(fn) {
    spin(true);
    report('');
    try {
      await fn();
    } catch (e) {
      report(e.message || '操作失败');
    } finally {
      spin(false);
    }
  }
  function change(rows) {
    const next = [...new Set(rows)]
      .filter((s) => {
        try {
          return new URL(s).protocol === 'https:';
        } catch {
          return false;
        }
      })
      .slice(0, 150);
    remember('feeds', next);
    save(next);
  }
  function read(url) {
    run(async () => {
      const d = await request('/market', { op: kind, year, url });
      fill(d);
      if (url) change([url, ...subs]);
    });
  }
  return (
    <>
      <section>
        <h2>歌词找歌</h2>
        <p>在本地曲库歌词、内嵌歌词和保存的在线曲库版中检索。</p>
        <form
          className="kmTools"
          onSubmit={(e) => {
            e.preventDefault();
            run(async () => {
              const r = await request('/line-search', { term: term.trim() });
              found(r);
              if (!r.length) report('本机没有匹配歌词');
            });
          }}
        >
          <input
            placeholder="输入记得的一句歌词"
            value={term}
            onChange={(e) => type(e.target.value)}
            maxLength={80}
          />
          <button disabled={busy || !term.trim()}>查歌词</button>
        </form>
        {hits.map((x) => (
          <div className="plusRow" key={x.id} {...now.props(x)}>
            <div className="plusGrow">
              {!!now.match(x) && <PlaybackMark compact />}
              {x.title} · {x.artist}
              <small>{x.line}</small>
            </div>
            <button
              onClick={() =>
                byId.has(x.id)
                  ? playSong(byId.get(x.id))
                  : searchArtist(x.title + ' ' + x.artist)
              }
            >
              {byId.has(x.id) ? '播放' : '搜索'}
            </button>
          </div>
        ))}
      </section>
      <section>
        <h2>关注更新</h2>
        <p>
          开启后每天首次打开网页时检查已收藏歌手的新专辑和单曲。最多检查 60
          位，首次检查建立基准。
        </p>
        <div className="kmTools">
          <button
            aria-pressed={follow}
            onClick={() => {
              watch(!follow);
              remember('watch', !follow);
              if (!follow) run(async () => notify(await checkArtists(true)));
            }}
          >
            {follow ? '关闭更新提醒' : '开启更新提醒'}
          </button>
          <button
            disabled={busy}
            onClick={() =>
              run(async () => {
                const rows = await checkArtists(true);
                notify(rows);
                say(
                  rows.length
                    ? '发现更新 ' + rows.length + ' 条'
                    : '暂无更新或未收藏歌手',
                );
              })
            }
          >
            检查关注
          </button>
          <button
            onClick={() => {
              notify([]);
              remember('updates', []);
            }}
          >
            标为已读
          </button>
        </div>
        {updates.map((x) => (
          <button key={x} onClick={() => searchArtist(x)}>
            {x}
          </button>
        ))}
      </section>
      <section>
        <h2>奖项、榜单与播客</h2>
        <div className="kmTools">
          {[
            ['billboard', 'Billboard Hot 100'],
            ['gma', '金曲奖'],
            ['grammy', '格莱美奖'],
            ['feed', 'RSS 播客'],
          ].map(([k, name]) => (
            <button
              key={k}
              disabled={busy}
              aria-pressed={kind === k}
              onClick={() => {
                tab(k);
                fill(null);
                report('');
              }}
            >
              {name}
            </button>
          ))}
        </div>
        {kind === 'feed' ? (
          <>
            <p>
              订阅公开的 HTTPS
              RSS。点击订阅后读取节目，播放使用本机中转。切换页面会停止播客。
            </p>
            <div className="kmTools">
              <input
                type="url"
                aria-label="RSS 地址"
                placeholder="https://…"
                value={url}
                onChange={(e) => input(e.target.value)}
              />
              <button
                disabled={busy || !url.trim()}
                onClick={() => read(url.trim())}
              >
                订阅
              </button>
              <label className="plusBtn">
                导入 OPML
                <input
                  type="file"
                  hidden
                  accept=".opml,.xml"
                  onChange={(e) => {
                    const f = e.target.files[0];
                    if (!f) return;
                    run(async () => {
                      if (f.size > 1048576) throw Error('文件超过 1 MB');
                      const xml = await f.text();
                      if (/<!DOCTYPE|<!ENTITY/i.test(xml))
                        throw Error('不支持该格式');
                      const doc = new DOMParser().parseFromString(
                        xml,
                        'application/xml',
                      );
                      const urls = [
                        ...doc.querySelectorAll('outline[xmlUrl]'),
                      ].map((x) => x.getAttribute('xmlUrl'));
                      if (!urls.length) throw Error('未找到订阅');
                      change([...subs, ...urls]);
                    });
                  }}
                />
              </label>
            </div>
            {subs.map((x) => (
              <div key={x} className="plusRow">
                <button
                  className="plusGrow"
                  disabled={busy}
                  onClick={() => read(x)}
                >
                  {x}
                </button>
                <button onClick={() => change(subs.filter((s) => s !== x))}>
                  退订
                </button>
              </div>
            ))}
            {episode && (
              <div>
                <h3>{episode.title}</h3>
                <audio
                  ref={audio}
                  controls
                  autoPlay
                  src={'/episode/' + episode.id}
                  onPlay={() => {
                    if (p.playing) p.pauseForFrame();
                  }}
                  onError={() => report('播客音频无法访问，请重新读取订阅')}
                />
              </div>
            )}
          </>
        ) : (
          <div className="kmTools">
            {kind !== 'billboard' && (
              <select
                aria-label="奖项年份"
                value={year}
                onChange={(e) => {
                  select(+e.target.value);
                  fill(null);
                }}
              >
                {Array.from(
                  {
                    length:
                      new Date().getFullYear() - (kind === 'gma' ? 1989 : 1958),
                  },
                  (_, i) => (
                    <option key={i}>{new Date().getFullYear() - i}</option>
                  ),
                )}
              </select>
            )}
            <button disabled={busy} onClick={() => read()}>
              读取榜单
            </button>
          </div>
        )}
        {busy && <p>查询中…</p>}
        {error && <p role="alert">{error}</p>}
        <h3>{data?.name}</h3>
        {data?.source && (
          <a href={data.source} target="_blank" rel="noreferrer">
            来源 · Wikipedia（CC BY-SA）
          </a>
        )}
        {data?.rows?.map((x, i) => (
          <div className="plusRow" key={i}>
            <small>{x.award || i + 1}</small>
            <div className="plusGrow">
              {x.title}
              <small>{x.artist}</small>
            </div>
            <button
              onClick={() =>
                x.id
                  ? listen(x)
                  : searchArtist((x.title + ' ' + x.artist).slice(0, 120))
              }
            >
              {x.id ? '播放节目' : '搜歌'}
            </button>
          </div>
        ))}
      </section>
    </>
  );
}
