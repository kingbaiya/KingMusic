package app.kingmusic.player;

import android.app.*;
import android.content.*;
import android.database.Cursor;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import android.text.*;
import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;

public class Home extends Activity {
  static final int BG = 0xff0d1219,
      CARD = 0xff19242e,
      MINT = 0xff60e6c1,
      WHITE = 0xfff6fafc,
      MUTED = 0xff9cabb9;
  final Handler timer = new Handler(Looper.getMainLooper());
  int lastCount = -1;
  final ArrayList<Integer> rows = new ArrayList<>();
  TextView current, clock, count, toggle, empty;
  EditText filter;
  ListView list;
  SeekBar seek;
  boolean dragging;
  int old = -2;

  int dp(int n) {
    return Math.round(getResources().getDisplayMetrics().density * n);
  }

  LinearLayout box(boolean horizontal) {
    LinearLayout v = new LinearLayout(this);
    v.setOrientation(horizontal ? 0 : 1);
    v.setGravity(Gravity.CENTER_VERTICAL);
    return v;
  }

  GradientDrawable fill(int color, int r) {
    GradientDrawable b = new GradientDrawable();
    b.setColor(color);
    b.setCornerRadius(dp(r));
    return b;
  }

  TextView text(String label, int size, int color) {
    TextView v = new TextView(this);
    v.setText(label);
    v.setTextSize(size);
    v.setTextColor(color);
    v.setSingleLine();
    v.setEllipsize(TextUtils.TruncateAt.END);
    return v;
  }

  TextView button(String label, boolean primary, View.OnClickListener l) {
    TextView v = text(label, 15, primary ? BG : WHITE);
    v.setBackground(fill(primary ? MINT : CARD, 26));
    v.setGravity(Gravity.CENTER);
    v.setTypeface(Typeface.DEFAULT_BOLD);
    v.setOnClickListener(l);
    v.setPadding(dp(14), 0, dp(14), 0);
    v.setFocusable(true);
    return v;
  }

  void add(LinearLayout row, View v, int w, int h, float weight, int margin) {
    LinearLayout.LayoutParams p =
        new LinearLayout.LayoutParams(w > 0 ? dp(w) : w, h > 0 ? dp(h) : h, weight);
    p.topMargin = dp(margin);
    row.addView(v, p);
  }

  final String[] sections = {"本地", "在线", "喜欢", "歌单", "歌词"};
  volatile int revision = 0;
  int page = 0, completed = 0, total = 0, failures = 0, highlight = -1;
  String term = "", playlist = "", importTarget = "";
  boolean changing;
  TextView action, like, addSong, swap, sub;
  LinearLayout stripe, input;
  HorizontalScrollView rail;
  TextView[] tabs = new TextView[5];
  TextView playAll;
  final ArrayList<Online.Item> results = new ArrayList<>();
  final ArrayList<ArrayList<Online.Item>> groups = new ArrayList<>();
  final boolean[] enabled = {true, true, true, true, true};
  final java.util.concurrent.ExecutorService pool =
      java.util.concurrent.Executors.newFixedThreadPool(5);
  SharedPreferences prefs;
  final LinkedHashMap<String, LinkedHashSet<String>> mixes = new LinkedHashMap<>();
  final LinkedHashSet<String> likes = new LinkedHashSet<>();
  Lrc lyric = new Lrc("");
  String lyricKey = "";
  long followAfter;

  void init() {
    prefs = getSharedPreferences("music", 0);
    for (int i = 0; i < 5; i++) {
      groups.add(new ArrayList<>());
      enabled[i] = prefs.getBoolean("use" + i, true);
    }
    try {
      JSONObject obj = new JSONObject(prefs.getString("sets", "{}"));
      JSONArray a = obj.optJSONArray("likes");
      if (a != null) for (int i = 0; i < a.length(); i++) likes.add(a.getString(i));
      JSONArray lists = obj.optJSONArray("lists");
      if (lists != null)
        for (int i = 0; i < lists.length(); i++) {
          JSONArray row = lists.getJSONArray(i);
          LinkedHashSet<String> ids = new LinkedHashSet<>();
          for (int j = 1; j < row.length(); j++) ids.add(row.getString(j));
          mixes.put(row.getString(0), ids);
        }
    } catch (JSONException ignored) {
    }
  }

