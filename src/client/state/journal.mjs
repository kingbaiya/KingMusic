export function dateKey(t) {
  const d = new Date(t);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
export function summary(rows, period, now = new Date(), tags = {}) {
  const min = new Date(now);
  min.setHours(0, 0, 0, 0);
  if (period === '周') min.setDate(min.getDate() - ((min.getDay() + 6) % 7));
  if (period === '月') min.setDate(1);
  if (period === '年') min.setMonth(0, 1);
  if (period === '全部') min.setTime(0);
  const days = {},
    hours = Array(24).fill(0),
    ranks = [new Map(), new Map(), new Map(), new Map()],
    anniversary = new Set();
  let total = 0,
    skips = 0,
    full = 0,
    count = 0;
  for (const row of rows) {
    const { at, seconds, title, artist, album, duration } = row;
    if (!seconds) continue;
    const day = dateKey(at);
    if (
      day.slice(5) === dateKey(now).slice(5) &&
      new Date(at).getFullYear() < now.getFullYear()
    )
      anniversary.add(title + ' · ' + artist);
    days[day] = (days[day] || 0) + seconds;
    if (at < +min || at > +now) continue;
    count++;
    total += seconds;
    hours[new Date(at).getHours()] += seconds;
    const completed = duration > 0 && seconds >= duration * 0.9,
      skipped = row.skipped && !completed;
    if (completed) full++;
    if (skipped) skips++;
    const add = (k, label) => {
      if (!label) return;
      const m = ranks[k],
        x = m.get(label) || { label, n: 0, seconds: 0, full: 0, skips: 0 };
      x.n++;
      x.seconds += seconds;
      x.skips += Number(skipped);
      x.full += Number(completed);
      m.set(label, x);
    };
    add(0, title + ' · ' + artist);
    add(1, artist);
    if (album && album !== '未知专辑') add(2, album);
    for (const style of new Set([...(tags[row.id] || []), row.genre]))
      add(3, style);
  }
  return {
    count,
    total,
    days,
    hours,
    skips,
    full,
    anniversary: [...anniversary],
    ranks: ranks.map((m) =>
      [...m.values()].sort((a, b) => b.n - a.n || b.seconds - a.seconds),
    ),
  };
}
export function timer(save, now = Date.now) {
  let event, previous, stamp, flushed;
  function flush() {
    flushed = now();
    if (event?.seconds >= 1)
      return save({ ...event, seconds: Math.round(event.seconds) });
  }
  function tick(t, pos, running = true, rate = 1) {
    const time = now();
    if (!event || !t || event.id !== t.id || !running) {
      previous = undefined;
      stamp = time;
      return;
    }
    const elapsed = (time - stamp) / 1000,
      advanced = pos - previous;
    if (advanced > 0 && elapsed > 0 && advanced <= elapsed * rate + 1)
      event.seconds += Math.min(elapsed, advanced / rate);
    previous = pos;
    stamp = time;
    if (time - flushed > 12000) flush();
  }
  return {
    tick,
    flush,
    start(t, pos) {
      if (t.demo != null || t.key === 'webdav') {
        flush();
        event = null;
        return;
      }
      if (event?.id !== t.id) {
        if (event) {
          event.skipped = true;
          flush();
        }
        stamp = flushed = now();
        event = {
          at: stamp,
          uid: crypto.randomUUID(),
          seconds: 0,
          id: t.id,
          title: t.title,
          album: t.album,
          artist: t.artist,
          duration: t.duration,
          genre: t.genre,
          skipped: false,
        };
      }
      previous = pos;
      stamp = now();
    },
    end() {
      flush();
      event = null;
    },
  };
}
