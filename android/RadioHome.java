package app.kingmusic.player;

import android.graphics.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.util.*;
import org.json.*;

final class RadioHome extends ListView {
  final Home h;
  final LinearLayout header, rail;
  final TextView featured, chart, status, reload;
  final ArrayList<Online.Item> picks = new ArrayList<>(), songs = new ArrayList<>();
  final ArrayList<Player.Song> offline = new ArrayList<>();
  final ArrayList<TextView> captions = new ArrayList<>();
  final HorizontalScrollView shelf;
  boolean loaded, loading;
  TransferLink member;
  int generation;
  final BaseAdapter adapter =
      new BaseAdapter() {
        public int getCount() {
          return songs.isEmpty() ? offline.size() : songs.size();
        }

        public Object getItem(int n) {
          return songs.isEmpty() ? offline.get(n) : songs.get(n);
        }

        public long getItemId(int n) {
          return n;
        }

        public View getView(int n, View recycled, ViewGroup parent) {
          Home.SongRow row =
              recycled instanceof Home.SongRow ? (Home.SongRow) recycled : new Home.SongRow(h);
          if (songs.isEmpty()) row.song(null, offline.get(n), n + 1);
          else row.song(songs.get(n), null, n + 1);
          return row;
        }
      };

  RadioHome(Home owner) {
    super(owner);
    h = owner;
    setDivider(null);
    setVerticalScrollBarEnabled(false);
    setSelector(new android.graphics.drawable.ColorDrawable(0x1460e6c1));
    header = h.box(false);
    LinearLayout tools = h.box(true);
    TextView search = h.text("搜索歌曲、歌手", 14, Skin.MUTED);
    Skin.surface(search, 0x10ffffff, 23, Skin.EDGE);
    Skin.leading(search, R.drawable.ic_search, Skin.MUTED, 18);
    search.setGravity(Gravity.CENTER_VERTICAL);
    search.setPadding(h.dp(14), 0, h.dp(10), 0);
    search.setOnClickListener(
        v -> {
          h.go(1);
          h.filter.requestFocus();
          h.filter.post(
              () ->
                  h.getSystemService(android.view.inputmethod.InputMethodManager.class)
                      .showSoftInput(h.filter, 0));
        });
    h.add(tools, search, 0, 42, 1, 0);
    h.gap(tools, 9);
    TextView fm = h.button("私人 FM", false, v -> h.studio("私人 FM"));
    fm.setTextSize(13);
    fm.setTextColor(Skin.MINT);
    Skin.leading(fm, R.drawable.ic_radio, Skin.MINT, 17);
    Skin.surface(fm, 0x1a60e6c1, 22, 0x2760e6c1);
    h.add(tools, fm, -2, 42, 0, 0);
    h.add(header, tools, -1, -2, 0, 8);
    LinearLayout first = h.box(true);
    featured = h.bold("新歌推荐", 19);
    Skin.leading(featured, R.drawable.ic_calendardays, Skin.MINT, 20);
    h.add(first, featured, 0, 44, 1, 0);
    TextView more = h.text("发现更多", 13, Skin.MUTED);
    more.setGravity(Gravity.CENTER);
    more.setCompoundDrawables(
        null, null, Skin.icon(h, R.drawable.ic_chevronright, Skin.MUTED, 15), null);
    more.setOnClickListener(v -> h.studio("发现"));
    h.add(first, more, -2, 44, 0, 0);
    h.add(header, first, -1, -2, 0, 14);
    shelf = new HorizontalScrollView(h);
    shelf.setHorizontalScrollBarEnabled(false);
    rail = h.box(true);
    shelf.addView(rail);
    h.add(header, shelf, -1, -2, 0, 5);
    View divider = new View(h);
    divider.setBackgroundColor(Skin.EDGE);
    h.add(header, divider, -1, 1, 0, 18);
    LinearLayout title = h.box(true);
    chart = h.bold("热歌榜", 19);
    Skin.leading(chart, R.drawable.ic_flame, 0xffff8869, 20);
    h.add(title, chart, -2, 44, 0, 0);
    h.gap(title, 10);
    TextView source = h.text("网易云音乐", 11, Skin.MUTED);
    source.setGravity(Gravity.CENTER_VERTICAL);
    h.add(title, source, 0, 44, 1, 0);
    source.setVisibility(getResources().getConfiguration().screenWidthDp < 345 ? GONE : VISIBLE);
    reload = h.key(R.drawable.ic_refreshcw, "刷新首页", this::load);
    h.add(title, reload, 42, 44, 0, 0);
    TextView all = h.button("播放全部", true, v -> all());
    Skin.leading(all, R.drawable.ic_play, Skin.BG, 13);
    all.setTextSize(12);
    all.setPadding(h.dp(10), 0, h.dp(10), 0);
    h.add(title, all, -2, 32, 0, 0);
    h.add(header, title, -1, -2, 0, 10);
    status = h.text("正在加载热歌榜…", 13, Skin.MUTED);
    status.setOnClickListener(v -> load());
    h.add(header, status, -1, 42, 0, 0);
    addHeaderView(header, null, false);
    setAdapter(adapter);
    all.setVisibility(GONE);
    setOnItemClickListener(
        (p, v, i, id) -> {
          int n = i - getHeaderViewsCount();
          if (n < 0 || n >= adapter.getCount()) return;
          if (songs.isEmpty()) playLocal(offline.get(n));
          else play(songs.get(n));
        });
    source.setTag("source");
    all.setTag("play-all");
    placeholders();
  }

