import React from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
const defaults = {
  order: 'daily',
  density: 'normal',
  scene: 'tide',
  amount: 10,
  chart: 'netease:3778678',
  personal: true,
  playlists: false,
  latest: false,
  shortcuts: true,
  cycle: false,
};
export const useHomeStyle = create(
  persist(
    (set) => ({
      ...defaults,
      change: (key, value) => set({ [key]: value }),
      reset: () => set(defaults),
    }),
    { name: 'km.home.style.v1' },
  ),
);
export function HomeStyle() {
  const s = useHomeStyle();
  return (
    <div className="kmHomeEditor">
      <div className={'kmMiniHero ' + s.scene}>
        {s.scene === 'tide' && <Tide />}
        <b>每日推荐</b>
      </div>
      <section>
        <h4>更多首页内容</h4>
        <div className="kmTools">
          {[
            ['shortcuts', '今日漫听'],
            ['cycle', '自动轮换推荐封面'],
            ['personal', '为你推荐'],
            ['playlists', '推荐歌单'],
            ['latest', '新歌速递'],
          ].map(([id, label]) => (
            <button
              key={id}
              className="kmPill"
              aria-pressed={!!s[id]}
              onClick={() => s.change(id, !s[id])}
            >
              {label}
            </button>
          ))}
        </div>
      </section>
      {[
        [
          'scene',
          '首页背景',
          [
            ['tide', '潮汐'],
            ['mountain', '山岚'],
            ['simple', '纯色'],
          ],
        ],
        [
          'order',
          '展示顺序',
          [
            ['daily', '每日推荐优先'],
            ['chart', '榜单优先'],
            ['onlyDaily', '只看推荐'],
            ['onlyChart', '只看榜单'],
          ],
        ],
        [
          'density',
          '封面大小',
          [
            ['small', '小巧'],
            ['normal', '标准'],
            ['large', '宽松'],
          ],
        ],
        [
          'amount',
          '榜单首屏',
          [
            [6, '6 首'],
            [10, '10 首'],
            [20, '20 首'],
            [50, '50 首'],
          ],
        ],
      ].map(([key, label, values]) => (
        <section key={key}>
          <h4>{label}</h4>
          <div className="kmTools">
            {values.map(([id, name]) => (
              <button
                key={id}
                className="kmPill"
                aria-pressed={s[key] === id}
                onClick={() => s.change(key, id)}
              >
                {name}
              </button>
            ))}
          </div>
        </section>
      ))}
      <button className="soft" onClick={s.reset}>
        恢复默认布局
      </button>
    </div>
  );
}
export function Tide() {
  const id = React.useId().replaceAll(':', '');
  return (
    <div className="kmTide" aria-hidden="true">
      <svg viewBox="0 0 1240 240" preserveAspectRatio="xMidYMid slice">
        <defs>
          <linearGradient id={id + 'foam'} x1="0" x2="1" y1="0" y2="0">
            <stop stopColor="#55efdb" stopOpacity="0" />
            <stop offset=".48" stopColor="#85fce7" />
            <stop offset=".8" stopColor="#b1bdff" />
            <stop offset="1" stopColor="#558bfe" stopOpacity=".2" />
          </linearGradient>
          <radialGradient id={id + 'moon'} cx=".35" cy=".18" r=".9">
            <stop stopColor="#f4fff4" />
            <stop offset=".5" stopColor="#96f3e2" />
            <stop offset="1" stopColor="#6492ce" stopOpacity=".3" />
          </radialGradient>
        </defs>
        <g fill="none" stroke="#b6fff8" strokeWidth=".7" opacity=".24">
          {[96, 114, 136, 164, 199, 242].map((r) => (
            <circle key={r} cx="889" cy="119" r={r} />
          ))}
        </g>
        <circle cx="889" cy="119" r="72" fill={'url(#' + id + 'moon)'} />
        {Array.from({ length: 76 }, (_, i) => (
          <circle
            key={i}
            cx={365 + ((i * 619) % 865)}
            cy={(i * 157) % 196}
            r={i % 9 === 0 ? 1.5 : 0.65}
            fill="white"
            opacity={0.2 + (i % 5) / 10}
          />
        ))}
        <path
          fill="#11344b"
          d="M0 180 Q380 44 620 170 Q734 226 872 125 Q1010 18 1240 130V240H0Z"
        />
        <g stroke={'url(#' + id + 'foam)'} fill="none">
          {Array.from({ length: 55 }, (_, i) => (
            <path
              key={i}
              opacity={0.76 - i * 0.009}
              strokeWidth={i % 9 === 0 ? 1.7 : 0.7}
              d={
                'M180 ' +
                (167 + i * 1.9) +
                ' C490 ' +
                (-60 + i * 6) +
                ' 610 ' +
                (360 - i * 1.8) +
                ' 870 ' +
                (125 + i * 2.2) +
                ' Q1020 ' +
                (8 + i * 3.2) +
                ' 1270 ' +
                (144 + i * 2.6)
              }
            />
          ))}
        </g>
        <g stroke="#65ccdf" opacity=".32" fill="none">
          {Array.from({ length: 24 }, (_, i) => (
            <path
              key={i}
              d={
                'M320 ' +
                (220 + i * 2) +
                ' Q540 ' +
                (-16 + i * 5) +
                ' 820 ' +
                (173 + i * 4) +
                ' T1270 ' +
                (100 + i * 5)
              }
            />
          ))}
        </g>
      </svg>
    </div>
  );
}
