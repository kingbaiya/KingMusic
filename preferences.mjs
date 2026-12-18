export function exportFile(name, payload, type = 'application/json') {
  const blob = new Blob(
    [typeof payload === 'string' ? payload : JSON.stringify(payload, null, 2)],
    { type },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
export function portableTheme(t) {
  const { color, mode, opacity, blur, follow } = t;
  return {
    kind: 'KingMusic.theme',
    version: 1,
    color,
    mode: mode === 'custom' ? 'ambient' : mode,
    opacity,
    blur,
    follow,
  };
}
