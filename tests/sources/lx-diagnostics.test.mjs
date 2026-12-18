import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createAccountPlayer } from '../../src/server/accounts/account-player.mjs';
import { createLXPlugins } from '../../src/server/lx/lx-plugins.mjs';
import { createStreaming } from '../../src/server/sources/streaming.mjs';
import { createAudit } from '../../src/server/lx/lx-audit.mjs';
import { communitySummary } from '../../src/shared/sources/lx-routes.mjs';
import { createDiagnostics } from '../../src/server/lx/lx-diagnostics.mjs';
const script = `/** 
 * @name Demo
 * @version 1
 */
 const {send,on,EVENT_NAMES}=lx;on(EVENT_NAMES.request,async()=>{throw Error('https://test.invalid?private=1')});send(EVENT_NAMES.inited,{sources:{tx:{type:'music',actions:['musicUrl'],qualitys:['128k']}}});`;
const storage = () => {
  const db = new Map();
  return { get: (k) => db.get(k), put: (k, v) => db.set(k, v), db };
};
async function configured() {
  const p = createLXPlugins(storage());
  const { imported: id } = await p.command({ op: 'import', script });
  await p.command({ op: 'toggle', id, enabled: true });
  return p;
}
test('付费播放提前结束，插件调用次数为零且不写失败率', async () => {
  const p = await configured();
  const mid = '0039MnYb0qxYhV';
  const svc = createStreaming(
    async () =>
      Response.json({
        code: 0,
        info: {
          code: 0,
          data: {
            track_info: { mid, id: 1, title: '晴天', pay: { pay_play: 1 } },
          },
        },
      }),
    () => {},
    p,
  );
  await assert.rejects(
    svc.command({ op: 'check', key: 'lxtx', id: mid }),
    /未调用插件.*付费/,
  );
  const h = (await p.command({ op: 'diagnostics' })).recent[0];
  assert.equal(h.title, '晴天');
  assert.equal(h.called, 0);
  assert.equal(h.state, 'skipped');
  assert.deepEqual(p.status().list[0].stats, {});
  assert.match(communitySummary({ lxtx: h.reason, lxkg: '未标明' }), /限制/);
});
test('隔离线程发起实际调用后才记失败，不显示脚本内部异常和网址', async () => {
  const p = await configured();
  await assert.rejects(
    p.race('lxtx', async (resolve) =>
      resolve('id', { title: '测试', duration: 240, artist: 'test' }),
    ),
    /1 个插件已调用/,
  );
  const h = (await p.command({ op: 'diagnostics' })).recent[0];
  assert.equal(h.called, 1);
  assert.equal(h.rows[0].called, true);
  assert.equal(h.state, 'failed');
  assert.doesNotMatch(JSON.stringify(h), /private|https/);
  assert.equal(p.status().list[0].stats.lxtx.ok, false);
  assert.match(communitySummary({ lxtx: h.reason }), /已调用插件/);
  assert.deepEqual((await p.command({ op: 'clearDiagnostics' })).recent, []);
});
test('日志只保留 40 项，超时与并发取消分开标记', () => {
  const d = createDiagnostics();
  const p = { name: 'A' },
    q = { name: 'B' };
  for (let i = 0; i < 42; i++) {
    const t = d.start('lxkw', [p, q]);
    t.row(p).called = true;
    t.finish(false, true);
  }
  const t = d.start('lxwy', [p, q]);
  Object.assign(t.row(q), { called: true, state: 'ok' });
  t.finish(true, false);
  const rows = d.recent();
  assert.equal(rows.length, 40);
  assert.equal(rows[0].rows[0].state, 'cancelled');
  assert.equal(rows[1].rows[0].state, 'timeout');
  assert.equal(rows[1].called, 1);
});
test('目录检测固定摘要，拒绝调包，隔离验证不安装、不修改已配置插件', async () => {
  const store = storage(),
    hash = createHash('sha256').update(script).digest('hex');
  const data = { rows: [{ key: 'example' }], revisions: { example: hash } };
  let text = script + ' ';
  const audit = createAudit({
    ...store,
    report: () => data,
    load: async () => text,
    request: async () => new Response('', { status: 500 }),
  });
  const b = { op: 'audit', key: 'example', hash };
  await assert.rejects(audit({ ...b, key: '../test' }));
  await assert.rejects(audit(b), /版本/);
  assert.equal(store.db.size, 0);
  text = script;
  const r = await audit(b);
  assert.equal(r.rows[0].result.samples.length, 1);
  assert.equal(r.rows[0].result.samples[0].called, false);
  assert.deepEqual([...store.db.keys()], ['lx:compatibility:1']);
  data.revisions.example = 'a'.repeat(64);
  assert.equal((await audit({ op: 'auditStatus' })).rows[0].result, null);
});
test('官方账号播放校验同一编号、排除试听、授权一次有效且不泄露加密编号', async () => {
  let now = 1;
  const song = {
    originalId: 123,
    name: '测试',
    id: 'd'.repeat(32),
    playFlag: true,
    userMaxBr: 128000,
    freeTrailFlag: true,
  };
  const ops = [];
  const run = createAccountPlayer({
    clock: () => now,
    invoke: async (args) => {
      ops.push(args);
      if (args[0] === 'state')
        return { state: { title: '测试', status: 'playing' } };
      return args[0] === 'search'
        ? { code: 200, data: { records: [song] } }
        : { success: true };
    },
  });
  const q = { op: 'check', id: '123', term: '测试' },
    play = { op: 'play', id: '123' };
  await assert.rejects(run({ ...q, id: '456' }), /编号/);
  await assert.rejects(run(q), /完整播放/);
  await assert.rejects(run(play));
  song.freeTrailFlag = false;
  assert.deepEqual(await run(q), { allowed: true });
  now += 60001;
  await assert.rejects(run(play));
  await run(q);
  const result = await run(play);
  assert.equal(result.active.title, '测试');
  assert.ok(!JSON.stringify(result).includes(song.id));
  assert.deepEqual(ops.at(-1), [
    'play',
    '--song',
    '--encrypted-id',
    song.id,
    '--original-id',
    '123',
  ]);
  await assert.rejects(run(play));
  await assert.rejects(run({ op: 'stop', id: '456' }));
  assert.equal((await run({ op: 'stop', id: '123' })).active, null);
});

test('网易云 Windows 后台播放无输出时核对曲名，不能停止用户另外切换的歌曲', async () => {
  let title = '另一首',
    stops = 0;
  const run = createAccountPlayer({
    wait: async () => {},
    invoke: async (args) => {
      if (args[0] === 'search')
        return {
          code: 200,
          data: {
            records: [
              {
                id: 'a'.repeat(32),
                name: '测试歌曲',
                originalId: 300,
                playFlag: true,
                userMaxBr: 128000,
              },
            ],
          },
        };
      if (args[0] === 'play') return null;
      if (args[0] === 'state') return { state: { status: 'playing', title } };
      if (args[0] === 'stop') stops++;
    },
  });
  const check = { op: 'check', id: '300', term: '测试歌曲' },
    play = { op: 'play', id: '300' };
  await run(check);
  await assert.rejects(run(play), /未确认启动/);
  title = '测试歌曲 - 歌手';
  await run(check);
  assert.equal((await run(play)).active.title, '测试歌曲');
  title = '另一首';
  assert.equal((await run({ op: 'stop', id: '300' })).active, null);
  assert.equal(stops, 0);
});
