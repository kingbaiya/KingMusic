import { qqFrame } from '../../shared/library/listening.mjs';

// Only check the time displayed on the official public player. No media URLs,
// account credentials or third-party markup are passed through this endpoint.
export function createQQPlayer(request = fetch) {
  const cache = new Map(),
    pending = new Map();
  function fail(status, message) {
    throw Object.assign(new Error(message), { status });
  }
  async function read(url) {
    const res = await request(url, {
      redirect: 'error',
      signal: AbortSignal.timeout(6500),
    });
    if (
      !res.ok ||
      !res.body ||
      !/^text\/html\b/i.test(res.headers.get('content-type') || '')
    ) {
      await res.body?.cancel();
      throw Error();
    }
    let n = 0;
    const chunks = [];
    for await (const chunk of res.body) {
      n += chunk.length;
      if (n > 524288) throw Error();
      chunks.push(chunk);
    }
    const html = Buffer.concat(chunks).toString('utf8');
    const match = html.match(
      /<span class="time total">(\d{1,3}):([0-5]\d)<\/span>/,
    );
    const duration = match && Number(match[1]) * 60 + Number(match[2]);
    if (!duration) throw Error();
    return { duration };
  }
  return async function check(body) {
    const id = body?.id,
      url = qqFrame(id);
    if (!url) fail(400, 'QQ 音乐歌曲编号无效');
    const hit = cache.get(id);
    if (hit && hit.until > Date.now()) return hit.data;
    if (pending.has(id)) return pending.get(id);
    if (pending.size >= 4) fail(429, '请稍后再试');
    const task = read(url)
      .then((data) => {
        if (cache.size >= 80) cache.delete(cache.keys().next().value);
        cache.set(id, { data, until: Date.now() + 180000 });
        return data;
      })
      .catch(() => fail(502, 'QQ 音乐官方播放器暂不可用，请在官网收听。'))
      .finally(() => pending.delete(id));
    pending.set(id, task);
    return task;
  };
}