  void persist() {
    try {
      JSONArray a = new JSONArray();
      for (String name : mixes.keySet()) {
        JSONArray row = new JSONArray().put(name);
        for (String uri : mixes.get(name)) row.put(uri);
        a.put(row);
      }
      prefs
          .edit()
          .putString(
              "sets",
              new JSONObject().put("likes", new JSONArray(likes)).put("lists", a).toString())
          .apply();
    } catch (JSONException e) {
      note("保存失败");
    }
  }

  void note(String s) {
    Toast.makeText(this, s, Toast.LENGTH_SHORT).show();
  }

  Player.Song selected() {
    return Player.index < 0 ? null : Player.songs.get(Player.index);
  }

  void hideKeyboard() {
    getSystemService(android.view.inputmethod.InputMethodManager.class)
        .hideSoftInputFromWindow(filter.getWindowToken(), 0);
    filter.clearFocus();
  }

  void go(int next) {
    hideKeyboard();
    page = next;
    for (int i = 0; i < tabs.length; i++) {
      tabs[i].setTextColor(i == page ? MINT : MUTED);
      tabs[i].setBackground(fill(i == page ? 0xff183931 : BG, 14));
    }
    changing = true;
    filter.setText(page == 1 ? term : "");
    changing = false;
    filter.setHint(page == 1 ? "搜索歌曲、歌手" : page == 3 ? "输入新歌单名称" : "筛选歌曲");
    input.setVisibility(page == 4 ? View.GONE : View.VISIBLE);
    action.setVisibility(page == 1 || page == 3 ? View.VISIBLE : View.GONE);
    action.setText(page == 1 ? "搜索" : "新建");
    setupRail();
    refresh();
    list.setSelection(0);
    if (page == 4) {
      followAfter = 0;
      loadLyrics();
    }
  }

  void chip(String s, boolean active, View.OnClickListener on) {
    TextView b = button(s, active, on);
    b.setTextSize(13);
    add(stripe, b, -2, 35, 0, 0);
    add(stripe, new View(this), 7, 1, 0, 0);
  }

  void setupRail() {
    stripe.removeAllViews();
    rail.setVisibility(page == 1 || page == 3 || page == 4 ? View.VISIBLE : View.GONE);
    if (page == 1) {
      for (int i = 0; i < 5; i++) {
        final int k = i;
        chip(
            Online.NAMES[i],
            enabled[i],
            v -> {
              int n = 0;
              for (boolean b : enabled) if (b) n++;
              if (n == 1 && enabled[k]) {
                note("至少保留一个来源");
                return;
              }
              enabled[k] = !enabled[k];
              prefs.edit().putBoolean("use" + k, enabled[k]).apply();
              setupRail();
              search();
            });
      }
    } else if (page == 3) {
      if (playlist.isEmpty() && !mixes.isEmpty()) playlist = mixes.keySet().iterator().next();
      for (String name : mixes.keySet())
        chip(
            name,
            name.equals(playlist),
            v -> {
              playlist = name;
              setupRail();
              refresh();
              list.setSelection(0);
            });
    } else if (page == 4) {
      chip(
          "导入 LRC",
          false,
          v -> {
            if (selected() == null) {
              note("请先播放一首歌曲");
              return;
            }
            importTarget = selected().uri;
            startActivityForResult(
                new Intent(Intent.ACTION_OPEN_DOCUMENT)
                    .addCategory(Intent.CATEGORY_OPENABLE)
                    .setType("*/*"),
                43);
          });
      chip("匹配歌词", true, v -> fetchLyrics());
      chip(
          "回到当前行",
          false,
          v -> {
            followAfter = 0;
            highlight = -2;
          });
    }
  }

  void toggleLike() {
    Player.Song s = selected();
    if (s == null) return;
    if (!likes.remove(s.uri)) likes.add(s.uri);
    persist();
    refresh();
  }

  void saveSong() {
    if (selected() == null) return;
    if (page != 3 || playlist.isEmpty()) {
      go(3);
      note(mixes.isEmpty() ? "请先新建歌单" : "选择歌单，再点加入");
      return;
    }
    LinkedHashSet<String> set = mixes.get(playlist);
    if (!set.remove(selected().uri)) set.add(selected().uri);
    persist();
    refresh();
  }

