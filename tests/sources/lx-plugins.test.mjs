import test from 'node:test';
import assert from 'node:assert/strict';
import { createLXPlugins, musicInfo } from '../../src/server/lx/lx-plugins.mjs';
import { runLX } from '../../src/server/lx/lx-exec.mjs';
import { publicURL, pin, pluginRequest } from '../../src/server/lx/lx-request.mjs';
import { createStreaming } from '../../src/server/sources/streaming.mjs';
import { createRoutePool } from '../../src/server/sources/route-pool.mjs';
import { planRoutes } from '../../src/shared/library/listening.mjs';
import { onlineRecord } from '../../src/shared/library/collections.mjs';
import { decodeResults } from '../../src/server/sources/music-search.mjs';

const file = (version = '1', delay = 0) =>
  '/**\n * @name Sample\n * @version ' +
  version +
  '\n */\n' +
  "const {send,on,EVENT_NAMES}=lx; on(EVENT_NAMES.request,async ({source,action,info})=>{if(source!=='kw'||action!=='musicUrl'||info.type!=='128k'||info.musicInfo.songmid!=='42')throw Error('wrong payload');await new Promise(r=>setTimeout(r," +
  delay +
  "));return 'https://kw-lv.kuwo.cn/test.mp3'});send(EVENT_NAMES.inited,{sources:{kw:{type:'music',actions:['musicUrl','search'],qualitys:['128k','unknown']}}});";
