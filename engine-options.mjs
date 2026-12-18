export const standard = {
  rate: 1,
  balance: 0,
  width: 100,
  intro: 0,
  outro: 0,
  gain: false,
};
const bound = (value, min, max, def = 0) =>
  Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : def;
export function settings(v = {}) {
  return {
    rate: bound(v?.rate, 0.5, 2, 1),
    balance: bound(v?.balance, -1, 1),
    width: bound(v?.width, 0, 150, 100),
    intro: bound(v?.intro, 0, 90),
    outro: bound(v?.outro, 0, 90),
    gain: v?.gain === true,
  };
}
export function levelFor(t, enabled) {
  let db = t?.replayGain;
  if (enabled && t && !t.online && !Number.isFinite(db)) {
    try {
      const r = JSON.parse(globalThis.localStorage.getItem('km.meter:' + t.id));
      if (r && r.version === t.date) {
        const target = Number(globalThis.localStorage.getItem('km.loudTarget'));
        db =
          [-20, -18, -16, -14].includes(target) && Number.isFinite(r.lufs)
            ? target - r.lufs
            : r.replayGain;
        t = { ...t, peak: r.peak };
      }
    } catch {}
  }
  return enabled && Number.isFinite(db)
    ? Math.min(
        10 ** (bound(db, -18, 9) / 20),
        t.peak > 0 ? 1 / t.peak : Infinity,
      )
    : 1;
}
export function buildStereo(ctx, input) {
  const split = ctx.createChannelSplitter(2),
    merge = ctx.createChannelMerger(2),
    pan = ctx.createStereoPanner();
  input.channelCount = 2;
  input.channelCountMode = 'explicit';
  input.connect(split);
  const matrix = [0, 1, 2, 3].map((i) => {
    const g = ctx.createGain();
    split.connect(g, i >> 1);
    g.connect(merge, 0, i % 2);
    return g.gain;
  });
  merge.connect(pan);
  return {
    out: pan,
    set({ width, balance }) {
      const w = width / 100;
      matrix.forEach((a, i) =>
        a.setTargetAtTime(
          (1 + (i === 0 || i === 3 ? w : -w)) / 2,
          ctx.currentTime,
          0.012,
        ),
      );
      pan.pan.setTargetAtTime(balance, ctx.currentTime, 0.012);
    },
  };
}
export function migrateEQ(v) {
  const a = Array.isArray(v) ? v : [];
  return (
    a.length === 6
      ? [a[0], a[0], a[1], a[2], a[2], a[3], a[4], a[4], a[5], a[5]]
      : Array.from({ length: 10 }, (_, i) => a[i])
  ).map((x) => bound(x, -10, 10));
}
