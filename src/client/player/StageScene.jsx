import { useAlbumImage } from '../ui/Theme.jsx';
import React, { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { BackgroundRender } from '@applemusic-like-lyrics/react';
import { IsolationRenderer } from '@applemusic-like-lyrics/core';
import { LazyMotion, domAnimation, m, useReducedMotion } from 'motion/react';
import AudioMotionAnalyzer from 'audiomotion-analyzer';
import {
  UsersRound,
  Focus,
  LayoutPanelLeft,
  GalleryHorizontal,
  AlignCenter,
  Disc3,
  Settings2,
  X,
} from 'lucide-react';

export const useScene = create(
  persist(
    (set) => ({
      layout: 'split',
      sweep: 'sweep',
      blur: false,
      flow: true,
      spectrum: true,
      disc: false,
      font: 'system',
      highlight: '#ffffff',
      shade: 32,
      transition: 'spring',
      spectrumMode: '镜像',
      atmosphere: 'album',
      glow: false,
      countIn: true,
      backing: true,
      duets: true,
      change: (key, value) => set({ [key]: value }),
    }),
    {
      name: 'kingmusic.player.scene',
      version: 2,
      migrate: (old) => ({ ...old, blur: false }),
    },
  ),
);

export function SceneTabs() {
  const { layout, change } = useScene();
  return (
    <div className="sceneTabs" role="group" aria-label="播放布局">
      {[
        ['split', '经典', LayoutPanelLeft],
        ['lyrics', '歌词', AlignCenter],
        ['focus', '聚焦', Focus],
        ['duet', '对唱', UsersRound],
        ['album', '封面', Disc3],
        ['wide', '剧场', GalleryHorizontal],
      ].map(([id, title, Glyph]) => (
        <button
          key={id}
          title={title + '模式'}
          aria-label={title + '模式'}
          aria-pressed={layout === id}
          onClick={() => change('layout', id)}
        >
          <Glyph size={15} />
          <span>{title}</span>
        </button>
      ))}
    </div>
  );
}

export function SceneOptions({ library }) {
  const state = useScene();
  const [open, setOpen] = useState(false);
  const holder = useRef(null);
  const reduced = useReducedMotion();
  useEffect(() => {
    if (!open) return;
    const outside = (e) => {
      if (!holder.current?.contains(e.target)) setOpen(false);
    };
    const key = (e) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        setOpen(false);
        holder.current?.querySelector('button')?.focus();
      }
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('keydown', key, true);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('keydown', key, true);
    };
  }, [open]);
  return (
    <div ref={holder} className="sceneOpts">
      <button
        title="播放页外观"
        aria-label="播放页外观"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="icon"
      >
        <Settings2 size={19} />
      </button>
      {open && (
        <LazyMotion features={domAnimation}>
          <m.div
            className="sceneMenu"
            initial={reduced ? false : { opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.16 }}
          >
            <div>
              <strong>歌词与背景</strong>
              <button aria-label="关闭外观设置" onClick={() => setOpen(false)}>
                <X size={16} />
              </button>
            </div>
            <div
              className="sweepOptions"
              role="group"
              aria-label="歌词高亮方式"
            >
              {[
                ['sweep', '逐字'],
                ['auto', '原始时间'],
                ['line', '逐行'],
              ].map(([value, label]) => (
                <button
                  key={value}
                  aria-pressed={state.sweep === value}
                  onClick={() => state.change('sweep', value)}
                >
                  {label}
                </button>
              ))}
            </div>
            <p>
              {state.sweep === 'sweep'
                ? '优先使用逐字时间，普通 LRC 按行内时长估算。'
                : state.sweep === 'auto'
                  ? '跟随文件时间戳，普通 LRC 按行高亮。'
                  : '整行高亮，保留点击跳转。'}
            </p>
            <label className="kmSceneField">
              歌词高亮
              <input
                type="color"
                value={state.highlight}
                onChange={(e) => state.change('highlight', e.target.value)}
              />
            </label>
            <label className="kmSceneField">
              背景遮光
              <input
                type="range"
                min="0"
                max="88"
                value={state.shade}
                onChange={(e) => state.change('shade', +e.target.value)}
              />
            </label>
            <label className="kmSceneField">
              滚动效果
              <select
                value={state.transition}
                onChange={(e) => state.change('transition', e.target.value)}
              >
                <option value="flowing">逐字流光</option>
                <option value="crisp">精准跟唱</option>
                <option value="spring">弹性</option>
                <option value="quick">快速</option>
                <option value="still">简洁</option>
              </select>
            </label>
            <label className="kmSceneField">
              歌词预设
              <select
                aria-label="歌词预设"
                defaultValue=""
                onChange={(e) => {
                  const v = e.target.value;
                  if (!v) return;
                  useScene.setState({
                    layout: v === '剧场卡拉OK' ? 'wide' : 'lyrics',
                    kara: v === '剧场卡拉OK',
                    highlight:
                      v === '轻阅读'
                        ? '#ffdeae'
                        : v === '剧场卡拉OK'
                          ? '#64ffe1'
                          : '#ffffff',
                    shade: v === '轻阅读' ? 70 : 45,
                    blur: v !== '轻阅读',
                    sweep: v === '轻阅读' ? 'line' : 'sweep',
                  });
                  if (v === '剧场卡拉OK')
                    document.documentElement
                      .requestFullscreen?.()
                      .catch(() => {});
                  setOpen(false);
                }}
              >
                <option value="">选择预设</option>
                <option>轻阅读</option>
                <option>横屏大字</option>
                <option>剧场卡拉OK</option>
              </select>
            </label>
            <label className="kmSceneField">
              背景风格
              <select
                value={state.atmosphere || 'album'}
                onChange={(e) => state.change('atmosphere', e.target.value)}
              >
                <option value="album">封面流光</option>
                <option value="halo">星云光晕</option>
                <option value="aurora">极光</option>
                <option value="ember">暮色</option>
                <option value="dark">夜黑</option>
              </select>
            </label>
            <label className="kmSceneField">
              频谱
              <select
                value={state.spectrumMode}
                onChange={(e) => state.change('spectrumMode', e.target.value)}
              >
                {['镜像', '柱状', '波浪', '环形', '星环', '峰值', '立体声'].map(
                  (v) => (
                    <option key={v}>{v}</option>
                  ),
                )}
              </select>
            </label>
            <label className="kmSceneField">
              字体
              <select
                value={state.font}
                onChange={(e) => state.change('font', e.target.value)}
              >
                <option value="system">默认黑体</option>
                <option value="serif">宋体</option>
                <option value="kai">楷体</option>
                <option value="round">圆体</option>
              </select>
            </label>
            <label className="kmSceneField">
              注音
              <select
                aria-label="注音模式"
                value={library.roman}
                onChange={(e) => library.readMode(e.target.value)}
              >
                <option value="native">跟随歌词</option>
                <option value="auto">自动补充</option>
                <option value="off">关闭</option>
              </select>
            </label>
            {library.roman === 'auto' && (
              <p>本机生成拼音、假名罗马音与韩语注音，优先保留自带注音。</p>
            )}
            {[
              ['awake', '屏幕常亮'],
              ['glow', '歌词微光'],
              ['countIn', '前奏倒计时'],
              ['backing', '显示和声'],
              ['duets', '对唱分侧'],
              ['blur', '远处歌词虚化'],
              ['flow', '流动背景'],
              ['spectrum', '底部频谱'],
              ['disc', '黑胶唱片'],
            ].map(([key, label]) => (
              <button
                key={key}
                role="switch"
                disabled={
                  !!reduced &&
                  ['blur', 'flow', 'spectrum', 'disc'].includes(key)
                }
                aria-checked={
                  !!state[key] &&
                  !(
                    reduced &&
                    ['blur', 'flow', 'spectrum', 'disc'].includes(key)
                  )
                }
                onClick={() => state.change(key, !state[key])}
              >
                {label}
                <span>
                  <i />
                </span>
              </button>
            ))}
            {reduced && <p>已跟随系统减少动态效果。</p>}
          </m.div>
        </LazyMotion>
      )}
    </div>
  );
}

