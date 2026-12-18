import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { runLX } from '../../src/server/lx/lx-exec.mjs';
import { createLXPlugins, musicInfo } from '../../src/server/lx/lx-plugins.mjs';
import { createStreaming } from '../../src/server/sources/streaming.mjs';
import { playbackMatch, resolvePlayback, resolveSource } from '../../src/shared/library/listening.mjs';
const song = {
  key: 'kuwo',
  id: '42',
  title: '风',
  artist: '甲、乙',
  album: '远方',
  duration: 220,
};
const group = { ...song, items: [song] };
const request = musicInfo('kw', '42', song);
test('LX 五秒窗口需要发行信息和完整署名，保留版本边界', () => {
  const row = { ...song, artist: '乙|甲', duration: 225 };
  assert.ok(playbackMatch(song, row));
  for (const delta of [
    { album: '' },
    { album: '近处' },
    { artist: '甲' },
    { duration: 226 },
    { title: '风 (Live)' },
    { title: '风 (伴奏)' },
    { title: '风 (feat. 丙)' },
  ])
    assert.ok(!playbackMatch(song, { ...row, ...delta }));
  assert.ok(playbackMatch(song, { ...row, title: '风 (feat. 乙)' }));
});
test('重复编号先试时长相同的候选且不修改搜索缓存', async () => {
  const rows = [
    { ...song, key: 'migu', id: '8', duration: 221 },
    { ...song, key: 'migu', id: '9' },
  ];
  const prev = structuredClone(rows);
  const result = await resolveSource(group, 'migu', async (p, b) => {
    if (p === '/music-search') return { rows };
    return { track: { ...rows.find((t) => t.id === b.id), sourceId: b.id } };
  });
  assert.equal(result.sourceId, '9');
  assert.deepEqual(rows, prev);
});
test('洛雪跨平台补搜同一目录只请求一次，优先使用同版，排除同名翻唱', async () => {
  const calls = [];
  const found = await resolvePlayback(
    group,
    async (p, b) => {
      if (p === '/route-pool')
        return {
          order: ['kuwo', 'sy', 'netease', 'migu', 'kugou', 'qqDirect'],
        };
      if (p === '/music-search') {
        calls.push(b.key);
        if (b.key === 'migu')
          return { rows: [{ ...song, key: 'migu', id: '58', duration: 224 }] };
        if (b.key === 'qq')
          return { rows: [{ ...song, key: 'qq', id: 'qq', artist: '路人' }] };
        return { rows: [] };
      }
      if (b.key !== 'migu') throw Error('不可用');
      return {
        track: {
          ...song,
          key: 'migu',
          online: true,
          sourceId: '58',
          duration: 224,
        },
      };
    },
    null,
    { usePool: true, nativeOnly: true },
  );
  assert.equal(found.sourceId, '58');
  assert.equal(calls.filter((k) => k === 'migu').length, 1);
  assert.ok(calls.includes('kugou') && calls.includes('qq'));
});
test('五平台 LX 传参保留曲目编号、平台专属标识和可用音质', () => {
  const track = {
    ...song,
    albumId: '30',
    mediaMid: 'm',
    albumMid: 'b',
    songId: 12,
    copyrightId: 'cr',
    albumAudioId: 6,
  };
  const get = (key) =>
    musicInfo(key, '42', track, '320k', ['128k', '320k']).info.musicInfo;
  for (const k of ['wy', 'tx', 'kw', 'mg', 'kg']) {
    const x = get(k);
    assert.equal(x.albumId, '30');
    assert.equal(x.songmid, '42');
    assert.equal(x.interval, '03:40');
    assert.deepEqual(x.typeUrl, {});
    assert.equal(x._types['320k'].type, '320k');
  }
  assert.equal(get('kw').rid, '42');
  assert.equal(get('kg').hash, '42');
  assert.equal(get('kg').albumAudioId, 6);
  assert.equal(get('mg').copyrightId, 'cr');
  assert.equal(get('tx').songId, 12);
  assert.equal(get('tx').albumMid, 'b');
});
const file = '/**\n * @name Example\n * @version 1\n */\n';
test('QuickJS 兼容原版脚本信息、原始字节、压缩、AES、RSA和请求回调', async () => {
  const { publicKey } = generateKeyPairSync('rsa', { modulusLength: 1024 });
  const pem = publicKey.export({ type: 'spki', format: 'pem' });
  const script =
    file +
    `
  const {buffer:b,crypto:c,zlib:z}=window.lx.utils;
  lx.on(lx.EVENT_NAMES.request,async()=>{
    if(!lx.currentScriptInfo.rawScript.includes('@name Example')||typeof process!=='undefined')throw Error();
    const a=b.from('歌名');
    if(b.bufToString(await z.inflate(await z.deflate(a)))!=='歌名')throw Error();
    if(c.aesEncrypt(a,'aes-128-cbc',new Uint8Array(16),new Uint8Array(16)).length!==16)throw Error();
    if(c.rsaEncrypt(a,${JSON.stringify(pem)}).length!==128)throw Error();
    return new Promise((yes,no)=>lx.request('https://oiapi.net/',{},(err,res,body)=>{
      if(err||res.bytes!==3||res.statusMessage!=='OK'||b.bufToString(res.raw)!=='abc'||body!==123)no(Error());
      else yes('https://kw-er.kuwo.cn/a.mp3')
    }));
  });
  lx.send('inited',{sources:{kw:{type:'music',actions:['musicUrl'],qualitys:['128k']}}});
  `;
  const result = await runLX({
    script,
    meta: {},
    request,
    network: async () => ({
      bytes: 3,
      statusMessage: 'OK',
      body: 123,
      raw: 'YWJj',
    }),
  });
  assert.ok(result.endsWith('/a.mp3'));
});
async function setup({
  pl = 320000,
  failHigh = false,
  deny = false,
  count = 1,
  broken = false,
} = {}) {
  const calls = [],
    metadata = [];
  const pm = createLXPlugins({
    get: () => null,
    put: () => {},
    execute: async ({ request }) => {
      if (!request)
        return {
          wy: {
            actions: ['musicUrl'],
            qualitys: ['128k', '320k', 'flac', 'flac24bit'],
          },
        };
      const q = request.info.type;
      calls.push(q);
      if (broken) throw Error('not found');
      return (
        'https://m7.music.126.net/' +
        q +
        (q.startsWith('flac') ? '.flac' : '.mp3')
      );
    },
  });
  for (let i = 0; i < count; i++) {
    const { imported: id } = await pm.command({
      op: 'import',
      script: file + '//' + i,
    });
    await pm.command({ op: 'toggle', id, enabled: true });
  }
  const l = { br: 128000, size: 3200000 },
    h = { br: 320000, size: 8000000 },
    sq = { br: 800000, size: 20000000 },
    hr = { br: 1200000, size: 30000000 };
  const r = async (u, o) => {
    if (u.includes('music.163.com')) {
      metadata.push(u);
      if (u.includes('/v3/'))
        return Response.json({
          code: 200,
          privileges: [{ id: 42, st: 0, fee: deny ? 1 : 0, pl, playMaxbr: pl }],
          songs: [{ id: 42, fee: 0, l, h, sq, hr }],
        });
      return Response.json({
        songs: [
          {
            id: 42,
            name: '歌',
            artists: [{ name: '甲' }],
            album: { picUrl: 'https://p2.music.126.net/p.jpg' },
            fee: 0,
            status: 0,
            duration: 200000,
            lMusic: { bitrate: l.br, size: l.size },
          },
        ],
      });
    }
    const q = new URL(u).pathname.slice(1).split('.')[0];
    const size =
      failHigh && q !== '128k'
        ? 4096
        : { '128k': l, '320k': h, flac: sq, flac24bit: hr }[q].size;
    return new Response(q.startsWith('flac') ? 'fLaCsample' : 'ID3sample', {
      status: 206,
      headers: {
        'content-type': q.startsWith('flac') ? 'audio/flac' : 'audio/mpeg',
        'content-range': 'bytes 0-511/' + size,
        'access-control-allow-origin': '*',
      },
    });
  };
  const svc = createStreaming(r, () => {}, pm);
  return {
    pm,
    calls,
    metadata,
    check: () => svc.command({ op: 'check', key: 'lxwy', id: '42' }),
  };
}
test('按权限协商音质，偏好变更后缓存失效，插件不能获得下载权限', async () => {
  for (const [pl, expected] of [
    [128000, '128k'],
    [320000, '320k'],
    [999000, 'flac'],
    [1999000, 'flac24bit'],
  ]) {
    const { pm, check } = await setup({ pl });
    assert.equal((await check()).track.quality, '128k');
    await pm.command({ op: 'quality', value: 'flac24bit' });
    const { track } = await check();
    assert.equal(track.quality, expected);
    assert.equal(track.downloadBytes, undefined);
  }
});
test('高音质校验失败回退标准档，受限歌曲不向插件发送请求', async () => {
  const { pm, check, calls } = await setup({ pl: 999000, failHigh: true });
  await pm.command({ op: 'quality', value: 'flac' });
  assert.equal((await check()).track.quality, '128k');
  assert.deepEqual(calls, ['flac', '320k', '128k']);
  const blocked = await setup({ deny: true });
  await assert.rejects(blocked.check());
  assert.deepEqual(blocked.calls, []);
});
test('多个插件并发只读取一次详情和权限', async () => {
  const { check, calls, metadata } = await setup({ count: 4, broken: true });
  await assert.rejects(check());
  assert.equal(calls.length, 4);
  assert.equal(metadata.length, 2);
});
