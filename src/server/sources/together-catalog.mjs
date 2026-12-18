import { qqData, qqLookup } from './together-api.mjs';
import { onlineRecord } from '../../shared/library/collections.mjs';
const api = 'https://music.163.com/api/';
const str = (v) =>
  typeof v === 'string'
    ? v
        .replace(/<\/?em>/gi, '')
        .replace(/&amp;|\\+u0026/gi, '&')
        .trim()
        .slice(0, 200)
    : '';
const pic = (url) =>
  typeof url === 'string' &&
  /^https?:\/\/(?:[\w-]+\.music\.126\.net|y\.gtimg\.cn|qpic\.y\.qq\.com|imge\.kugou\.com)\//i.test(
    url,
  )
    ? url.replace(/^http:/, 'https:').replace('{size}', '300')
    : '';
const digits = (v) => /^[1-9]\d{0,14}$/.test(String(v));
const mid = (v) => /^[a-zA-Z0-9]{14}$/.test(String(v));
function bad(message = '检索参数无效', status = 400) {
  throw Object.assign(Error(message), { status });
}
function card(key, op, id, name, cover, by, count, date) {
  if (!(key === 'qq' && op !== 'list' ? mid(id) : digits(id)) || !str(name))
    return null;
  return {
    key,
    op,
    id: String(id),
    name: str(name),
    cover: pic(cover),
    by: str(by),
    count: Math.max(0, Number(count) || 0),
    date: str(date).slice(0, 10),
  };
}
const dateOf = (n) =>
  Number(n) > 0 && Number(n) < 1e14
    ? new Date(Number(n)).toISOString().slice(0, 10)
    : '';
const ncmAlbum = (a) =>
  card(
    'netease',
    'album',
    a.id,
    a.name,
    a.picUrl || a.blurPicUrl,
    a.artist?.name || a.artists?.[0]?.name,
    a.size,
    dateOf(a.publishTime),
  );
const ncmList = (a) =>
  card(
    'netease',
    'list',
    a.id,
    a.name,
    a.coverImgUrl || a.picUrl,
    a.creator?.nickname,
    a.trackCount,
  );
const qqPic = (id, kind = '002') =>
  mid(id)
    ? 'https://y.gtimg.cn/music/photo_new/T' +
      kind +
      'R300x300M000' +
      id +
      '.jpg'
    : '';
const qqAlbum = (a) =>
  card(
    'qq',
    'album',
    a.albumMID,
    a.albumName,
    a.albumPic || qqPic(a.albumMID),
    a.singerName,
    a.song_count,
    a.publicTime || a.pubTime,
  );
