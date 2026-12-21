package app.kingmusic.player;

import android.app.Activity;
import android.content.*;
import android.database.Cursor;
import android.graphics.*;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.*;
import android.provider.OpenableColumns;
import android.text.*;
import android.view.*;
import android.view.inputmethod.InputMethodManager;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import org.json.*;

public class Sync extends Activity {
  static final int DARK = 0xff0d1219,
      SURFACE = 0xff19242e,
      MINT = 0xff60e6c1,
      WHITE = 0xfff6fafc,
      GREY = 0xffadbdcc;
  final ExecutorService worker = Executors.newSingleThreadExecutor();
  volatile TransferLink connection;
  final Companion buddy = new Companion(this);
  final Handler ui = new Handler(Looper.getMainLooper());
  LinearLayout entry, actions, choice;
  TextView info, code, start, run, all, stop, summary;
  EditText address, filter;
  ListView list;
  ProgressBar bar;
  SharedPreferences prefs;
  final ArrayList<Row> rows = new ArrayList<>(), shown = new ArrayList<>();
  boolean running, allowed;
  int lastProgress;
  String report = "";

  static final class Row {
    final TransferLink.Item item;
    final String uri;
    boolean selected, failed;

    Row(TransferLink.Item item, String uri) {
      this.item = item;
      this.uri = uri;
    }

    boolean up() {
      return uri != null;
    }
  }

  int dp(int n) {
    return Math.round(n * getResources().getDisplayMetrics().density);
  }

  LinearLayout box(boolean horizontal) {
    LinearLayout v = new LinearLayout(this);
    v.setOrientation(horizontal ? 0 : 1);
    v.setGravity(Gravity.CENTER_VERTICAL);
    return v;
  }

  GradientDrawable fill(int color) {
    GradientDrawable d = new GradientDrawable();
    d.setColor(color);
    d.setCornerRadius(dp(14));
    return d;
  }

  TextView label(String title, int sp, int color) {
    TextView t = new TextView(this);
    t.setText(title);
    t.setTextSize(sp);
    t.setTextColor(color);
    return t;
  }

  TextView button(String name, boolean primary, View.OnClickListener click) {
    TextView v = label(name, 14, primary ? DARK : WHITE);
    Skin.surface(v, primary ? Skin.MINT : Skin.CARD, 20, primary ? 0 : Skin.EDGE);
    v.setGravity(Gravity.CENTER);
    v.setTypeface(Typeface.DEFAULT_BOLD);
    v.setPadding(dp(12), 0, dp(12), 0);
    v.setOnClickListener(click);
    v.setFocusable(true);
    return v;
  }

  EditText input(String title) {
    EditText t = new EditText(this);
    t.setSingleLine();
    t.setTextSize(16);
    t.setTextColor(WHITE);
    t.setHintTextColor(GREY);
    t.setBackground(fill(SURFACE));
    t.setPadding(dp(14), 0, dp(12), 0);
    t.setHint(title);
    return t;
  }

  void add(LinearLayout p, View v, int w, int h, float weight, int gap) {
    LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(w, h > 0 ? dp(h) : h, weight);
    lp.topMargin = dp(gap);
    p.addView(v, lp);
  }

  void gap(LinearLayout p) {
    add(p, new View(this), dp(8), 1, 0, 0);
  }

