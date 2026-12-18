import { createTencentSign } from '../../../vendor/music-together/tencentAuthService.mjs';

export async function payload(r, max = 4 * 1024 * 1024) {
  if (!r.ok || !r.body || Number(r.headers.get('content-length')) > max) {
    await r.body?.cancel();
    throw Object.assign(Error('平台请求失败'), { statusCode: r.status });
  }
  let n = 0;
  const buffers = [];
  for await (const b of r.body) {
    if ((n += b.length) > max) throw Error('返回内容过大');
    buffers.push(b);
  }
  return Buffer.concat(buffers);
}
// Music Together desktop search transport. Only anonymous public catalog calls.
export async function qqData(request, module, method, param) {
  const data = { comm: { ct: 19, cv: 2201 }, req: { module, method, param } };
  const r = await request(
    'https://u.y.qq.com/cgi-bin/musics.fcg?sign=' + createTencentSign(data),
    {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(6200),
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': 'Mozilla/5.0',
        Referer: 'https://y.qq.com/',
      },
      body: JSON.stringify(data),
    },
  );
  const json = JSON.parse((await payload(r)).toString('utf8'));
  if (json.code !== 0 || json.req?.code !== 0 || !json.req.data)
    throw Error('QQ 音乐请求未成功');
  return json.req.data;
}
export async function qqLookup(request, term, page, kind) {
  const search_type = { song: 0, artist: 1, album: 2, list: 3 }[kind];
  const data = await qqData(
    request,
    'music.search.SearchCgiService',
    'DoSearchForQQMusicDesktop',
    { num_per_page: 20, page_num: page, search_type, query: term, grp: 1 },
  );
  const rows =
    data.body?.[
      { song: 'song', artist: 'singer', album: 'album', list: 'songlist' }[kind]
    ]?.list;
  if (!Array.isArray(rows) || Number(data.meta?.curpage || page) !== page)
    throw Error('QQ 音乐未返回当前页');
  return {
    rows,
    more:
      rows.length > 0 &&
      (data.meta?.nextpage != null
        ? Number(data.meta.nextpage) > page
        : Number(data.meta?.sum) > page * 20 || rows.length === 20),
  };
}