class BackgroundGuard extends React.Component {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
function AlbumFlow({ album, playing }) {
  const [supported] = useState(() => IsolationRenderer.isSupported());
  if (!supported) return null;
  return (
    <div className="albumMesh">
      <BackgroundRender
        renderer={IsolationRenderer}
        album={album}
        fps={24}
        renderScale={0.38}
        flowSpeed={2.2}
        playing={playing}
      />
    </div>
  );
}
export function StageScene({ audio, playing, track, children }) {
  const { flow, spectrum, spectrumMode, atmosphere = 'album' } = useScene();
  const reduced = useReducedMotion();
  const canvas = useRef(null);
  const moving = flow && !reduced;
  const image = useAlbumImage(track);
  useEffect(() => {
    if (
      !spectrum ||
      !playing ||
      reduced ||
      !audio.input ||
      audio.current?.direct
    )
      return;
    let instance;
    try {
      instance = new AudioMotionAnalyzer(canvas.current, {
        source: audio.input,
        connectSpeakers: false,
        overlay: true,
        showBgColor: false,
        showScaleX: false,
        showScaleY: false,
        showPeaks: spectrumMode === '峰值',
        channelLayout: spectrumMode === '立体声' ? 'dual-horizontal' : 'single',
        mode: spectrumMode === '波浪' || spectrumMode === '星环' ? 10 : 3,
        radial: spectrumMode === '环形' || spectrumMode === '星环',
        radius: spectrumMode === '星环' ? 0.55 : 0.3,
        mirror: spectrumMode === '镜像' || spectrumMode === '立体声' ? -1 : 0,
        barSpace: 0.28,
        roundBars: true,
        maxFPS: 30,
        minFreq: 38,
        maxFreq: 14000,
        smoothing: 0.8,
      });
      instance.registerGradient('sea', {
        colorStops:
          atmosphere === 'ember'
            ? ['#ffbc80', '#fd7589', '#bd86ff']
            : ['#9affdf', '#62c4bf', '#8497ec'],
      });
      instance.gradient = 'sea';
    } catch {
      instance?.destroy();
      return;
    }
    return () => instance.destroy();
  }, [audio, playing, spectrum, reduced, spectrumMode, atmosphere]);
  return (
    <>
      <div
        data-sky={atmosphere}
        className={'albumWash' + (moving ? ' flow' : '')}
        aria-hidden="true"
      >
        {atmosphere === 'halo' && (
          <div className="kmHalo" data-flow={moving && playing}>
            <i />
            <i />
            <i />
          </div>
        )}
        <div className="haze">{children}</div>
        {atmosphere === 'album' && moving && image && track.cover && (
          <BackgroundGuard>
            <AlbumFlow album={image} playing={playing} />
          </BackgroundGuard>
        )}
      </div>
      <div
        data-spectrum={spectrumMode}
        className="songSpectrum"
        ref={canvas}
        aria-hidden="true"
      />
    </>
  );
}
