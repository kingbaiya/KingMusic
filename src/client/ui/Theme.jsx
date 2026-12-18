import React, { useState, useEffect, useRef } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { FastAverageColor } from 'fast-average-color';
import { readWallpaper, saveWallpaper, removeWallpaper } from './wallpaper.mjs';
import { Check, Palette, RotateCcw, ImagePlus, Trash2 } from 'lucide-react';
import { Tabs, TabsList, TabsTrigger } from './Tabs.jsx';
import { defaults, colors, accent, settings, artworkURL } from '../../shared/theme.mjs';

import { exportFile, portableTheme } from '../settings/preferences.mjs';
export const useTheme = create(
  persist(() => defaults, { name: 'kingmusic.appearance', merge: settings }),
);

const useWall = create(() => ({ url: '', busy: false }));
const useArt = create(() => ({ key: '', image: null, tone: '' }));
export function useAlbumImage(track) {
  return useArt((s) => (s.key === track.cover ? s.image : null));
}
function loadImage(url, signal) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = reject;
    signal?.addEventListener(
      'abort',
      () => {
        img.removeAttribute('src');
        reject(signal.reason);
      },
      { once: true },
    );
    img.src = url;
  });
}
async function sample(src, signal) {
  let url = src;
  if (artworkURL(src)) {
    const result = await fetch('/theme-cover', {
      method: 'POST',
      headers: { 'X-King': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ url: src }),
      signal,
    });
    url = (await result.json()).image;
  } else if (!/^\/(?:art|cover)\//.test(src)) return;
  if (!url || signal.aborted) return;
  const image = await loadImage(url, signal);
  if (signal.aborted) return;
  const fac = new FastAverageColor();
  try {
    const color = fac.getColor(image, {
      algorithm: 'dominant',
      silent: true,
      ignoredColor: [
        [0, 0, 0, 255, 42],
        [255, 255, 255, 255, 28],
      ],
    });
    const [r, g, b] = color.value;
    const tone =
      !color.error && Math.max(r, g, b) - Math.min(r, g, b) > 14
        ? accent(color.hex)
        : '';
    useArt.setState({ image, tone, key: src });
  } finally {
    fac.destroy();
  }
}
export function ThemeLayer({ track }) {
  const theme = useTheme();
  const { tone, key } = useArt();
  const custom = useWall((s) => s.url);
  const src = track?.cover;
  useEffect(() => {
    let live = true;
    readWallpaper()
      .then((url) => {
        if (live && !useWall.getState().busy && url) useWall.setState({ url });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  useEffect(() => {
    useArt.setState({ image: null, tone: '', key: '' });
    if (!src) return;
    const ctl = new AbortController();
    const timer = setTimeout(
      () => sample(src, ctl.signal).catch(() => {}),
      130,
    );
    return () => {
      clearTimeout(timer);
      ctl.abort();
    };
  }, [src]);
  const art = key === src && tone;
  const primary = accent(theme.color);
  const mint = (theme.follow && art) || primary;
  useEffect(() => {
    const css = document.documentElement.style;
    css.setProperty('--mint', mint);
    css.setProperty('--art', art || primary);
  }, [mint, art, primary]);
  const wallpaper =
    theme.mode === 'custom'
      ? custom
      : theme.mode === 'cover' &&
        (artworkURL(src) || (/^\/(art|cover)\//.test(src) && src));
  return (
    <div
      aria-hidden="true"
      className="vBackdrop"
      data-background={theme.mode}
      style={{ '--shade': theme.opacity / 100, '--defocus': theme.blur + 'px' }}
    >
      {wallpaper ? (
        <img alt="" src={wallpaper} />
      ) : (
        theme.mode !== 'plain' && <div />
      )}
    </div>
  );
}
async function updateWallpaper(file) {
  useWall.setState({ busy: true });
  try {
    if (!file) {
      await removeWallpaper();
      useWall.setState({ url: '' });
      useTheme.setState({ mode: 'ambient' });
      return;
    }
    if (
      file.size > 6 * 1024 * 1024 ||
      !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)
    )
      throw Error();
    const url = await new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(r.result);
      r.onerror = reject;
      r.readAsDataURL(file);
    });
    const img = await loadImage(url);
    await saveWallpaper(url, img.naturalWidth, img.naturalHeight);
    useWall.setState({ url });
    useTheme.setState({ mode: 'custom' });
  } finally {
    useWall.setState({ busy: false });
  }
}
import { ThemePacks } from './ThemePacks.jsx';
export function ThemePanel({ layout, prefs }) {
  const t = useTheme();
  const [message, notice] = useState('');
  const picker = useRef(null);
  async function importTheme(e) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      if (file.size > 8192) throw Error();
      const data = JSON.parse(await file.text());
      if (
        data?.kind !== 'KingMusic.theme' ||
        data.version !== 1 ||
        !/^#[a-f0-9]{6}$/i.test(data.color)
      )
        throw Error();
      change(settings(portableTheme(data)));
      notice('主题已导入');
    } catch {
      notice('请选择 KingMusic 导出的主题文件。');
    }
  }
  const { busy, url } = useWall();
  const tone = useArt((s) => s.tone);
  const input = useRef(null);
  const [error, report] = useState('');
  const change = useTheme.setState;
  const choose = (color) => change({ color, follow: false });
  const wall = (file) => {
    report('');
    updateWallpaper(file).catch(() =>
      report(
        '保存失败，请检查浏览器存储权限或换用 6 MB 以内、2400 万像素以下的图片。',
      ),
    );
  };
  return (
    <div className="vPanel">
      <div className="vPreview">
        <Palette size={22} />
        <strong>KingMusic</strong>
        <span>
          {t.follow
            ? tone
              ? '封面配色'
              : '暂无彩色封面'
            : Object.keys(colors).find((k) => colors[k] === t.color) ||
              '自定义配色'}
        </span>
      </div>
      <ThemePacks {...{ layout, prefs, change }} />
      <div className="vGroup">
        <h3>主题色</h3>
        <div className="vColors">
          {Object.entries(colors).map(([name, color]) => (
            <button
              key={name}
              title={name}
              aria-label={name}
              aria-pressed={!t.follow && t.color === color}
              style={{ background: color }}
              onClick={() => choose(color)}
            >
              {!t.follow && t.color === color && <Check size={17} />}
            </button>
          ))}
          <label title="自定义颜色">
            <Palette size={17} />
            <input
              type="color"
              aria-label="自定义颜色"
              value={t.color}
              onChange={(e) => choose(e.target.value)}
            />
          </label>
        </div>
        <label className="vFollow">
          主题色跟随歌曲封面
          <input
            type="checkbox"
            checked={t.follow}
            onChange={(e) => change({ follow: e.target.checked })}
          />
        </label>
      </div>
      <div className="vGroup">
        <h3>页面背景</h3>
        <Tabs value={t.mode} onValueChange={(mode) => change({ mode })}>
          <TabsList aria-label="页面背景">
            {[
              ['ambient', '微光'],
              ['plain', '纯色'],
              ['cover', '歌曲封面'],
              ['custom', '自选图片'],
            ].map(([id, name]) => (
              <TabsTrigger key={id} value={id}>
                {name}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
        {t.mode === 'custom' && (
          <>
            <div className="vFile">
              <input
                hidden
                type="file"
                ref={input}
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  const file = e.target.files[0];
                  e.target.value = '';
                  if (file) wall(file);
                }}
              />
              <button
                className="soft"
                disabled={busy}
                onClick={() => input.current.click()}
              >
                <ImagePlus size={16} />
                {url ? '更换图片' : '选择图片'}
              </button>
              {url && (
                <button
                  className="soft"
                  disabled={busy}
                  onClick={() => wall(null)}
                >
                  <Trash2 size={16} />
                  移除图片
                </button>
              )}
            </div>
            <small>
              {error || 'JPG、PNG 或 WebP，最大 6 MB，仅保存在此浏览器。'}
            </small>
          </>
        )}
        {t.mode !== 'plain' &&
          [
            ['opacity', '不透明度', 65, '%'],
            ['blur', '模糊', 60, ' px'],
          ].map(([key, name, max, unit]) => (
            <label className="vSlider" key={key}>
              {name}
              <input
                type="range"
                min={0}
                max={max}
                value={t[key]}
                aria-label={name}
                style={{ '--pct': (t[key] / max) * 100 + '%' }}
                onChange={(e) => change({ [key]: +e.target.value })}
              />
              <output>
                {t[key]}
                {unit}
              </output>
            </label>
          ))}
      </div>
      <div className="kmThemeTools">
        <input
          type="file"
          hidden
          ref={picker}
          accept="application/json,.json"
          onChange={importTheme}
        />
        <button className="soft" onClick={() => picker.current.click()}>
          导入主题
        </button>
        <button
          className="soft"
          onClick={() => {
            exportFile('KingMusic.theme.json', portableTheme(t));
            notice('已导出配色和背景参数，不含个人图片。');
          }}
        >
          导出主题
        </button>
        <button
          className="soft"
          onClick={() => {
            change(defaults);
            layout?.({
              font: 'system',
              theme: '夜航',
              space: '标准',
              pack: '',
            });
            notice('');
          }}
          disabled={busy}
        >
          <RotateCcw size={15} />
          恢复默认外观
        </button>
      </div>
      {message && <small role="status">{message}</small>}
    </div>
  );
}
