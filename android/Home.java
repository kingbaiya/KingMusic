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
  static final int BG = Skin.BG,
      CARD = Skin.CARD,
      MINT = Skin.MINT,
      WHITE = Skin.WHITE,
      MUTED = Skin.MUTED;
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
    v.setGravity(Gravity.CENTER_VERTICAL);
    v.setMaxLines(1);
    v.setEllipsize(TextUtils.TruncateAt.END);
    return v;
  }

  TextView button(String label, boolean primary, View.OnClickListener l) {
    TextView v = text(label, 15, primary ? BG : WHITE);
    Skin.surface(v, primary ? MINT : CARD, 22, primary ? 0 : Skin.EDGE);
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

  final String[] sections = {"曲库", "搜索", "我的", "歌单", "歌词", "首页"};
  volatile int revision = 0;
  int page = 0, completed = 0, total = 0, failures = 0, highlight = -1;
  String term = "", playlist = "", importTarget = "";
  boolean changing;
  TextView action, like, addSong, sub;
  LinearLayout stripe, input;
  HorizontalScrollView rail;
  TextView[] tabs = new TextView[6];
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
      if (groups.size() <= i) groups.add(new ArrayList<>());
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
    if (next == 4 && page != 4) returnPage = page;
    page = next;
    moreLyrics = false;
    root.setBackground(lyricsBackground());
    chrome();
    list.setPadding(0, 0, 0, page == 4 ? dp(130) : 0);
    list.setClipToPadding(false);
    Skin.leading(filter, page == 3 ? R.drawable.ic_plus : R.drawable.ic_search, MUTED, 18);
    changing = true;
    filter.setText(page == 1 ? term : "");
    changing = false;
    filter.setHint(page == 1 ? "搜索歌曲、歌手" : page == 3 ? "输入新歌单名称" : "筛选歌曲");
    rail.scrollTo(0, 0);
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
    b.setTextColor(active ? MINT : WHITE);
    Skin.surface(b, active ? Skin.ACTIVE : CARD, 20, active ? 0x3560e6c1 : Skin.EDGE);
    b.setPadding(dp(10), 0, dp(10), 0);
    add(stripe, b, -2, 39, 0, 0);
    add(stripe, new View(this), 7, 1, 0, 0);
  }

  void setupRail() {
    stripe.removeAllViews();
    rail.setVisibility(
        page == 1 || page == 3 || (page == 4 && moreLyrics) ? View.VISIBLE : View.GONE);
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
      chip("匹配歌词", true, v -> fetchLyrics());
      chip(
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
      chip("下载", false, v -> studio("下载"));
      chip("封面与频谱", false, v -> studio("播放页"));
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
      if (!r.picture.isEmpty()) prefs.edit().putString("pic:" + r.key(), r.picture).apply();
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

  void showLyricTools() {
    if (page != 4) return;
    rail.setVisibility(moreLyrics ? View.VISIBLE : View.GONE);
    head.setVisibility(moreLyrics && !small ? View.VISIBLE : View.GONE);
    Skin.glyph(
        lyricMore,
        moreLyrics ? R.drawable.ic_x : R.drawable.ic_layers3,
        moreLyrics ? "收起选项" : "歌词与播放选项",
        moreLyrics ? MINT : WHITE,
        21);
    if (moreLyrics) rail.scrollTo(0, 0);
  }

  void loadLyrics() {
    String key = selected() == null ? "" : selected().uri;
    lyricKey = key;
    lyric = new Lrc(prefs.getString("line:" + key, ""));
    highlight = -2;
    moreLyrics = lyric.text.isEmpty();
    showLyricTools();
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

  static final int HOME = 5;
  LinearLayout root, top, nav, head, shortcuts, mini, full, lyricsHeader;
  boolean moreLyrics;
  TextView lyricMore;
  RadioHome home;
  TextView heading, miniTitle, miniDetail, miniPlay, miniLike, playlistAction;
  Skin.Cover miniCover, fullCover;
  ProgressBar miniProgress;
  int returnPage = HOME;
  boolean small, keyboard;
  String shownState = "";

  void studio(String target) {
    startActivity(new Intent(this, Studio.class).putExtra("page", target));
  }

  TextView key(int id, String label, Runnable action) {
    return Skin.key(this, id, label, action);
  }

  TextView bold(String title, int size) {
    TextView t = text(title, size, WHITE);
    t.setTypeface(Typeface.DEFAULT_BOLD);
    return t;
  }

  void gap(LinearLayout p, int w) {
    add(p, new View(this), w, 1, 0, 0);
  }

  void transport() {
    if (Player.songs.isEmpty() && page == HOME && home.adapter.getCount() > 0) home.all();
    else if (Player.songs.isEmpty()) pick();
    else command("toggle", Math.max(0, Player.index));
  }

  void showLyrics() {
    if (selected() == null) {
      note("先选择一首歌");
      return;
    }
    go(4);
  }

  void openSync() {
    startActivity(new Intent(this, Sync.class));
  }

  void shortcut(String title, int icon, Runnable run) {
    TextView t = text(title, 12, WHITE);
    t.setGravity(Gravity.CENTER);
    t.setCompoundDrawablePadding(dp(6));
    t.setCompoundDrawables(null, Skin.icon(this, icon, MINT, 22), null, null);
    Skin.surface(t, 0, 14, 0);
    t.setOnClickListener(v -> run.run());
    t.setPadding(0, dp(10), 0, dp(6));
    add(shortcuts, t, 0, 70, 1, 0);
  }

  void navigation() {
    nav = box(true);
    nav.setPadding(0, dp(4), 0, 0);
    int[] ids = {HOME, 1, 0, 2};
    for (int i : ids) {
      TextView t = tabs[i] = text(sections[i], 11, MUTED);
      t.setGravity(Gravity.CENTER);
      t.setCompoundDrawablePadding(dp(4));
      t.setOnClickListener(
          v -> {
            if (i == page && i == HOME) home.smoothScrollToPosition(0);
            else if (page != i) go(i);
          });
      t.setFocusable(true);
      add(nav, t, 0, 56, 1, 0);
    }
    add(root, nav, -1, -2, 0, 0);
  }

  void chrome() {
    boolean front = page == HOME, lyrics = page == 4;
    top.removeAllViews();
    if (front) {
      ImageView mark = new ImageView(this);
      mark.setImageResource(R.drawable.logo);
      mark.setClipToOutline(true);
      mark.setBackground(fill(0xff11242b, 10));
      add(top, mark, 33, 33, 0, 0);
      gap(top, 9);
    } else if (page == 3)
      add(top, key(R.drawable.ic_chevronleft, "返回我的", () -> go(2)), 40, 44, 0, 0);
    heading =
        bold(
            front ? "KingMusic" : page == 2 ? "我的音乐" : page == 0 ? "本地音乐" : sections[page],
            front ? 21 : 23);
    add(top, heading, 0, 46, 1, 0);
    if (page == 0 || front || page == 2)
      add(top, key(R.drawable.ic_monitorsmartphone, "电脑传歌", this::openSync), 44, 44, 0, 0);
    if (page == 0) {
      TextView b = button("导入", true, v -> pick());
      Skin.leading(b, R.drawable.ic_folderplus, BG, 16);
      b.setTextSize(13);
      add(top, b, -2, 36, 0, 0);
    } else add(top, key(R.drawable.ic_settings, "设置", () -> studio("设置")), 44, 44, 0, 0);
    top.setVisibility(lyrics || keyboard ? View.GONE : View.VISIBLE);
    home.setVisibility(front ? View.VISIBLE : View.GONE);
    shortcuts.setVisibility(page == 2 && !keyboard ? View.VISIBLE : View.GONE);
    input.setVisibility(lyrics || front ? View.GONE : View.VISIBLE);
    head.setVisibility(front || (lyrics && small) ? View.GONE : View.VISIBLE);
    lyricsHeader.setVisibility(lyrics ? View.VISIBLE : View.GONE);
    full.setVisibility(lyrics ? View.VISIBLE : View.GONE);
    mini.setVisibility(lyrics || keyboard ? View.GONE : View.VISIBLE);
    nav.setVisibility(lyrics || keyboard ? View.GONE : View.VISIBLE);
    playlistAction.setVisibility(page == 3 ? View.VISIBLE : View.GONE);
    int[] ids = {HOME, 1, 0, 2};
    int[] icons = {
      R.drawable.ic_house, R.drawable.ic_search, R.drawable.ic_librarybig, R.drawable.ic_userround
    };
    for (int i = 0; i < ids.length; i++) {
      TextView v = tabs[ids[i]];
      boolean active = ids[i] == (page == 3 ? 2 : page);
      int tint = active ? MINT : MUTED;
      v.setTextColor(tint);
      v.setSelected(active);
      v.setCompoundDrawables(null, Skin.icon(this, icons[i], tint, 22), null, null);
      v.setTypeface(active ? Typeface.DEFAULT_BOLD : Typeface.DEFAULT);
    }
    if (front) home.show();
    filter.setImeOptions(
        page == 3
            ? android.view.inputmethod.EditorInfo.IME_ACTION_DONE
            : android.view.inputmethod.EditorInfo.IME_ACTION_SEARCH);
  }

  void resize(boolean compact, boolean typing) {
    if (compact == small && typing == keyboard) return;
    small = compact;
    keyboard = typing;
    if (nav == null) return;
    top.setVisibility(page == 4 || typing ? View.GONE : View.VISIBLE);
    shortcuts.setVisibility(page == 2 && !typing ? View.VISIBLE : View.GONE);
    mini.setVisibility(page == 4 || typing ? View.GONE : View.VISIBLE);
    nav.setVisibility(page == 4 || typing ? View.GONE : View.VISIBLE);
    fullCover.setVisibility(compact ? View.GONE : View.VISIBLE);
    if (page == 4) head.setVisibility(compact || !moreLyrics ? View.GONE : View.VISIBLE);
  }

  public void onBackPressed() {
    if (page == 4) go(returnPage);
    else if (page == 3) go(2);
    else if (page != HOME) go(HOME);
    else super.onBackPressed();
  }

  void miniBar() {
    mini = box(false);
    Skin.surface(mini, 0xff19232e, 19, Skin.EDGE);
    mini.setPadding(dp(9), dp(9), dp(7), dp(5));
    LinearLayout line = box(true);
    miniCover = new Skin.Cover(this, 11);
    add(line, miniCover, 44, 44, 0, 0);
    gap(line, 11);
    LinearLayout caption = box(false);
    miniTitle = bold("", 15);
    miniDetail = text("", 12, MUTED);
    add(caption, miniTitle, -1, -2, 0, 0);
    add(caption, miniDetail, -1, -2, 0, 2);
    add(line, caption, 0, 48, 1, 0);
    mini.setOnClickListener(
        v -> {
          if (selected() == null) go(1);
          else showLyrics();
        });
    miniLike = key(R.drawable.ic_heart, "喜欢当前歌曲", this::toggleLike);
    add(line, miniLike, 42, 46, 0, 0);
    miniPlay = key(R.drawable.ic_play, "播放", this::transport);
    Skin.surface(miniPlay, MINT, 24, 0);
    add(line, miniPlay, 40, 40, 0, 0);
    gap(line, 3);
    if (getResources().getConfiguration().screenWidthDp >= 380)
      add(line, key(R.drawable.ic_skipforward, "下一首", () -> command("next", 0)), 40, 46, 0, 0);
    add(line, key(R.drawable.ic_listmusic, "播放队列", () -> studio("队列")), 44, 46, 0, 0);
    add(mini, line, -1, -2, 0, 0);
    miniProgress = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
    miniProgress.setProgressTintList(android.content.res.ColorStateList.valueOf(MINT));
    miniProgress.setProgressBackgroundTintList(
        android.content.res.ColorStateList.valueOf(0x25ffffff));
    add(mini, miniProgress, -1, 3, 0, 5);
    add(root, mini, -1, -2, 0, 6);
  }

  void renderTransport(Player p) {
    boolean playing = p != null && (p.playing || p.want);
    boolean importOnly = Player.songs.isEmpty() && !(page == HOME && home.adapter.getCount() > 0);
    String state = importOnly ? "导入音乐" : playing ? "暂停" : "播放";
    if (state.equals(shownState)) return;
    shownState = state;
    int id =
        importOnly ? R.drawable.ic_folderplus : playing ? R.drawable.ic_pause : R.drawable.ic_play;
    Skin.glyph(miniPlay, id, state, BG, 22);
    Skin.glyph(toggle, id, state, BG, 26);
  }

  void lyricControls() {
    full = box(false);
    LinearLayout progress = box(true);
    seek = new SeekBar(this);
    seek.setProgressTintList(android.content.res.ColorStateList.valueOf(MINT));
    seek.setThumbTintList(android.content.res.ColorStateList.valueOf(MINT));
    clock = text("", 12, MUTED);
    add(progress, seek, 0, 36, 1, 0);
    add(progress, clock, -2, -2, 0, 0);
    add(full, progress, -1, -2, 0, 0);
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
            followAfter = 0;
            highlight = -2;
          }
        });
    LinearLayout b = box(true);
    addSong = key(R.drawable.ic_listplus, "加入歌单", this::saveSong);
    add(b, addSong, 0, 48, 1, 0);
    add(b, key(R.drawable.ic_skipback, "上一首", () -> command("prev", 0)), 0, 52, 1.2f, 0);
    toggle = key(R.drawable.ic_play, "播放", this::transport);
    Skin.surface(toggle, MINT, 32, 0);
    add(b, toggle, 58, 58, 0, 0);
    add(b, key(R.drawable.ic_skipforward, "下一首", () -> command("next", 0)), 0, 52, 1.2f, 0);
    add(b, key(R.drawable.ic_listmusic, "播放队列", () -> studio("队列")), 0, 48, 1, 0);
    add(full, b, -1, -2, 0, 4);
    add(root, full, -1, -2, 0, 0);
  }

  public void onCreate(Bundle state) {
    super.onCreate(state);
    pool.execute(() -> Netease.restore(getApplicationContext()));
    Player.load(this);
    init();
    getWindow().setStatusBarColor(BG);
    getWindow().setNavigationBarColor(BG);
    root = box(false);
    root.setBackground(Skin.backdrop());
    root.setGravity(Gravity.TOP);
    root.setPadding(dp(16), dp(8), dp(16), dp(6));
    if (Build.VERSION.SDK_INT >= 30) {
      getWindow().setDecorFitsSystemWindows(false);
      root.setOnApplyWindowInsetsListener(
          (v, i) -> {
            Insets b =
                i.getInsets(
                    WindowInsets.Type.systemBars()
                        | WindowInsets.Type.displayCutout()
                        | WindowInsets.Type.ime());
            v.setPadding(b.left + dp(16), b.top + dp(8), b.right + dp(16), b.bottom + dp(6));
            resize(
                v.getHeight() - b.top - b.bottom < dp(530), i.isVisible(WindowInsets.Type.ime()));
            return i;
          });
    }
    root.addOnLayoutChangeListener(
        (v, l, t, r, b, ol, ot, orr, ob) -> {
          int h = b - t - v.getPaddingTop() - v.getPaddingBottom();
          resize(
              h < dp(530),
              Build.VERSION.SDK_INT >= 30 ? keyboard : filter.hasFocus() && h < dp(500));
        });
    top = box(true);
    add(root, top, -1, -2, 0, 0);
    home = new RadioHome(this);
    add(root, home, -1, 0, 1, 0);
    lyricsHeader = box(false);
    LinearLayout title = box(true);
    add(title, key(R.drawable.ic_chevrondown, "收起歌词", () -> go(returnPage)), 44, 44, 0, 0);
    TextView label = bold("正在播放", 15);
    label.setGravity(Gravity.CENTER);
    add(title, label, 0, 44, 1, 0);
    lyricMore =
        key(
            R.drawable.ic_layers3,
            "歌词与播放选项",
            () -> {
              moreLyrics = !moreLyrics;
              showLyricTools();
            });
    add(title, lyricMore, 44, 44, 0, 0);
    add(lyricsHeader, title, -1, 44, 0, 0);
    LinearLayout hero = box(true);
    fullCover = new Skin.Cover(this, 14);
    fullCover.setContentDescription("打开封面与频谱");
    fullCover.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_YES);
    fullCover.ready =
        bitmap -> {
          if (page == 4) root.setBackground(Skin.tint(bitmap));
        };
    fullCover.setOnClickListener(v -> studio("播放页"));
    add(hero, fullCover, 72, 72, 0, 0);
    gap(hero, 12);
    LinearLayout desc = box(false);
    current = bold("", 19);
    sub = text("", 13, MUTED);
    add(desc, current, -1, -2, 0, 0);
    add(desc, sub, -1, -2, 0, 4);
    add(hero, desc, 0, -2, 1, 0);
    like = key(R.drawable.ic_heart, "喜欢当前歌曲", this::toggleLike);
    add(hero, like, 44, 46, 0, 0);
    add(lyricsHeader, hero, -1, -2, 0, 6);
    add(root, lyricsHeader, -1, -2, 0, 0);
    input = box(true);
    input.setGravity(Gravity.CENTER_VERTICAL);
    filter = new EditText(this);
    filter.setTextSize(15);
    filter.setTextColor(WHITE);
    filter.setHintTextColor(MUTED);
    filter.setSingleLine();
    filter.setPadding(dp(14), 0, dp(12), 0);
    filter.setBackground(Skin.panel(this, 0x12ffffff, 23, Skin.EDGE));
    Skin.leading(filter, R.drawable.ic_search, MUTED, 18);
    add(input, filter, 0, 44, 1, 0);
    filter.setOnEditorActionListener(
        (v, k, e) -> {
          submit();
          return true;
        });
    action = button("搜索", true, v -> submit());
    add(input, action, -2, 42, 0, 0);
    ((LinearLayout.LayoutParams) action.getLayoutParams()).leftMargin = dp(6);
    add(root, input, -1, -2, 0, 8);
    shortcuts = box(true);
    shortcuts.setBackground(Skin.panel(this, CARD, 18, Skin.EDGE));
    shortcut("我的歌单", R.drawable.ic_listmusic, () -> go(3));
    shortcut("下载", R.drawable.ic_arrowdowntoline, () -> studio("下载"));
    shortcut("听歌报告", R.drawable.ic_chartnoaxescolumn, () -> studio("听歌报告"));
    shortcut("音乐库", R.drawable.ic_librarybig, () -> studio("音乐库"));
    add(root, shortcuts, -1, 70, 0, 10);
    rail = new HorizontalScrollView(this);
    rail.setHorizontalScrollBarEnabled(false);
    stripe = box(true);
    rail.addView(stripe);
    add(root, rail, -1, 40, 0, 10);
    head = box(true);
    count = text("", 13, MUTED);
    add(head, count, 0, 40, 1, 0);
    playlistAction = button("加入", false, v -> saveSong());
    playlistAction.setTextSize(13);
    add(head, playlistAction, -2, 38, 0, 0);
    gap(head, 6);
    playAll =
        button(
            "播放全部",
            false,
            v -> {
              if (rows.isEmpty() || page == 1 || page == 4 || page == HOME) return;
              Player.queue.clear();
              Player.queue.addAll(rows);
              command("pick", rows.get(0));
            });
    playAll.setTextSize(13);
    playAll.setTextColor(MINT);
    Skin.leading(playAll, R.drawable.ic_play, MINT, 14);
    add(head, playAll, -2, 36, 0, 0);
    add(root, head, -1, 44, 0, 6);
    list = new ListView(this);
    list.setDivider(null);
    list.setVerticalScrollBarEnabled(false);
    list.setSelector(new android.graphics.drawable.ColorDrawable(0x1460e6c1));
    list.setAdapter(adapter);
    list.setOnItemClickListener((p, v, i, id) -> activate(i));
    empty = text("", 15, MUTED);
    empty.setMaxLines(4);
    empty.setGravity(Gravity.CENTER);
    empty.setLineSpacing(dp(6), 1);
    add(root, empty, -1, 0, 1, 0);
    add(root, list, -1, 0, 1, 0);
    list.setOnTouchListener(
        (v, e) -> {
          if (page == 4) {
            highlight = -2;
            followAfter = SystemClock.uptimeMillis() + 4500;
          }
          return false;
        });
    lyricControls();
    miniBar();
    navigation();
    tabs[3] = (TextView) shortcuts.getChildAt(0);
    tabs[4] = miniTitle;
    miniTitle.setOnClickListener(
        v -> {
          if (selected() == null) go(1);
          else showLyrics();
        });
    setContentView(root);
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
    go(state == null ? HOME : state.getInt("page", HOME));
    if (state != null) returnPage = state.getInt("return", HOME);
  }

  protected void onSaveInstanceState(Bundle state) {
    state.putInt("page", page);
    state.putInt("return", returnPage);
    super.onSaveInstanceState(state);
  }

  public void onWindowFocusChanged(boolean focused) {
    super.onWindowFocusChanged(focused);
    if (focused && home != null && page == HOME) home.ensureLoaded();
  }

  android.graphics.drawable.Drawable lyricsBackground() {
    Bitmap art = selected() == null ? null : Skin.art.get(selected().uri);
    if (page == 4 && art != null) return Skin.tint(art);
    return page == 4
        ? new GradientDrawable(
            GradientDrawable.Orientation.TL_BR, new int[] {0xff284640, 0xff172636, 0xff111521, BG})
        : Skin.backdrop();
  }

  void command(String action, int n) {
    if (Player.songs.isEmpty()) return;
    Sound.queue(this);
    startForegroundService(new Intent(this, Player.class).setAction(action).putExtra("index", n));
  }

  void now() {
    Player.Song s = selected();
    String title = s == null ? "尚未播放" : s.title;
    String info = s == null ? "点这里搜索音乐" : Player.error.isEmpty() ? s.detail() : Player.error;
    current.setText(title);
    sub.setText(info);
    miniTitle.setText(title);
    miniDetail.setText(info);
    miniCover.bind(s);
    if (page == 4) fullCover.bind(s);
    boolean liked = s != null && likes.contains(s.uri);
    for (TextView v : new TextView[] {like, miniLike}) {
      Skin.glyph(v, R.drawable.ic_heart, liked ? "取消喜欢" : "喜欢当前歌曲", liked ? MINT : MUTED, 22);
      Skin.surface(v, liked ? 0x1660e6c1 : 0, 28, 0);
      v.setSelected(liked);
    }
    playlistAction.setText(
        s != null && mixes.containsKey(playlist) && mixes.get(playlist).contains(s.uri)
            ? "移出"
            : "加入");
    playlistAction.setEnabled(s != null && !playlist.isEmpty());
    playlistAction.setAlpha(playlistAction.isEnabled() ? 1f : .45f);
    renderTransport(Player.live);
    if (page == HOME) home.updatePlaying();
  }

  void refresh() {
    lastCount = Player.songs.size();
    rows.clear();
    if (page == HOME) {
      now();
      adapter.notifyDataSetChanged();
      list.setVisibility(View.GONE);
      empty.setVisibility(View.GONE);
      return;
    }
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
          total == 0 ? "搜索歌曲或歌手\n同时查找已选择的平台" : completed < total ? "正在搜索…" : "没有找到结果，试试其他来源");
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
      count.setText(
          (page == 3 ? playlist : page == 2 ? "我喜欢的" : sections[page])
              + "   ·   "
              + rows.size()
              + " 首");
      empty.setText(
          page == 3
              ? mixes.isEmpty() ? "输入歌单名称，点击新建" : "点底部「加入」收藏当前歌曲"
              : page == 2
                  ? "点播放栏的爱心收藏歌曲"
                  : q.isEmpty() ? "把喜欢的歌带在身边\n\n点右上角导入，可一次选择多首" : "没有找到匹配的歌曲");
    }
    playAll.setVisibility(page != 1 && page != 4 && !rows.isEmpty() ? View.VISIBLE : View.GONE);
    now();
    adapter.notifyDataSetChanged();
    list.setVisibility(adapter.getCount() > 0 ? View.VISIBLE : View.GONE);
    empty.setVisibility(adapter.getCount() == 0 ? View.VISIBLE : View.GONE);
  }

  static final class SongRow extends LinearLayout {
    final TextView rank, title, detail, length;
    final Skin.Cover art;
    final LinearLayout caption;
    final Home h;
    boolean lines;

    SongRow(Home h) {
      super(h);
      this.h = h;
      setGravity(Gravity.CENTER_VERTICAL);
      rank = h.bold("", 15);
      rank.setGravity(Gravity.CENTER);
      h.add(this, rank, 34, 44, 0, 0);
      art = new Skin.Cover(h, 10);
      h.add(this, art, 46, 46, 0, 0);
      caption = h.box(false);
      title = h.text("", 15, WHITE);
      detail = h.text("", 12, MUTED);
      h.add(caption, title, -1, -2, 0, 0);
      h.add(caption, detail, -1, -2, 0, 3);
      h.add(this, caption, 0, -2, 1, 0);
      length = h.text("", 12, MUTED);
      h.add(this, length, -2, -2, 0, 0);
    }

    void line(String words, boolean active) {
      lines = true;
      setPadding(h.dp(8), h.dp(12), h.dp(8), h.dp(12));
      setMinimumHeight(h.dp(56));
      setBackgroundColor(0);
      caption.setPadding(0, 0, 0, 0);
      for (View v : new View[] {art, rank, length, detail}) v.setVisibility(GONE);
      title.setMaxLines(Integer.MAX_VALUE);
      title.setEllipsize(null);
      title.setText(words.replaceAll("<[0-9:.]+>", ""));
      title.setTextSize(22);
      title.setTypeface(Typeface.DEFAULT_BOLD);
      title.setTextColor(active ? MINT : 0x95e2ebf6);
    }

    void song(Online.Item remote, Player.Song local, int number) {
      lines = false;
      String key = local == null ? remote.key() : local.uri;
      boolean playing = h.selected() != null && h.selected().uri.equals(key);
      setPadding(h.dp(6), h.dp(7), h.dp(9), h.dp(7));
      setMinimumHeight(h.dp(66));
      caption.setPadding(h.dp(12), 0, h.dp(6), 0);
      rank.setVisibility(number > 0 ? VISIBLE : GONE);
      rank.setText(number < 10 ? "0" + number : "" + number);
      rank.setTextColor(number == 1 ? 0xffff8a69 : number <= 3 ? 0xffffbe73 : MUTED);
      rank.setTypeface(Typeface.DEFAULT, Typeface.BOLD_ITALIC);
      art.setVisibility(VISIBLE);
      detail.setVisibility(VISIBLE);
      if (local == null) art.bind(remote);
      else art.bind(local);
      title.setMaxLines(1);
      title.setEllipsize(TextUtils.TruncateAt.END);
      title.setTextSize(15);
      title.setTypeface(Typeface.DEFAULT_BOLD);
      title.setText(local == null ? remote.title : local.title);
      title.setTextColor(playing ? MINT : WHITE);
      if (playing) Skin.leading(title, R.drawable.ic_audiolines, MINT, 15);
      else title.setCompoundDrawables(null, null, null, null);
      detail.setText(
          local == null
              ? remote.artist + (number > 0 ? "" : "  ·  " + Online.NAMES[remote.source])
              : local.detail());
      if (h.likes.contains(key)) Skin.leading(detail, R.drawable.ic_heart, MINT, 12);
      else detail.setCompoundDrawables(null, null, null, null);
      int sec = remote == null ? 0 : remote.seconds;
      length.setVisibility(VISIBLE);
      length.setText(sec > 0 ? h.time(sec * 1000) : "");
      if (sec == 0) Skin.leading(length, R.drawable.ic_play, playing ? MINT : MUTED, 14);
      else length.setCompoundDrawables(null, null, null, null);
      setBackground(playing ? h.fill(Skin.ACTIVE, 14) : null);
    }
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
          SongRow item = recycled instanceof SongRow ? (SongRow) recycled : new SongRow(Home.this);
          if (page == 4) item.line(lyric.text.get(n), highlight == n);
          else if (page == 1) item.song(results.get(n), null, 0);
          else item.song(null, Player.songs.get(rows.get(n)), 0);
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
            if (page == 4) root.setBackground(lyricsBackground());
            now();
            if (page == 4) loadLyrics();
            else adapter.notifyDataSetChanged();
          }
          if (selected() != null) {
            String detail =
                !Player.error.isEmpty()
                    ? Player.error
                    : p != null && p.want && !p.ready ? "正在准备音频…" : selected().detail();
            if (!detail.contentEquals(sub.getText())) {
              sub.setText(detail);
              miniDetail.setText(detail);
            }
          }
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
          renderTransport(p);
          if (!dragging) {
            int pos = p == null ? 0 : p.position(), end = p == null ? 0 : p.duration();
            seek.setEnabled(end > 0);
            miniProgress.setMax(Math.max(1, end));
            miniProgress.setProgress(pos);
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
    if (page == HOME) home.show();
    refresh();
    timer.post(tick);
  }

  protected void onPause() {
    timer.removeCallbacks(tick);
    super.onPause();
  }
}
