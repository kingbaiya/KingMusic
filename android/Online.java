package app.kingmusic.player;

import java.io.*;
import java.net.*;
import java.nio.charset.*;
import java.util.*;
import java.util.regex.*;
import org.json.*;

final class Online {
  static final String[] NAMES = {"网易云", "QQ 音乐", "酷狗", "酷我", "咪咕"};

  static final class Item {
    final int source, seconds;
    final String id, title, artist;

    Item(int s, String i, String t, String a, int d) {
      source = s;
      id = i;
      title = t.trim();
      artist = a.trim();
      seconds = d;
    }

    String picture = "";

    Item photo(JSONObject row) {
      JSONObject album = row.optJSONObject("album");
      if (album == null) album = row.optJSONObject("al");
      String url = album == null ? "" : album.optString("picUrl");
      if (url.isEmpty())
        url = row.optString("cover", row.optString("picUrl", row.optString("Image")));
      if (url.isEmpty() && source == 1 && row.optString("albummid").matches("[A-Za-z0-9]{5,40}"))
        url =
            "https://y.gtimg.cn/music/photo_new/T002R300x300M000"
                + row.optString("albummid")
                + ".jpg";
      if (url.length() > 1500) return this;
      try {
        url =
            checked(
                url.replace("{size}", "400"),
                "p[0-9]+\\.music\\.126\\.net|y\\.gtimg\\.cn|imge\\.kugou\\.com|d\\.musicapp\\.migu\\.cn");
        picture =
            url.contains("music.126.net/") && !url.contains("?") ? url + "?param=400y400" : url;
      } catch (Exception ignored) {
      }
      return this;
    }

    String key() {
      return "km:" + source + ":" + id;
    }

    static Item from(String key, String title, String artist, int seconds) {
      if (!key.matches("km:[0-4]:[A-Za-z0-9_-]{1,64}")) return null;
      return new Item(key.charAt(3) - '0', key.substring(5), title, artist, seconds);
    }
  }

  static String encode(String q) throws Exception {
    return URLEncoder.encode(q, "UTF-8").replace("+", "%20");
  }

  static void require(boolean b) throws IOException {
    if (!b) throw new IOException("该来源暂未提供可播放的完整版本");
  }

  static String clean(String s) {
    return s.replaceAll("<[^>]{1,100}>", "")
        .replace("&amp;", "&")
        .replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("\\u0026", "&")
        .replace("&nbsp;", " ")
        .trim();
  }

  static HttpURLConnection connect(String address) throws Exception {
    URL u = new URL(address);
    require("https".equals(u.getProtocol()));
    HttpURLConnection h = (HttpURLConnection) u.openConnection();
    h.setInstanceFollowRedirects(false);
    h.setConnectTimeout(5500);
    h.setReadTimeout(7000);
    h.setRequestProperty("Accept", "application/json, text/plain, */*");
    h.setRequestProperty("User-Agent", "KingMusic/0.2 (Android)");
    return h;
  }

  static byte[] read(InputStream stream, int cap) throws IOException {
    try (InputStream in = stream;
        ByteArrayOutputStream out = new ByteArrayOutputStream()) {
      byte[] buf = new byte[8192];
      int n;
      while ((n = in.read(buf)) != -1) {
        if (out.size() + n > cap) throw new IOException("文件过大");
        out.write(buf, 0, n);
      }
      return out.toByteArray();
    }
  }

  static String get(String u) throws Exception {
    HttpURLConnection h = connect(u);
    try {
      require(h.getResponseCode() == 200);
      return new String(read(h.getInputStream(), 2500000), StandardCharsets.UTF_8);
    } finally {
      h.disconnect();
    }
  }

  static String location(String u) throws Exception {
    HttpURLConnection h = connect(u);
    try {
      int code = h.getResponseCode();
      require(code == 302 || code == 301 || code == 307 || code == 308);
      return h.getHeaderField("Location");
    } finally {
      h.disconnect();
    }
  }

  static String names(JSONArray a) {
    if (a == null) return "";
    ArrayList<String> names = new ArrayList<>();
    for (int i = 0; i < a.length(); i++) {
      JSONObject o = a.optJSONObject(i);
      if (o != null) names.add(o.optString("name", o.optString("singerName", "")));
    }
    return String.join("、", names);
  }

  static ArrayList<Item> search(int source, String term) throws Exception {
    String q = encode(term.trim());
    String[] urls = {
      "https://music.163.com/api/search/get/web?s=" + q + "&type=1&offset=0&limit=20",
      "https://c.y.qq.com/splcloud/fcgi-bin/smartbox_new.fcg?key=" + q + "&format=json",
      "https://songsearch.kugou.com/song_search_v2?keyword="
          + q
          + "&page=1&pagesize=20&platform=WebFilter&format=json",
      "https://search.kuwo.cn/r.s?all="
          + q
          + "&ft=music&client=kt&cluster=0&pn=0&rn=20&rformat=json&encoding=utf8&vipver=1&correct=1&strategy=2012&issubtitle=1&ver=mbox",
      "https://app.u.nf.migu.cn/pc/resource/song/item/search/v1.0?text="
          + q
          + "&pageNo=1&pageSize=20"
    };
    String raw = get(urls[source]);
    return decode(source, raw);
  }

