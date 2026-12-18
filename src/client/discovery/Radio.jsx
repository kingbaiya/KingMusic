import { DailySet } from './DailySet.jsx';
import { sessionMix } from '../library/music-planner.mjs';
import { Recommendations } from '../analytics/Insights.jsx';
import { useListening } from './HomeExtras.jsx';
import React, { useState } from 'react';
import { Radio as Waves, RefreshCw, Play, BookmarkPlus } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { homeFeedQuery, chinaDay } from './home-feed.mjs';
import { queryClient } from '../state/queries.mjs';
import { Tracks } from './Explore.jsx';
import { recordingKey } from './curation.mjs';
import {
  artistPicks,
  chooseStation,
  channels,
  station,
} from './radio-engine.mjs';
import { performers } from './artist-data.mjs';
import { artistParts } from '../../shared/library/discovery.mjs';
import { readPref, remember } from '../../shared/playback/playback.mjs';
export function RadioPage({
  likes,
  history,
  lists,
  tags,
  begin,
  roam,
  stop,
  initial,
  ...props
}) {
  const [category, pick] = useState(''),
    [blocked, block] = useState(() => readPref('radio:muted', [])),
    [anchor, setAnchor] = useState(initial || props.current);
  function changeBlocked(next) {
    stop();
    block(next);
    remember('radio:muted', next);
  }

  const [round, roll] = useState(0),
    [mode, select] = useState(initial ? 'similar' : 'mix'),
    [focus, choose] = useState('');
  const [base] = useState(() => ({ history, lists }));
  const likedKey = JSON.stringify(likes.map((t) => t.id));
  const savedLikes = React.useMemo(() => likes, [likedKey]);
  const [hidden, hide] = useState(() => readPref('radio:hidden', []));
  const [name, rename] = useState('');
  const day = chinaDay();
  const events = useListening(props.request, mode === 'mix');
  const daily = useQuery(homeFeedQuery(props.request, true, day), queryClient);
  const chart = useQuery(homeFeedQuery(props.request, false, day), queryClient);
  const label =
    category ||
    (['rare', 'fresh', 'similar', 'heart'].includes(mode) ? '新歌速递' : '');
  const extra = useQuery(
    {
      queryKey: ['station', label, label === '新歌速递' ? 0 : round],
      queryFn: ({ signal }) => station(props.request, label, round, signal),
      enabled: !!label,
      staleTime: 600000,
    },
    queryClient,
  );
  const artistName =
    mode === 'similar' && anchor?.online && !category
      ? performers(anchor)[0]
      : '';
  const works = useQuery(
    {
      queryKey: ['radio-artist', artistName],
      queryFn: ({ signal }) => artistPicks(props.request, artistName, signal),
      enabled: !!artistName,
      staleTime: 600000,
    },
    queryClient,
  );
  const [taste, setTaste] = useState(() => readPref('mixStyle', '均衡'));
  const { songs: sourcePool, related } = React.useMemo(
    () =>
      chooseStation({
        ...base,
        events,
        likes: savedLikes,
        local: props.own,
        tags,
        daily: daily.data,
        chart: chart.data,
        extras: [...(extra.data || []), ...(works.data || [])],
        hidden,
        blocked,
        mode,
        focus,
        category,
        anchor,
        seed: day + '/' + round,
        count: 100,
      }),
    [
      base,
      savedLikes,
      events,
      props.own,
      tags,
      daily.data,
      chart.data,
      extra.data,
      works.data,
      hidden,
      blocked,
      mode,
      focus,
      category,
      anchor,
      day,
      round,
    ],
  );
  const pool = React.useMemo(
    () =>
      sessionMix(sourcePool, {
        likes: savedLikes,
        history: base.history,
        events,
        mode: taste,
        tags,
        anchor: mode === 'similar' ? anchor : null,
        seed: day + '/' + round,
      }),
    [
      sourcePool,
      savedLikes,
      base,
      events,
      taste,
      tags,
      mode,
      anchor,
      day,
      round,
    ],
  );
  const songs = pool.slice(0, 20);
  const artists = [
    ...new Set([...savedLikes, ...base.history, ...pool].flatMap(performers)),
  ];
  const update = (list) => {
    stop();
    hide(list);
    remember('radio:hidden', list);
  };
  const play = () => {
    if (songs.length) {
      stop();
      props.play(songs);
    }
  };
  const [saving, setSaving] = useState(false);
  return (
    <section className="kmWorkspace">
      <div className="radioHero">
        <div>
          <small>
            <Waves size={16} /> PERSONAL FM
          </small>
          <h2>私人 FM</h2>
          <p>
            {mode === 'similar'
              ? '以「' +
                anchor.title +
                '」为起点，按歌手、专辑、共同标签与歌单关联选曲。'
              : mode === 'rare'
                ? '从新歌与本地曲目中，挑选不在热榜、喜欢和最近播放里的作品。'
                : mode === 'heart'
                  ? '围绕喜欢的歌和相关歌手，穿插熟悉的旋律。'
                  : category
                    ? '从「' + category + '」主题歌单里为你选曲。'
                    : '每日推荐与热歌榜，按你的喜欢和最近播放在本机排序。'}
          </p>
          <div className="kmTools">
            <button className="primary" disabled={!songs.length} onClick={play}>
              <Play size={15} fill="currentColor" />
              播放这组
            </button>
            <button
              className="kmPill"
              aria-pressed={!!roam}
              disabled={!roam && !pool.length}
              onClick={() => (roam ? stop() : begin(pool))}
            >
              {roam ? '停止续播' : '漫游续播'}
            </button>
            <button className="kmPill" onClick={() => roll((n) => n + 1)}>
              <RefreshCw size={15} />
              换一组
            </button>
          </div>
        </div>
        <div className="radioArt" aria-hidden="true">
          {songs.slice(0, 3).map((t) => (
            <props.Cover key={t.id} song={t} />
          ))}
        </div>
      </div>
      <div className="kmTools kmTaste">
        <strong>探索倾向</strong>
        {['熟悉', '均衡', '探索'].map((x) => (
          <button
            className="kmPill"
            aria-pressed={taste === x}
            key={x}
            onClick={() => {
              stop();
              setTaste(x);
              remember('mixStyle', x);
            }}
          >
            {x}
          </button>
        ))}
        <small>
          {taste === '熟悉'
            ? '常听歌手和喜欢的作品优先'
            : taste === '探索'
              ? '减少近期听过的歌，优先陌生歌手'
              : '常听和新作品交替，减少连续同歌手'}
        </small>
      </div>
      {mode === 'mix' && !category && !focus && pool.length > 0 && (
        <DailySet
          {...{ day, taste, pool }}
          ready={!daily.isFetching && !chart.isFetching}
          play={props.play}
          save={props.save}
        />
      )}
      {mode === 'mix' && (
        <Recommendations
          events={events}
          likes={savedLikes}
          history={base.history}
          songs={songs}
          focus={choose}
          save={props.save}
          day={day}
        />
      )}
      <div className="kmTools">
        {[
          ['mix', '为你推荐'],
          ['fresh', '发现新歌'],
          ['similar', '相似歌曲'],
          ['heart', '心动模式'],
          ['rare', '热榜之外'],
        ].map(([id, label]) => (
          <button
            key={id}
            className="kmPill"
            aria-pressed={mode === id}
            onClick={() => {
              select(id);
              choose('');
              if (id === 'similar' && mode !== 'similar')
                setAnchor(props.current);
            }}
          >
            {label}
          </button>
        ))}
        <select
          aria-label="常听歌手"
          value={focus}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">全部歌手</option>
          {artists.slice(0, 250).map((a) => (
            <option key={a}>{a}</option>
          ))}
        </select>
        {!!hidden.length && (
          <button className="kmPill" onClick={() => update([])}>
            恢复已隐藏 · {hidden.length}
          </button>
        )}
      </div>
      <div className="kmRadioPrefs">
        <div className="kmTools">
          <select
            aria-label="推荐分类"
            value={category}
            onChange={(e) => {
              pick(e.target.value);
              choose('');
              roll(0);
            }}
          >
            <option value="">全部主题</option>
            {Object.entries(channels).map(([k, items]) => (
              <optgroup label={k} key={k}>
                {items.map((t) => (
                  <option value={t} key={t}>
                    {t}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
          {category && (
            <small>
              按「{category}」公开歌单选曲，年代与风格以歌单整理为准。
            </small>
          )}
          {mode === 'similar' && (
            <button
              className="kmPill"
              onClick={() => {
                setAnchor(props.current);
                choose('');
              }}
            >
              跟随当前曲目
            </button>
          )}
          {works.isFetching && <small>读取歌手作品…</small>}
          {works.isError && (
            <button onClick={() => works.refetch()}>重试歌手作品</button>
          )}
          {extra.isFetching && <small>读取主题曲目…</small>}
          {extra.isError && (
            <button onClick={() => extra.refetch()}>来源暂不可用 · 重试</button>
          )}
          {mode === 'heart' && !savedLikes.length && (
            <small>先在喜欢的歌曲旁点亮爱心。</small>
          )}
        </div>
        {['similar', 'heart'].includes(mode) && related.length > 0 && (
          <div className="kmTools">
            <small>关联歌手</small>
            {related.map((a) => (
              <button
                key={a}
                className="kmPill"
                onClick={() => props.search(a)}
              >
                {a}
              </button>
            ))}
          </div>
        )}
        {blocked.length > 0 && (
          <details>
            <summary>不推荐的歌手 · {blocked.length}</summary>
            <div className="kmTools">
              {blocked.map((a) => (
                <button
                  key={a}
                  className="kmPill"
                  onClick={() => changeBlocked(blocked.filter((n) => n !== a))}
                >
                  恢复 {a}
                </button>
              ))}
            </div>
          </details>
        )}
        {roam && (
          <small>
            已开启漫游，将在队列末尾追加本组候选，切换播放列表后结束。
          </small>
        )}
      </div>
      {daily.isError && (
        <small>
          每日推荐暂不可用，已保留其他来源。{' '}
          <button onClick={() => daily.refetch()}>重试</button>
        </small>
      )}
      {chart.isError && (
        <small>
          热歌榜读取失败。 <button onClick={() => chart.refetch()}>重试</button>
        </small>
      )}
      {songs.length ? (
        <>
          <div className="kmTools">
            <strong>{songs.length} 首</strong>
            <input
              value={name}
              placeholder="输入歌单名"
              maxLength={36}
              onChange={(e) => rename(e.target.value)}
            />
            <button
              className="kmPill"
              disabled={saving || !name.trim()}
              onClick={async () => {
                setSaving(true);
                try {
                  await props.save(name.trim(), songs);
                } finally {
                  setSaving(false);
                }
              }}
            >
              <BookmarkPlus size={15} />
              存为歌单
            </button>
          </div>
          <Tracks
            {...props}
            songs={songs}
            detail={(body) => props.search(body.name)}
            radioActions={(song) => ({
              kind: 'radio',
              muteArtist: (name) => {
                changeBlocked([...new Set([...blocked, name])]);
              },
              dismiss: () => {
                update([...new Set([...hidden, recordingKey(song)])]);
              },
            })}
          />
        </>
      ) : (
        <p role="status">
          {daily.isPending || chart.isPending || extra.isFetching
            ? '正在准备推荐…'
            : '这组没有更多歌曲，试试其他歌手或恢复已隐藏歌曲。'}
        </p>
      )}
    </section>
  );
}
