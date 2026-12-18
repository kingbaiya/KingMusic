import React, { useState } from 'react';
export function LibraryReview({ own, request }) {
  const [rows, show] = useState(null),
    [message, warn] = useState(''),
    [filter, select] = useState('all'),
    [limit, more] = useState(30);
  const groups = {
    all: '全部问题',
    lyrics: '缺歌词',
    cover: '缺封面',
    tags: '标签待核对',
    error: '读取失败',
    quality: '音质未知',
    low: '低码率',
  };
  const gaps = new Map((rows || []).map((x) => [x.id, x]));
  const list = own.flatMap((t) => {
    const gap = gaps.get(t.id);
    if (!gap) return [];
    const issues = {
      ...gap,
      tags:
        !t.title ||
        !t.album ||
        !t.artist ||
        /^未知/.test(t.album) ||
        /^未知/.test(t.artist) ||
        /^\d{5,}$/.test(t.title),
      quality: !(t.quality?.sampleRate > 0),
      low:
        t.quality?.bitrate > 0 &&
        t.quality.bitrate < 160 &&
        !t.quality.lossless,
    };
    const notes = Object.keys(groups).filter((k) => issues[k]);
    return notes.length ? [{ t, notes }] : [];
  });
  const results = list.filter(
    (x) => filter === 'all' || x.notes.includes(filter),
  );
  return (
    <details className="kmDeep">
      <summary>
        曲库完整度{rows ? ' · ' + list.length + ' 首待核对' : ''}
      </summary>
      <div className="kmTools">
        <button
          className="soft"
          disabled={message === '正在检查…'}
          onClick={async () => {
            warn('正在检查…');
            try {
              show(await request('/gaps', {}));
              select('all');
              more(30);
              warn('');
            } catch (e) {
              warn(e.message);
            }
          }}
        >
          检查已入库歌曲
        </button>
        <small role="status">
          {message || '仅检查当前曲库，不扫描新文件或改写歌曲。'}
        </small>
      </div>
      {rows && (
        <>
          <div className="kmReview">
            <strong>曲库健康报告</strong>
            <p>
              共 {own.length} 首 · 无标记 {own.length - list.length} 首 · 需检查{' '}
              {list.length} 首 · 无损{' '}
              {own.filter((t) => t.quality?.lossless).length} 首
            </p>
            <progress max={own.length || 1} value={own.length - list.length} />
            <p>
              低码率按有损音频低于 160 kbps
              统计。完整解码检测需在音频工具里单独运行。
            </p>
            <button
              className="soft"
              onClick={() => {
                const data = list.map(({ t, notes }) => ({
                  title: t.title,
                  artist: t.artist,
                  format: t.format,
                  issues: notes.map((k) => groups[k]),
                }));
                const link = document.createElement('a');
                link.download = 'KingMusic-library-report.json';
                link.href = URL.createObjectURL(
                  new Blob(
                    [
                      JSON.stringify(
                        { total: own.length, issues: data },
                        null,
                        2,
                      ),
                    ],
                    { type: 'application/json' },
                  ),
                );
                link.click();
                setTimeout(() => URL.revokeObjectURL(link.href), 1000);
              }}
            >
              导出检查报告
            </button>
          </div>
          <div className="kmTools">
            {Object.entries(groups).map(([id, title]) => (
              <button
                key={id}
                className={filter === id ? 'primary' : 'soft'}
                onClick={() => {
                  select(id);
                  more(30);
                }}
              >
                {title} ·{' '}
                {id === 'all'
                  ? list.length
                  : list.filter((x) => x.notes.includes(id)).length}
              </button>
            ))}
          </div>
          {results.slice(0, limit).map(({ t, notes }) => (
            <div className="kmMetric" key={t.id}>
              <strong>
                {t.title}
                <small>{t.relative || t.filename}</small>
              </strong>
              <small>
                {[
                  t.quality?.codec || t.format,
                  t.quality?.bits && t.quality.bits + ' bit',
                  t.quality?.sampleRate && t.quality.sampleRate / 1000 + ' kHz',
                  t.quality?.bitrate && t.quality.bitrate + ' kbps',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
              <span>{notes.map((k) => groups[k]).join('、')}</span>
            </div>
          ))}
          {results.length > limit && (
            <button className="soft" onClick={() => more(limit + 30)}>
              显示更多
            </button>
          )}
          {!results.length && <p>本次检查未发现此类问题</p>}
        </>
      )}
    </details>
  );
}
