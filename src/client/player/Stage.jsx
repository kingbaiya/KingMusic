import { VoiceReader } from './VoiceReader.jsx';
import { NightSleeve } from './NightSleeve.jsx';
import {
  Download,
  Timer,
  LocateFixed,
  AlignLeft,
  PenLine,
  RotateCcw,
} from 'lucide-react';
import { Tonearm } from './Tonearm.jsx';
import { onDemand } from '../ui/AsyncView.jsx';
import { IntroTimer } from './IntroTimer.jsx';
const LyricLab = onDemand(() => import('../lyrics/LyricLab.jsx'), 'LyricLab');
import React, { useState, useRef, useEffect } from 'react';
import { Cover, Icon, clock } from '../ui/Controls.jsx';
import {
  StageScene,
  SceneTabs,
  SceneOptions,
  useScene,
} from './StageScene.jsx';
import { SyncedLyrics } from '../lyrics/SyncedLyrics.jsx';
import { qualityText } from '../sources/quality-text.mjs';
import {
  ChevronDown,
  SquarePen,
  PictureInPicture2,
  Minimize,
  Maximize,
  ImagePlus,
  AudioLines,
  Search,
} from 'lucide-react';
export function Stage({
  download,
  favorite,
  blocked,
  library,
  other,
  toggle,
  track,
  audio,
  playClock,
  duration,
  data,
  db,
  act,
  seek,
  playing,
  close,
  edit,
  say,
  floating,
}) {
  const [size, resize] = useState(Number(localStorage.lyricSize) || 1);
  const [dual, setDual] = useState(localStorage.dual !== 'off');
  const player = useRef(null);
  const [textMode, setTextMode] = useState(false);
  const [full, setFull] = useState(!!document.fullscreenElement);
  const [timing, showTiming] = useState(false);
  const timeRef = useRef(null);
  useEffect(() => {
    if (!timing) return;
    const outside = (e) => {
      if (!timeRef.current?.contains(e.target)) showTiming(false);
    };
    const esc = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        showTiming(false);
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', esc, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', esc, true);
    };
  }, [timing]);
  const [lab, openLab] = useState(false);
  const offset = track.online ? library.offset : db.offsets[track.id] || 0;
  const [broken, setBroken] = useState(false);
  const art = (!broken && track.cover) || track.demo != null;
  useEffect(() => {
    const change = () => setFull(!!document.fullscreenElement);
    document.addEventListener('fullscreenchange', change);
    return () => document.removeEventListener('fullscreenchange', change);
  }, []);
  const lines = data?.lines || [];
  const { highlight, shade, transition, awake, kara } = useScene();
  useEffect(() => {
    if (!awake) return;
    let lock,
      done = false;
    async function take() {
      if (document.hidden || done) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        if (done) next.release();
        else lock = next;
      } catch {
        say('浏览器未允许屏幕常亮');
      }
    }
    take();
    document.addEventListener('visibilitychange', take);
    return () => {
      done = true;
      document.removeEventListener('visibilitychange', take);
      lock?.release();
    };
  }, [awake]);
  const synced = lines[0]?.time != null;
  const { layout, sweep, blur, disc, font, glow, countIn, backing, duets } =
    useScene();
  const reader = layout === 'focus' || layout === 'duet';
  const visible = React.useMemo(
    () =>
      lines
        .filter((l) => backing !== false || !l.bg)
        .map((l) => (duets === false ? { ...l, duet: false } : l)),
    [lines, backing, duets],
  );
  const hasTiming = lines.some((line) => line.words?.length > 1);
  const lyricMode =
    !synced || textMode
      ? '纯文本'
      : sweep === 'line'
        ? '逐行'
        : hasTiming
          ? '逐字同步'
          : sweep === 'sweep'
            ? '逐字估算'
            : '逐行同步';
  function adjust(n) {
    resize(n);
    localStorage.lyricSize = n;
  }
  function move(seconds) {
    if (track.online) library.shift(seconds).catch(() => say('偏移保存失败'));
    else act('offset', track.id, { seconds });
  }
  const instrumental = track.demo != null || data?.instrumental;
  return (
    <section
      inert={blocked}
      className={'stage kmStage ' + (playing ? 'spinning' : '')}
      aria-label="正在播放"
      data-layout={reader ? 'lyrics' : layout}
      data-focus={reader}
      data-kara={!!kara && layout === 'wide'}
      data-font={font}
      data-glow={!!glow}
      data-disc={
        !!disc && !window.matchMedia('(prefers-reduced-motion: reduce)').matches
      }
      style={{
        '--tone': parseInt(track.id.slice(-3), 16) % 360,
        '--wordColor': highlight,
        '--shade': shade / 100,
        '--zoom': size,
      }}
    >
      {lab && (
        <LyricLab
          library={library}
          track={track}
          other={other}
          audio={audio}
          duration={duration}
          offset={offset}
          playing={playing}
          toggle={toggle}
          seek={seek}
          close={() => openLab(false)}
          say={say}
        />
      )}
      <StageScene audio={audio} playing={playing} track={track}>
        <Cover song={track} />
      </StageScene>
      <div className="stageHead">
        <button
          className="kmFold"
          onClick={close}
          title="收起播放页"
          aria-label="收起播放页"
        >
          <ChevronDown size={21} />
          正在播放
        </button>
        <SceneTabs />
        <div className="kmStageActions">
          {track.key !== 'webdav' && (
            <button
              className="kmStageGet"
              onClick={download}
              aria-label="下载歌曲与歌词"
            >
              <Download size={16} />
              下载
            </button>
          )}
          {!track.online && track.demo == null && !!db.mediaVersion && (
            <Icon
              label="匹配歌词与封面"
              icon={SquarePen}
              onClick={() => edit('lyrics')}
            />
          )}
          <SceneOptions library={library} />
          <Icon label="悬浮歌词" icon={PictureInPicture2} onClick={floating} />
          {document.fullscreenEnabled && (
            <Icon
              label={full ? '退出全屏' : '全屏'}
              icon={full ? Minimize : Maximize}
              onClick={async () => {
                try {
                  if (document.fullscreenElement)
                    await document.exitFullscreen();
                  else await document.documentElement.requestFullscreen();
                } catch {
                  say('当前窗口不支持全屏');
                }
              }}
            />
          )}
        </div>
      </div>
      <div className="stageBody">
        {layout !== 'lyrics' && !reader && (
          <div className="albumSide">
            <button
              onErrorCapture={() => setBroken(true)}
              className={'sleeve ' + (art || !disc ? '' : 'vinyl')}
              title={
                !track.online && track.demo == null ? '更换封面' : track.title
              }
              onClick={() => edit('cover')}
              disabled={track.online || track.demo != null || !db.mediaVersion}
            >
              {layout === 'split' && !disc && (
                <span className="aqRecord" aria-hidden="true" />
              )}
              {disc && <Tonearm clock={playClock} duration={duration} />}
              {art ? (
                <Cover song={track} />
              ) : !disc ? (
                <NightSleeve id={track.id} />
              ) : (
                <span className="labelDisc">
                  <img src="/icon.svg" alt="" />
                  <small>KING MUSIC</small>
                </span>
              )}
              {!track.online && track.demo == null && (
                <span className="changeArt">
                  <ImagePlus size={17} />
                  更换封面
                </span>
              )}
            </button>

            <div className="nowTitle">
              <div className="kmPlayingLabel">
                <i />
                {playing ? '正在播放' : '已暂停'}
                <span />
                {track.accountPlaying
                  ? '网易云账号'
                  : track.online
                    ? '在线音乐'
                    : '本地音乐'}
              </div>
              <div className="kmTitleRow">
                <h2 title={track.title}>{track.title}</h2>
                {track.demo == null && favorite}
              </div>
              <p title={track.artist + ' · ' + track.album}>
                {track.artist}
                {track.album !== '未知专辑' && ' · ' + track.album}
              </p>
              <small>
                {qualityText(track)}　{clock(track.duration)}
                {track.artSource && '　封面来自 ' + track.artSource}
              </small>
            </div>
          </div>
        )}
        {layout !== 'album' && (
          <div className="wordsSide">
            <div className="stageTools kmLyricTop">
              <span>
                <AudioLines size={16} />
                {countIn !== false && synced && (
                  <IntroTimer
                    clock={playClock}
                    offset={offset}
                    lines={visible}
                  />
                )}{' '}
                {data?.source || '正在读取歌词…'}
                {data?.text && <em className="syncType">{lyricMode}</em>}
              </span>
              {!!lines.length && (
                <div>
                  {lines.some((l) => l.translation) && (
                    <button
                      className={dual ? 'accent' : ''}
                      aria-pressed={dual}
                      title="切换双语歌词"
                      onClick={() => {
                        localStorage.dual = dual ? 'off' : 'on';
                        setDual(!dual);
                      }}
                    >
                      {dual ? '双语' : '原文'}
                    </button>
                  )}
                  <button
                    title="自动注音"
                    aria-pressed={library.roman === 'auto'}
                    onClick={() =>
                      library.readMode(
                        library.roman === 'auto' ? 'native' : 'auto',
                      )
                    }
                  >
                    注音
                  </button>
                  <button
                    title="缩小歌词"
                    disabled={size <= 0.8}
                    onClick={() => adjust(+(size - 0.1).toFixed(1))}
                  >
                    A−
                  </button>
                  <button
                    title="放大歌词"
                    disabled={size >= 1.5}
                    onClick={() => adjust(+(size + 0.1).toFixed(1))}
                  >
                    A+
                  </button>
                </div>
              )}
            </div>
            {synced && !textMode && reader ? (
              <VoiceReader
                {...{
                  lines: visible,
                  playClock,
                  offset,
                  seek,
                  dual,
                  sweep,
                  duration,
                  audio,
                  playing,
                  split: layout === 'duet' && duets !== false,
                }}
              />
            ) : synced && !textMode ? (
              <SyncedLyrics
                transition={transition}
                player={player}
                audio={audio}
                sweep={sweep}
                layout={layout}
                zoom={size}
                blur={blur}
                playClock={playClock}
                offset={offset}
                playing={playing}
                seek={seek}
                lines={visible}
                duration={duration}
                dual={dual}
              />
            ) : lines.length ? (
              <div className="lines">
                {visible.map(
                  ({ time, text, translation, roman, duet, bg }, i) => (
                    <button
                      key={i}
                      data-duet={!!duet}
                      data-bg={!!bg}
                      disabled={!synced}
                      title={
                        synced
                          ? '跳到 ' + clock(Math.max(0, time - offset))
                          : undefined
                      }
                      onClick={() => seek(Math.max(0, time - offset))}
                    >
                      {text}
                      {roman && <span className="secondLine">{roman}</span>}
                      {dual && translation && (
                        <span className="secondLine">{translation}</span>
                      )}
                    </button>
                  ),
                )}
              </div>
            ) : (
              <div className="silence">
                <AudioLines size={43} />
                <b>
                  {!data
                    ? '正在读取…'
                    : instrumental
                      ? '纯音乐，请欣赏'
                      : '还没有歌词'}
                </b>
                {data &&
                  !track.online &&
                  !instrumental &&
                  !!db.mediaVersion && (
                    <button className="soft" onClick={() => edit('lyrics')}>
                      <Search size={16} />
                      查找或导入歌词
                    </button>
                  )}
              </div>
            )}
            <div className="stageTools bottomTools">
              <button className="kmLabOpen" onClick={() => openLab(true)}>
                <PenLine size={15} />
                歌词工作台
              </button>
              {synced && (
                <>
                  <div className="kmTimeWrap" ref={timeRef}>
                    <button
                      aria-expanded={timing}
                      onClick={() => showTiming(!timing)}
                      title="调整歌词时间"
                    >
                      <Timer size={16} />
                      {offset
                        ? (offset > 0 ? '+' : '') + offset.toFixed(1) + ' s'
                        : '调时'}
                    </button>
                    {timing && (
                      <div
                        className="timing"
                        role="group"
                        aria-label="歌词偏移"
                      >
                        <button
                          onClick={() => move(offset - 0.5)}
                          title="歌词延后半秒"
                        >
                          延后
                        </button>
                        <button title="重置歌词时间" onClick={() => move(0)}>
                          <RotateCcw size={12} />
                          {offset > 0 ? '+' : ''}
                          {offset.toFixed(1)} s
                        </button>
                        <button
                          onClick={() => move(offset + 0.5)}
                          title="歌词提前半秒"
                        >
                          提前
                        </button>
                      </div>
                    )}
                  </div>
                  <button
                    onClick={() => setTextMode(!textMode)}
                    title={textMode ? '同步滚动' : '纯文本'}
                  >
                    <AlignLeft size={15} />
                    {textMode ? '同步滚动' : '纯文本'}
                  </button>
                  {!textMode && !reader && (
                    <button
                      aria-label="回到当前行"
                      title="回到当前行"
                      onClick={() => player.current?.lyricPlayer?.resetScroll()}
                    >
                      <LocateFixed size={16} />
                    </button>
                  )}
                </>
              )}
              {!track.online &&
                track.demo == null &&
                !!db.mediaVersion &&
                !!lines.length && (
                  <button
                    aria-label="更换歌词"
                    title="更换歌词"
                    onClick={() => edit('lyrics')}
                  >
                    <Search size={16} />
                  </button>
                )}
            </div>
          </div>
        )}
      </div>
    </section>
  );
}
