package app.kingmusic.player;

import android.content.*;
import android.media.*;
import android.net.nsd.*;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import org.json.*;

class Companion {
  static volatile TransferLink current;
  static volatile TransferLink dailyLink;
  final Sync s;
  LinearLayout bar;
  HorizontalScrollView strip;
  boolean auto, extra, member;
  Map<String, String> shared = new LinkedHashMap<>();

  Companion(Sync activity) {
    s = activity;
  }

  void attach(LinearLayout root) {
    strip = new HorizontalScrollView(s);
    bar = s.box(true);
    strip.addView(bar);
    s.add(root, strip, -1, 46, 0, 8);
  }

  void clear() {
    strip.setVisibility(View.VISIBLE);
    bar.removeAllViews();
    strip.scrollTo(0, 0);
  }

  void chip(String text, Runnable task) {
    s.add(
        bar,
        s.button(
            text,
            false,
            v -> {
              if (!s.running) task.run();
            }),
        -2,
        42,
        0,
        0);
    s.gap(bar);
  }

  void idle() {
    clear();
    chip("发现电脑", this::discover);
    chip(
        "忘记地址",
        () -> {
          s.address.setText("");
          s.prefs.edit().remove("desktopAddress").apply();
          say("已清除地址。每次连接都要重新授权。");
        });
    chip(
        auto ? "本次自动补齐 ✓" : "本次自动补齐",
        () -> {
          auto = !auto;
          idle();
          say(auto ? "配对后将自动下载全部差异，允许上传时也会上传缺少的歌曲" : "已恢复手动选择");
        });
  }

  void join(TransferLink link, Map<String, String> ids, boolean grant, boolean allowDaily) {
    shared = ids;
    extra = grant;
    member = allowDaily;
    if (grant) current = link;
    if (member) dailyLink = link;
  }

  void exit(TransferLink link) {
    if (current == link) current = null;
    if (dailyLink == link) dailyLink = null;
    auto = false;
    stopPreview();
    stopScan();
  }

  void say(String m) {
    s.info.setText(m);
  }

  NsdManager.DiscoveryListener listener;

  void stopScan() {
    if (listener != null) {
      try {
        s.getSystemService(NsdManager.class).stopServiceDiscovery(listener);
      } catch (Exception ignored) {
      }
      listener = null;
    }
  }

  void discover() {
    stopScan();
    say("正在发现同网电脑，请先在电脑上允许发现。");
    NsdManager ns = s.getSystemService(NsdManager.class);
    listener =
        new NsdManager.DiscoveryListener() {
          public void onDiscoveryStarted(String t) {}

          public void onDiscoveryStopped(String t) {}

          public void onStartDiscoveryFailed(String t, int e) {}

          public void onStopDiscoveryFailed(String t, int e) {}

          public void onServiceLost(NsdServiceInfo x) {}

          public void onServiceFound(NsdServiceInfo item) {
            NsdManager.DiscoveryListener scan = this;
            try {
              ns.resolveService(
                  item,
                  new NsdManager.ResolveListener() {
                    public void onResolveFailed(NsdServiceInfo x, int e) {}

                    public void onServiceResolved(NsdServiceInfo x) {
                      if (x.getHost() == null || x.getPort() != TransferLink.PORT) return;
                      String ip = x.getHost().getHostAddress();
                      s.ui.post(
                          () -> {
                            if (listener == scan
                                && s.connection == null
                                && TransferLink.local(ip)) {
                              s.address.setText(ip);
                              stopScan();
                              say("发现 " + ip + "，核对电脑地址后再连接。");
                            }
                          });
                    }
                  });
            } catch (Exception ignored) {
            }
          }
        };
    NsdManager.DiscoveryListener scan = listener;
    try {
      ns.discoverServices("_kingmusic._tcp.", NsdManager.PROTOCOL_DNS_SD, listener);
    } catch (Exception ignored) {
    }
    s.ui.postDelayed(
        () -> {
          if (listener == scan) {
            stopScan();
            if (s.connection == null) say("未发现电脑，也可以手动输入地址。");
          }
        },
        8000);
  }

  MediaPlayer preview;

  void stopPreview() {
    MediaPlayer p = preview;
    preview = null;
    if (p != null) p.release();
  }