function memory(opts = {}) {
  const db = new Map();
  const storage = {
    get: (k) => db.get(k),
    put: (k, v) => db.set(k, structuredClone(v)),
    ...opts,
  };
  return { ...storage, plugins: createLXPlugins(storage) };
}
const init = async (p, script) => {
  const { imported: id } = await p.command({ op: 'import', script });
  await p.command({ op: 'toggle', id, enabled: true });
  return id;
};
test('执行复用的 LX 注册、请求与回调，脚本看不到 Node、存储或浏览器', async () => {
  const script =
    "if(typeof process!=='undefined'||typeof require!=='undefined'||typeof document!=='undefined'||typeof fetch!=='undefined'||typeof localStorage!=='undefined')throw Error('global');" +
    file();
  const r = await runLX({ script, meta: {} });
  assert.deepEqual(r.kw.actions, ['musicUrl']);
  assert.deepEqual(r.kw.qualitys, ['128k']);
  const result = await runLX({
    script,
    meta: {},
    request: musicInfo('kw', '42', { title: 'A', artist: 'B', duration: 130 }),
  });
  assert.equal(result, 'https://kw-lv.kuwo.cn/test.mp3');
});
test('插件使用分组日志时仍可在隔离环境完成请求', async () => {
  const script = file().replace('if(source', "console.group('test');console.groupEnd();if(source");
  assert.equal(await runLX({
    script, meta: {},
    request: musicInfo('kw', '42', { title: 'A', artist: 'B', duration: 130 }),
  }), 'https://kw-lv.kuwo.cn/test.mp3');
});
test('隔离环境超时可恢复，初始化阶段不允许联网', async () => {
  let calls = 0;
  await assert.rejects(runLX({ script: 'while(true){}', meta: {} }));
  const good = await runLX({
    script: "lx.request('https://oiapi.net/',{},()=>{});" + file(),
    meta: {},
    network: async () => calls++,
  });
  assert.equal(calls, 0);
  assert.ok(good.kw);
});
test('拒绝非公网请求、含凭据的地址和未授权域名', async () => {
  for (const u of [
    'http://example.com',
    'https://127.0.0.1',
    'https://[::1]',
    'https://example.com:8000/',
    'https://a:b@example.com',
    'file:///music',
  ])
    assert.throws(() => publicURL(u));
  for (const address of [
    '127.0.0.1',
    '169.254.169.254',
    '::1',
    '::ffff:10.0.0.1',
    '192.168.1.2',
    'fc00::42',
  ])
    assert.throws(() => pin([{ address }]));
  assert.throws(() =>
    pin([
      { address: '8.8.8.8', family: 4 },
      { address: '10.1.1.2', family: 4 },
    ]),
  );
  await assert.rejects(pluginRequest({ url: 'https://not-allowed.example/' }));
});
test('文件导入去重、禁用、分组、持久化与删除，不回传源码', async () => {
  const store = memory(),
    p = store.plugins;
  const a = await p.command({ op: 'import', script: file() });
  assert.equal(a.list[0].enabled, false);
  assert.deepEqual(a.routes, []);
  assert.ok(!JSON.stringify(a).includes('test.mp3'));
  await assert.rejects(p.command({ op: 'import', script: file() }));
  await assert.rejects(
    p.command({ op: 'import', script: 'x'.repeat(1048577) }),
  );
  const id = a.imported;
  await p.command({ op: 'toggle', id, enabled: true });
  await p.command({ op: 'group', id, group: '常用' });
  const restored = createLXPlugins(store);
  assert.equal(restored.status().list[0].group, '常用');
  assert.deepEqual(restored.routes(), ['lxkw']);
  await restored.command({ op: 'remove', id });
  assert.deepEqual(restored.routes(), []);
});
test('链接更新需固定摘要并重新注册，更新失败保留原版本', async () => {
  let source = file(),
    url = 'https://example.com/plugin.js?key=PRIVATE';
  const { plugins: p } = memory({ load: async () => source });
  const a = await p.command({ op: 'import', url });
  assert.ok(!JSON.stringify(a).includes('PRIVATE'));
  const id = a.imported;
  source = file('2');
  await p.refresh();
  const update = p.status().list[0].update;
  assert.equal(update.version, '2');
  source = file('3');
  await assert.rejects(p.command({ op: 'update', id, hash: update.hash }));
  assert.equal(p.status().list[0].version, '1');
  source = file('2');
  await p.command({ op: 'update', id, hash: update.hash });
  assert.equal(p.status().list[0].version, '2');
});
test('并行选源只接收通过外部校验的结果，取消落后请求', async () => {
  let active = 0,
    peak = 0,
    cancelled = 0;
  const { plugins: p } = memory({
    execute: async ({ meta, request, signal }) => {
      if (!request)
        return { kw: { actions: ['musicUrl'], qualitys: ['128k'] } };
      active++;
      peak = Math.max(peak, active);
      try {
        if (meta.version === 'slow')
          await new Promise((_, reject) =>
            signal.addEventListener('abort', () => {
              cancelled++;
              reject(Error('cancel'));
            }),
          );
        return 'https://kw-lv.kuwo.cn/' + meta.version + '.mp3';
      } finally {
        active--;
      }
    },
  });
  for (const v of ['good', 'slow', 'bad']) await init(p, file(v));
  const result = await p.race('lxkw', async (resolve) => {
    const url = await resolve('42', {
      title: 'test',
      artist: 'artist',
      duration: 80,
    });
    if (url.includes('bad')) throw Error();
    return { url, track: {} };
  });
  assert.match(result.url, /good/);
  assert.equal(peak, 2);
  assert.equal(cancelled, 1);
});
test('真实协议与音频外层校验联动，禁用后缓存立即失效，不给插件下载权限', async () => {
  const store = memory(),
    p = store.plugins;
  const id = await init(p, file());
  const pool = createRoutePool({ ...store, report: () => null });
  assert.equal(
    planRoutes({ items: [{ key: 'kuwo' }] }, pool.status())[0],
    'lxkw',
  );
  const svc = createStreaming(
    async (url, opt) => {
      if (url.startsWith('https://search.kuwo.cn/'))
        return Response.json({
          abslist: [
            {
              MUSICRID: 'MUSIC_42',
              SONGNAME: 'Song',
              ARTIST: 'Artist',
              DURATION: 285,
              ONLINE: '1',
              minfo: 'level:h,bitrate:128,format:mp3,size:4.35Mb',
              payInfo: {
                cannotOnlinePlay: '0',
                listen_fragment: '0',
                paytagindex: { H: 1 },
                nplay: '000000000000',
                play: '0000',
                feeType: { album: '0' },
              },
            },
          ],
        });
      assert.equal(url, 'https://kw-lv.kuwo.cn/test.mp3');
      assert.equal(opt.redirect, 'error');
      return new Response('ID3sample', {
        status: 206,
        headers: {
          'content-type': 'audio/mpeg',
          'content-range': 'bytes 0-511/4560000',
        },
      });
    },
    pool.observe,
    p,
  );
  const command = { op: 'check', key: 'lxkw', id: '42' };
  const { track } = await svc.command(command);
  assert.equal(track.pluginName, 'Sample');
  assert.equal(track.downloadBytes, undefined);
  assert.equal(onlineRecord(track).via, 'lxkw');
  await p.command({ op: 'toggle', id, enabled: false });
  await assert.rejects(svc.command({ ...command, op: 'play' }));
  assert.ok(!pool.status().order.includes('lxkw'));
});
test('酷我转义的合唱分隔符在送给插件前已规范化', () => {
  const r = decodeResults(
    'kuwo',
    JSON.stringify({
      abslist: [
        {
          MUSICRID: 'MUSIC_42',
          SONGNAME: '坏女孩',
          ARTIST: '徐良\\\\u0026小凌',
        },
      ],
    }),
  );
  assert.equal(r.rows[0].artist, '徐良&小凌');
});
