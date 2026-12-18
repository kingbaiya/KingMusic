import React from 'react';
import { Timer, AudioLines, Shuffle, Play } from 'lucide-react';
export function ListeningSets({ songs, play, day }) {
  const sets = React.useMemo(() => {
    const quick = [],
      artists = new Set(),
      varied = [];
    let length = 0;
    for (const t of songs) {
      if (t.duration > 0 && length + t.duration <= 900) {
        quick.push(t);
        length += t.duration;
      }
      if (!artists.has(t.artist) && varied.length < 12) {
        artists.add(t.artist);
        varied.push(t);
      }
    }
    const random = [...songs];
    let seed = Number(day.replace(/\D/g, '')) || 1;
    for (let i = random.length - 1; i > 0; i--) {
      seed = (seed * 48271) % 2147483647;
      const j = seed % (i + 1);
      [random[i], random[j]] = [random[j], random[i]];
    }
    return [
      [Timer, '小憩片刻', quick, Math.ceil(length / 60) + ' 分钟'],
      [AudioLines, '不同声音', varied, varied.length + ' 组歌手'],
      [Shuffle, '今日漫听', random.slice(0, 10), '每日重排'],
    ];
  }, [songs, day]);
  if (songs.length < 3) return null;
  return (
    <div className="kmSets" aria-label="每日推荐组合">
      {sets.map(
        ([Icon, title, items, hint]) =>
          items.length > 0 && (
            <button
              key={title}
              onClick={() => play(items)}
              title={items.map((t) => t.title).join(' / ')}
            >
              <i>
                <Icon size={19} />
              </i>
              <strong>{title}</strong>
              <small>{hint}</small>
              <Play size={14} fill="currentColor" />
            </button>
          ),
      )}
    </div>
  );
}