  void submit() {
    hideKeyboard();
    if (page == 1) search();
    if (page == 3) {
      String name = filter.getText().toString().trim();
      if (name.length() < 1 || name.length() > 24 || mixes.containsKey(name)) {
        note("请用 1 至 24 个字，名称不能重复");
        return;
      }
      mixes.put(name, new LinkedHashSet<>());
      playlist = name;
      persist();
      filter.setText("");
      setupRail();
      refresh();
      rail.post(() -> rail.fullScroll(View.FOCUS_RIGHT));
    }
  }

  void search() {
    final int token = ++revision;
    final String q = term = filter.getText().toString().trim();
    completed = failures = total = 0;
    results.clear();
    for (ArrayList<Online.Item> a : groups) a.clear();
    if (q.isEmpty() || q.length() > 100) {
      refresh();
      if (q.length() > 100) note("搜索词过长");
      return;
    }
    for (int i = 0; i < enabled.length; i++)
      if (enabled[i]) {
        total++;
        final int k = i;
        pool.execute(
            () -> {
              if (token != revision) return;
              ArrayList<Online.Item> a = null;
              try {
                a = Online.search(k, q);
              } catch (Exception ignored) {
              }
              final ArrayList<Online.Item> found = a;
              runOnUiThread(
                  () -> {
                    if (isDestroyed() || token != revision) return;
                    completed++;
                    if (found == null) failures++;
                    else groups.get(k).addAll(found);
                    results.clear();
                    for (int r = 0; r < 20; r++)
                      for (ArrayList<Online.Item> group : groups)
                        if (r < group.size()) results.add(group.get(r));
                    results.sort(
                        (x, y) ->
                            Boolean.compare(
                                y.title.equalsIgnoreCase(q), x.title.equalsIgnoreCase(q)));
                    if (page == 1) refresh();
                  });
            });
      }
    refresh();
  }

  void activate(int n) {
    hideKeyboard();
    if (page == 4) {
      if (n < lyric.times.size() && Player.live != null) {
        Player.live.seek(lyric.times.get(n));
        followAfter = 0;
      }
      return;
    }
    if (page == 1) {
      if (n >= results.size()) return;
      Online.Item r = results.get(n);
      int idx = find(r.key());
      if (idx < 0) {
        idx = Player.songs.size();
        Player.songs.add(new Player.Song(r.key(), r.title, r.artist, r.seconds));
        Player.save(this);
      }
      if (!Player.queue.contains(idx)) Player.queue.add(idx);
      command("pick", idx);
    } else {
      if (n >= rows.size()) return;
      int idx = rows.get(n);
      if (Player.queue.isEmpty()) Player.queue.addAll(rows);
      if (!Player.queue.contains(idx)) Player.queue.add(idx);
      command("pick", idx);
    }
  }

  int find(String key) {
    for (int i = 0; i < Player.songs.size(); i++) if (Player.songs.get(i).uri.equals(key)) return i;
    return -1;
  }

  void loadLyrics() {
    String key = selected() == null ? "" : selected().uri;
    lyricKey = key;
    lyric = new Lrc(prefs.getString("line:" + key, ""));
    highlight = -2;
    refresh();
  }

  void setLyric(String key, String raw) {
    if (raw == null
        || raw.trim().isEmpty()
        || raw.length() > 150000
        || raw.indexOf(0) >= 0
        || new Lrc(raw).text.isEmpty()) {
      note("未找到有效歌词");
      return;
    }
    prefs.edit().putString("line:" + key, raw).apply();
    if (page == 4 && selected() != null && selected().uri.equals(key)) loadLyrics();
    note("歌词已保存到手机");
  }

  void fetchLyrics() {
    Player.Song s = selected();
    if (s == null) {
      note("请先播放一首歌曲");
      return;
    }
    if (prefs.contains("line:" + s.uri)) {
      note("已保存歌词，如需替换请导入 LRC");
      return;
    }
    Online.Item r = s.remote;
    if (r == null) {
      String[] parts = s.title.split(" - ", 2);
      if (parts.length != 2) {
        note("本地匹配需使用「歌手 - 歌名」文件名，或直接导入 LRC");
        return;
      }
      r = new Online.Item(-1, "", parts[1], parts[0], 0);
    }
    final Online.Item q = r;
    note("正在匹配歌词");
    pool.execute(
        () -> {
          try {
            String raw = Online.lyrics(q);
            runOnUiThread(
                () -> {
                  if (!isDestroyed() && !prefs.contains("line:" + s.uri)) setLyric(s.uri, raw);
                });
          } catch (Exception e) {
            runOnUiThread(() -> note("未匹配到歌词，可导入本地 LRC"));
          }
        });
  }