const unique = (rows) => [
  ...new Map(rows.filter(Boolean).map((t) => [t.id, t])).values(),
];
const radar = [
  '3136952023',
  '8402996200',
  '5320167908',
  '5327906368',
  '5362359247',
  '5300458264',
  '5341776086',
];
const qqSong = (s) => {
  const t = onlineRecord({
    online: true,
    key: 'qq',
    id: 'qq-' + s.mid,
    sourceId: s.mid,
    playerId: String(s.id),
    title: str(s.title || s.name),
    artist: s.singer?.map((a) => str(a.name)).join('、'),
    album: s.album?.name,
    duration: Number(s.interval) || 0,
    cover: qqPic(s.album?.mid),
  });
  return t && { ...t, artistRef: s.singer?.[0]?.mid, albumRef: s.album?.mid };
};
const kgSong = (a, album, id) => {
  const hash = String(a.hash || a.HASH).toUpperCase();
  const parts = str(a.songname).split(' - ');
  const artist =
    a.singername || a.author_name || (parts.length > 1 ? parts.shift() : '');
  return onlineRecord({
    online: true,
    key: 'kugou',
    id: 'kg-' + hash,
    sourceId: hash,
    title: a.audio_name || parts.join(' - '),
    artist,
    album: a.album_name || album,
    albumId: String(a.album_id || id || ''),
    duration: Math.round((a.timelength || a.duration || 0) / 1000),
  });
};
export function buildDirectory({
  read,
  fetcher,
  cloudSong,
  detail,
  importList,
}) {
  async function search(key, category, term, page) {
    const q = encodeURIComponent(term);
    if (
      !['artist', 'album', 'list'].includes(category) ||
      !term.trim() ||
      term.length > 120
    )
      bad();
    if (key === 'qq') {
      const { rows, more } = await qqLookup(fetcher, term, page + 1, category);
      const mapper = {
        artist: (t) =>
          card(
            key,
            'artist',
            t.singerMID,
            t.singerName,
            t.singerPic || qqPic(t.singerMID, '001'),
            '',
            t.songNum,
          ),
        album: qqAlbum,
        list: (t) =>
          card(
            key,
            'list',
            t.dissid,
            t.dissname,
            t.imgurl,
            t.creator?.name,
            t.song_count || t.songnum,
          ),
      }[category];
      return { items: unique(rows.map(mapper)), more };
    }
    if (key === 'kugou' && category !== 'artist') {
      const name = category === 'album' ? 'album' : 'special';
      const data = await read(
        'https://songsearch.kugou.com/' +
          name +
          '_search?keyword=' +
          q +
          '&page=' +
          (page + 1) +
          '&pagesize=20&format=json',
      );
      const rows = data.data?.lists;
      if (!Array.isArray(rows)) bad('酷狗目录暂不可用', 502);
      return {
        items: unique(
          rows.map((t) =>
            card(
              key,
              category,
              t.albumid || t.specialid,
              t.albumname || t.specialname,
              t.img,
              t.singer || t.nickname,
              t.songcount || t.song_count,
              t.publish_time,
            ),
          ),
        ),
        more: data.data.total > (page + 1) * 20,
      };
    }
    if (key !== 'netease') bad();
    const [type, field, mapper] = {
      artist: [
        100,
        'artist',
        (t) =>
          card(
            key,
            'artist',
            t.id,
            t.name,
            t.picUrl || t.img1v1Url,
            '',
            t.musicSize,
          ),
      ],
      album: [10, 'album', ncmAlbum],
      list: [1000, 'playlist', ncmList],
    }[category];
    const d = await read(
      api +
        'cloudsearch/pc?s=' +
        q +
        '&type=' +
        type +
        '&limit=20&offset=' +
        page * 20,
    );
    if (d.code !== 200 || !d.result) bad('网易云目录暂不可用', 502);
    const rows = d.result[field + 's'] || [];
    return {
      items: unique(rows.map(mapper)),
      more:
        (d.result[field + 'Count'] ?? rows.length) > (page + 1) * 20 ||
        (!d.result[field + 'Count'] && rows.length === 20),
    };
  }
  async function personal() {
    // Use only the user's NetEase daily recommendations, never local/DAV metadata.
    const daily = await importList({ op: 'daily' });
    const artists = [
      ...new Set(
        daily.songs.map((t) => t.artist.split(/[、&,]/)[0]).filter(Boolean),
      ),
    ].slice(0, 4);
    const matches = await Promise.allSettled(
      artists.map((name) => search('netease', 'list', name, 0)),
    );
    const lists = matches.map((v, i) =>
      v.status === 'fulfilled'
        ? v.value.items.slice(0, 4).map((t) => ({ ...t, why: artists[i] }))
        : [],
    );
    const items = unique(
      [0, 1, 2, 3].flatMap((i) => lists.map((list) => list[i])),
    ).slice(0, 12);
    if (!items.length) bad('暂未匹配到个性歌单，请稍后重试', 502);
    return { items };
  }
  return async function directory({
    op,
    key = 'netease',
    category,
    id,
    name,
    term,
    page = 0,
  }) {
    if (!Number.isInteger(page) || page < 0 || page >= 500) bad();
    if (op === 'directory') {
      if (typeof term !== 'string' || !term.isWellFormed() || page >= 20) bad();
      const d = await search(key, category, term, page);
      return { ...d, more: page < 19 && d.more && !!d.items.length };
    }
    if (op === 'picks') return personal();
    if (op === 'radar') {
      const rows = await Promise.allSettled(
        radar.map((id) =>
          read(api + 'playlist/detail?id=' + id).then((d) => ncmList(d.result)),
        ),
      );
      const items = unique(rows.map((d) => d.value));
      if (!items.length) bad('雷达歌单暂不可用', 502);
      return { items };
    }
    if (op === 'releases') {
      const d = await read(
        api + 'album/new?area=ALL&limit=18&offset=' + page * 18 + '&total=true',
      );
      return {
        items: unique(d.albums.map(ncmAlbum)),
        more: d.total > (page + 1) * 18,
      };
    }
    if (op === 'trending') {
      const d = await read(api + 'playlist/detail?id=3778678');
      const tally = new Map();
      for (const [i, t] of d.result.tracks.entries()) {
        const a = ncmAlbum(t.album);
        if (!a) continue;
        const old = tally.get(a.id) || { ...a, score: 0 };
        old.score += 1 / (i + 10);
        tally.set(a.id, old);
      }
      return {
        items: [...tally.values()]
          .sort((a, b) => b.score - a.score)
          .slice(0, 18),
      };
    }
    if (op === 'newSongs') {
      const d = await read(api + 'v1/discovery/new/songs?areaId=0&limit=100');
      return detail('新歌速递', d.data.map(cloudSong));
    }
    if (
      typeof id !== 'string' ||
      !(key === 'qq' && op !== 'list' ? mid(id) : digits(id))
    )
      bad();
    if (key === 'netease') {
      if (op === 'artistSongs') {
        const d = await read(
          api +
            'v1/artist/songs?id=' +
            id +
            '&limit=40&offset=' +
            page * 40 +
            '&order=hot&private_cloud=true',
        );
        return detail(name, d.songs.map(cloudSong), {
          total: d.total,
          more: !!d.more,
          step: 40,
        });
      }
      if (op === 'artistAlbums') {
        const d = await read(
          api + 'artist/albums/' + id + '?limit=18&offset=' + page * 18,
        );
        return { items: unique(d.hotAlbums.map(ncmAlbum)), more: !!d.more };
      }
    }
    if (key === 'qq') {
      if (op === 'artistAlbums') {
        const d = await read(
          'https://c.y.qq.com/v8/fcg-bin/fcg_v8_singer_album.fcg?singermid=' +
            id +
            '&order=time&begin=' +
            page * 18 +
            '&num=18&format=json',
        );
        return {
          items: unique(d.data.list.map(qqAlbum)),
          more: d.data.total > (page + 1) * 18,
        };
      }
      if (op === 'artist' || op === 'artistSongs') {
        if (!str(name)) bad();
        const d = await qqLookup(fetcher, str(name), page + 1, 'song');
        const rows = d.rows.filter((s) => s.singer?.some((a) => a.mid === id));
        return detail(name, rows.map(qqSong), {
          cover: qqPic(id, '001'),
          more: op === 'artistSongs' && d.more,
          step: 20,
          intro: 'QQ 音乐 · 按歌手编号筛选搜索结果',
        });
      }
      if (op === 'album') {
        const d = await qqData(
          fetcher,
          'music.musichallAlbum.AlbumSongList',
          'GetAlbumSongList',
          { albumMid: id, begin: page * 50, num: 50, order: 2 },
        );
        const rows = d.songList
          .map((t) => t.songInfo)
          .filter((t) => t?.album?.mid === id);
        return detail(rows[0]?.album.name || name, rows.map(qqSong), {
          intro: rows[0]?.singer?.map((a) => a.name).join('、'),
          total: d.totalNum,
          more: d.totalNum > (page + 1) * 50,
          step: 50,
          cover: qqPic(id),
        });
      }
      if (op === 'list') {
        const d = await read(
          'https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg?type=1&json=1&utf8=1&onlysong=0&new_format=1&disstid=' +
            id +
            '&format=json',
        );
        const l = d.cdlist?.[0];
        if (!l || String(l.disstid) !== id) bad('歌单暂未公开', 422);
        return detail(l.dissname || name, l.songlist.map(qqSong), {
          total: l.songnum,
        });
      }
    }
    if (key === 'kugou' && op === 'list') {
      const t = await read(
        'https://www.kugou.com/yy/special/single/' + id + '.html',
        true,
      );
      const list = JSON.parse(
        t.match(/var data\s*=\s*(\[.*\])\s*[,;]?\s*$/m)?.[1] || '[]',
      );
      return detail(
        name,
        list.map((x) => kgSong(x)),
      );
    }
    if (key === 'kugou' && op === 'album') {
      const d = await read(
        'https://m.kugou.com/app/i/getablum.php?type=1&ablumid=' +
          id +
          '&pagesize=50&page=' +
          (page + 1),
      );
      return detail(
        name,
        d.list.map((s) => kgSong(s, name, id)),
        {
          total: d.songcount,
          more: d.songcount > (page + 1) * 50,
          step: 50,
          intro: str(d.singer),
          cover: pic(d.img400),
        },
      );
    }
    bad();
  };
}
