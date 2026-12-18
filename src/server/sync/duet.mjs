import { randomBytes } from 'node:crypto';
const distinct = (a) => [...new Set(a)];
const array = (a) => (Array.isArray(a) ? a.slice(0, 2000) : []);
const profiles = new WeakMap();
function filterProfile(x, translate) {
  const ids = (a) =>
    distinct(
      array(a)
        .map((i) => translate(i))
        .filter(Boolean),
    );
  return {
    likes: ids(x.likes),
    history: ids(x.history).slice(0, 150),
    lists: array(x.lists)
      .slice(0, 120)
      .filter(
        (l) =>
          typeof l?.name === 'string' &&
          l.name.trim() &&
          !/[\x00-\x1f]/.test(l.name),
      )
      .map((l) => ({ name: l.name.trim().slice(0, 36), ids: ids(l.ids) }))
      .filter((l) => l.ids.length),
  };
}
export function mergeProfile(state, phone, phoneFirst = false) {
  const join = (a, b) => distinct(phoneFirst ? [...b, ...a] : [...a, ...b]);
  const lists = state.lists.map((l) => ({ ...l }));
  for (const other of phone.lists) {
    const local = lists.find((l) => l.name === other.name);
    if (local) {
      const ids = join(local.ids, other.ids);
      if (ids.length <= 2000) local.ids = ids;
    } else if (lists.length < 200)
      lists.push({ ...other, id: randomBytes(20).toString('hex') });
  }
  return {
    ...state,
    lists,
    likes: join(state.likes, phone.likes),
    history: join(state.history, phone.history).slice(0, 150),
  };
}
export function duet({ state, put, get, queueChange, community, member, art }) {
  function data(s) {
    if (!profiles.has(s)) profiles.set(s, { cmd: [], stamp: 0, updated: 0 });
    const x = profiles.get(s);
    if (x.count !== s.files.size) {
      x.count = s.files.size;
      x.keys = new Map(
        [...s.files].map(([hash, { entry }]) => [entry.track.id, hash]),
      );
    }
    return x;
  }
  function deck(s, sample) {
    if (!s?.extra || !s.approved || s.closed || s.reading)
      return { active: false };
    const x = data(s);
    if (
      x.owner &&
      x.owner !== sample.tab &&
      Date.now() - x.updated < 3800 &&
      !sample.focused
    )
      return { active: true };
    x.owner = sample.tab;
    x.updated = Date.now();
    const hash = x.keys.get(sample.id);
    x.now = {
      hash,
      playing: !!sample.playing,
      volume: sample.volume,
      position: sample.position,
      mode: sample.mode,
      random: !!sample.random,
      queue: array(sample.queue)
        .map((id) => x.keys.get(id))
        .filter(Boolean),
    };
    return {
      active: true,
      stamp: x.stamp,
      commands: x.cmd.splice(0).filter((c) => Date.now() - c.at < 12000),
    };
  }
  async function phone(s, b) {
    const x = data(s);
    const id = (h) => s.files.get(h)?.entry.track.id;
    const list = (a) => distinct(array(a).map(id).filter(Boolean));
    if (b.kind === 'public') return community(b);
    if (b.kind === 'member' && s.member) {
      const result = await member();
      x.daily = result.songs;
      return {
        songs: x.daily.map(({ title, artist, duration, sourceId }) => ({
          title,
          artist,
          duration,
          sourceId,
        })),
      };
    }
    if (b.kind === 'art' && id(b.hash)) {
      const entry = s.files.get(b.hash).entry;
      const { artist, album } = entry.track;
      return { artist, album, ...(b.skip ? {} : await art(entry)) };
    }
    if (b.kind === 'profile') {
      const phone = filterProfile(b, id);
      if (b.merge && s.write) {
        await queueChange(() => {
          if (s.closed) throw Error();
          const previous = state.lists;
          const next = mergeProfile(state, phone, b.phoneFirst === true);
          for (const l of previous) {
            const after = next.lists.find((r) => r.id === l.id);
            if (after && JSON.stringify(l.ids) !== JSON.stringify(after.ids)) {
              const key = 'versions:' + l.id;
              put(
                key,
                [{ time: Date.now(), items: l.ids }, ...(get(key) || [])].slice(
                  0,
                  8,
                ),
              );
            }
          }
          put('state', next);
          Object.assign(state, next);
          x.stamp++;
        });
      }
      return {
        ...filterProfile(state, (k) => x.keys.get(k)),
        merged: !!(b.merge && s.write),
      };
    }
    const connected = Date.now() - x.updated < 6000;
    if (b.kind === 'status') return { connected, ...x.now };
    if (!connected || x.cmd.length >= 12) throw Error('offline');
    const cmd = { kind: b.kind, at: Date.now() };
    switch (b.kind) {
      case 'daily': {
        const song = x.daily?.find((t) => t.sourceId === b.id);
        if (!s.member || !song) throw Error();
        cmd.song = song;
        break;
      }
      case 'volume':
      case 'seek':
        if (!Number.isFinite(b.value)) throw Error();
        cmd.value = Math.max(
          0,
          Math.min(b.value, b.kind === 'volume' ? 1 : 86400),
        );
        break;
      case 'play':
      case 'handoff':
        if (!id(b.hash)) throw Error();
        cmd.id = id(b.hash);
        cmd.seconds = Math.max(0, Math.min(Number(b.seconds) || 0, 86400));
        break;
      case 'queue':
        cmd.ids = list(b.queue);
        if (!cmd.ids.length) throw Error();
        break;
      case 'settings':
        cmd.mode = [0, 1, 2].includes(b.mode) ? b.mode : 0;
        cmd.random = b.random === true;
        break;
      case 'pause':
      case 'toggle':
      case 'prev':
      case 'next':
        break;
      default:
        throw Error();
    }
    x.cmd.push(cmd);
    return { ok: true };
  }
  return { deck, phone };
}
