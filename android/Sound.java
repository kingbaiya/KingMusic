package app.kingmusic.player;

import android.app.*;
import android.content.*;
import android.graphics.*;
import android.media.*;
import android.media.audiofx.*;
import android.net.Uri;
import android.os.*;
import android.provider.Settings;
import android.view.*;
import android.widget.*;
import java.io.*;
import java.util.*;
import java.util.regex.*;
import org.json.*;

final class Sound {
  static SharedPreferences prefs(Context c) {
    return c.getSharedPreferences("music", 0);
  }

  static JSONArray history(Context c) {
    try {
      return new JSONArray(prefs(c).getString("recent", "[]"));
    } catch (Exception e) {
      return new JSONArray();
    }
  }

  static int find(String id) {
    for (int i = 0; i < Player.songs.size(); i++) if (Player.songs.get(i).uri.equals(id)) return i;
    return -1;
  }

  static int add(Online.Item t) {
    int i = find(t.key());
    if (i < 0) {
      i = Player.songs.size();
      Player.songs.add(new Player.Song(t.key(), t.title, t.artist, t.seconds));
    }
    return i;
  }

  static void queue(Context c) {
    prefs(c).edit().putString("order", new JSONArray(Player.queue).toString()).apply();
  }

  static void record(Player p) {
    String id = Player.songs.get(Player.index).uri;
    if (id.startsWith("lan:")) return;
    JSONArray list = history(p), out = new JSONArray().put(id);
    for (int i = 0; i < list.length() && out.length() < 200; i++)
      if (!id.equals(list.optString(i))) out.put(list.optString(i));
    SharedPreferences pref = prefs(p);
    String k = "runs:" + id;
    pref.edit().putString("recent", out.toString()).putInt(k, pref.getInt(k, 0) + 1).apply();
  }

  static boolean same(Online.Item a, Online.Item b) {
    return a.title.equalsIgnoreCase(b.title)
        && a.artist.equalsIgnoreCase(b.artist)
        && a.seconds > 0
        && b.seconds > 0
        && Math.abs(a.seconds - b.seconds) <= 3;
  }

  static String playURL(Player p, Online.Item t, int token) throws Exception {
    try {
      return Online.resolve(t);
    } catch (Exception first) {
      return fallback(p, t, token, "", first);
    }
  }

  static String fallback(Player p, Online.Item t, int token, String bad, Exception first)
      throws Exception {
    if (prefs(p).getBoolean("pairedRoute", false) && Companion.current != null)
      try {
        String other = Companion.route(t);
        if (!other.equals(bad)) return other;
      } catch (Exception ignored) {
      }
    if (!prefs(p).getBoolean("autoRoute", true)) throw first;
    for (int i : new int[] {4, 0, 2, 3, 1}) {
      if (p.generation != token || Thread.currentThread().isInterrupted()) throw first;
      if (i == t.source || !prefs(p).getBoolean("use" + i, true)) continue;
      try {
        for (Online.Item x : Online.search(i, t.title + " " + t.artist))
          if (same(t, x)) {
            String u = Online.resolve(x);
            if (u.equals(bad)) continue;
            p.handler.post(
                () -> {
                  if (p.generation == token)
                    Toast.makeText(p, "已切换到" + Online.NAMES[x.source], Toast.LENGTH_SHORT).show();
                });
            return u;
          }
      } catch (Exception ignored) {
      }
    }
    throw first;
  }

  final Player player;
  Equalizer eq;
  LoudnessEnhancer loud;
  TextView overlay;
  Lrc lyrics;
  String last = "";
  boolean counted;
  long began;

  Sound(Player p) {
    player = p;
  }

  void configure() {
    effectsOff();
    if (!player.ready) return;
    SharedPreferences p = prefs(player);
    int mode = p.getInt("eq", 0), gain = p.getInt("gain", 0);
    try {
      int session = player.media.getAudioSessionId();
      if (session == 0) return;
      if (mode != 0) {
        eq = new Equalizer(0, session);
        short[] range = eq.getBandLevelRange();
        for (short i = 0; i < eq.getNumberOfBands(); i++) {
          int hz = eq.getCenterFreq(i) / 1000;
          int db =
              mode == 1
                  ? (hz < 300 ? 450 : 0)
                  : mode == 2 ? (hz >= 400 && hz <= 4000 ? 320 : -120) : (hz > 4000 ? 350 : 0);
          eq.setBandLevel(i, (short) Math.max(range[0], Math.min(range[1], db)));
        }
        eq.setEnabled(true);
      }
      if (gain > 0) {
        loud = new LoudnessEnhancer(session);
        loud.setTargetGain(gain);
        loud.setEnabled(true);
      }
    } catch (Exception e) {
      effectsOff();
      Toast.makeText(player, "设备不支持所选音效", Toast.LENGTH_SHORT).show();
    }
  }

  void effectsOff() {
    if (eq != null) eq.release();
    if (loud != null) loud.release();
    eq = null;
    loud = null;
  }

  void started() {
    if (!counted) {
      record(player);
      counted = true;
    }
    began = SystemClock.elapsedRealtime();
  }

