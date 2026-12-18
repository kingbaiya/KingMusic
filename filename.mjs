export function standardName(
  track,
  invalid = (message) => {
    throw new Error(message);
  },
) {
  if (
    !track.title ||
    !track.artist ||
    track.artist === '未知歌手' ||
    /^\d{5,}$/.test(track.title)
  )
    invalid('请先核对歌名和歌手');
  const safe = (s) =>
    s
      .replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .replace(/[. ]+$/, '');
  const name = safe(track.artist) + ' - ' + safe(track.title);
  if (!safe(track.artist) || !safe(track.title) || name.length > 170)
    invalid('文件名为空或过长');
  return name;
}

export function customName(track, template) {
  if (
    typeof template !== 'string' ||
    template.length > 112 ||
    !template.includes('{歌名}') ||
    /[<>:"/\\|?*\x00-\x1f]/.test(template) ||
    /[{}]/.test(template.replace(/\{(歌手|歌名|专辑|年份)\}/g, ''))
  )
    throw Error(
      '模板须包含 {歌名}，只支持歌名、歌手、专辑、年份四个字段，不能包含路径。',
    );
  const fields = {
    歌名: track.title,
    歌手: track.artist,
    专辑: track.album,
    年份: track.year,
  };
  const name = template
    .replace(/\{(歌手|歌名|专辑|年份)\}/g, (_, k) =>
      String(fields[k] || '未知' + k),
    )
    .replace(/[<>:"/\\|?*\x00-\x1f\u202a-\u202e]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/[. ]+$/, '');
  if (
    !name ||
    name.length > 170 ||
    /^(con|nul|prn|aux|com\d|lpt\d)(\.|$)/i.test(name)
  )
    throw Error('文件名为空、过长或为系统保留名');
  return name;
}
