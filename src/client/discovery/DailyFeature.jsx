import { useSwipe } from '../ui/TouchNavigation.jsx';
import React from 'react';
import { useReducedMotion, LazyMotion, domAnimation, m } from 'motion/react';
import {
  ChevronLeft,
  ChevronRight,
  Play,
  Pause,
  RefreshCw,
} from 'lucide-react';
import { ArtistLinks } from './ArtistLinks.jsx';
import { SourceIcon } from '../sources/SourceIcon.jsx';
import { useNowPlaying } from '../player/Playing.jsx';
import { Tide } from './HomeStyle.jsx';
import Nightscape from '../player/Nightscape.jsx';
import { colors } from '../ui/palette.mjs';
export function seedOf(song) {
  return Array.from(String(song.sourceId || song.id || song.title)).reduce(
    (n, x) => Math.imul(n ^ x.charCodeAt(0), 16777619) >>> 0,
    2166136261,
  );
}
export const Print = React.memo(function Print({ song }) {
  const n = seedOf(song),
    u = React.useId().replace(/[^\w-]/g, ''),
    [top, sky, sun, ridge, base] = colors[n % colors.length];
  const x = 50 + (n % 95),
    y = 58 + ((n >>> 6) % 34);
  return (
    <svg className="aqPrint" viewBox="0 0 200 200" aria-hidden="true">
      <defs>
        <linearGradient id={u} x2="0%" y2="100%">
          <stop stopColor={top} />
          <stop offset=".63" stopColor={sky} />
          <stop offset="1" stopColor={base} />
        </linearGradient>
      </defs>
      <rect width="200" height="200" fill={'url(#' + u + ')'} />
      <circle cx={x} cy={y} r={19 + ((n >>> 10) % 26)} fill={sun} />
      {[0, 1, 2, 3].map((i) => {
        const a = 65 + ((n >>> (i * 5)) % 58),
          b = 78 + ((n >>> (i * 3)) % 44);
        return (
          <path
            key={i}
            d={
              'M0 ' +
              (a + i * 15) +
              ' Q55 ' +
              (b + i * 17) +
              ' 104 ' +
              (112 + i * 9) +
              ' T210 ' +
              (b + i * 22) +
              ' V201 H0Z'
            }
            fill={i < 2 ? ridge : base}
            opacity={i % 2 ? 1 : 0.52}
          />
        );
      })}
      <path d="M0 141H200V200H0Z" fill={base} />
      <path
        fill="none"
        stroke={sky}
        opacity=".54"
        strokeWidth=".65"
        d={Array.from(
          { length: 14 },
          (_, i) =>
            'M' +
            (x - 10 - 9 * Math.sin(i * 10) - i * 1.4) +
            ' ' +
            (142 + i * 3.4) +
            'h' +
            (10 + ((i * 23) % 38)),
        ).join(' ')}
      />
      <path
        stroke="white"
        strokeWidth="1.5"
        opacity=".72"
        fill="none"
        d={
          'M' +
          (x > 98 ? 27 : 136) +
          ' 41 q5 -2 9 3 q3 -7 10 -6 m-10 -9 q3 -1 6 2 q3 -5 7 -4'
        }
      />
    </svg>
  );
});
export function Pressing({ song, Artwork, active }) {
  return (
    <div className="aqPressing" data-active={active} aria-hidden="true">
      <div className="aqRecord">
        <div>
          <Artwork song={song} daily />
        </div>
      </div>
      <div className="aqJacket">
        <Artwork song={song} daily />
      </div>
    </div>
  );
}
export function DailyFeature({
  cycle,
  songs,
  scene,
  day,
  Artwork,
  play,
  playSong,
  toggle,
  searchArtist,
  feed,
}) {
  const [index, setIndex] = React.useState(0);
  const reduce = useReducedMotion(),
    now = useNowPlaying();
  const current = index % songs.length,
    song = songs[current],
    active = !!now.match(song) && now.state === 'playing';
  const flip = (dir) => setIndex((current + dir + songs.length) % songs.length);
  const [hold, pause] = React.useState(false);
  React.useEffect(() => {
    if (!cycle || reduce || hold || songs.length < 2) return;
    const id = setTimeout(() => {
      if (!document.hidden) setIndex((i) => (i + 1) % songs.length);
    }, 12000);
    const wake = () => {
      if (!document.hidden) setIndex((i) => (i + 1) % songs.length);
    };
    document.addEventListener('visibilitychange', wake);
    return () => {
      clearTimeout(id);
      document.removeEventListener('visibilitychange', wake);
    };
  }, [index, cycle, reduce, hold, songs.length]);
  const gesture = useSwipe(flip);
  const listen = () => (active ? toggle() : playSong(song, songs));
  return (
    <div
      className="aqHero"
      {...gesture}
      onMouseEnter={() => pause(true)}
      onMouseLeave={() => pause(false)}
      onFocus={() => pause(true)}
      onBlur={() => pause(false)}
    >
      {scene === 'tide' ? (
        <Tide />
      ) : scene === 'mountain' ? (
        <Nightscape />
      ) : null}
      <div className="aqLead">
        <div className="aqKicker">
          <SourceIcon source="netease" size={16} />
          <h2>每日推荐</h2>
          <span>{day.slice(5).replace('-', ' / ')}</span>
        </div>
        <LazyMotion features={domAnimation}>
          <m.div
            key={song.id}
            initial={reduce ? false : { opacity: 0.25, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.3 }}
            aria-live="polite"
          >
            <button className="aqSong" title={song.title} onClick={listen}>
              {song.title}
            </button>
            <div className="aqBy">
              <ArtistLinks artist={song.artist} onSearch={searchArtist} />
              {song.album && song.album !== '未知专辑' && (
                <span> · {song.album}</span>
              )}
            </div>
          </m.div>
        </LazyMotion>
        <div className="aqPlay">
          <button
            onClick={listen}
            className="primary"
            aria-label={(active ? '暂停推荐曲 ' : '播放推荐曲 ') + song.title}
          >
            {active ? (
              <Pause size={15} fill="currentColor" />
            ) : (
              <Play size={15} fill="currentColor" />
            )}
            {active ? '暂停' : '播放这首'}
          </button>
          <button
            className="aqAll"
            aria-label="播放全部每日推荐"
            onClick={() => play(songs)}
          >
            <Play size={13} />
            播放全部 <span>{songs.length}</span>
          </button>
          <button
            className="icon"
            title="刷新每日推荐"
            aria-label="刷新每日推荐"
            disabled={feed.isFetching}
            onClick={() => feed.refetch()}
          >
            <RefreshCw
              size={15}
              className={feed.isFetching ? 'discSpin' : ''}
            />
          </button>
        </div>
      </div>
      <button
        key={song.id}
        className="aqVisual"
        onClick={listen}
        aria-label={'推荐封面 · ' + song.title}
      >
        <Pressing {...{ song, Artwork, active }} />
      </button>
      {songs.length > 1 && (
        <div className="aqFlip">
          <button aria-label="上一首推荐" onClick={() => flip(-1)}>
            <ChevronLeft size={16} />
          </button>
          <span>
            {String(current + 1).padStart(2, '0')} / {songs.length}
          </span>
          <button aria-label="下一首推荐" onClick={() => flip(1)}>
            <ChevronRight size={16} />
          </button>
        </div>
      )}
    </div>
  );
}
