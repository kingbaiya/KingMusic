type Lane = 'download' | 'detect' | 'identify' | 'enrich';
type PlayOp = 'play' | 'check' | 'timing';
export function playbackRequest(op: PlayOp, key: string, id: string) {
  return { op, key, id };
}
export type LibraryTrack = {
  id: string;
  title?: string;
  artist?: string;
  album?: string;
};
export function searchable(track: LibraryTrack) {
  return [track.title, track.artist, track.album].join(' ').toLowerCase();
}
export function pageRequest(query: string, offset: number, limit: number) {
  if (
    typeof query !== 'string' ||
    query.length > 120 ||
    !query.trim() ||
    /[\x00-\x1f]/.test(query) ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    limit > 500
  )
    throw Object.assign(Error('无效的曲库查询'), { status: 400 });
  const words = query.trim().toLowerCase().split(/\s+/);
  return {
    offset,
    limit,
    words,
    match: words
      .filter((w) => Array.from(w).length >= 3)
      .map((w) => '"' + w.replaceAll('"', '""') + '"')
      .join(' AND '),
  };
}

type Job = { lane: Lane; run: () => void };
export function scheduler(capacity = 6) {
  const limits = { download: 3, detect: 2, identify: 2, enrich: 3 },
    active = { download: 0, detect: 0, identify: 0, enrich: 0 },
    waiting: Job[] = [];
  let busy = 0,
    done = 0,
    failed = 0;
  function drain() {
    while (busy < capacity) {
      const i = waiting.findIndex(({ lane }) => active[lane] < limits[lane]);
      if (i < 0) return;
      const [job] = waiting.splice(i, 1);
      busy++;
      active[job.lane]++;
      job.run();
    }
  }
  function run<T>(lane: Lane, work: () => T | Promise<T>): Promise<T> {
    if (waiting.length >= 128)
      return Promise.reject(
        Object.assign(Error('后台任务较多，请稍后重试'), { status: 503 }),
      );
    return new Promise((resolve, reject) => {
      waiting.push({
        lane,
        run: () => {
          Promise.resolve()
            .then(work)
            .then(
              (value) => {
                done++;
                resolve(value);
              },
              (err) => {
                failed++;
                reject(err);
              },
            )
            .finally(() => {
              busy--;
              active[lane]--;
              drain();
            });
        },
      });
      drain();
    });
  }
  return {
    run,
    status: () => ({
      active: { ...active },
      busy,
      waiting: waiting.length,
      done,
      failed,
    }),
  };
}
// A timed-out request keeps its slot until its provider actually settles.
export function isolate(timeout = 18000, limit = 6) {
  const pending = new Map<string, number>();
  return async function execute<T>(
    source: string,
    call: () => Promise<T>,
  ): Promise<T> {
    const count = pending.get(source) || 0;
    if (count >= limit)
      throw Object.assign(Error('当前音源繁忙，请换源'), { status: 503 });
    pending.set(source, count + 1);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const task = Promise.resolve()
      .then(call)
      .finally(() => {
        const n = pending.get(source)! - 1;
        if (n) pending.set(source, n);
        else pending.delete(source);
      });
    try {
      return await Promise.race([
        task,
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () =>
              reject(
                Object.assign(Error('当前音源响应超时，请换源'), {
                  status: 504,
                }),
              ),
            timeout,
          );
        }),
      ]);
    } finally {
      clearTimeout(timer);
    }
  };
}
export function safeMessage(message: unknown) {
  return typeof message === 'string' &&
    !/https?:\/\/|\b(?:authorization|cookie|bearer|token|api[_-]?key|secret|password)\b|qmk-|[a-z]:[\\/]|[\r\n]/i.test(
      message,
    )
    ? message.slice(0, 240)
    : '请求失败，敏感详情已隐藏';
}