  static ArrayList<Item> decode(int source, String raw) throws Exception {
    JSONObject body =
        raw.trim().startsWith("[")
            ? new JSONObject().put("songList", new JSONArray(raw))
            : new JSONObject(raw);
    JSONArray a;
    switch (source) {
      case 0:
        require(body.optInt("code") == 200);
        a = body.getJSONObject("result").optJSONArray("songs");
        break;
      case 1:
        require(body.getInt("code") == 0);
        a = body.getJSONObject("data").getJSONObject("song").optJSONArray("itemlist");
        break;
      case 2:
        require(body.getInt("status") == 1);
        a = body.getJSONObject("data").optJSONArray("lists");
        break;
      case 3:
        a = body.getJSONArray("abslist");
        break;
      default:
        a = body.optJSONArray("songList");
        if (a == null && body.has("data")) a = body.getJSONObject("data").optJSONArray("songList");
        if (a == null) a = body.getJSONObject("songResultData").getJSONArray("result");
    }
    ArrayList<Item> out = new ArrayList<>();
    Set<String> ids = new HashSet<>();
    if (a == null) return out;
    for (int k = 0; k < Math.min(a.length(), 20); k++) {
      JSONObject x = a.optJSONObject(k);
      if (x == null) continue;
      String id, t, artist;
      int d;
      switch (source) {
        case 0:
          id = x.optString("id");
          t = x.optString("name");
          artist = names(x.optJSONArray(x.has("artists") ? "artists" : "ar"));
          d = x.optInt("duration", x.optInt("dt")) / 1000;
          break;
        case 1:
          id = x.optString("mid");
          t = x.optString("name");
          artist = x.optString("singer");
          d = 0;
          break;
        case 2:
          id = x.optString("FileHash", x.optString("Hash")).toUpperCase(Locale.ROOT);
          t = x.optString("SongName");
          artist = x.optString("SingerName");
          d = x.optInt("Duration");
          break;
        case 3:
          id = x.optString("MUSICRID").replaceFirst("^MUSIC_", "");
          t = x.optString("SONGNAME", x.optString("NAME"));
          artist = x.optString("ARTIST");
          d = x.optInt("DURATION");
          break;
        default:
          id = x.optString("contentId", x.optString("songId"));
          t = x.optString("songName");
          artist = names(x.optJSONArray("singerList"));
          if (artist.isEmpty()) artist = x.optString("singer");
          d = x.optInt("duration");
      }
      t = clean(t);
      artist = clean(artist);
      if (id.matches("[A-Za-z0-9_-]{1,64}")
          && !id.equals("null")
          && !t.isEmpty()
          && !artist.isEmpty()
          && ids.add(id)) out.add(new Item(source, id, t, artist, d).photo(x));
    }
    return out;
  }

  static String checked(String url, String hosts) throws Exception {
    require(url != null);
    URI u = URI.create(url.replaceFirst("^http://", "https://"));
    require(
        "https".equals(u.getScheme())
            && u.getUserInfo() == null
            && u.getPort() == -1
            && u.getHost() != null
            && u.getHost().matches(hosts));
    return u.toASCIIString();
  }

