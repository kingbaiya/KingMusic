package app.kingmusic.player;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.graphics.drawable.*;
import android.media.*;
import android.media.audiofx.Visualizer;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.text.*;
import android.text.style.ForegroundColorSpan;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.net.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.regex.*;
import org.json.*;

public class Studio extends Activity {
  final int ink = Skin.BG,
      card = Skin.CARD,
      mint = Skin.MINT,
      white = Skin.WHITE,
      muted = Skin.MUTED;
  String page;
  LinearLayout root, body;
  ScrollView scroll;
  SharedPreferences prefs;
  final Handler ui = new Handler(Looper.getMainLooper());
  final ExecutorService io = Executors.newFixedThreadPool(3);
  int rev;
  Visualizer vis;

  int px(int n) {
    return Math.round(n * getResources().getDisplayMetrics().density);
  }

  TextView label(String s, int sz, int col) {
    TextView t = new TextView(this);
    t.setText(s);
    t.setTextColor(col);
    t.setTextSize(sz);
    return t;
  }

  LinearLayout row() {
    LinearLayout r = new LinearLayout(this);
    r.setGravity(Gravity.CENTER_VERTICAL);
    put(r);
    return r;
  }

  void put(View v) {
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2);
    p.topMargin = px(9);
    body.addView(v, p);
  }

  void info(String s) {
    put(label(s, 14, muted));
  }

  void head(String s) {
    TextView h = label(s, 19, white);
    h.setTypeface(Typeface.DEFAULT_BOLD);
    put(h);
  }

  TextView btn(String s, Runnable a) {
    TextView t = label(s, 15, mint);
    t.setPadding(px(13), px(12), px(13), px(12));
    Skin.surface(t, card, 14, Skin.EDGE);
    t.setMinHeight(px(44));
    t.setGravity(Gravity.CENTER_VERTICAL);
    t.setOnClickListener(v -> a.run());
    t.setFocusable(true);
    return t;
  }

  void act(String s, Runnable a) {
    put(btn(s, a));
  }

  void chip(LinearLayout r, String s, Runnable a) {
    TextView v = btn(s, a);
    v.setGravity(Gravity.CENTER);
    LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(0, -2, 1);
    p.rightMargin = px(4);
    r.addView(v, p);
  }

  EditText edit(String hint) {
    EditText v = new EditText(this);
    v.setTextColor(white);
    v.setHintTextColor(muted);
    v.setSingleLine();
    v.setHint(hint);
    put(v);
    return v;
  }

  void say(String s) {
    Toast.makeText(this, s, Toast.LENGTH_SHORT).show();
  }

  void toggle(String key, String name, boolean initial) {
    CheckBox c = new CheckBox(this);
    c.setTextColor(white);
    c.setText(name);
    c.setChecked(prefs.getBoolean(key, initial));
    c.setOnCheckedChangeListener((v, b) -> prefs.edit().putBoolean(key, b).apply());
    put(c);
  }

  Player.Song song() {
    return Player.index < 0 ? null : Player.songs.get(Player.index);
  }

  void play(int n) {
    if (n < 0 || n >= Player.songs.size()) return;
    if (!Player.queue.contains(n)) Player.queue.add(n);
    Sound.queue(this);
    startForegroundService(new Intent(this, Player.class).setAction("pick").putExtra("index", n));
    say("已加入队列");
  }

  public void onCreate(Bundle b) {
    super.onCreate(b);
    Player.load(this);
    prefs = Sound.prefs(this);
    root = new LinearLayout(this);
    root.setOrientation(1);
    root.setBackground(Skin.backdrop());
    root.setPadding(px(18), px(10), px(18), px(10));
    if (Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      root.setOnApplyWindowInsetsListener(
          (v, i) -> {
            Insets z =
                i.getInsets(
                    WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime());
            v.setPadding(px(18) + z.left, px(10) + z.top, px(18) + z.right, px(10) + z.bottom);
            return i;
          });
    }
    scroll = new ScrollView(this);
    body = new LinearLayout(this);
    body.setOrientation(1);
    scroll.addView(body);
    root.addView(scroll, -1, -1);
    setContentView(root);
    go(getIntent().getStringExtra("page"));
  }

  void go(String name) {
    if (vis != null) {
      vis.release();
      vis = null;
    }
    rev++;
    page = name == null ? "发现" : name;
    body.removeAllViews();
    scroll.scrollTo(0, 0);
    root.setBackground(Skin.backdrop());
    LinearLayout top = row();
    top.addView(Skin.key(this, R.drawable.ic_chevronleft, "返回", this::finish), px(44), px(44));
    TextView t = label(page, 21, white);
    t.setTypeface(Typeface.DEFAULT_BOLD);
    top.addView(t);
    switch (page) {
      case "设置":
        settings();
        break;
      case "队列":
        queue();
        break;
      case "听歌报告":
        report();
        break;
      case "播放页":
        stage();
        break;
      case "音乐库":
        library();
        break;
      case "下载":
        download();
        break;
      case "私人 FM":
        fm();
        break;
      default:
        discover();
    }
  }

  int loginRev;

  void account(LinearLayout view, String op, String ticket) {
    int origin = rev, seq = ++loginRev;
    view.removeAllViews();
    TextView status = label("正在连接网易云…", 14, muted);
    view.addView(status);
    if ("logout".equals(op)) {
      Netease.clear();
      Player p = Player.live;
      if (p != null && p.accountPlayback) p.finishPlayback();
    }
    io.execute(
        () -> {
          try {
            JSONObject result = Netease.call(this, op, ticket);
            ui.post(
                () -> {
                  if (origin != rev || seq != loginRev) return;
                  if (op.equals("status") && !result.has("profile") && Netease.saved(this)) {
                    status.setText(result.optString("warning", "暂时无法恢复账号"));
                    view.addView(btn("重试恢复", () -> account(view, "status", "")));
                    view.addView(btn("清除本机登录", () -> account(view, "logout", "")));
                    return;
                  }
                  if (result.has("image")) {
                    try {
                      byte[] bytes =
                          android.util.Base64.decode(result.optString("image").split(",", 2)[1], 0);
                      ImageView qr = new ImageView(this);
                      qr.setImageBitmap(BitmapFactory.decodeByteArray(bytes, 0, bytes.length));
                      qr.setContentDescription("网易云登录二维码");
                      view.addView(qr, -1, px(212));
                      status.setText("请用网易云音乐 App 扫码，可截图后从相册识别");
                      String key = result.optString("ticket");
                      view.addView(btn("刷新二维码", () -> account(view, "start", "")));
                      pollLogin(view, status, key, origin, seq);
                    } catch (Exception e) {
                      go(page);
                    }
                  } else if (result.has("error")) {
                    status.setText(result.optString("error"));
                    if (op.equals("logout"))
                      view.addView(btn("重试退出", () -> account(view, "logout", "")));
                    else view.addView(btn("重新获取二维码", () -> account(view, "start", "")));
                  } else go(page);
                });
          } catch (Exception e) {
            ui.post(
                () -> {
                  if (origin != rev || seq != loginRev) return;
                  status.setText("账号服务无法连接，请重试");
                  view.addView(btn("重试", () -> account(view, op, ticket)));
                });
          }
        });
  }

  void pollLogin(LinearLayout view, TextView status, String key, int origin, int seq) {
    ui.postDelayed(
        () -> {
          if (origin != rev || seq != loginRev) return;
          io.execute(
              () -> {
                try {
                  JSONObject result = Netease.call(this, "poll", key);
                  ui.post(
                      () -> {
                        if (origin != rev || seq != loginRev) return;
                        if (result.has("profile")) {
                          go(page);
                          return;
                        }
                        if (result.has("error")) {
                          view.removeAllViews();
                          view.addView(label(result.optString("error"), 14, muted));
                          view.addView(btn("重新获取二维码", () -> account(view, "start", "")));
                          return;
                        }
                        status.setText(result.optString("message") + " · 可截图后用网易云从相册识别");
                        pollLogin(view, status, key, origin, seq);
                      });
                } catch (Exception e) {
                  ui.post(
                      () -> {
                        if (origin == rev && seq == loginRev) status.setText("连接中断，请刷新二维码");
                      });
                }
              });
        },
        2200);
  }

  void settings() {
    head("网易云音乐 · 应用内播放");
    LinearLayout panel = new LinearLayout(this);
    panel.setOrientation(LinearLayout.VERTICAL);
    put(panel);
    if (Netease.nickname != null) {
      panel.addView(label(Netease.nickname + (Netease.member ? " · VIP" : " · 已登录"), 16, mint));
      if (!TextUtils.isEmpty(Netease.warning)) {
        panel.addView(label(Netease.warning, 14, muted));
        panel.addView(btn("检查登录", () -> account(panel, "status", "")));
      }
      panel.addView(btn("退出播放账号", () -> account(panel, "logout", "")));
      toggle("neteaseFirst", "优先使用网易云账号播放", true);
    } else if (Netease.saved(this)) account(panel, "status", "");
    else {
      if (!TextUtils.isEmpty(Netease.warning)) panel.addView(label(Netease.warning, 14, muted));
      panel.addView(btn("扫码登录网易云", () -> account(panel, "start", "")));
    }
    info("本机加密保存登录，退出播放账号时清除。播放权限以网易云单曲授权为准。");
    head("播放与音源");
    toggle("autoRoute", "无法解析时找同歌手、同名且时长相近的版本", true);
    for (int i = 0; i < 5; i++) toggle("use" + i, Online.NAMES[i], true);
    toggle("pairedRoute", "连接电脑后尝试其社区线路", false);
    info("电脑传歌页可单独开启本次自动补齐。上传仍需电脑授权。");
    act("电脑传歌与遥控", () -> startActivity(new Intent(this, Sync.class)));
    head("音效 · " + new String[] {"原声", "低音", "人声", "明亮"}[prefs.getInt("eq", 0)]);
    LinearLayout effects = row();
    for (int i = 0; i < 4; i++) {
      final int n = i;
      chip(
          effects,
          new String[] {"关", "低音", "人声", "明亮"}[i],
          () -> {
            prefs.edit().putInt("eq", n).apply();
            tune();
            go(page);
          });
    }
    act(
        prefs.getInt("gain", 0) > 0 ? "响度增强已开 · 关闭" : "响度增强 +3 dB",
        () -> {
          prefs.edit().putInt("gain", prefs.getInt("gain", 0) > 0 ? 0 : 300).apply();
          tune();
          go(page);
        });
    head("睡眠定时");
    info(
        Sound.endSong
            ? "本曲结束后停止"
            : Sound.until > 0
                ? "剩余约 "
                    + Math.max(0, (Sound.until - SystemClock.elapsedRealtime() + 59999) / 60000)
                    + " 分钟"
                : "未设置");
    LinearLayout sleep = row();
    for (int i : new int[] {15, 30, 60, -1, 0})
      chip(
          sleep,
          i < 0 ? "本曲" : i == 0 ? "取消" : String.valueOf(i),
          () -> {
            Sound.setTimer(i);
            go(page);
          });
    head("歌词与桌面");
    act(
        prefs.getBoolean("overlay", false) ? "关闭悬浮歌词" : "开启悬浮歌词",
        () -> {
          boolean next = !prefs.getBoolean("overlay", false);
          if (next && !Settings.canDrawOverlays(this)) {
            try {
              startActivity(
                  new Intent(
                      Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                      Uri.parse("package:" + getPackageName())));
              say("授权后再次点击开启");
            } catch (Exception e) {
              say("请在系统设置中开启悬浮窗权限");
            }
            return;
          }
          prefs.edit().putBoolean("overlay", next).apply();
          go(page);
        });
    info("长按手机桌面，在小组件中找到 KingMusic。");
    act(
        "清理自动缓存的封面",
        () -> {
          File[] a = getCacheDir().listFiles((d, f) -> f.startsWith("album-"));
          if (a != null) for (File f : a) f.delete();
          say("已清理");
        });
  }

  void tune() {
    if (Player.live != null) Player.live.sound.configure();
  }

  void queue() {
    int mode = prefs.getInt("playMode", 0);
    head("播放模式 · " + new String[] {"列表循环", "随机", "单曲循环"}[mode]);
    LinearLayout bar = row();
    for (int i = 0; i < 3; i++) {
      final int m = i;
      chip(
          bar,
          new String[] {"循环", "随机", "单曲"}[i],
          () -> {
            prefs.edit().putInt("playMode", m).apply();
            go(page);
          });
    }
    if (Player.queue.isEmpty()) info("队列为空，去本地或在线点歌。");
    act(
        "只保留当前歌曲",
        () -> {
          Player.queue.clear();
          if (Player.index >= 0) Player.queue.add(Player.index);
          Sound.queue(this);
          go(page);
        });
    for (int pos = 0; pos < Player.queue.size(); pos++) {
      final int n = pos, i = Player.queue.get(pos);
      if (i >= Player.songs.size()) continue;
      LinearLayout r = row();
      Skin.Cover thumb = new Skin.Cover(this, 10);
      thumb.bind(Player.songs.get(i));
      r.addView(thumb, px(41), px(41));
      TextView title = btn(Player.songs.get(i).title, () -> play(i));
      title.setTextColor(Player.index == i ? mint : white);
      title.setMaxLines(1);
      title.setEllipsize(TextUtils.TruncateAt.END);
      title.setBackgroundColor(Color.TRANSPARENT);
      if (i == Player.index) Skin.leading(title, R.drawable.ic_audiolines, mint, 16);
      r.addView(title, new LinearLayout.LayoutParams(0, -2, 1));
      r.addView(btn("↑", () -> move(n, -1)));
      r.addView(btn("↓", () -> move(n, 1)));
      r.addView(
          btn(
              "移除",
              () -> {
                Player.queue.remove((Integer) i);
                Sound.queue(this);
                go(page);
              }));
    }
  }

  void move(int n, int dir) {
    if (n + dir >= 0 && n + dir < Player.queue.size()) {
      Collections.swap(Player.queue, n, n + dir);
      Sound.queue(this);
      go(page);
    }
  }

  void report() {
    JSONArray a = Sound.history(this);
    int year = Calendar.getInstance().get(Calendar.YEAR);
    head(year + " 年 · " + prefs.getLong("year:" + year, 0) / 60000 + " 分钟");
    info("从此版本开始统计，保留最近 200 首。次数为累计起播次数。");
    for (int n = 0; n < a.length(); n++) {
      String u = a.optString(n);
      int i = Sound.find(u);
      if (i >= 0)
        act(
            Player.songs.get(i).title + "   ·   " + prefs.getInt("runs:" + u, 0) + " 次",
            () -> play(i));
    }
  }

  void fm() {
    ArrayList<Integer> ids = new ArrayList<>();
    String liked = prefs.getString("sets", "");
    int day = Calendar.getInstance().get(Calendar.DAY_OF_YEAR);
    HashMap<Integer, Double> scores = new HashMap<>();
    Random rand = new Random(day);
    for (int i = 0; i < Player.songs.size(); i++) {
      Player.Song s = Player.songs.get(i);
      ids.add(i);
      scores.put(
          i,
          rand.nextDouble() * 4
              + (liked.contains(s.uri) ? 1 : 0)
              + Math.log1p(prefs.getInt("runs:" + s.uri, 0)));
    }
    ids.sort((a, b) -> Double.compare(scores.get(b), scores.get(a)));
    head("今日私人推荐");
    info("结合本机收藏、收听次数和每日随机性，取前 25 首。");
    if (ids.isEmpty()) {
      info("先添加音乐或播放几首在线歌曲。");
      return;
    }
    List<Integer> mix = ids.subList(0, Math.min(25, ids.size()));
    act(
        "播放这一组",
        () -> {
          Player.queue.clear();
          Player.queue.addAll(mix);
          play(mix.get(0));
        });
    Player.Song s = song();
    if (s != null && s.remote != null)
      act(
          "歌手漫游 · " + s.remote.artist,
          () -> browse(() -> Online.search(0, s.remote.artist), "歌手漫游"));
    for (int i : mix) act(Player.songs.get(i).title, () -> play(i));
  }

  void library() {
    head("智能歌单");
    for (String name : new String[] {"最近导入", "常听歌曲", "仅本地", "在线收藏记录"})
      act(
          name,
          () -> {
            ArrayList<Integer> ids = new ArrayList<>();
            for (int i = Player.songs.size() - 1; i >= 0; i--) {
              Player.Song s = Player.songs.get(i);
              if (name.equals("仅本地") && s.remote != null
                  || name.startsWith("在线") && s.remote == null
                  || name.equals("常听歌曲") && prefs.getInt("runs:" + s.uri, 0) < 2) continue;
              ids.add(i);
            }
            head(name);
            if (ids.isEmpty()) info("暂无符合条件的歌曲");
            else
              for (int i : ids.subList(0, Math.min(100, ids.size())))
                act(Player.songs.get(i).title, () -> play(i));
          });
    head("本地歌曲信息");
    info("只修改应用内标题、歌手和专辑，保留手机原文件。");
    EditText q = edit("输入关键词");
    act(
        "查找歌曲",
        () -> {
          String v = q.getText().toString().trim();
          int found = 0;
          for (int i = 0; i < Player.songs.size() && found < 30; i++) {
            Player.Song s = Player.songs.get(i);
            if (s.remote != null || !s.title.contains(v)) continue;
            found++;
            final int k = i;
            EditText field = edit("歌曲名");
            field.setText(s.title);
            EditText artist = edit("歌手"), album = edit("专辑");
            artist.setText(s.artist);
            album.setText(s.album);
            act(
                "从文件标签读取",
                () ->
                    task(
                        () -> {
                          MediaMetadataRetriever tags = new MediaMetadataRetriever();
                          try {
                            tags.setDataSource(this, Uri.parse(s.uri));
                            return new String[] {
                              tags.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE),
                              tags.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST),
                              tags.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM)
                            };
                          } finally {
                            tags.release();
                          }
                        },
                        values -> {
                          EditText[] fields = {field, artist, album};
                          for (int j = 0; j < 3; j++)
                            if (values[j] != null && !values[j].isEmpty())
                              fields[j].setText(values[j]);
                          say("核对后点击保存修改");
                        }));
            act(
                "保存修改",
                () -> {
                  String t = field.getText().toString().trim();
                  if (t.isEmpty()) return;
                  Player.songs.set(
                      k,
                      new Player.Song(
                          s.uri,
                          t,
                          artist.getText().toString().trim(),
                          0,
                          album.getText().toString().trim()));
                  Player.save(this);
                  say("已保存");
                });
          }
          if (found == 0) say("未找到");
        });
    act(
        "按内容查重",
        () -> {
          List<Player.Song> copy = new ArrayList<>(Player.songs);
          task(
              () -> {
                HashMap<String, String> seen = new HashMap<>();
                ArrayList<String> pairs = new ArrayList<>();
                for (Player.Song s : copy)
                  if (s.remote == null) {
                    if (Thread.currentThread().isInterrupted()) break;
                    try (InputStream in = getContentResolver().openInputStream(Uri.parse(s.uri))) {
                      String h = TransferLink.hex(digest(in));
                      String prior = seen.put(h, s.title);
                      if (prior != null) pairs.add(prior + " / " + s.title);
                    } catch (Exception ignored) {
                    }
                  }
                return pairs;
              },
              pairs -> {
                info("重复 " + pairs.size() + " 组");
                for (String v : pairs) info(v);
              });
        });
  }

  static byte[] digest(InputStream in) throws Exception {
    java.security.MessageDigest d = java.security.MessageDigest.getInstance("SHA-256");
    byte[] b = new byte[65536];
    int n;
    while ((n = in.read(b)) != -1) d.update(b, 0, n);
    return d.digest();
  }

  interface Show<T> {
    void done(T t);
  }

  <T> void task(Callable<T> work, Show<T> render) {
    int stamp = rev;
    TextView status = label("正在读取…", 14, muted);
    put(status);
    io.execute(
        () -> {
          try {
            T result = work.call();
            ui.post(
                () -> {
                  if (rev != stamp || isDestroyed()) return;
                  status.setVisibility(View.GONE);
                  render.done(result);
                });
          } catch (Exception e) {
            ui.post(() -> status.setText("暂时无法读取，检查网络、来源或访问权限后重试。"));
          }
        });
  }

  static ArrayList<Online.Item> tracks(JSONArray songs) throws Exception {
    ArrayList<Online.Item> out = new ArrayList<>();
    for (int i = 0; i < Math.min(500, songs.length()); i++) {
      JSONObject s = songs.getJSONObject(i);
      String id = s.optString("id"), title = s.optString("name");
      if (id.matches("[0-9]+") && !title.isEmpty())
        out.add(
            new Online.Item(
                    0,
                    id,
                    title,
                    Online.names(s.optJSONArray(s.has("artists") ? "artists" : "ar")),
                    s.optInt("duration", s.optInt("dt")) / 1000)
                .photo(s));
    }
    return out;
  }

  void browse(Callable<ArrayList<Online.Item>> work, String title) {
    task(
        work,
        items -> {
          head(title + " · " + items.size());
          if (items.isEmpty()) return;
          act(
              "存为手机歌单",
              () -> {
                try {
                  JSONObject o = new JSONObject(prefs.getString("sets", "{}"));
                  JSONArray lists = o.optJSONArray("lists");
                  if (lists == null) lists = new JSONArray();
                  String name = title;
                  for (int k = 0; k < lists.length(); k++)
                    if (name.equals(lists.getJSONArray(k).getString(0))) {
                      say("请在歌单中查看已导入内容");
                      return;
                    }
                  JSONArray row = new JSONArray().put(name);
                  for (Online.Item x : items) {
                    Sound.add(x);
                    row.put(x.key());
                  }
                  lists.put(row);
                  o.put("lists", lists);
                  Player.save(this);
                  prefs.edit().putString("sets", o.toString()).apply();
                  say("已保存");
                } catch (Exception e) {
                  say("保存失败");
                }
              });
          for (Online.Item x : items)
            act(
                x.title + "   ·   " + x.artist,
                () -> {
                  int n = Sound.add(x);
                  Player.save(this);
                  play(n);
                });
          scroll.post(() -> scroll.smoothScrollBy(0, px(260)));
        });
  }

  void playlist(String id, String title) {
    browse(
        () ->
            tracks(
                new JSONObject(Online.get("https://music.163.com/api/playlist/detail?id=" + id))
                    .getJSONObject("result")
                    .getJSONArray("tracks")),
        title);
  }

  void discover() {
    head("今日精选");
    if (Companion.dailyLink != null)
      act(
          "网易云每日推荐 · 电脑已授权",
          () ->
              task(
                  () -> Companion.dailyLink.rpc(Companion.req("member")).getJSONArray("songs"),
                  rows -> {
                    head("每日推荐");
                    info("会员歌曲可交给电脑端的网易云账号播放器验证和播放。");
                    for (int i = 0; i < rows.length(); i++) {
                      JSONObject row = rows.optJSONObject(i);
                      if (row == null) continue;
                      Online.Item t =
                          new Online.Item(
                              0,
                              row.optString("sourceId"),
                              row.optString("title"),
                              row.optString("artist"),
                              row.optInt("duration"));
                      info(t.title + " · " + t.artist);
                      LinearLayout actions = row();
                      chip(
                          actions,
                          "手机播放",
                          () -> {
                            int n = Sound.add(t);
                            Player.save(this);
                            play(n);
                          });
                      chip(
                          actions,
                          "电脑账号播放",
                          () ->
                              task(
                                  () ->
                                      Companion.dailyLink.rpc(
                                          Companion.req("daily").put("id", t.id)),
                                  v -> say("已交给电脑检查播放权限")));
                    }
                  }));
    act("打开私人 FM", () -> go("私人 FM"));
    LinearLayout r = row();
    chip(r, "热歌榜", () -> playlist("3778678", "网易云热歌榜"));
    chip(r, "新歌榜", () -> playlist("3779629", "网易云新歌榜"));
    chip(r, "飙升榜", () -> playlist("19723756", "网易云飙升榜"));
    head("歌单导入");
    EditText id = edit("网易云公开歌单编号或链接");
    act(
        "预览并导入",
        () -> {
          Matcher m =
              Pattern.compile("(?:^|[?&]id=)(\\d{1,18})(?:$|&)")
                  .matcher(id.getText().toString().trim());
          if (m.find()) playlist(m.group(1), "网易云 " + m.group(1));
          else say("请输入歌单编号或带 id 的链接");
        });
    head("歌手与专辑");
    EditText k = edit("输入歌手或专辑名");
    LinearLayout bar = row();
    for (int type : new int[] {100, 10})
      chip(
          bar,
          type == 100 ? "歌手主页" : "专辑",
          () -> {
            String q = k.getText().toString().trim();
            if (q.isEmpty()) return;
            task(
                () ->
                    new JSONObject(
                            Online.get(
                                "https://music.163.com/api/search/get/web?s="
                                    + Online.encode(q)
                                    + "&type="
                                    + type
                                    + "&limit=6"))
                        .getJSONObject("result")
                        .getJSONArray(type == 100 ? "artists" : "albums"),
                rows -> {
                  for (int n = 0; n < rows.length(); n++) {
                    JSONObject x = rows.optJSONObject(n);
                    if (x == null) continue;
                    String name = x.optString("name"), uid = x.optString("id");
                    if (uid.matches("\\d+"))
                      act(
                          name,
                          () ->
                              browse(
                                  () ->
                                      tracks(
                                          new JSONObject(
                                                  Online.get(
                                                      "https://music.163.com/api/"
                                                          + (type == 100 ? "artist/" : "album/")
                                                          + uid))
                                              .getJSONArray(type == 100 ? "hotSongs" : "songs")),
                                  name));
                  }
                });
          });
  }

  void download() {
    Player.Song s = song();
    head("下载到手机");
    info("仅保存平台明确允许下载的标准音质文件，保存在应用私有目录。下载过程中请保持本页打开。");
    if (s != null && s.remote != null && s.remote.source == 0) {
      act(
          "检查下载权限 · " + s.title,
          () -> {
            if (getFilesDir().getUsableSpace() < 33554432) {
              say("空间不足");
              return;
            }
            task(
                () -> saveFree(s.remote),
                f -> {
                  String uri = Uri.fromFile(f).toString();
                  if (Sound.find(uri) < 0) {
                    Player.songs.add(new Player.Song(uri, s.title, s.remote.artist, 0));
                    Player.save(this);
                  }
                  prefs.edit().putString("download:" + s.uri, uri).apply();
                  String l = prefs.getString("line:" + s.uri, "");
                  if (!l.isEmpty()) prefs.edit().putString("line:" + uri, l).apply();
                  info("已入库 · " + s.title);
                });
          });
    } else info("请先播放网易云歌曲，或从已配对的电脑下载本地文件。");
    act("从电脑传歌", () -> startActivity(new Intent(this, Sync.class)));
    head("已完成");
    for (int i = 0; i < Player.songs.size(); i++) {
      int k = i;
      Player.Song x = Player.songs.get(i);
      if (x.uri.startsWith("file:")) act(x.title, () -> play(k));
    }
  }

  synchronized File saveFree(Online.Item x) throws Exception {
    Online.require(x.id.matches("[0-9]{1,18}"));
    File dir = new File(getFilesDir(), "lan");
    dir.mkdirs();
    File dest = new File(dir, "netease-" + x.id + ".mp3");
    if (dest.isFile()) return dest;
    JSONObject data =
        new JSONObject(
            Online.get(
                "https://music.163.com/api/v3/song/detail?c="
                    + Online.encode("[{\"id\":" + x.id + "}]")));
    JSONObject p = data.getJSONArray("privileges").getJSONObject(0),
        s = data.getJSONArray("songs").getJSONObject(0);
    Online.require(
        x.id.equals(p.optString("id"))
            && x.id.equals(s.optString("id"))
            && s.getInt("fee") == 0
            && p.getInt("fee") == 0
            && p.getInt("st") == 0
            && p.getInt("payed") == 0
            && p.getInt("dl") >= 128000
            && p.getInt("downloadMaxbr") >= 128000
            && s.getJSONObject("l").getInt("br") == 128000);
    int size = s.getJSONObject("l").getInt("size");
    Online.require(size > 0 && size <= 134217728 && size + 16777216L < dir.getUsableSpace());
    HttpURLConnection h = Online.connect(Online.resolve(x));
    File tmp = File.createTempFile("kmx", ".part", dir);
    try {
      Online.require(h.getResponseCode() == 200 && h.getContentType().startsWith("audio/"));
      try (InputStream in = h.getInputStream();
          FileOutputStream out = new FileOutputStream(tmp)) {
        byte[] b = new byte[65536];
        int n, total = 0;
        while ((n = in.read(b)) != -1) {
          total += n;
          Online.require(total <= size && !Thread.currentThread().isInterrupted());
          out.write(b, 0, n);
        }
        Online.require(total == size);
        out.getFD().sync();
      }
      java.nio.file.Files.move(tmp.toPath(), dest.toPath());
      return dest;
    } finally {
      tmp.delete();
      h.disconnect();
    }
  }

  static final Pattern word = Pattern.compile("<(\\d{1,3}):([0-5]\\d)\\.(\\d{1,3})>");

  static CharSequence color(String raw, int at) {
    Matcher m = word.matcher(raw);
    int off = 0, lit = 0;
    StringBuilder s = new StringBuilder();
    while (m.find()) {
      s.append(raw, off, m.start());
      off = m.end();
      int ms =
          (Integer.parseInt(m.group(1)) * 60 + Integer.parseInt(m.group(2))) * 1000
              + Integer.parseInt((m.group(3) + "00").substring(0, 3));
      if (ms <= at) lit = s.length();
    }
    s.append(raw.substring(off));
    SpannableString rich = new SpannableString(s);
    if (lit > 0) rich.setSpan(new ForegroundColorSpan(0xff62e5c0), 0, lit, 0);
    return rich;
  }

  void stage() {
    Player.Song s = song();
    if (s == null) {
      info("先播放一首歌");
      return;
    }
    int stamp = rev;
    ImageView pic = new ImageView(this);
    pic.setScaleType(ImageView.ScaleType.CENTER_CROP);
    pic.setClipToOutline(true);
    pic.setBackground(Skin.panel(this, card, 22, 0));
    pic.setImageDrawable(new Skin.Landscape(s.uri));
    int edge = Math.min(getResources().getDisplayMetrics().widthPixels - px(70), px(275));
    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(edge, edge);
    lp.gravity = Gravity.CENTER;
    lp.topMargin = px(22);
    body.addView(pic, lp);
    io.execute(
        () -> {
          Bitmap b = Sound.cover(this, s);
          if (b != null)
            ui.post(
                () -> {
                  if (stamp == rev) {
                    pic.setImageBitmap(b);
                    int c = b.getPixel(b.getWidth() / 3, b.getHeight() / 3);
                    root.setBackground(
                        new GradientDrawable(
                            GradientDrawable.Orientation.TOP_BOTTOM,
                            new int[] {
                              Color.rgb(Color.red(c) / 3, Color.green(c) / 3, Color.blue(c) / 3),
                              ink
                            }));
                  }
                });
        });
    TextView songName = label(s.title, 22, white);
    songName.setTypeface(Typeface.DEFAULT_BOLD);
    songName.setGravity(Gravity.CENTER);
    put(songName);
    TextView artist = label(s.detail(), 14, muted);
    artist.setGravity(Gravity.CENTER);
    put(artist);
    Spectrum bars = new Spectrum(this);
    body.addView(bars, -1, px(48));
    TextView line = label("", 21, white);
    line.setGravity(Gravity.CENTER);
    put(line);
    Lrc l = new Lrc(prefs.getString("line:" + s.uri, ""));
    SeekBar seek = new SeekBar(this);
    put(seek);
    seek.setOnSeekBarChangeListener(
        new SeekBar.OnSeekBarChangeListener() {
          public void onStartTrackingTouch(SeekBar v) {}

          public void onProgressChanged(SeekBar v, int x, boolean from) {}

          public void onStopTrackingTouch(SeekBar v) {
            if (Player.live != null) Player.live.seek(v.getProgress());
          }
        });
    LinearLayout controls = row();
    controls.setGravity(Gravity.CENTER);
    TextView prev =
        Skin.key(
            this,
            R.drawable.ic_skipback,
            "上一首",
            () -> startForegroundService(new Intent(this, Player.class).setAction("prev")));
    TextView center =
        Skin.key(
            this,
            R.drawable.ic_play,
            "播放",
            () -> startForegroundService(new Intent(this, Player.class).setAction("toggle")));
    Skin.surface(center, mint, 30, 0);
    TextView next =
        Skin.key(
            this,
            R.drawable.ic_skipforward,
            "下一首",
            () -> startForegroundService(new Intent(this, Player.class).setAction("next")));
    controls.addView(prev, px(84), px(56));
    controls.addView(center, px(56), px(56));
    controls.addView(next, px(84), px(56));
    seek.setThumbTintList(android.content.res.ColorStateList.valueOf(mint));
    seek.setProgressTintList(android.content.res.ColorStateList.valueOf(mint));
    LinearLayout options = row();
    chip(options, "队列", () -> go("队列"));
    chip(options, "音效", () -> go("设置"));
    chip(options, "下载", () -> go("下载"));
    act(
        "开启音频频谱",
        () -> {
          if (checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) != 0) {
            requestPermissions(new String[] {android.Manifest.permission.RECORD_AUDIO}, 45);
            return;
          }
          prefs.edit().putBoolean("visual", true).apply();
          go(page);
        });
    info("安卓频谱需要录音权限，只分析播放器音频会话，不录制或保存麦克风声音。");
    act(
        "关闭频谱",
        () -> {
          prefs.edit().putBoolean("visual", false).apply();
          go(page);
        });
    if (s.remote != null && s.remote.source == 0)
      act(
          "获取逐字、译文和罗马音",
          () -> {
            task(
                () -> advanced(s.remote.id),
                raw -> {
                  prefs.edit().putString("line:" + s.uri, raw).apply();
                  go(page);
                });
          });
    ui.post(
        new Runnable() {
          public void run() {
            if (isDestroyed() || stamp != rev) return;
            if (s != song()) {
              go(page);
              return;
            }
            Player p = Player.live;
            boolean playing = p != null && (p.want || p.playing);
            if (center.getTag() == null || center.isSelected() != playing) {
              center.setTag("control");
              center.setSelected(playing);
              Skin.glyph(
                  center,
                  playing ? R.drawable.ic_pause : R.drawable.ic_play,
                  playing ? "暂停" : "播放",
                  ink,
                  25);
            }
            int pos = p == null ? 0 : p.position();
            if (p != null && p.ready && !seek.isPressed()) {
              seek.setMax(p.duration());
              seek.setProgress(pos);
            }
            if (vis == null
                && p != null
                && p.ready
                && prefs.getBoolean("visual", false)
                && checkSelfPermission(android.Manifest.permission.RECORD_AUDIO) == 0) {
              try {
                int id = p.media.getAudioSessionId();
                if (id != 0) {
                  vis = new Visualizer(id);
                  vis.setCaptureSize(Visualizer.getCaptureSizeRange()[0]);
                  vis.setEnabled(true);
                }
              } catch (Exception e) {
                prefs.edit().putBoolean("visual", false).apply();
              }
            }
            int n = l.line(pos);
            if (n >= 0) {
              String x = l.text.get(n).replaceAll("<[^>]+>", "").trim();
              line.setTextColor(
                  x.matches("^(女|B|她)[：:].*")
                      ? 0xffffadb7
                      : x.matches("^(男|A|他)[：:].*") ? 0xff99d8ff : white);
            }
            line.setText(n < 0 ? "♫" : color(l.text.get(n), pos));
            float z = p != null && p.playing ? 1f + .017f * (float) Math.sin(pos / 1100.0) : 1;
            pic.setScaleX(z);
            pic.setScaleY(z);
            bars.invalidate();
            ui.postDelayed(this, 105);
          }
        });
  }

  class Spectrum extends View {
    Paint pen = new Paint();

    Spectrum(Context c) {
      super(c);
      pen.setColor(mint);
    }

    protected void onDraw(Canvas c) {
      if (vis == null) return;
      try {
        byte[] a = new byte[vis.getCaptureSize()];
        if (vis.getFft(a) != Visualizer.SUCCESS) return;
        float step = getWidth() / 30f;
        for (int i = 0; i < 30; i++) {
          double amp = Math.hypot(a[2 * i + 2], a[2 * i + 3]);
          float h = (float) Math.min(getHeight(), px(2) + Math.log1p(amp) * getHeight() / 4);
          c.drawRect(i * step, getHeight() - h, i * step + step * .62f, getHeight(), pen);
        }
      } catch (Exception ignored) {
      }
    }
  }

  static String advanced(String id) throws Exception {
    JSONObject data =
        new JSONObject(
            Online.get(
                "https://music.163.com/api/song/lyric?id=" + id + "&lv=-1&tv=-1&rv=-1&yv=-1"));
    String raw = data.getJSONObject("lrc").getString("lyric");
    StringBuilder timed = new StringBuilder();
    if (data.has("yrc")) {
      Pattern tokens = Pattern.compile("\\((\\d+),\\d+,\\d+\\)([^()]*)");
      for (String line : data.getJSONObject("yrc").optString("lyric").split("\\n")) {
        Matcher m = tokens.matcher(line);
        boolean first = true;
        while (m.find()) {
          int at = Integer.parseInt(m.group(1));
          String time =
              String.format(Locale.ROOT, "%02d:%02d.%03d", at / 60000, at / 1000 % 60, at % 1000);
          if (first) timed.append("[").append(time).append("]");
          first = false;
          timed.append("<").append(time).append(">").append(m.group(2));
        }
        if (!first) timed.append("\n");
      }
    }
    if (timed.length() > 0) raw = timed.toString();
    for (String k : new String[] {"tlyric", "romalrc"})
      if (data.optJSONObject(k) != null) raw += "\n" + data.optJSONObject(k).optString("lyric");
    Online.require(raw.trim().length() > 0 && raw.length() < 150000);
    return raw;
  }

  public void onRequestPermissionsResult(int c, String[] p, int[] status) {
    super.onRequestPermissionsResult(c, p, status);
    if (c == 45 && status.length > 0 && status[0] == 0) {
      prefs.edit().putBoolean("visual", true).apply();
      go(page);
    }
  }

  public void onDestroy() {
    rev++;
    if (vis != null) vis.release();
    io.shutdownNow();
    ui.removeCallbacksAndMessages(null);
    super.onDestroy();
  }
}