  void account() {
    if (began == 0) return;
    long elapsed = SystemClock.elapsedRealtime() - began;
    began = 0;
    String year = "year:" + Calendar.getInstance().get(Calendar.YEAR);
    SharedPreferences p = prefs(player);
    p.edit().putLong(year, p.getLong(year, 0) + elapsed).apply();
  }

  static long until;
  static boolean endSong;

  static void setTimer(int minutes) {
    until = minutes > 0 ? SystemClock.elapsedRealtime() + 60000L * minutes : 0;
    endSong = minutes < 0;
  }

  void clear() {
    account();
    effectsOff();
    counted = false;
    last = "";
    hide();
  }

  void hide() {
    if (overlay != null) {
      try {
        player.getSystemService(WindowManager.class).removeView(overlay);
      } catch (Exception ignored) {
      }
      overlay = null;
    }
  }

  final Runnable timer =
      new Runnable() {
        public void run() {
          if (Player.live != player) return;
          if (until > 0 && SystemClock.elapsedRealtime() >= until) {
            setTimer(0);
            player.pause(false);
          }
          try {
            if (began > 0 && SystemClock.elapsedRealtime() - began >= 30000) {
              account();
              began = SystemClock.elapsedRealtime();
            }
            if (player.playing
                && prefs(player).getBoolean("overlay", false)
                && Settings.canDrawOverlays(player)) {
              if (overlay == null) {
                TextView v = new TextView(player);
                v.setTextColor(0xff65f7cb);
                v.setBackgroundColor(0xaa10191f);
                v.setGravity(Gravity.CENTER);
                v.setTextSize(18);
                v.setPadding(18, 18, 18, 18);
                WindowManager.LayoutParams lp =
                    new WindowManager.LayoutParams(
                        -1,
                        -2,
                        WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY,
                        WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                            | WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE,
                        PixelFormat.TRANSLUCENT);
                lp.gravity = Gravity.BOTTOM;
                lp.y = 180;
                player.getSystemService(WindowManager.class).addView(v, lp);
                overlay = v;
              }
              Player.Song s = Player.songs.get(Player.index);
              if (!last.equals(s.uri)) {
                lyrics = new Lrc(prefs(player).getString("line:" + s.uri, ""));
                last = s.uri;
              }
              int n = lyrics.line(player.position());
              overlay.setText(n < 0 ? s.title : lyrics.text.get(n));
            } else hide();
          } catch (Exception ignored) {
            hide();
          }
          player.handler.postDelayed(this, 500);
        }
      };

  static Bitmap decode(byte[] raw) {
    if (raw == null || raw.length > 12000000) return null;
    BitmapFactory.Options opt = new BitmapFactory.Options();
    opt.inJustDecodeBounds = true;
    BitmapFactory.decodeByteArray(raw, 0, raw.length, opt);
    opt.inJustDecodeBounds = false;
    opt.inSampleSize = 1;
    while (Math.max(opt.outWidth, opt.outHeight) / opt.inSampleSize > 900) opt.inSampleSize *= 2;
    return BitmapFactory.decodeByteArray(raw, 0, raw.length, opt);
  }

  static Bitmap cover(Context c, Player.Song s) {
    try {
      File custom = new File(c.getFilesDir(), "cover-" + find(s.uri) + ".jpg");
      if (custom.exists()) return BitmapFactory.decodeFile(custom.getPath());
      if (s.remote == null) {
        MediaMetadataRetriever r = new MediaMetadataRetriever();
        try {
          r.setDataSource(c, Uri.parse(s.uri));
          return decode(r.getEmbeddedPicture());
        } finally {
          r.release();
        }
      }
      File cache = new File(c.getCacheDir(), "album-" + find(s.uri) + ".jpg");
      if (cache.isFile()) {
        Bitmap hit = BitmapFactory.decodeFile(cache.getPath());
        if (hit != null) return hit;
      }
      String url = prefs(c).getString("pic:" + s.uri, "");
      if (url.isEmpty() && s.remote.source == 0 && s.remote.id.matches("[0-9]+")) {
        JSONObject t =
            new JSONObject(
                    Online.get(
                        "https://music.163.com/api/song/detail/?ids=%5B" + s.remote.id + "%5D"))
                .getJSONArray("songs")
                .getJSONObject(0);
        url = t.getJSONObject("album").getString("picUrl");
      }
      url =
          Online.checked(
              url,
              "p[0-9]+\\.music\\.126\\.net|y\\.gtimg\\.cn|imge\\.kugou\\.com|d\\.musicapp\\.migu\\.cn");
      java.net.HttpURLConnection h = Online.connect(url);
      try (InputStream in = h.getInputStream()) {
        Bitmap b = decode(Online.read(in, 4000000));
        if (b != null)
          try (OutputStream out = new FileOutputStream(cache)) {
            b.compress(Bitmap.CompressFormat.JPEG, 90, out);
          } catch (IOException ignored) {
          }
        return b;
      } finally {
        h.disconnect();
      }
    } catch (Exception ignored) {
      return null;
    }
  }
}
