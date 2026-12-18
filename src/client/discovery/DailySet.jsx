import React from 'react';
import { readPref, remember } from '../../shared/playback/playback.mjs';
import { Play, BookmarkPlus } from 'lucide-react';
export function DailySet({ day, taste, pool, play, save, ready }) {
  const [record, set] = React.useState(() => readPref('mixToday', {}));
  const ids = record?.day === day ? record[taste] : null;
  const map = new Map(pool.map((t) => [t.id, t]));
  const frozen = Array.isArray(ids)
    ? ids.map((id) => map.get(id)).filter(Boolean)
    : [];
  const songs = frozen.length ? frozen : pool.slice(0, 20);
  const freeze = () => {
    const next = {
      ...(record?.day === day ? record : {}),
      day,
      [taste]: pool.slice(0, 20).map((t) => t.id),
    };
    set(next);
    remember('mixToday', next);
  };
  React.useEffect(() => {
    if (ready && !ids && pool.length) freeze();
  }, [ready, day, taste, ids, pool.length]);
  return (
    <section className="kmDailySet">
      <div className="kmTools">
        <strong>每日私人歌单 · {day}</strong>
        <button className="soft" disabled={!ready} onClick={freeze}>
          用当前推荐更新
        </button>
        <button
          className="kmPill"
          onClick={() => save('每日私人歌单 · ' + day + ' · ' + taste, songs)}
        >
          <BookmarkPlus size={15} />
          存为歌单
        </button>
        <button className="primary" onClick={() => play(songs)}>
          <Play size={14} />
          播放 {songs.length} 首
        </button>
      </div>
      <ol>
        {songs.slice(0, 4).map((t, i) => (
          <li key={t.id}>
            <button onClick={() => play(songs, t)}>
              <i>0{i + 1}</i>
              <span>
                <b>{t.title}</b>
                <small>{t.artist}</small>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