  protected void onCreate(Bundle state) {
    super.onCreate(state);
    Player.load(this);
    prefs = getSharedPreferences("music", 0);
    LinearLayout root = box(false);
    root.setBackground(Skin.backdrop());
    root.setPadding(dp(18), dp(14), dp(18), dp(14));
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
    TextView heading = label("电脑传歌", 23, WHITE);
    heading.setTypeface(Typeface.DEFAULT_BOLD);
    add(top, heading, 0, -2, 1, 0);
    add(top, Skin.key(this, R.drawable.ic_x, "返回", this::finish), 44, 44, 0, 0);
    add(root, top, -1, -2, 0, 0);
    info = label("", 14, GREY);
    info.setLineSpacing(dp(3), 1);
    add(root, info, -1, -2, 0, 14);
    entry = box(true);
    address = input("电脑局域网 IP");
    address.setInputType(InputType.TYPE_CLASS_PHONE);
    address.setKeyListener(android.text.method.DigitsKeyListener.getInstance("0123456789."));
    address.setText(prefs.getString("desktopAddress", ""));
    add(entry, address, 0, 48, 1, 0);
    gap(entry);
    start = button("连接", true, v -> connect());
    add(entry, start, -2, 48, 0, 0);
    add(root, entry, -1, -2, 0, 16);
    buddy.attach(root);
    code = label("", 27, MINT);
    code.setTypeface(Typeface.MONOSPACE, Typeface.BOLD);
    code.setGravity(Gravity.CENTER);
    add(root, code, -1, 66, 0, 8);
    bar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
    bar.setMax(1000);
    bar.setProgressTintList(android.content.res.ColorStateList.valueOf(MINT));
    add(root, bar, -1, 8, 0, 8);
    summary = label("", 14, WHITE);
    add(root, summary, -1, -2, 0, 10);
    choice = box(true);
    filter = input("筛选歌曲或歌手");
    filter.addTextChangedListener(
        new TextWatcher() {
          public void beforeTextChanged(CharSequence s, int start, int count, int after) {}

          public void onTextChanged(CharSequence s, int start, int before, int count) {
            if (!running) redraw();
          }

          public void afterTextChanged(Editable s) {}
        });
    add(choice, filter, 0, 44, 1, 0);
    gap(choice);
    all =
        button(
            "全选",
            false,
            v -> {
              boolean select = false;
              for (Row r : shown) if (!r.selected) select = true;
              for (Row r : shown) r.selected = select;
              redraw();
            });
    add(choice, all, -2, 44, 0, 0);
    add(root, choice, -1, -2, 0, 12);
    list = new ListView(this);
    list.setDivider(null);
    list.setAdapter(adapter);
    list.setOnItemClickListener(
        (p, v, n, id) -> {
          if (!running && n < shown.size()) {
            Row r = shown.get(n);
            r.selected = !r.selected;
            redraw();
          }
        });
    add(root, list, -1, 0, 1, 10);
    list.setOnItemLongClickListener(
        (p, v, n, id) -> {
          if (!running && n < shown.size() && !shown.get(n).up()) buddy.stream(shown.get(n).item);
          return true;
        });
    actions = box(true);
    stop =
        button(
            "断开连接",
            false,
            v -> {
              disconnect();
              finish();
            });
    add(actions, stop, -2, 50, 0, 0);
    gap(actions);
    run = button("同步所选", true, v -> transfer());
    add(actions, run, 0, 50, 1, 0);
    add(root, actions, -1, 52, 0, 6);
    reset("在电脑端「设置 → 常规 → 本地曲库」开启局域网曲库同步。两台设备需连到同一个可信网络。\n\n允许双向补齐后，可上传本机已导入的音频。仅传输你选中的歌曲，无需登录。");
  }

  void reset(String message) {
    buddy.idle();
    running = false;
    keep(false);
    info.setText(message);
    entry.setVisibility(View.VISIBLE);
    code.setVisibility(View.GONE);
    bar.setVisibility(View.GONE);
    choice.setVisibility(View.GONE);
    actions.setVisibility(View.GONE);
    summary.setText("");
    rows.clear();
    shown.clear();
    adapter.notifyDataSetChanged();
  }

  void keep(boolean on) {
    if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
    else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
  }

  void hide() {
    getSystemService(InputMethodManager.class).hideSoftInputFromWindow(address.getWindowToken(), 0);
    address.clearFocus();
    filter.clearFocus();
  }

  void busy(String msg) {
    buddy.stopPreview();
    buddy.strip.setVisibility(View.GONE);
    running = true;
    keep(true);
    hide();
    info.setText(msg);
    entry.setVisibility(View.GONE);
    code.setVisibility(View.GONE);
    choice.setVisibility(View.GONE);
    actions.setVisibility(View.VISIBLE);
    run.setVisibility(View.GONE);
    bar.setVisibility(View.VISIBLE);
    bar.setIndeterminate(true);
    stop.setText("取消并退出");
  }

