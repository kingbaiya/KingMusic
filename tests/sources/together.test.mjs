import test from 'node:test';
import assert from 'node:assert/strict';
import { createBuiltinSearch, qqPage } from '../../src/server/sources/music-search.mjs';
import { createExplore } from '../../src/server/sources/explore.mjs';
import { searchQuery } from '../../src/client/state/queries.mjs';
import {
  getStreamUrlCacheTtl,
  isStreamUrlExpired,
} from '../../vendor/music-together/streamUrlLifetime.mjs';
import { bestDistinct, matchScore } from '../../src/shared/library/listening.mjs';
import { parseTiming, createTimings, localTiming } from '../../src/server/library/word-lyrics.mjs';
import { qualityPlan } from '../../src/server/sources/quality-policy.mjs';
import { publicPlayback } from '../../src/server/sources/streaming.mjs';
import { lyricTimeline } from '../../src/shared/playback/player-state.mjs';
import { tmpdir } from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';
const s = {
  id: 445,
  mid: '0027oMO61wWi55',
  name: '发如雪',
  interval: 299,
  singer: [{ name: '周杰伦' }],
  album: { name: '十一月的萧邦' },
};
const reply = (body, meta) =>
  Response.json({ code: 0, req: { code: 0, data: { body, meta } } });
