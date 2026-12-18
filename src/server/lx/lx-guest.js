// Runs only inside the QuickJS guest, in the same realm as the LX event module.
let isInitedApi = false,
  isShowedUpdateAlert = false;
const USER_API_RENDERER_EVENT_NAME = {
  init: 'init',
  response: 'response',
  showUpdateAlert: 'update',
  request: 'request',
};
const console = {
  log() {},
  info() {},
  warn() {},
  error() {},
  debug() {},
  group() {},
  groupCollapsed() {},
  groupEnd() {},
};
const ipcRenderer = { on() {} };
let initialized = false;
function sendMessage(event, data, ok) {
  if (event === 'init') initialized = ok;
  if (event === 'init' || event === 'response' || event === 'update')
    __io(JSON.stringify({ event, data, ok }));
}
const pending = new Map();
let seq = 0;
function setTimeout(fn, ms, ...args) {
  const id = ++seq;
  pending.set(id, () => fn(...args));
  __io(JSON.stringify({ event: 'timer', id, ms: Number(ms) || 0 }));
  return id;
}
function clearTimeout(id) {
  pending.delete(id);
}
function deliver(id, error, response) {
  const cb = pending.get(id);
  pending.delete(id);
  if (cb) {
    if (response && typeof response.raw === 'string')
      response.raw = new Uint8Array(
        Array.from(atob(response.raw), (c) => c.charCodeAt(0)),
      );
    cb.call(
      lx,
      error ? new Error('Request failed') : null,
      response,
      error ? null : response?.body,
    );
  }
}
function request(url, options, cb) {
  if (typeof options === 'function') {
    cb = options;
    options = {};
  }
  const id = ++seq;
  pending.set(id, cb);
  __io(JSON.stringify({ event: 'http', id, url, options }));
  return () => {
    pending.delete(id);
    __io(JSON.stringify({ event: 'abort', id }));
  };
}
const bytes = (...args) => JSON.parse(__bytes(JSON.stringify(args)));
const asArray = (v) =>
  typeof v === 'string'
    ? bytes('from', v)
    : Array.from(v instanceof ArrayBuffer ? new Uint8Array(v) : v);
const buffer = {
  from: (v, enc) =>
    new Uint8Array(typeof v === 'string' ? bytes('from', v, enc) : asArray(v)),
  bufToString: (v, enc) => bytes('to', Array.from(v), enc),
};
function atob(t) {
  let out = '';
  for (let i = 0; i < t.length; i += 12288)
    out += String.fromCharCode(...buffer.from(t.slice(i, i + 12288), 'base64'));
  return out;
}
const btoa = (t) => buffer.bufToString(buffer.from(t, 'latin1'), 'base64');
const lx = {
  ...lxProtocol,
  request,
  version: '2.0.0',
  env: 'desktop',
  currentScriptInfo: __meta,
  utils: {
    buffer,
    zlib: {
      inflate: async (v) => new Uint8Array(bytes('inflate', asArray(v))),
      deflate: async (v) => new Uint8Array(bytes('deflate', asArray(v))),
    },
    crypto: {
      aesEncrypt: (v, mode, key, iv) =>
        new Uint8Array(
          bytes('aes', asArray(v), mode, asArray(key), asArray(iv || [])),
        ),
      rsaEncrypt: (v, key) =>
        new Uint8Array(
          bytes(
            'rsa',
            asArray(v),
            null,
            typeof key === 'string' ? key : buffer.bufToString(key),
          ),
        ),
      md5: (v) => bytes('md5', v),
      randomBytes: (n) => new Uint8Array(bytes('random', n)),
    },
  },
};
Object.assign(globalThis, {
  window: globalThis,
  self: globalThis,
  lx,
  atob,
  btoa,
  console,
  setTimeout,
  clearTimeout,
});
function invoke(data) {
  if (initialized) handleRequest(lx, { data, requestKey: 'play' });
}
