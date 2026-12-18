export const hz = [31, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
const limit = (v, min, max, def) =>
  Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : def;
export const neutral = {
  bass: 0,
  voice: 0,
  frequency: hz,
  q: hz.map(() => 0.85),
};
export function tone(value = {}) {
  return {
    frequency: hz.map((n, i) => limit(value?.frequency?.[i], 20, 20000, n)),
    q: hz.map((_, i) => limit(value?.q?.[i], 0.1, 12, 0.85)),
    bass: limit(value?.bass, 0, 8, 0),
    voice: limit(value?.voice, 0, 8, 0),
  };
}
export function gains(values, fx) {
  return hz.map((n, i) =>
    limit(
      (values[i] || 0) +
        (i === 0
          ? fx.bass
          : i === 1
            ? fx.bass * 0.6
            : i === 6
              ? fx.voice
              : i === 5 || i === 7
                ? fx.voice * 0.5
                : 0),
      -12,
      12,
      0,
    ),
  );
}