  final BaseAdapter adapter =
      new BaseAdapter() {
        public int getCount() {
          return shown.size();
        }

        public Object getItem(int i) {
          return shown.get(i);
        }

        public long getItemId(int i) {
          return i;
        }

        public View getView(int i, View old, ViewGroup parent) {
          Row r = shown.get(i);
          LinearLayout cell = (LinearLayout) old;
          if (cell == null) {
            cell = box(true);
            cell.setPadding(dp(10), dp(10), dp(10), dp(10));
            TextView mark = label("", 20, MINT);
            add(cell, mark, dp(34), 38, 0, 0);
            LinearLayout lines = box(false);
            TextView name = label("", 16, WHITE);
            name.setSingleLine();
            name.setEllipsize(TextUtils.TruncateAt.END);
            add(lines, name, -1, -2, 0, 0);
            add(lines, label("", 12, GREY), -1, -2, 0, 4);
            add(cell, lines, 0, -2, 1, 0);
          }
          cell.setBackground(fill(r.selected ? 0xff163530 : DARK));
          ((TextView) cell.getChildAt(0)).setText(r.selected ? "✓" : "○");
          LinearLayout lines = (LinearLayout) cell.getChildAt(1);
          ((TextView) lines.getChildAt(0)).setText(r.item.name());
          ((TextView) lines.getChildAt(1))
              .setText(
                  (r.failed ? "失败 · " : "")
                      + (r.up() ? "↑ 上传到电脑" : "↓ 下载到手机")
                      + "   ·   "
                      + r.item.ext.toUpperCase(Locale.ROOT)
                      + "   ·   "
                      + size(r.item.bytes));
          return cell;
        }
      };

  static String size(long n) {
    return String.format(Locale.ROOT, "%.1f MB", n / 1048576.0);
  }

  void redraw() {
    int selected = 0;
    long total = 0;
    boolean checked = true;
    shown.clear();
    String q = filter.getText().toString().trim().toLowerCase(Locale.ROOT);
    for (Row r : rows) {
      if (r.selected) {
        selected++;
        total += r.item.bytes;
      }
      if (r.item.name().toLowerCase(Locale.ROOT).contains(q)) {
        shown.add(r);
        if (!r.selected) checked = false;
      }
    }
    all.setText(checked && !shown.isEmpty() ? "取消全选" : "全选");
    run.setEnabled(!rows.isEmpty());
    run.setAlpha(rows.isEmpty() ? 0.4f : 1);
    run.setText(
        selected == 0
            ? filter.getText().length() > 0 ? "同步筛选结果" : "全部补齐"
            : "同步所选 " + selected + " 首");
    summary.setText(selected == 0 ? report : "已选 " + selected + " 首 · " + size(total) + "（含筛选外）");
    adapter.notifyDataSetChanged();
  }

  void preview(String msg) {
    buddy.controls();
    running = false;
    keep(false);
    code.setVisibility(View.GONE);
    bar.setVisibility(View.GONE);
    choice.setVisibility(rows.isEmpty() ? View.GONE : View.VISIBLE);
    run.setVisibility(View.VISIBLE);
    stop.setText("断开连接");
    int up = 0;
    for (Row r : rows) if (r.up()) up++;
    report = "待下载 " + (rows.size() - up) + " 首   ·   待上传 " + up + " 首";
    info.setText(msg);
    redraw();
  }

  void update(TransferLink link, Runnable r) {
    ui.post(
        () -> {
          if (connection == link && !isDestroyed()) r.run();
        });
  }

  String ext(String uri) {
    Uri u = Uri.parse(uri);
    String name = u.getLastPathSegment();
    if ("content".equals(u.getScheme()))
      try (Cursor c =
          getContentResolver()
              .query(u, new String[] {OpenableColumns.DISPLAY_NAME}, null, null, null)) {
        if (c != null && c.moveToFirst()) name = c.getString(0);
      } catch (Exception ignored) {
      }
    if (name == null || !name.contains(".")) return "";
    return name.substring(name.lastIndexOf('.') + 1).toLowerCase(Locale.ROOT);
  }

  InputStream stream(String uri) throws IOException {
    Uri u = Uri.parse(uri);
    if ("file".equals(u.getScheme())
        && u.getPath() != null
        && new File(u.getPath())
            .getCanonicalPath()
            .startsWith(new File(getFilesDir(), "lan").getCanonicalPath() + File.separator))
      return new FileInputStream(u.getPath());
    if ("content".equals(u.getScheme())) return getContentResolver().openInputStream(u);
    throw new IOException("不支持的文件");
  }