  void stream(TransferLink.Item item) {
    stopPreview();
    TransferLink link = s.connection;
    if (Player.live != null) Player.live.pause(false);
    MediaPlayer p = preview = new MediaPlayer();
    say("正在读取电脑音频 · " + item.name());
    try {
      p.setDataSource(
          new MediaDataSource() {
            byte[] cache;
            long base = -1;

            public long getSize() {
              return item.bytes;
            }

            public void close() {
              cache = null;
            }

            public synchronized int readAt(long pos, byte[] b, int off, int n) throws IOException {
              if (pos >= item.bytes || pos < 0) return -1;
              if (n == 0) return 0;
              if (cache == null || pos < base || pos >= base + cache.length) {
                cache = link.range(item, pos, 262144);
                base = pos;
              }
              int i = (int) (pos - base), len = Math.min(n, cache.length - i);
              System.arraycopy(cache, i, b, off, len);
              return len;
            }
          });
      p.setOnPreparedListener(
          v -> {
            if (v == preview) {
              v.start();
              say("正在试听 · " + item.name());
            }
          });
      p.setOnCompletionListener(
          v -> {
            if (v == preview) {
              stopPreview();
              say("试听结束");
            }
          });
      p.setOnErrorListener(
          (v, a, b) -> {
            if (v == preview) {
              stopPreview();
              say("无法试听，请确认电脑连接或格式");
            }
            return true;
          });
      p.prepareAsync();
    } catch (Exception e) {
      stopPreview();
      say("暂时无法播放");
    }
  }

