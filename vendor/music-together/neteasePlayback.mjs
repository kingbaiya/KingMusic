/*! Yueby/music-together @ 910fd2a1012dbd6fa34231dd1269fa31631214ee · AGPL-3.0 · see LICENSE
 * packages/server/src/services/neteasePlayback.ts adapted by KingMusic. Inject SDK, omit logging and unrelated features, memory-only state. */
import { isStreamUrlExpired } from './streamUrlLifetime.mjs';
export function factory(ncmApi) {
  const TIMEOUT_MS = 8e3;
  const FAILURE_BACKOFF_MS = 6e4;
  const PROBE_BYTES = 4096;
  const LEVELS = {
    128: 'standard',
    192: 'exhigh',
    320: 'exhigh',
    999: 'lossless',
  };
  let refreshAt = 0;
  let retryAt = 0;
  let keyRegistration;
  function record(value) {
    return typeof value === 'object' && value !== null ? value : null;
  }
  function validateKey(value) {
    const key = record(value);
    if (
      !key ||
      typeof key.publicKey !== 'string' ||
      !/^[A-Za-z0-9+/]{43}=$/.test(key.publicKey) ||
      Buffer.from(key.publicKey, 'base64').length !== 32 ||
      Buffer.from(key.publicKey, 'base64').toString('base64') !==
        key.publicKey ||
      typeof key.version !== 'string' ||
      !/^[A-Za-z0-9._-]{1,128}$/.test(key.version) ||
      typeof key.nextUpdateTime !== 'number' ||
      !Number.isSafeInteger(key.nextUpdateTime) ||
      key.nextUpdateTime <= Date.now() ||
      ('sk' in key && typeof key.sk !== 'string')
    )
      return null;
    return {
      publicKey: key.publicKey,
      version: key.version,
      nextUpdateTime: key.nextUpdateTime,
      ...('sk' in key ? { sk: key.sk } : {}),
    };
  }
  async function registerKey() {
    const result = record(
      await ncmApi.register_xeapikey({ timeout: TIMEOUT_MS }),
    );
    const key = result?.status === 200 ? validateKey(result.body) : null;
    if (!key) throw new Error('Invalid public key');
    ncmApi.setPublicKey(key);
    const now = Date.now();
    if (key.nextUpdateTime <= now) throw new Error('Expired public key');
    refreshAt =
      key.nextUpdateTime - Math.min(6e4, (key.nextUpdateTime - now) / 10);
  }
  async function ensureKey() {
    if (Date.now() < retryAt) return false;
    if (Date.now() < refreshAt) return true;
    keyRegistration ??= registerKey()
      .then(() => true)
      .catch(() => {
        retryAt = Date.now() + FAILURE_BACKOFF_MS;
        return false;
      })
      .finally(() => {
        keyRegistration = void 0;
      });
    return keyRegistration;
  }
  function safeCdnUrl(value) {
    if (
      typeof value !== 'string' ||
      !/^https?:\/\//.test(value) ||
      /[\s\\]/.test(value)
    )
      return null;
    try {
      const candidate = value.replace(/^http:/, 'https:');
      const url = new URL(candidate);
      if (
        !/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+music\.126\.net$/.test(
          url.hostname,
        ) ||
        url.username ||
        url.password ||
        url.port ||
        url.hash
      )
        return null;
      return candidate;
    } catch {
      return null;
    }
  }
  function hasAudioHeader(bytes) {
    const header = Buffer.from(
      bytes.buffer,
      bytes.byteOffset,
      bytes.byteLength,
    );
    if (header.length >= 10 && header.toString('ascii', 0, 3) === 'ID3') {
      return (
        header[3] >= 2 &&
        header[3] <= 4 &&
        header.subarray(6, 10).every((byte) => byte < 128)
      );
    }
    if (header.length >= 4 && header[0] === 255 && (header[1] & 224) === 224) {
      const version = (header[1] >> 3) & 3;
      const layer = (header[1] >> 1) & 3;
      const bitrate = header[2] >> 4;
      const sampleRate = (header[2] >> 2) & 3;
      return (
        version !== 1 &&
        layer !== 0 &&
        bitrate > 0 &&
        bitrate < 15 &&
        sampleRate !== 3
      );
    }
    if (header.length < 12) return false;
    return (
      header.toString('ascii', 0, 4) === 'fLaC' ||
      header.toString('ascii', 0, 4) === 'OggS' ||
      (header.readUInt32BE(0) >= 12 &&
        header.toString('ascii', 4, 8) === 'ftyp') ||
      (header.toString('ascii', 0, 4) === 'RIFF' &&
        header.toString('ascii', 8, 12) === 'WAVE')
    );
  }
  async function probeAudio(url) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
    let reader;
    try {
      const response = await fetch(url, {
        method: 'GET',
        headers: { Range: `bytes=0-${PROBE_BYTES - 1}` },
        redirect: 'manual',
        signal: controller.signal,
      });
      reader = response.body?.getReader();
      if (
        (response.status !== 200 && response.status !== 206) ||
        response.redirected ||
        (response.url && safeCdnUrl(response.url) !== url) ||
        /(?:text\/|html|json|xml)/i.test(
          response.headers.get('content-type') ?? '',
        ) ||
        !reader
      )
        return false;
      const header = new Uint8Array(PROBE_BYTES);
      let length = 0;
      for (let reads = 0; reads < 32 && length < PROBE_BYTES; reads++) {
        const { done, value } = await reader.read();
        if (done) break;
        const chunk = value.subarray(0, PROBE_BYTES - length);
        header.set(chunk, length);
        length += chunk.length;
        if (length >= 16) break;
      }
      return hasAudioHeader(header.subarray(0, length));
    } finally {
      controller.abort();
      clearTimeout(timer);
      void reader?.cancel().catch(() => {});
    }
  }
  async function getNeteasePlaybackUrl(id, bitrate, cookie) {
    if (!cookie || !/^\d+$/.test(id) || !Object.hasOwn(LEVELS, bitrate))
      return null;
    try {
      if (!(await ensureKey())) return null;
      const response = record(
        await ncmApi.song_url_v1({
          id,
          level: LEVELS[bitrate],
          cookie,
          timeout: TIMEOUT_MS,
          randomCNIP: false,
          unblock: false,
        }),
      );
      const body = record(response?.body);
      if (
        response?.status !== 200 ||
        body?.code !== 200 ||
        !Array.isArray(body.data)
      )
        return null;
      const song = body.data
        .map(record)
        .find((item) => item && String(item.id) === id);
      if (!song || song.code !== 200 || song.freeTrialInfo !== null)
        return null;
      const url = safeCdnUrl(song.url);
      if (
        !url ||
        isStreamUrlExpired('netease', url) ||
        !(await probeAudio(url))
      )
        return null;
      return isStreamUrlExpired('netease', url) ? null : url;
    } catch (error) {
      if (
        error instanceof Error &&
        error.message === 'xeapi public key is missing'
      ) {
        refreshAt = 0;
        retryAt = 0;
      }
      return null;
    }
  }
  return { getNeteasePlaybackUrl };
}
