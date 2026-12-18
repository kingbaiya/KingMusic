export function qualityText(t, full = false) {
  const q = t.quality;
  if (!q) return t.format;
  return [
    t.format,
    q.lossless === true ? '无损' : q.lossless === false ? '有损' : '',
    q.bitrate && q.bitrate + ' kbps',
    q.sampleRate && q.sampleRate / 1000 + ' kHz',
    q.bits && q.bits + ' bit',
    full && q.channels && q.channels + ' 声道',
    full && q.codec,
    full && q.bytes && (q.bytes / 1048576).toFixed(1) + ' MB',
  ]
    .filter(Boolean)
    .join(' · ');
}
