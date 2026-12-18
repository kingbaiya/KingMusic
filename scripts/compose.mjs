import { Mp3Encoder } from '@breezystack/lamejs';
import { writeFileSync } from 'node:fs';

const sr = 32000;
const tau = 2 * Math.PI;
const songs = [
  [84, 0, [0, 3, 5, 4], [7, 9, 11, 8, 6, 7, 4, 2]],
  [102, 3, [5, 3, 0, 4], [4, 7, 9, 7, 11, 9, 7, 6]],
  [68, -3, [3, 2, 1, 0], [9, 7, 4, 2, 4, 8, 9, 11]],
  [92, 5, [1, 4, 2, 5], [7, 6, 4, 8, 7, 2, 4, 6]],
  [76, -2, [0, 5, 3, 1], [4, 7, 8, 11, 9, 4, 7, 2]],
  [110, 2, [3, 4, 5, 2], [11, 9, 8, 4, 7, 6, 4, 7]],
];
for (const [s, [bpm, key, roots, melody]] of songs.entries()) {
  const beat = 60 / bpm;
  const wave = new Float32Array(Math.round(sr * (beat * 96 + 2)));
  const scale = (degree) =>
    [0, 2, 4, 5, 7, 9, 11][degree % 7] + 12 * Math.floor(degree / 7);
  function tone(time, note, seconds, level, attack = 0.018) {
    const omega = tau * 440 * 2 ** ((note + key - 69) / 12);
    const onset = Math.round(time * sr);
    for (let n = 0; n < sr * seconds && n + onset < wave.length; n++) {
      const t = n / sr,
        p = omega * t;
      const sound =
        Math.sin(p + 0.42 * Math.exp(-6 * t) * Math.sin(p * 2)) +
        0.26 * Math.sin(p * 1.003) +
        0.13 * Math.sin(2.002 * p);
      wave[n + onset] +=
        level *
        sound *
        Math.min(1, t / attack) *
        Math.exp((-3 * t) / seconds) *
        Math.min(1, (seconds - t) * 15);
    }
  }
  for (let bar = 0; bar < 24; bar++) {
    const root = roots[bar % 4],
      start = bar * 4 * beat;
    for (let i = 0; i < 4; i++)
      tone(start + i * 0.038, 48 + scale(root + i * 2), beat * 5, 0.087, 0.075);
    tone(start, 36 + scale(root), 3 * beat, 0.19);
    if (bar % 4 !== 3)
      tone(start + 2.5 * beat, 36 + scale(root + 4), 1.6 * beat, 0.13);
    const pattern = s % 2 ? [0, 0.75, 1.5, 2.5, 3.25] : [0, 1, 1.5, 2.75];
    for (const [i, pos] of pattern.entries()) {
      if (
        (bar % 4 === 3 && i > 1) ||
        (bar < 4 && i % 2) ||
        (bar >= 20 && i > 1)
      )
        continue;
      const degree = melody[(i + bar * 2 + (bar >= 12 ? 3 : 0)) % 8];
      const pitch = 60 + scale(degree) - (s === 3 ? 12 : 0);
      tone(start + pos * beat, pitch, beat * 2, 0.095);
      tone(start + (pos + 0.75) * beat, pitch, beat * 1.8, 0.023);
    }
    if (bar >= 4 && bar < 20 && s !== 2) {
      for (let j = 0; j < 8; j++) {
        const onset = Math.round(
          (start + beat * (j * 0.5 + (j % 2) * 0.035)) * sr,
        );
        let last = 0;
        for (let n = 0; n < 0.27 * sr; n++) {
          const t = n / sr,
            noise = Math.random() - 0.5;
          if (j === 0 || j === 4 || (j === 7 && bar % 2))
            wave[onset + n] +=
              0.26 *
              Math.sin(tau * (49 * t + 2.6 * (1 - Math.exp(-42 * t)))) *
              Math.exp(-16 * t);
          if (j % 4 === 2) wave[onset + n] += 0.118 * noise * Math.exp(-23 * t);
          wave[onset + n] += 0.05 * (noise - last) * Math.exp(-75 * t);
          last = noise;
        }
      }
    }
  }
  const pcm = Int16Array.from(
    wave,
    (v, i) =>
      Math.tanh(v * 1.42) *
      31000 *
      Math.min(1, i / sr, (wave.length - i) / (sr * 4)),
  );
  const encoder = new Mp3Encoder(1, sr, 96);
  const chunks = [];
  for (let i = 0; i < pcm.length; i += 1152)
    chunks.push(Buffer.from(encoder.encodeBuffer(pcm.subarray(i, i + 1152))));
  chunks.push(Buffer.from(encoder.flush()));
  writeFileSync('public/' + s + '.mp3', Buffer.concat(chunks));
}