  void connect() {
    final String ip = address.getText().toString().trim();
    if (!TransferLink.local(ip)) {
      info.setText("请输入电脑上显示的私网 IPv4 地址，不含端口号。");
      return;
    }
    if (running) return;
    final TransferLink link;
    try {
      link = new TransferLink(ip, TransferLink.PORT);
    } catch (Exception e) {
      info.setText("无法初始化加密连接");
      return;
    }
    connection = link;
    busy("正在连接 " + ip + " …");
    ArrayList<Player.Song> songs = new ArrayList<>(Player.songs);
    worker.execute(
        () -> {
          try {
            JSONObject status = link.query("/pair");
            String pair = link.code();
            update(
                link,
                () -> {
                  code.setText(pair);
                  code.setVisibility(View.VISIBLE);
                  info.setText("请在电脑上核对下方配对码，完全一致再允许。要上传歌曲，请同时勾选允许手机上传。");
                });
            while (!status.getBoolean("approved") || status.getBoolean("reading")) {
              if (status.getBoolean("approved")) {
                String text = "正在检查电脑歌曲   " + status.getInt("done") + " 首";
                update(
                    link,
                    () -> {
                      code.setVisibility(View.GONE);
                      info.setText(text);
                    });
              }
              Thread.sleep(900);
              status = link.query("/pair");
            }
            prefs.edit().putString("desktopAddress", ip).apply();
            final boolean write = status.getBoolean("write");
            final boolean extra = status.optBoolean("extra"), member = status.optBoolean("member");
            final Map<String, String> shared = new LinkedHashMap<>();
            int skipped = status.optInt("skipped");
            LinkedHashMap<String, TransferLink.Item> desktop = link.list();
            HashSet<String> seen = new HashSet<>();
            ArrayList<Row> changes = new ArrayList<>();
            int same = 0, n = 0, phoneOnly = 0;
            for (Player.Song song : songs) {
              if (song.remote != null) continue;
              link.check();
              String msg = "正在比对手机文件   " + (++n) + " 首";
              update(link, () -> info.setText(msg));
              try {
                TransferLink.Digest d = link.copy(stream(song.uri), null, Long.MAX_VALUE, null);
                if (!seen.add(d.hash)) continue;
                if (desktop.remove(d.hash) != null) {
                  shared.put(d.hash, song.uri);
                  same++;
                  continue;
                }
                if (!write) {
                  phoneOnly++;
                  continue;
                }
                if (d.bytes > TransferLink.LIMIT || d.bytes == 0) {
                  skipped++;
                  continue;
                }
                TransferLink.Item item =
                    new TransferLink.Item(d.hash, song.title, "", ext(song.uri), d.bytes);
                changes.add(new Row(item, song.uri));
              } catch (Exception e) {
                link.check();
                skipped++;
              }
            }
            for (TransferLink.Item t : desktop.values()) changes.add(new Row(t, null));
            String label =
                (write ? "双向补齐" : "电脑只读 · 仅下载")
                    + " · 已相同 "
                    + same
                    + " 首"
                    + (skipped > 0 ? " · 跳过 " + skipped + " 首" : "")
                    + (phoneOnly > 0 ? " · 仅手机 " + phoneOnly + " 首" : "")
                    + "\n"
                    + (changes.isEmpty() ? "没有可传输的差异。" : "未选时可全部补齐。保留原件，不会同步删除。");
            update(
                link,
                () -> {
                  allowed = write;
                  buddy.join(link, shared, extra, member);
                  rows.addAll(changes);
                  preview(label);
                  if (buddy.auto && !changes.isEmpty()) transfer();
                });
          } catch (Exception e) {
            update(
                link,
                () -> {
                  disconnect();
                  reset(
                      e instanceof TransferLink.Denied
                          ? "电脑已连接其他设备，请在电脑停止后重开。"
                          : "连接失败或已过期。请检查同一网络、地址和电脑防火墙。访客或公司网络可能禁止设备互访。");
                });
          }
        });
  }