  void show() {
    if (member != Companion.dailyLink) {
      loaded = false;
      member = Companion.dailyLink;
      picks.clear();
      generation++;
      loading = false;
      placeholders();
    }
    if (h.hasWindowFocus()) ensureLoaded();
    if (loaded && songs.isEmpty()) render();
  }

  void ensureLoaded() {
    if (!loaded && !loading) load();
  }

  void placeholders() {
    rail.removeAllViews();
    captions.clear();
    featured.setText(Companion.dailyLink != null ? "每日推荐" : "新歌推荐");
    for (int i = 0; i < 3; i++) tile(null, null, i);
  }

  void load() {
    if (loading) return;
    loading = true;
    reload.setAlpha(.45f);
    status.setText("正在加载网易云榜单…");
    status.setVisibility(VISIBLE);
    final int rev = ++generation;
    final TransferLink link = member = Companion.dailyLink;
    h.pool.execute(
        () -> {
          ArrayList<Online.Item> hot = new ArrayList<>(), daily = new ArrayList<>();
          try {
            hot.addAll(chart("3778678"));
          } catch (Exception ignored) {
          }
          final boolean memberOk;
          if (link != null)
            try {
              JSONArray a = link.rpc(Companion.req("member")).getJSONArray("songs");
              for (int i = 0; i < Math.min(20, a.length()); i++) {
                JSONObject o = a.getJSONObject(i);
                if (o.optString("sourceId").matches("[0-9]+"))
                  daily.add(
                      new Online.Item(
                              0,
                              o.optString("sourceId"),
                              o.optString("title"),
                              o.optString("artist"),
                              o.optInt("duration"))
                          .photo(o));
              }
            } catch (Exception ignored) {
            }
          memberOk = !daily.isEmpty();
          if (daily.isEmpty())
            try {
              daily.addAll(chart("3779629"));
            } catch (Exception ignored) {
            }
          h.runOnUiThread(
              () -> {
                if (h.isDestroyed() || rev != generation) return;
                loaded = true;
                loading = false;
                reload.setAlpha(1f);
                songs.clear();
                songs.addAll(hot.subList(0, Math.min(hot.size(), 100)));
                picks.clear();
                picks.addAll(daily.subList(0, Math.min(daily.size(), 15)));
                featured.setText(memberOk ? "每日推荐" : "新歌推荐");
                render();
              });
        });
  }

  static ArrayList<Online.Item> chart(String id) throws Exception {
    return Studio.tracks(
        new JSONObject(Online.get("https://music.163.com/api/playlist/detail?id=" + id))
            .getJSONObject("result")
            .getJSONArray("tracks"));
  }

