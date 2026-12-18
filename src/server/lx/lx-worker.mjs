import { workerData, parentPort } from 'node:worker_threads';
import { getQuickJS } from 'quickjs-emscripten';
import { readFileSync } from 'node:fs';
import { createHash, createPublicKey, randomBytes } from 'node:crypto';
import { deflateSync, inflateSync } from 'node:zlib';
import { lxCrypto } from '../../../vendor/lx-music-desktop/crypto.mjs';
const { script, meta, request } = workerData;
const read = (file) => readFileSync(new URL(file, import.meta.url), 'utf8');
const engine = await getQuickJS();
const vm = engine.newContext();
vm.runtime.setMemoryLimit(24 * 1024 * 1024);
vm.runtime.setMaxStackSize(512 * 1024);
let deadline = 0,
  done = false,
  started = false,
  initialized = false,
  total = 0,
  count = 0;
const send = (value) => parentPort.postMessage(value);
const fail = (reason = '脚本执行失败或依赖不兼容') => {
  if (!done) {
    done = true;
    send({ error: reason });
  }
};
vm.runtime.setInterruptHandler(() => Date.now() > deadline);
function bind(key, fn) {
  const h = vm.newFunction(key, (v) => {
    if (done || ++total > 260 || vm.typeof(v) !== 'string') return;
    const s = vm.getString(v);
    if (s.length > 65536) return;
    try {
      return fn(JSON.parse(s));
    } catch {}
  });
  vm.setProp(vm.global, key, h);
  h.dispose();
}
let binaryOps = 0;
bind('__bytes', ([op, v, enc, key, iv]) => {
  if (op === 'inflate' || op === 'deflate' || op === 'aes' || op === 'rsa') {
    if (++binaryOps > 32 || !Array.isArray(v)) return;
    const input = Buffer.from(v);
    let result;
    if (op === 'aes') {
      if (
        typeof enc !== 'string' ||
        !/^aes-(128|192|256)-(cbc|ecb)$/i.test(enc) ||
        !Array.isArray(key) ||
        !Array.isArray(iv)
      )
        return;
      result = lxCrypto.aesEncrypt(
        input,
        enc,
        Buffer.from(key),
        Buffer.from(iv),
      );
    } else if (op === 'rsa') {
      if (
        typeof key !== 'string' ||
        key.length > 2048 ||
        input.length > 128 ||
        !/^-----BEGIN (RSA )?PUBLIC KEY-----/.test(key)
      )
        return;
      const pk = createPublicKey(key);
      if (
        pk.asymmetricKeyType !== 'rsa' ||
        pk.asymmetricKeyDetails?.modulusLength !== 1024
      )
        return;
      result = lxCrypto.rsaEncrypt(input, pk);
    } else {
      result = (op === 'inflate' ? inflateSync : deflateSync)(input, {
        maxOutputLength: 65536,
      });
    }
    return vm.newString(JSON.stringify(Array.from(result)));
  }
  if (
    (op === 'from' || op === 'to') &&
    !Array.isArray(v) &&
    typeof v !== 'string'
  )
    return;
  if (enc != null && typeof enc !== 'string') return;
  const out =
    op === 'from'
      ? Array.from(Buffer.from(v, enc))
      : op === 'to'
        ? Buffer.from(v).toString(enc ?? 'utf8')
        : op === 'md5'
          ? createHash('md5').update(String(v)).digest('hex')
          : op === 'random'
            ? Array.from(randomBytes(Math.min(2048, Number(v))))
            : null;
  return vm.newString(JSON.stringify(out));
});
bind('__io', (m) => {
  if (m.event === 'init' && !initialized) {
    if (!m.ok) return fail('脚本未按 LX 协议初始化');
    initialized = true;
    if (!request) {
      send({ result: m.data?.sources });
      done = true;
    }
  } else if (m.event === 'response' && started) {
    if (!m.ok || typeof m.data?.result?.data?.url !== 'string')
      return fail('插件未返回播放链接');
    send({ result: m.data.result.data.url });
    done = true;
  } else if (Number.isSafeInteger(m.id)) {
    if (m.event === 'timer') {
      setTimeout(
        () => deliver(m.id, false, null),
        Math.max(0, Math.min(m.ms, 6000)),
      );
    }
    if (m.event === 'http') {
      if (!started || ++count > 12)
        setImmediate(() => deliver(m.id, true, null));
      else send({ net: m });
    }
    if (m.event === 'abort') send({ abort: m.id });
  }
});
function run(code) {
  if (done) return;
  deadline = Date.now() + 500;
  try {
    const result = vm.evalCode(code);
    if (result.error) {
      result.error.dispose();
      fail();
      return;
    }
    result.value.dispose();
    for (let i = 0; i < 128 && !done && vm.runtime.hasPendingJob(); i++) {
      const r = vm.runtime.executePendingJobs(16);
      if (r.error) {
        r.error.dispose();
        fail();
        return;
      }
    }
    if (!done && request && initialized && !started) {
      started = true;
      send({ invoking: true });
      run('invoke(' + JSON.stringify(request) + ')');
    }
  } catch {
    fail();
  }
}
function deliver(id, error, res) {
  run(
    'deliver(' +
      JSON.stringify(id) +
      ',' +
      !!error +
      ',' +
      JSON.stringify(res) +
      ')',
  );
}
parentPort.on('message', ({ id, error, res }) => deliver(id, error, res));
run(
  'const __meta=' +
    JSON.stringify({ ...meta, rawScript: script }) +
    ';\n' +
    read('../../../vendor/lx-music-desktop/protocol.js') +
    '\n' +
    read('./lx-guest.js'),
);
run('(function(){\n' + script + '\n}).call(globalThis)');
