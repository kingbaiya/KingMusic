import { createStore } from 'zustand/vanilla';
import { readPref, remember } from '../../shared/playback/playback.mjs';
import { pendingJob } from '../../shared/transfers.mjs';

export function jobClient(request, notify, refresh) {
  let previous = readPref('downloadLog', []);
  if (!Array.isArray(previous)) previous = [];
  const store = createStore(() => ({
    jobs: [],
    auto: readPref('downloadFill', true),
    options: readPref('downloadOptions', {}),
    history: [],
    background: true,
  }));
  let stopped = true,
    timer,
    version = -1,
    stamp,
    instance,
    sequence = 0;
  function schedule() {
    clearTimeout(timer);
    if (!stopped)
      timer = setTimeout(
        () => send('status'),
        store.getState().jobs.some((j) => pendingJob(j) && j.state !== 'paused')
          ? 900
          : 15000,
      );
  }
  async function send(op, body = {}) {
    const seq = ++sequence;
    try {
      const data = await request('/download-jobs', {
        op,
        ...body,
        ...(op === 'status' ? { instance, version } : {}),
      });
      if (data.unchanged) {
        if (store.getState().offline) store.setState({ offline: false });
        if (stamp !== data.stamp) {
          await refresh();
          stamp = data.stamp;
        }
        return data;
      }
      if (op === 'clearHistory') {
        previous = [];
        remember('downloadLog', []);
      }
      if (data.instance !== instance) {
        version = -1;
        instance = data.instance;
      }
      if (data.version < version) return;
      if (data.version !== version || store.getState().offline) {
        version = data.version;
        const existing = store.getState().jobs;
        store.setState({
          jobs: data.jobs,
          concurrency: data.concurrency || 1,
          history: [...data.history, ...previous].slice(0, 150),
          offline: false,
        });
        if (op === 'add')
          notify(
            data.added
              ? '已加入后台下载 · ' + data.added + ' 首'
              : '已在后台下载队列中',
          );
        const done = data.jobs.filter(
          (j) =>
            j.state === 'done' &&
            existing.some((x) => x.id === j.id && pendingJob(x)),
        );
        if (done.length) notify('已入库 · ' + done.at(-1).input.title);
      }
      if (stamp !== data.stamp) {
        const old = stamp;
        if (old !== undefined || data.jobs.some((j) => j.local))
          await refresh();
        stamp = data.stamp;
      }
      return data;
    } catch (e) {
      if (op !== 'status') notify(e.message);
      else if (seq === sequence) store.setState({ offline: true });
    } finally {
      schedule();
    }
  }
  const methods = Object.fromEntries(
    [
      'prioritize',
      'pauseAll',
      'resumeAll',
      'clear',
      'clearHistory',
      'pause',
      'resume',
      'remove',
      'retry',
    ].map((op) => [
      op,
      (id) => send(op, { id: typeof id === 'number' ? id : undefined }),
    ]),
  );
  return {
    store,
    ...methods,
    schedule: (at) => send('schedule', { at }),
    setConcurrency: (value) => send('concurrency', { value }),
    options(patch) {
      const options = { ...store.getState().options, ...patch };
      remember('downloadOptions', options);
      store.setState({ options });
    },
    add(inputs) {
      const { auto, options } = store.getState();
      return send('add', { inputs, auto, options });
    },
    start() {
      stopped = false;
      const sync = () => send('status');
      async function begin() {
        let unfinished;
        try {
          unfinished = JSON.parse(sessionStorage.getItem('km.unfinished'));
        } catch {}
        if (Array.isArray(unfinished) && unfinished.length) {
          const result = await send('restore', {
            inputs: unfinished.map((j) => j.input),
            options: store.getState().options,
            auto: store.getState().auto,
          });
          if (result) sessionStorage.removeItem('km.unfinished');
        }
        if (!stopped) sync();
      }
      begin();
      window.addEventListener('focus', sync);
      return () => {
        stopped = true;
        clearTimeout(timer);
        window.removeEventListener('focus', sync);
      };
    },
  };
}