test('QQ 桌面搜索使用独立页码、完整信息、去重、请求合并，无账号字段', async () => {
  let n = 0;
  const search = createBuiltinSearch(async (url, opt) => {
    n++;
    assert.equal(new URL(url).hostname, 'u.y.qq.com');
    const body = JSON.parse(opt.body);
    assert.equal(body.req.param.page_num, 2);
    assert.equal(body.req.param.search_type, 0);
    assert.equal(opt.headers.Cookie, undefined);
    assert.equal(body.req.param.query, '周杰伦');
    return reply(
      { song: { list: [s, s, { mid: '' }] } },
      { curpage: 2, nextpage: 3 },
    );
  });
  const q = { term: '周杰伦', key: 'qq', page: 2 };
  const [x, y] = await Promise.all([search(q), search(q)]);
  assert.equal(x, y);
  assert.equal(n, 1);
  assert.equal(x.rows.length, 1);
  assert.equal(x.rows[0].duration, 299);
  assert.equal(x.rows[0].playerId, '445');
  assert.equal(
    searchQuery(() => {}, '周杰伦', 'qq').getNextPageParam(x, [x], 2),
    3,
  );
  assert.equal(
    searchQuery(() => {}, '周杰伦', 'qq').getNextPageParam(x, [x, x], 3),
    undefined,
  );
  await assert.rejects(search({ ...q, page: 21 }));
});
test('QQ 短暂网关故障会重试，搜索建议不会占用完整结果缓存', async () => {
  let calls = 0;
  const q = { key: 'qq', term: '发如雪' };
  const search = createBuiltinSearch(async (url) => {
    if (!url.includes('u.y.qq.com'))
      return Response.json({
        code: 0,
        data: { song: { count: 0, itemlist: [] } },
      });
    calls++;
    if (calls === 1) return new Response('', { status: 503 });
    if (calls === 2) return Response.json({ code: 403 });
    return reply({ song: { list: [s] } }, { curpage: 1 });
  });
  const fallback = await search(q);
  assert.equal(calls, 2);
  assert.ok(fallback.suggestions);
  assert.equal(
    searchQuery(() => {}, q.term, q.key).staleTime({
      state: { data: { pages: [fallback] } },
    }),
    0,
  );
  assert.equal((await search(q)).rows[0].id, s.mid);
  assert.equal(calls, 3);
});
test('QQ 第一页连接故障只回退到搜索建议，分页不会重复返回第一页', async () => {
  let suggestions = 0;
  const lookup = async (u) => {
    if (u.includes('u.y.qq.com')) throw Error();
    suggestions++;
    return Response.json({
      code: 0,
      data: {
        song: {
          count: 1,
          itemlist: [{ name: '歌名', singer: '歌手', mid: s.mid }],
        },
      },
    });
  };
  const first = await createBuiltinSearch(lookup)({ key: 'qq', term: '歌名' });
  assert.ok(first.suggestions);
  assert.equal(first.more, false);
  await assert.rejects(
    createBuiltinSearch(lookup)({ key: 'qq', term: '歌名', page: 2 }),
  );
  assert.equal(suggestions, 1);
});
test('跨平台评分不自动接受近似并列、时长异常或现场版', () => {
  const a = { title: '坏女孩', artist: '徐良、小凌', duration: 246 };
  const b = { ...a, artist: '小凌 & 徐良', duration: 244 };
  assert.equal(matchScore(a, b), 1);
  assert.equal(bestDistinct(a, [b, { ...b, duration: 247 }]), null);
  assert.equal(bestDistinct(a, [{ ...b, title: '坏女孩 (Live)' }]), null);
  assert.equal(bestDistinct(a, [{ ...b, duration: 266 }]), null);
  assert.equal(bestDistinct(a, [{ ...a, artist: '其他' }, b]), b);
});
test('过期时间按东八区计算，提前三十秒刷新，只信任网易云 CDN', () => {
  const url = 'https://m7.music.126.net/20261215120000/foo.mp3';
  const now = Date.parse('2026-12-15T03:59:00Z');
  assert.equal(getStreamUrlCacheTtl('netease', url, now), 30000);
  assert.equal(isStreamUrlExpired('netease', url, now + 30000), true);
  assert.equal(
    isStreamUrlExpired(
      'netease',
      url.replace('.net/', '.net.example/'),
      now + 60000,
    ),
    false,
  );
});
test('音质梯度受偏好、插件声明和文件规格共同约束', () => {
  const sizes = { flac: 1, '320k': 1, '192k': 2, '128k': 1 };
  assert.deepEqual(
    qualityPlan('auto', ['320k', '128k', '192k', 'flac24bit'], sizes),
    ['320k', '192k', '128k'],
  );
  assert.deepEqual(qualityPlan('192k', ['320k', '128k'], sizes), ['128k']);
});
test('完整音频验证排除试听链接并从 320 降到 192，拒绝付费作品', async () => {
  const song = {
    fee: 0,
    status: 0,
    duration: 200000,
    artists: [{ name: '歌手' }],
    lMusic: { bitrate: 128000, size: 3200000 },
  };
  const tried = [];
  const mock = async (url) => {
    if (url.includes('v3/song/detail'))
      return Response.json({
        code: 200,
        privileges: [{ id: 1, pl: 320000, playMaxbr: 320000, st: 0, fee: 0 }],
        songs: [
          {
            id: 1,
            fee: 0,
            l: { br: 128000, size: 3200000 },
            m: { br: 192000, size: 4800000 },
            h: { br: 320000, size: 8000000 },
          },
        ],
      });
    if (url.includes('/player/url')) {
      const br = +new URL(url).searchParams.get('br');
      tried.push(br);
      return Response.json({
        code: 200,
        data: [
          {
            id: 1,
            code: 200,
            fee: 0,
            url: 'https://m7.music.126.net/t.mp3',
            size: br === 320000 ? 8000000 : 4800000,
            freeTrialInfo: br === 320000 ? {} : null,
          },
        ],
      });
    }
    return new Response(Buffer.from('ID3'), {
      status: 206,
      headers: {
        'Content-Range': 'bytes 0-511/4800000',
        'Content-Type': 'audio/mpeg',
        'Access-Control-Allow-Origin': '*',
      },
    });
  };
  assert.equal((await publicPlayback(mock, '1', song, 'auto')).quality, '192k');
  await assert.rejects(publicPlayback(mock, '1', { ...song, fee: 1 }, 'auto'));
  assert.deepEqual(tried, [320000, 192000]);
});
const yrc = '[1000,1000](1000,400,0)你(1400,600,0)好';
test('YRC 与明文 KRC 的真实时间轴直接交给 AMLL', async () => {
  for (const [format, raw] of [
    ['yrc', yrc],
    ['krc', '[1000,1000]<0,400,0>你<400,600,0>好'],
  ]) {
    const d = await parseTiming(format, Buffer.from(raw));
    assert.equal(d.lines[0].time, 1);
    assert.equal(lyricTimeline(d.lines, 5, true)[0].words[1].startTime, 1400);
  }
});
test('TTML 读取同名文件，拒绝 DTD 和非白名单跳转，绝不将本地 ID 发送到在线平台', async (t) => {
  const dir = await fs.mkdtemp(path.join(tmpdir(), 'km-timing-')),
    file = path.join(dir, '你好.ttml');
  t.after(async () => {
    await fs.unlink(file);
    await fs.rmdir(dir);
  });
  await fs.writeFile(
    file,
    '<tt xmlns="http://www.w3.org/ns/ttml"><body><div><p begin="1s" end="2s"><span begin="1s" end="1.4s">你</span><span begin="1.4s" end="2s">好</span></p></div></body></tt>',
  );
  const d = await localTiming(path.join(dir, '你好.mp3'));
  assert.equal(d?.lines[0].text, '你好');
  assert.equal(
    await parseTiming('ttml', Buffer.from('<!DOCTYPE x><x/>')),
    null,
  );
  let calls = 0;
  const timed = createTimings(async () => {
    calls++;
    return Response.redirect('https://example.com/redirect');
  });
  assert.equal(await timed('ttml', 'dav-991'), null);
  assert.equal(calls, 0);
  assert.equal(await timed('ttml', 'net-1'), null);
  assert.equal(calls, 1);
});
test('独立目录按歌手、专辑和歌单分类分页，仅返回展示字段', async () => {
  const urls = [];
  const api = createExplore(null, async (url) => {
    urls.push(url);
    const field = { 100: 'artist', 10: 'album', 1000: 'playlist' }[
      new URL(url).searchParams.get('type')
    ];
    return Response.json({
      code: 200,
      result: {
        [field + 's']: [{ id: 1, name: '周杰伦', extra: 'hidden' }],
        [field + 'Count']: 50,
      },
    });
  });
  for (const category of ['artist', 'album', 'list']) {
    const result = await api({
      op: 'directory',
      category,
      key: 'netease',
      term: '周杰伦',
      page: 1,
    });
    assert.equal(result.items[0].op, category);
    assert.ok(result.more);
    assert.equal(result.items[0].extra, undefined);
  }
  assert.ok(urls.every((u) => u.includes('offset=20')));
  await assert.rejects(
    api({ op: 'directory', category: 'album', key: 'other', term: 'x' }),
  );
  await assert.rejects(api({ op: 'artistAlbums', id: '../2' }));
});
test('个性化歌单仅使用每日推荐的歌手，合并重复歌单，不混入本地曲库', async () => {
  const api = createExplore(
    async () => ({ songs: [{ artist: '甲' }, { artist: '乙' }] }),
    async (url) => {
      const k = new URL(url).searchParams.get('s');
      return Response.json({
        code: 200,
        result: {
          playlists: [
            { id: 1, name: '歌单' },
            { id: k === '甲' ? 2 : 3, name: k },
          ],
        },
      });
    },
  );
  assert.equal((await api({ op: 'picks' })).items.length, 3);
});