  static JSONObject req(String kind) {
    try {
      return new JSONObject().put("kind", kind);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  static String route(Online.Item t) throws Exception {
    TransferLink l = current;
    if (l == null) throw new IOException();
    JSONObject r = l.rpc(req("public").put("source", t.source).put("id", t.id));
    return Online.checked(
        r.getString("url"),
        "([a-zA-Z0-9-]+[.])+(music[.]126[.]net|qqmusic[.]qq[.]com|kugou[.]com|kuwo[.]cn|migu[.]cn|qqmusic[.]com)");
  }

  interface Result {
    void show(JSONObject o) throws Exception;
  }

  void send(JSONObject b, Result r) {
    TransferLink link = s.connection;
    if (link == null) return;
    s.worker.execute(
        () -> {
          try {
            JSONObject v = link.rpc(b);
            s.update(
                link,
                () -> {
                  try {
                    r.show(v);
                  } catch (Exception e) {
                    say("无法应用返回数据");
                  }
                });
          } catch (Exception e) {
            s.update(link, () -> say("操作未完成，请确认电脑端已授权、播放器已打开且连接有效。"));
          }
        });
  }

  String hash(String uri) {
    for (Map.Entry<String, String> e : shared.entrySet())
      if (e.getValue().equals(uri)) return e.getKey();
    return null;
  }

  JSONArray hashes(JSONArray a, int start) {
    Map<String, String> map = new HashMap<>();
    for (Map.Entry<String, String> e : shared.entrySet()) map.put(e.getValue(), e.getKey());
    JSONArray out = new JSONArray();
    if (a != null)
      for (int i = start; i < a.length() && out.length() < 2000; i++) {
        String h = map.get(a.optString(i));
        if (h != null) out.put(h);
      }
    return out;
  }

  static JSONArray join(
      JSONArray a, int start, JSONArray from, Map<String, String> ids, boolean local) {
    LinkedHashSet<String> out = new LinkedHashSet<>();
    for (boolean own : new boolean[] {local, !local}) {
      JSONArray list = own ? a : from;
      if (list == null) continue;
      for (int i = own ? start : 0; i < list.length(); i++) {
        String key = list.optString(i);
        String v = own ? key : ids.get(key);
        if (v != null && !v.isEmpty()) out.add(v);
      }
    }
    return new JSONArray(out);
  }

  JSONObject sets() throws Exception {
    return new JSONObject(s.prefs.getString("sets", "{}"));
  }

  void merge(boolean first) {
    try {
      JSONObject local = sets();
      JSONArray lists = local.optJSONArray("lists"), out = new JSONArray();
      if (lists != null)
        for (int i = 0; i < lists.length(); i++) {
          JSONArray row = lists.getJSONArray(i);
          out.put(new JSONObject().put("name", row.getString(0)).put("ids", hashes(row, 1)));
        }
      JSONObject b =
          req("profile")
              .put("likes", hashes(local.optJSONArray("likes"), 0))
              .put("lists", out)
              .put("history", hashes(Sound.history(s), 0))
              .put("phoneFirst", first)
              .put("merge", s.allowed);
      send(
          b,
          v -> {
            JSONObject fresh = sets();
            fresh.put(
                "likes",
                join(fresh.optJSONArray("likes"), 0, v.optJSONArray("likes"), shared, first));
            JSONArray arr = fresh.optJSONArray("lists");
            if (arr == null) arr = new JSONArray();
            JSONArray remote = v.getJSONArray("lists");
            for (int i = 0; i < remote.length(); i++) {
              JSONObject list = remote.getJSONObject(i);
              String name = list.getString("name");
              int n = 0;
              while (n < arr.length() && !arr.getJSONArray(n).getString(0).equals(name)) n++;
              JSONArray ids = join(arr.optJSONArray(n), 1, list.optJSONArray("ids"), shared, first);
              if (ids.length() == 0) continue;
              JSONArray row = new JSONArray().put(name);
              for (int j = 0; j < ids.length(); j++) row.put(ids.getString(j));
              arr.put(n, row);
            }
            fresh.put("lists", arr);
            JSONArray history = join(Sound.history(s), 0, v.optJSONArray("history"), shared, first);
            s.prefs
                .edit()
                .putString("recent", history.toString())
                .putString("sets", fresh.toString())
                .apply();
            say((v.optBoolean("merged") ? "已双向合并" : "已从电脑合并") + "收藏、歌单与最近播放。只匹配共有歌曲，保留独有内容。");
          });
    } catch (Exception e) {
      say("无法读取手机歌单");
    }
  }

  void controls() {
    clear();
    chip(
        "停止试听",
        () -> {
          stopPreview();
          say("长按待下载歌曲可直接试听");
        });
    if (!extra) {
      chip("长按待下载歌曲试听", () -> say("若需遥控和合并歌单，请重新配对时在电脑端授权。"));
      return;
    }
    chip("电脑遥控 ›", this::remote);
    chip(
        "同步资料 ›",
        () -> {
          clear();
          chip("返回", this::controls);
          say("合并双方共有歌曲的收藏、同名歌单和最近播放。按所选端顺序排列，保留独有内容。" + (s.allowed ? "" : "当前只写入手机。"));
          chip("电脑顺序优先", () -> merge(false));
          chip("手机顺序优先", () -> merge(true));
          chip("补齐标签、封面和歌词", this::fill);
        });
    chip(
        member ? "网易云与发现" : "发现音乐",
        () -> {
          stopPreview();
          s.startActivity(new Intent(s, Studio.class));
        });
    chip(
        "手机搜歌",
        () -> {
          stopPreview();
          s.startActivity(new Intent(s, Home.class));
        });
    chip("长按待下载歌曲试听", () -> say("直接从电脑分段播放，不写入手机曲库。"));
  }

  void fill() {
    TransferLink l = s.connection;
    Map<String, Integer> ids = new LinkedHashMap<>();
    for (Map.Entry<String, String> e : shared.entrySet()) {
      int i = Sound.find(e.getValue());
      if (i >= 0) ids.put(e.getKey(), i);
    }
    say("正在补齐缺失的歌手、专辑、封面和歌词…");
    final Map<Integer, JSONObject> tags = new HashMap<>();
    final Map<String, String> local = new HashMap<>(shared);
    s.worker.execute(
        () -> {
          int count = 0;
          for (Map.Entry<String, Integer> e : ids.entrySet()) {
            if (l.stopped) return;
            try {
              String hash = e.getKey(), uri = local.get(hash);
              File file = new File(s.getFilesDir(), "cover-" + e.getValue() + ".jpg");
              JSONObject t = l.rpc(req("art").put("hash", hash).put("skip", file.exists()));
              tags.put(e.getValue(), t);
              if (!file.exists()) {
                String raw = t.optString("bytes");
                if (!raw.isEmpty()) {
                  android.graphics.Bitmap bmp = Sound.decode(android.util.Base64.decode(raw, 0));
                  if (bmp != null)
                    try (OutputStream out = new FileOutputStream(file)) {
                      bmp.compress(android.graphics.Bitmap.CompressFormat.JPEG, 92, out);
                      count++;
                    }
                }
              }
              if (!s.prefs.contains("line:" + uri)) {
                String text = l.query("/lyrics/" + hash).optString("text");
                if (!text.isEmpty() && text.length() <= 150000) {
                  s.prefs.edit().putString("line:" + uri, text).apply();
                  count++;
                }
              }
            } catch (Exception ignored) {
            }
          }
          String m = "已补齐 " + count + " 项封面或歌词";
          s.update(
              l,
              () -> {
                int fixed = 0;
                for (int i : tags.keySet()) {
                  Player.Song song = Player.songs.get(i);
                  JSONObject t = tags.get(i);
                  String artist = song.artist.isEmpty() ? t.optString("artist") : song.artist,
                      album = song.album.isEmpty() ? t.optString("album") : song.album;
                  if (!artist.equals(song.artist) || !album.equals(song.album)) {
                    Player.songs.set(i, new Player.Song(song.uri, song.title, artist, 0, album));
                    fixed++;
                  }
                }
                if (fixed > 0) Player.save(s);
                say(m + "，更新 " + fixed + " 首歌曲标签");
              });
        });
  }

  void status(Result r) {
    send(
        req("status"),
        o -> {
          if (o.optBoolean("connected")) r.show(o);
          else say("请在电脑打开 KingMusic 播放页面，稍后重试");
        });
  }

  void command(String op, Object... fields) {
    try {
      JSONObject b = req(op);
      for (int i = 0; i < fields.length; i += 2) b.put((String) fields[i], fields[i + 1]);
      send(b, o -> say("已发送到电脑"));
    } catch (Exception e) {
      say("无法发送");
    }
  }

  void remote() {
    clear();
    chip("返回", this::controls);
    chip("上一首", () -> command("prev"));
    chip("播放 / 暂停", () -> command("toggle"));
    chip("下一首", () -> command("next"));
    for (int dir : new int[] {-1, 1})
      chip(
          dir < 0 ? "音量 −" : "音量 +",
          () -> status(o -> command("volume", "value", o.optDouble("volume", .5) + dir * .1)));
    chip(
        "电脑接着听",
        () -> {
          int n = Player.index;
          Player p = Player.live;
          String h = n < 0 ? null : hash(Player.songs.get(n).uri);
          if (h == null || p == null) {
            say("请先在手机播放双方共有的歌曲");
            return;
          }
          try {
            send(
                req("handoff").put("hash", h).put("seconds", p.position() / 1000.0),
                v -> {
                  if (n == Player.index && p == Player.live) p.pause(false);
                  say("已发送歌曲和进度到电脑");
                });
          } catch (Exception ignored) {
          }
        });
    chip(
        "手机接着听",
        () ->
            status(
                o -> {
                  int n = Sound.find(shared.get(o.optString("hash")));
                  if (n < 0) {
                    say("请先补齐电脑正在播放的本地歌曲");
                    return;
                  }
                  stopPreview();
                  s.startForegroundService(
                      new Intent(s, Player.class)
                          .setAction("pick")
                          .putExtra("index", n)
                          .putExtra("jump", (int) (1000 * o.optDouble("position", 0))));
                  command("pause");
                }));
    chip(
        "接收队列",
        () ->
            status(
                o -> {
                  JSONArray q = o.optJSONArray("queue");
                  ArrayList<Integer> ids = new ArrayList<>();
                  if (q != null)
                    for (int i = 0; i < q.length(); i++) {
                      int n = Sound.find(shared.get(q.optString(i)));
                      if (n >= 0 && !ids.contains(n)) ids.add(n);
                    }
                  if (ids.isEmpty()) {
                    say("电脑队列中没有共有歌曲");
                    return;
                  }
                  Player.queue.clear();
                  Player.queue.addAll(ids);
                  Sound.queue(s);
                  say("已接收 " + ids.size() + " 首，替换手机队列");
                }));
    chip(
        "替换电脑队列",
        () -> {
          JSONArray q = new JSONArray();
          for (int n : Player.queue) {
            String h = hash(Player.songs.get(n).uri);
            if (h != null) q.put(h);
          }
          if (q.length() > 0) command("queue", "queue", q);
          else say("队列中没有共有歌曲");
        });
    chip(
        "接收播放模式",
        () ->
            status(
                o -> {
                  s.prefs
                      .edit()
                      .putInt(
                          "playMode", o.optBoolean("random") ? 1 : o.optInt("mode") == 2 ? 2 : 0)
                      .apply();
                  say("已接收播放模式");
                }));
    chip(
        "发送播放模式",
        () -> {
          int mode = s.prefs.getInt("playMode", 0);
          command("settings", "mode", mode == 2 ? 2 : 0, "random", mode == 1);
        });
  }
}