  void render() {
    offline.clear();
    if (songs.isEmpty())
      for (Player.Song track : Player.songs) if (track.remote == null) offline.add(track);
    rail.removeAllViews();
    captions.clear();
    if (!picks.isEmpty()) for (int i = 0; i < picks.size(); i++) tile(picks.get(i), null, i);
    else {
      featured.setText("音乐探索");
      tile(null, "私人 FM", 0);
      tile(null, "发现音乐", 1);
      tile(null, "导入音乐", 2);
    }
    boolean local = songs.isEmpty() && !offline.isEmpty();
    chart.setText(local ? "本地音乐" : "热歌榜");
    ((TextView) header.findViewWithTag("source")).setText(local ? offline.size() + " 首" : "网易云音乐");
    header.findViewWithTag("play-all").setVisibility(adapter.getCount() > 0 ? VISIBLE : GONE);
    status.setVisibility(songs.isEmpty() ? VISIBLE : GONE);
    status.setText("榜单暂时不可用，点此重试");
    h.renderTransport(Player.live);
    shelf.scrollTo(0, 0);
    updatePlaying();
  }

  void tile(Online.Item item, String alt, int idx) {
    int size =
        Math.max(
            105, Math.min(170, (int) (getResources().getConfiguration().screenWidthDp * .357f)));
    LinearLayout card = h.box(false);
    FrameLayout frame = new FrameLayout(h);
    Skin.Cover cover = new Skin.Cover(h, 15);
    if (item != null) cover.bind(item);
    else cover.bind("album" + idx, "", null);
    frame.addView(cover, -1, -1);
    TextView circle =
        h.key(
            item != null
                ? R.drawable.ic_play
                : idx == 0
                    ? R.drawable.ic_radio
                    : idx == 1 ? R.drawable.ic_disc3 : R.drawable.ic_folderplus,
            "播放",
            () -> {});
    circle.setFocusable(false);
    circle.setClickable(false);
    circle.setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    circle.setBackground(h.fill(0x990c121a, 22));
    FrameLayout.LayoutParams lp =
        new FrameLayout.LayoutParams(h.dp(35), h.dp(35), Gravity.RIGHT | Gravity.BOTTOM);
    lp.rightMargin = lp.bottomMargin = h.dp(9);
    frame.addView(circle, lp);
    h.add(card, frame, size, size, 0, 0);
    TextView caption = h.bold(item != null ? item.title : alt == null ? "加载中…" : alt, 14);
    h.add(card, caption, size, -2, 0, 8);
    captions.add(caption);
    h.add(
        card,
        h.text(
            item != null
                ? item.artist
                : alt == null ? " " : new String[] {"从曲库选歌", "歌手与歌单", "本地文件"}[idx],
            12,
            Skin.MUTED),
        size,
        -2,
        0,
        3);
    if (item != null || alt != null)
      card.setOnClickListener(
          v -> {
            if (item != null) play(item);
            else if (idx == 2) h.pick();
            else h.studio(idx == 0 ? "私人 FM" : "发现");
          });
    h.add(rail, card, size, -2, 0, 0);
    h.gap(rail, 13);
  }

  void updatePlaying() {
    Player.Song selected = h.selected();
    for (int i = 0; i < Math.min(picks.size(), captions.size()); i++)
      captions
          .get(i)
          .setTextColor(
              selected != null && picks.get(i).key().equals(selected.uri) ? Skin.MINT : Skin.WHITE);
    adapter.notifyDataSetChanged();
  }

  int register(Online.Item item) {
    if (!item.picture.isEmpty())
      h.prefs.edit().putString("pic:" + item.key(), item.picture).apply();
    return Sound.add(item);
  }

  void play(Online.Item item) {
    int i = register(item);
    Player.save(h);
    playIndex(i);
  }

  void playLocal(Player.Song s) {
    playIndex(Player.songs.indexOf(s));
  }

  void playIndex(int i) {
    if (i < 0) return;
    if (!Player.queue.contains(i)) Player.queue.add(i);
    h.command("pick", i);
  }

  void all() {
    if (adapter.getCount() == 0) return;
    Player.queue.clear();
    if (songs.isEmpty()) {
      for (int i = 0; i < Player.songs.size(); i++)
        if (Player.songs.get(i).remote == null) Player.queue.add(i);
    } else {
      for (Online.Item s : songs) Player.queue.add(register(s));
      Player.save(h);
    }
    if (!Player.queue.isEmpty()) h.command("pick", Player.queue.get(0));
  }
}