  static String resolve(Item i) throws Exception {
    String id = i.id;
    require(id.matches("[A-Za-z0-9_-]{1,64}"));
    switch (i.source) {
      case 0:
        {
          require(id.matches("[0-9]+"));
          JSONObject row =
              new JSONObject(get("https://music.163.com/api/song/detail/?ids=%5B" + id + "%5D"))
                  .getJSONArray("songs")
                  .getJSONObject(0);
          require(
              id.equals(row.optString("id"))
                  && (row.getInt("fee") == 0 || row.getInt("fee") == 8)
                  && row.getInt("status") >= 0
                  && row.isNull("noCopyrightRcmd"));
          return checked(
              location("https://music.163.com/song/media/outer/url?id=" + id + ".mp3"),
              "[a-zA-Z0-9-]+\\.music\\.126\\.net");
        }
      case 1:
        {
          JSONObject info =
              new JSONObject()
                  .put("module", "music.pf_song_detail_svr")
                  .put("method", "get_song_detail_yqq")
                  .put("param", new JSONObject().put("song_mid", id));
          JSONObject payload =
              new JSONObject()
                  .put("comm", new JSONObject("{\"ct\":24,\"cv\":0,\"format\":\"json\",\"uin\":0}"))
                  .put("info", info);
          JSONObject song =
              new JSONObject(
                      get(
                          "https://u.y.qq.com/cgi-bin/musicu.fcg?data="
                              + encode(payload.toString())))
                  .getJSONObject("info")
                  .getJSONObject("data")
                  .getJSONObject("track_info");
          JSONObject file = song.getJSONObject("file");
          require(
              id.equals(song.getString("mid"))
                  && song.getInt("status") == 0
                  && song.getJSONObject("pay").getInt("pay_play") == 0
                  && file.getInt("size_try") == 0);
          JSONObject data =
              new JSONObject(
                  get("https://api.xunhuisi.store/API/QQMusic/Song.php?mid=" + id + "&type=json"));
          require(
              data.getInt("code") == 200
                  && ("https://y.qq.com/n/ryqq/songDetail/" + id).equals(data.getString("link")));
          String url =
              checked(data.getString("music_url"), "[a-z0-9-]+\\.stream\\.qqmusic\\.qq\\.com");
          require(
              URI.create(url)
                  .getPath()
                  .matches("/C[46]00" + Pattern.quote(file.getString("media_mid")) + "\\.m4a"));
          return url;
        }
      case 2:
        {
          JSONObject s =
              new JSONObject(
                  get("https://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=" + id));
          require(
              id.equalsIgnoreCase(s.getString("hash"))
                  && s.getInt("status") == 1
                  && s.getInt("errcode") == 0
                  && s.getInt("pay_type") == 0
                  && s.getInt("privilege") == 0
                  && s.getInt("128privilege") == 0
                  && s.getInt("fail_process") == 0
                  && s.getInt("bitRate") == 128);
          return checked(s.getString("url"), "sharefs\\.kugou\\.com");
        }
      case 3:
        {
          JSONObject s =
              new JSONObject(
                      get(
                          "https://search.kuwo.cn/r.s?ft=music&rid=MUSIC_"
                              + id
                              + "&rformat=json&encoding=utf8&vipver=1&rn=1&pn=0&client=kt"))
                  .getJSONArray("abslist")
                  .getJSONObject(0);
          JSONObject pay = s.getJSONObject("payInfo");
          require(
              ("MUSIC_" + id).equals(s.getString("MUSICRID"))
                  && s.getInt("ONLINE") == 1
                  && pay.getInt("listen_fragment") == 0
                  && pay.getInt("cannotOnlinePlay") == 0
                  && pay.getJSONObject("paytagindex").getInt("H") == 1
                  && pay.getString("nplay").matches("00[01]+")
                  && pay.getString("play").matches("[01]{2}00")
                  && pay.getJSONObject("feeType").getInt("album") == 0);
          JSONObject data =
              new JSONObject(
                  get(
                      "https://antiserver.kuwo.cn/anti.s?type=convert_url3&rid=MUSIC_"
                          + id
                          + "&format=mp3&response=url"));
          require(data.getInt("code") == 200);
          return checked(data.getString("url"), "(kw-[a-z0-9-]+|(car|other)-(lv|er))\\.kuwo\\.cn");
        }
      default:
        {
          JSONObject s =
              new JSONObject(
                      get(
                          "https://app.u.nf.migu.cn/MIGUM2.0/v1.0/content/resourceinfo.do?resourceId="
                              + id
                              + "&resourceType=2"))
                  .getJSONArray("resource")
                  .getJSONObject(0);
          String copyright = s.getString("copyrightId");
          require(
              copyright.matches("[A-Za-z0-9]{6,30}")
                  && id.equals(s.getString("contentId"))
                  && s.getBoolean("validStatus")
                  && s.getString("vipType").matches("0?")
                  && s.getInt("chargeAuditions") == 0
                  && "00".equals(s.getString("auditionsType"))
                  && s.getInt("needEncrypt") == 0
                  && s.getInt("isInDAlbum") == 0
                  && s.getInt("copyright") == 1);
          return checked(
              location(
                  "https://app.pd.nf.migu.cn/MIGUM2.0/v1.0/content/sub/listenSong.do?toneFlag=PQ&netType=00&copyrightId="
                      + copyright
                      + "&contentId="
                      + id
                      + "&resourceType=2&channel=0"),
              "freetyst\\.nf\\.migu\\.cn");
        }
    }
  }

  static String lyrics(Item item) throws Exception {
    if (item.source == 0 && item.id.matches("[0-9]+")) {
      try {
        String lrc =
            new JSONObject(
                    get(
                        "https://music.163.com/api/song/lyric?id="
                            + item.id
                            + "&lv=-1&kv=-1&tv=-1"))
                .getJSONObject("lrc")
                .getString("lyric");
        if (!lrc.trim().isEmpty()) return lrc;
      } catch (Exception ignored) {
      }
    }
    JSONObject v =
        new JSONObject(
            get(
                "https://lrclib.net/api/get?track_name="
                    + encode(item.title)
                    + "&artist_name="
                    + encode(item.artist)));
    return v.isNull("syncedLyrics") ? v.getString("plainLyrics") : v.getString("syncedLyrics");
  }
}