  void transfer() {
    TransferLink link = connection;
    if (link == null || running) return;
    ArrayList<Row> batch = new ArrayList<>();
    for (Row r : rows) if (r.selected) batch.add(r);
    if (batch.isEmpty()) batch.addAll(shown);
    if (batch.isEmpty()) return;
    long needed = 0;
    for (Row r : batch) if (!r.up()) needed += r.item.bytes;
    if (needed > 0 && getFilesDir().getUsableSpace() < needed + 16777216L) {
      info.setText("手机可用空间不足，请分批选择歌曲。");
      return;
    }
    busy("正在传输，请保留此页面");
    bar.setIndeterminate(false);
    bar.setProgress(0);
    worker.execute(
        () -> {
          int count = 0, bad = 0, missed = 0;
          boolean lost = false;
          File dir = new File(getFilesDir(), "lan");
          dir.mkdirs();
          for (Row row : batch) {
            if (link.stopped) return;
            int idx = count++;
            TransferLink.Item item = row.item;
            String title =
                (row.up() ? "上传 " : "下载 ") + (idx + 1) + " / " + batch.size() + " · " + item.name();
            update(
                link,
                () -> {
                  info.setText(title);
                  summary.setText("正在校验和传输…");
                });
            lastProgress = -1;
            TransferLink.Progress show =
                n -> {
                  int percent = (int) (100.0 * n / item.bytes);
                  if (percent == lastProgress) return;
                  lastProgress = percent;
                  int progress = (int) (1000.0 * (idx + (double) n / item.bytes) / batch.size());
                  update(
                      link,
                      () -> {
                        bar.setProgress(progress);
                        summary.setText(percent + "%    " + size(n) + " / " + size(item.bytes));
                      });
                };
            try {
              if (row.up()) {
                if (!allowed) throw new TransferLink.Denied();
                link.upload(item, stream(row.uri), null, show);
                String lrc = prefs.getString("line:" + row.uri, "");
                if (!lrc.isEmpty())
                  try {
                    link.upload(item, null, lrc, null);
                  } catch (Exception e) {
                    missed++;
                  }
              } else {
                File saved = link.download(item, dir, show);
                String uri = Uri.fromFile(saved).toString();
                String text = "";
                try {
                  text = link.query("/lyrics/" + item.hash).optString("text");
                } catch (Exception e) {
                  missed++;
                }
                final String lrc = text;
                ui.post(
                    () -> {
                      if (!lrc.isEmpty()
                          && lrc.length() <= 150000
                          && !prefs.contains("line:" + uri))
                        prefs.edit().putString("line:" + uri, lrc).apply();
                      for (Player.Song song : Player.songs) if (song.uri.equals(uri)) return;
                      Player.songs.add(new Player.Song(uri, item.title, item.artist, 0));
                      Player.save(getApplicationContext());
                    });
              }
              update(
                  link,
                  () -> {
                    buddy.shared.put(
                        item.hash,
                        row.up()
                            ? row.uri
                            : Uri.fromFile(new File(dir, item.hash + "." + item.ext)).toString());
                    rows.remove(row);
                    shown.remove(row);
                    adapter.notifyDataSetChanged();
                  });
            } catch (Exception e) {
              bad++;
              update(
                  link,
                  () -> {
                    row.failed = true;
                    row.selected = true;
                    adapter.notifyDataSetChanged();
                  });
              try {
                link.query("/pair");
              } catch (Exception closed) {
                lost = true;
                break;
              }
            }
          }
          final String result =
              "完成 "
                  + (count - bad)
                  + " 首"
                  + (bad > 0 ? " · 失败 " + bad + " 首" : "")
                  + (missed > 0 ? " · 歌词传输失败 " + missed + " 首" : "");
          final boolean end = lost;
          update(
              link,
              () -> {
                if (end) {
                  disconnect();
                  reset(result + "。连接已断开，重新连接会跳过已完成歌曲。");
                  return;
                }
                filter.setText("");
                preview(result + (rows.isEmpty() ? "。返回曲库即可播放。" : "。可继续选择或重试。"));
              });
        });
  }

  void disconnect() {
    TransferLink active = connection;
    connection = null;
    buddy.exit(active);
    if (active == null) return;
    active.stopped = true;
    worker.execute(
        () -> {
          if (active.pinned != null)
            try {
              active.stopped = false;
              active.query("/close");
            } catch (Exception ignored) {
            } finally {
              active.cancel();
            }
        });
  }

  protected void onDestroy() {
    disconnect();
    worker.shutdown();
    super.onDestroy();
  }
}