  void importLyrics(Uri uri) {
    final String key = importTarget;
    if (key.isEmpty() || uri == null) return;
    pool.execute(
        () -> {
          try {
            String raw = Lrc.decode(Online.read(getContentResolver().openInputStream(uri), 350000));
            runOnUiThread(
                () -> {
                  if (!isDestroyed()) setLyric(key, raw);
                });
          } catch (Exception e) {
            runOnUiThread(() -> note("文件无法读取或超过 350 KB"));
          }
        });
  }

  public void onCreate(Bundle state) {
    super.onCreate(state);
    Player.load(this);
    init();
    LinearLayout root = box(false);
    root.setBackgroundColor(BG);
    root.setPadding(dp(18), dp(12), dp(18), dp(12));
    if (Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      root.setOnApplyWindowInsetsListener(
          (v, i) -> {
            Insets b =
                i.getInsets(
                    WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime());
            v.setPadding(b.left + dp(18), b.top + dp(12), b.right + dp(18), b.bottom + dp(12));
            return i;
          });
    }
    setContentView(root);
    LinearLayout top = box(true);
    ImageView logo = new ImageView(this);
    logo.setImageResource(R.drawable.logo);
    add(top, logo, 36, 36, 0, 0);
    TextView title = text("  KingMusic", 22, WHITE);
    title.setTypeface(Typeface.DEFAULT_BOLD);
    add(top, title, 0, -2, 1, 0);
    TextView transfer = button("电脑传歌", false, v -> startActivity(new Intent(this, Sync.class)));
    transfer.setTextSize(13);
    transfer.setPadding(dp(9), 0, dp(9), 0);
    add(top, transfer, -2, 44, 0, 0);
    add(top, new View(this), dp(6), 1, 0, 0);
    add(top, button("＋ 导入", true, v -> pick()), -2, 44, 0, 0);
    add(root, top, -1, -2, 0, 0);
    HorizontalScrollView shortcuts = new HorizontalScrollView(this);
    shortcuts.setHorizontalScrollBarEnabled(false);
    LinearLayout links = box(true);
    shortcuts.addView(links);
    for (String dest : new String[] {"发现", "私人 FM", "播放页", "队列", "下载", "听歌报告", "音乐库", "设置"}) {
      TextView b =
          button(
              dest,
              false,
              v -> startActivity(new Intent(this, Studio.class).putExtra("page", dest)));
      b.setTextSize(13);
      add(links, b, -2, 36, 0, 0);
      add(links, new View(this), 6, 1, 0, 0);
    }
    add(root, shortcuts, -1, 38, 0, 8);
    LinearLayout nav = box(true);
    for (int i = 0; i < 5; i++) {
      final int j = i;
      tabs[i] = text(sections[i], 15, MUTED);
      tabs[i].setGravity(Gravity.CENTER);
      tabs[i].setOnClickListener(v -> go(j));
      add(nav, tabs[i], 0, 42, 1, 0);
    }
    add(root, nav, -1, -2, 0, 10);
    input = box(true);
    filter = new EditText(this);
    filter.setHint("搜索本地歌曲");
    filter.setTextSize(15);
    filter.setTextColor(WHITE);
    filter.setHintTextColor(MUTED);
    filter.setSingleLine();
    filter.setPadding(dp(16), 0, dp(16), 0);
    filter.setBackground(fill(CARD, 16));
    add(input, filter, 0, 44, 1, 0);
    filter.setImeOptions(android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
    filter.setOnEditorActionListener(
        (v, k, e) -> {
          submit();
          return true;
        });
    action = button("搜索", true, v -> submit());
    add(input, new View(this), 6, 1, 0, 0);
    add(input, action, -2, 44, 0, 0);
    add(root, input, -1, -2, 0, 6);
    rail = new HorizontalScrollView(this);
    rail.setHorizontalScrollBarEnabled(false);
    stripe = box(true);
    rail.addView(stripe);
    add(root, rail, -1, 38, 0, 9);
    LinearLayout head = box(true);
    count = text("", 13, MUTED);
    add(head, count, 0, 36, 1, 0);
    playAll =
        button(
            "播放全部",
            false,
            v -> {
              if (rows.isEmpty() || page == 1 || page == 4) return;
              Player.queue.clear();
              Player.queue.addAll(rows);
              command("pick", rows.get(0));
            });
    playAll.setTextSize(13);
    add(head, playAll, -2, 36, 0, 0);
    add(root, head, -1, 38, 0, 4);
    list = new ListView(this);
    list.setDivider(null);
    list.setAdapter(adapter);
    list.setOnItemClickListener((p, v, i, id) -> activate(i));
    empty = text("", 16, MUTED);
    empty.setSingleLine(false);
    empty.setGravity(Gravity.CENTER);
    add(root, empty, -1, 0, 1, 0);
    add(root, list, -1, 0, 1, 0);
    list.setEmptyView(empty);

    list.setOnTouchListener(
        (v, e) -> {
          if (page == 4) {
            highlight = -2;
            followAfter = android.os.SystemClock.uptimeMillis() + 4500;
          }
          ;
          return false;
        });
    LinearLayout info = box(true);
    current = text("", 17, MINT);
    current.setTypeface(Typeface.DEFAULT_BOLD);
    current.setOnClickListener(v -> go(4));
    add(info, current, 0, 44, 1, 0);
    like = button("♡", false, v -> toggleLike());
    like.setTextSize(20);
    like.setTextColor(MINT);
    like.setContentDescription("喜欢当前歌曲");
    addSong = button("＋歌单", false, v -> saveSong());
    addSong.setTextSize(13);
    swap =
        button(
            "换源",
            false,
            v -> {
              Player.Song s = selected();
              if (s != null) {
                go(1);
                filter.setText(s.title);
                search();
              }
            });
    swap.setTextSize(13);
    for (TextView b : new TextView[] {like, addSong, swap}) {
      b.setPadding(dp(8), 0, dp(8), 0);
      add(info, b, -2, 40, 0, 0);
    }
    add(root, info, -1, -2, 0, 4);
    sub = text("", 12, MUTED);
    add(root, sub, -1, 19, 0, 0);
    LinearLayout progress = box(true);
    seek = new SeekBar(this);
    seek.setProgressTintList(android.content.res.ColorStateList.valueOf(MINT));
    seek.setThumbTintList(android.content.res.ColorStateList.valueOf(MINT));
    clock = text("", 12, MUTED);
    add(progress, seek, 0, 36, 1, 0);
    add(progress, clock, -2, -2, 0, 0);
    add(root, progress, -1, -2, 0, 0);
    seek.setOnSeekBarChangeListener(
        new SeekBar.OnSeekBarChangeListener() {
          public void onStartTrackingTouch(SeekBar s) {
            dragging = true;
          }

          public void onProgressChanged(SeekBar s, int pos, boolean user) {
            if (user) clock.setText(time(pos) + " / " + time(s.getMax()));
          }

          public void onStopTrackingTouch(SeekBar s) {
            dragging = false;
            if (Player.live != null) Player.live.seek(s.getProgress());
          }
        });
    LinearLayout buttons = box(true);
    add(buttons, button("上一首", false, v -> command("prev", 0)), 0, 48, 1, 0);
    add(buttons, new View(this), 10, 1, 0, 0);
    toggle =
        button(
            "播放",
            true,
            v -> {
              if (Player.songs.isEmpty()) pick();
              else command("toggle", Math.max(0, Player.index));
            });
    add(buttons, toggle, 0, 48, 1.25f, 0);
    add(buttons, new View(this), 10, 1, 0, 0);
    add(buttons, button("下一首", false, v -> command("next", 0)), 0, 48, 1, 0);
    add(root, buttons, -1, -2, 0, 4);
    filter.addTextChangedListener(
        new TextWatcher() {
          public void beforeTextChanged(CharSequence s, int st, int n, int a) {}

          public void onTextChanged(CharSequence s, int st, int b, int n) {
            if (changing) return;
            if (page == 1 && !term.contentEquals(s)) {
              revision++;
              term = "";
              completed = total = failures = 0;
              results.clear();
              refresh();
            } else if (page != 3) refresh();
          }

          public void afterTextChanged(Editable e) {}
        });
    go(0);
  }

  void command(String action, int n) {
    if (Player.songs.isEmpty()) return;
    Sound.queue(this);
    startForegroundService(new Intent(this, Player.class).setAction(action).putExtra("index", n));
  }

  void now() {
    Player.Song s = selected();
    current.setText(s == null ? "尚未播放" : s.title);
    sub.setText(s == null ? "选一首喜欢的歌" : Player.error.isEmpty() ? s.detail() : Player.error);
    like.setText(s != null && likes.contains(s.uri) ? "♥" : "♡");
    addSong.setText(
        page != 3
            ? "＋歌单"
            : s != null && mixes.containsKey(playlist) && mixes.get(playlist).contains(s.uri)
                ? "移出"
                : "加入");
    swap.setVisibility(s == null ? View.GONE : View.VISIBLE);
  }

  void refresh() {
    lastCount = Player.songs.size();
    rows.clear();
    String q = filter.getText().toString().trim().toLowerCase(Locale.ROOT);
    if (page == 1) {
      count.setText(
          term.isEmpty()
              ? "点亮的来源参与搜索，点名称开关"
              : results.size()
                  + " 首 · 已查 "
                  + completed
                  + "/"
                  + total
                  + (failures > 0 ? " · " + failures + " 个来源无响应" : ""));
      empty.setText(
          total == 0 ? "输入歌名，点搜索\n\n结果需在播放时确认可用性" : completed < total ? "正在搜索…" : "没有找到结果，试试其他来源");
    } else if (page == 4) {
      count.setText(
          lyric.text.isEmpty()
              ? "匹配时将歌名和歌手发送至歌词服务"
              : lyric.times.isEmpty() ? "纯文本歌词" : "同步歌词 · 点任意一行跳转");
      empty.setText(selected() == null ? "请先播放歌曲" : "暂无歌词，可导入 LRC 或在线匹配");
    } else {
      if (page == 3) {
        if (mixes.containsKey(playlist))
          for (String key : mixes.get(playlist)) {
            int idx = find(key);
            if (idx >= 0) rows.add(idx);
          }
      } else
        for (int i = 0; i < Player.songs.size(); i++) {
          Player.Song song = Player.songs.get(i);
          if ((page == 0 ? song.remote == null : likes.contains(song.uri))
              && (song.title + " " + song.detail()).toLowerCase(Locale.ROOT).contains(q))
            rows.add(i);
        }
      count.setText((page == 3 ? playlist : sections[page]) + "   ·   " + rows.size() + " 首");
      empty.setText(
          page == 3
              ? mixes.isEmpty() ? "输入歌单名称，点击新建" : "点底部「加入」收藏当前歌曲"
              : page == 2
                  ? "点播放栏的 ♡ 收藏歌曲"
                  : q.isEmpty() ? "把喜欢的歌带在身边\n\n点右上角导入，可一次选择多首" : "没有找到匹配的歌曲");
    }
    playAll.setVisibility(page != 1 && page != 4 && !rows.isEmpty() ? View.VISIBLE : View.GONE);
    now();
    adapter.notifyDataSetChanged();
  }

  final BaseAdapter adapter =
      new BaseAdapter() {
        public int getCount() {
          return page == 1 ? results.size() : page == 4 ? lyric.text.size() : rows.size();
        }

        public Object getItem(int n) {
          return page == 1 ? results.get(n) : page == 4 ? lyric.text.get(n) : rows.get(n);
        }

        public long getItemId(int n) {
          return n;
        }

        public View getView(int n, View recycled, ViewGroup parent) {
          LinearLayout item = (LinearLayout) recycled;
          if (item == null) {
            item = box(false);
            item.setMinimumHeight(dp(62));
            item.setPadding(dp(12), dp(9), dp(12), dp(9));
            add(item, text("", 16, WHITE), -1, -2, 0, 0);
            add(item, text("", 12, MUTED), -1, -2, 0, 4);
          }
          TextView name = (TextView) item.getChildAt(0), detail = (TextView) item.getChildAt(1);
          boolean on;
          name.setSingleLine(page != 4);
          name.setTextSize(page == 4 ? 19 : 16);
          detail.setVisibility(page == 4 ? View.GONE : View.VISIBLE);
          if (page == 4) {
            on = highlight == n;
            name.setText(lyric.text.get(n));
          } else {
            String key, title, desc;
            if (page == 1) {
              Online.Item song = results.get(n);
              key = song.key();
              title = song.title;
              desc = song.artist + "  ·  " + Online.NAMES[song.source];
            } else {
              Player.Song song = Player.songs.get(rows.get(n));
              key = song.uri;
              title = song.title;
              desc = song.detail();
            }
            on = selected() != null && selected().uri.equals(key);
            name.setText((on ? "♫  " : "") + title);
            detail.setText((likes.contains(key) ? "♥   " : "") + desc);
          }
          name.setTypeface(on ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
          name.setTextColor(on ? MINT : page == 4 ? MUTED : WHITE);
          item.setBackground(fill(on ? 0xff163530 : BG, 14));
          return item;
        }
      };

  protected void onDestroy() {
    revision++;
    pool.shutdownNow();
    super.onDestroy();
  }

  void pick() {
    Intent i =
        new Intent(Intent.ACTION_OPEN_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType("audio/*")
            .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
    i.addFlags(
        Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION);
    startActivityForResult(i, 42);
  }

  protected void onActivityResult(int code, int result, Intent data) {
    super.onActivityResult(code, result, data);
    if (code == 43 && result == RESULT_OK && data != null) {
      importLyrics(data.getData());
      return;
    }
    if (code != 42 || result != RESULT_OK || data == null) return;
    LinkedHashSet<Uri> uris = new LinkedHashSet<>();
    if (data.getData() != null) uris.add(data.getData());
    ClipData clip = data.getClipData();
    if (clip != null)
      for (int i = 0; i < clip.getItemCount(); i++) uris.add(clip.getItemAt(i).getUri());
    Context app = getApplicationContext();
    new Thread(
            () -> {
              ArrayList<Player.Song> found = new ArrayList<>();
              for (Uri uri : uris)
                try {
                  if (uri == null || !"content".equals(uri.getScheme())) continue;
                  ContentResolver cr = app.getContentResolver();
                  cr.takePersistableUriPermission(uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
                  String name = uri.getLastPathSegment();
                  try (Cursor cursor =
                      cr.query(
                          uri, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) name = cursor.getString(0);
                  }
                  if (name != null)
                    found.add(new Player.Song(uri.toString(), name.replaceFirst("\\.[^.]+$", "")));
                } catch (Exception ignored) {
                }
              runOnUiThread(
                  () -> {
                    HashSet<String> seen = new HashSet<>();
                    for (Player.Song s : Player.songs) seen.add(s.uri);
                    int n = 0;
                    for (Player.Song s : found)
                      if (seen.add(s.uri)) {
                        Player.songs.add(s);
                        n++;
                      }
                    Player.save(app);
                    Toast.makeText(app, "已加入 " + n + " 首，跳过重复或无法读取的文件", Toast.LENGTH_SHORT).show();
                    if (!isDestroyed()) {
                      go(0);
                    }
                  });
            })
        .start();
  }

  String time(int ms) {
    return String.format(Locale.ROOT, "%d:%02d", ms / 60000, ms / 1000 % 60);
  }

  final Runnable tick =
      new Runnable() {
        public void run() {
          if (lastCount != Player.songs.size()) refresh();
          Player p = Player.live;
          int i = Player.index;

          if (old != i) {
            old = i;
            now();
            if (page == 4) loadLyrics();
            else adapter.notifyDataSetChanged();
          }
          if (i >= 0 && !Player.error.isEmpty()) sub.setText(Player.error);
          else if (i >= 0 && p != null)
            sub.setText(p.want && !p.ready ? "正在准备音频…" : selected().detail());
          if (page == 4
              && p != null
              && p.ready
              && !lyric.times.isEmpty()
              && android.os.SystemClock.uptimeMillis() > followAfter) {
            int line = lyric.line(p.position());
            if (line != highlight) {
              highlight = line;
              adapter.notifyDataSetChanged();
              if (line >= 0) list.smoothScrollToPositionFromTop(line, list.getHeight() / 3, 240);
            }
          }
          toggle.setText(
              Player.songs.isEmpty() ? "导入音乐" : p != null && (p.playing || p.want) ? "暂停" : "播放");
          if (!dragging) {
            int pos = p == null ? 0 : p.position(), end = p == null ? 0 : p.duration();
            seek.setEnabled(end > 0);
            seek.setMax(end);
            seek.setProgress(pos);
            clock.setText(time(pos) + " / " + time(end));
          }
          timer.postDelayed(this, 450);
        }
      };

  protected void onResume() {
    super.onResume();
    likes.clear();
    mixes.clear();
    init();
    old = -2;
    if (page == 4) loadLyrics();
    refresh();
    timer.post(tick);
  }

  protected void onPause() {
    timer.removeCallbacks(tick);
    super.onPause();
  }
}
