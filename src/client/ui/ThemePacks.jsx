import React from 'react';
const packs = [
  ['随声入夜', '夜航', '#82edd0', '标准', 'system', 'cover', 36, 49, '#205659'],
  ['蓝调玻璃', '深海', '#95caff', '宽松', 'system', 'cover', 29, 56, '#243a69'],
  [
    '松林夜色',
    '夜航',
    '#62e6c3',
    '标准',
    'system',
    'ambient',
    28,
    20,
    '#195747',
  ],
  ['月下花园', '星紫', '#ccafff', '宽松', 'serif', 'cover', 42, 38, '#48316b'],
  [
    '午夜电台',
    '深海',
    '#78d7ff',
    '紧凑',
    'system',
    'ambient',
    38,
    28,
    '#17436e',
  ],
  ['落日胶片', '琥珀', '#ffca8a', '标准', 'kai', 'cover', 35, 18, '#774327'],
];
export function ThemePacks({ prefs = {}, layout, change }) {
  if (!layout) return null;
  return (
    <section className="kmPacks">
      <h3>主题与布局</h3>
      <div>
        {packs.map(
          ([name, theme, color, space, font, mode, opacity, blur, bg]) => (
            <button
              key={name}
              style={{ '--base': bg, '--spot': color }}
              aria-pressed={prefs.pack === name}
              onClick={() => {
                layout({ pack: name, theme, space, font });
                change({
                  color,
                  mode,
                  opacity,
                  blur,
                  follow: name === '随声入夜',
                });
              }}
            >
              <i />
              <b>{name}</b>
              <small>
                {space} · {mode === 'ambient' ? '氛围背景' : '专辑背景'}
              </small>
            </button>
          ),
        )}
      </div>
      <div className="kmTools">
        <label>
          全局字体{' '}
          <select
            aria-label="全局字体"
            value={prefs.font || 'system'}
            onChange={(e) => layout({ font: e.target.value, pack: '' })}
          >
            <option value="system">系统默认</option>
            <option value="serif">宋体</option>
            <option value="kai">楷体</option>
            <option value="round">圆体</option>
          </select>
        </label>
        {['紧凑', '标准', '宽松'].map((space) => (
          <button
            className="kmPill"
            key={space}
            aria-pressed={(prefs.space || '标准') === space}
            onClick={() => layout({ space, pack: '' })}
          >
            {space}
          </button>
        ))}
      </div>
    </section>
  );
}
