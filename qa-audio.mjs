import { Mp3Encoder } from '@breezystack/lamejs';
// Deterministic test signals for decoding, seeking and fingerprint comparisons.
// Generate a few seconds once, then repeat whole MP3 frames for duration tests.
const cache = new Map();
export function testAudio(variant = 0) {
  if (!cache.has(variant)) {
    const rate = 44100,
      encoder = new Mp3Encoder(1, rate, 128),
      chunks = [];
    let seed = variant + 13;
    for (let n = 0; n < 226; n++) {
      const pcm = new Int16Array(1152);
      if (n % 10 === 0) seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      const hz = 160 * 2 ** ((seed % 36) / 12);
      for (let i = 0; i < pcm.length; i++) {
        const t = (n * 1152 + i) / rate;
        if (variant === 1) {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          pcm[i] = (seed >>> 19) - 4096;
          continue;
        }
        pcm[i] = Math.round(
          3200 *
            Math.sin(2 * Math.PI * hz * t) *
            Math.sin(Math.PI * (((n % 10) + i / 1152) / 10)),
        );
      }
      chunks.push(Buffer.from(encoder.encodeBuffer(pcm)));
    }
    chunks.push(Buffer.from(encoder.flush()));
    const block = Buffer.concat(chunks);
    cache.set(variant, Buffer.concat(Array(12).fill(block)));
  }
  return Buffer.from(cache.get(variant));
}
