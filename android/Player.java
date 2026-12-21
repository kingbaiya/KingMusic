package app.kingmusic.player;

import android.app.*;
import android.content.*;
import android.media.*;
import android.media.session.*;
import android.net.Uri;
import android.os.*;
import android.widget.Toast;
import java.util.*;
import org.json.*;

public class Player extends Service {
  static class Song {
    final String uri, title, artist, album;
    final Online.Item remote;

    Song(String u, String t) {
      this(u, t, "", 0);
    }

    Song(String u, String t, String artist, int seconds) {
      this(u, t, artist, seconds, "");
    }

    Song(String u, String t, String artist, int seconds, String album) {
      this.artist = artist;
      this.album = album;
      uri = u;
      title = t;
      remote = Online.Item.from(u, t, artist, seconds);
    }

    String detail() {
      return remote == null
          ? (artist.isEmpty() ? "本地音乐" : artist) + (album.isEmpty() ? "" : " · " + album)
          : remote.artist + "  ·  " + Online.NAMES[remote.source];
    }
  }

  static final ArrayList<Song> songs = new ArrayList<>();
  static boolean loaded;
  static Player live;
  static int index = -1;
  static String error = "";
  static final ArrayList<Integer> queue = new ArrayList<>();
  volatile int generation;
  final java.util.concurrent.ExecutorService network =
      java.util.concurrent.Executors.newFixedThreadPool(2);

  final Sound sound = new Sound(this);
  int pendingSeek;
  boolean retried;
  String attempted;
  boolean accountPlayback;

  int adjacent(int dir) {
    if (dir == 1 && Sound.prefs(this).getInt("playMode", 0) == 1 && queue.size() > 1) {
      int i = new Random().nextInt(queue.size());
      return queue.get(queue.get(i) == index ? (i + 1) % queue.size() : i);
    }
    int n = queue.indexOf(index);
    if (n < 0 || queue.isEmpty()) return Math.floorMod(index < 0 ? 0 : index + dir, songs.size());
    return queue.get(Math.floorMod(n + dir, queue.size()));
  }

  static void load(Context c) {
    if (loaded) return;
    loaded = true;
    try {
      JSONArray a = new JSONArray(c.getSharedPreferences("music", 0).getString("tracks", "[]"));
      for (int i = 0; i < a.length(); i++) {
        JSONArray row = a.getJSONArray(i);
        songs.add(
            new Song(
                row.getString(0),
                row.getString(1),
                row.optString(2, ""),
                row.optInt(3),
                row.optString(4, "")));
      }
    } catch (JSONException ignored) {
    }
    queue.clear();
    try {
      JSONArray q = new JSONArray(Sound.prefs(c).getString("order", "[]"));
      for (int j = 0; j < q.length(); j++) {
        int i = q.getInt(j);
        if (i >= 0 && i < songs.size() && !queue.contains(i)) queue.add(i);
      }
    } catch (Exception ignored) {
    }
    int saved = c.getSharedPreferences("music", 0).getInt("index", -1);
    if (saved >= 0 && saved < songs.size()) index = saved;
  }

  static void save(Context c) {
    JSONArray a = new JSONArray();
    for (Song s : songs)
      a.put(
          new JSONArray()
              .put(s.uri)
              .put(s.title)
              .put(s.artist)
              .put(s.remote == null ? 0 : s.remote.seconds)
              .put(s.album));
    c.getSharedPreferences("music", 0).edit().putString("tracks", a.toString()).apply();
  }

  final Handler handler = new Handler(Looper.getMainLooper());
  final AudioAttributes attrs =
      new AudioAttributes.Builder()
          .setUsage(AudioAttributes.USAGE_MEDIA)
          .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
          .build();
  MediaSession session;
  MediaPlayer media;
  AudioManager audio;
  AudioFocusRequest focus;
  boolean ready, playing, resume, want;
  final BroadcastReceiver unplug =
      new BroadcastReceiver() {
        public void onReceive(Context c, Intent i) {
          pause(false);
        }
      };

  public IBinder onBind(Intent i) {
    return null;
  }

  public void onCreate() {
    super.onCreate();
    load(this);
    live = this;
    handler.post(sound.timer);
    getSystemService(NotificationManager.class)
        .createNotificationChannel(
            new NotificationChannel("play", "音乐播放", NotificationManager.IMPORTANCE_LOW));
    audio = getSystemService(AudioManager.class);
    focus =
        new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
            .setAudioAttributes(attrs)
            .setOnAudioFocusChangeListener(
                v -> {
                  if (v == AudioManager.AUDIOFOCUS_GAIN) {
                    if (resume) play();
                  } else if (playing || want) pause(v != AudioManager.AUDIOFOCUS_LOSS);
                },
                handler)
            .build();
    session = new MediaSession(this, "KingMusic");
    session.setCallback(
        new MediaSession.Callback() {
          public void onPlay() {
            play();
          }

          public void onPause() {
            pause(false);
          }

          public void onStop() {
            finishPlayback();
          }

          public void onSkipToNext() {
            open(adjacent(1));
          }

          public void onSkipToPrevious() {
            open(adjacent(-1));
          }

          public void onSeekTo(long p) {
            seek((int) p);
          }
        });
    session.setActive(true);
    IntentFilter f = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
    if (Build.VERSION.SDK_INT >= 33) registerReceiver(unplug, f, Context.RECEIVER_NOT_EXPORTED);
    else registerReceiver(unplug, f);
  }

  public int onStartCommand(Intent in, int flags, int id) {
    if (in == null || songs.isEmpty()) {
      stopSelf();
      return START_NOT_STICKY;
    }
    String a = in.getAction();
    pendingSeek = in.getIntExtra("jump", 0);
    if ("quit".equals(a)) finishPlayback();
    else if ("next".equals(a)) open(adjacent(1));
    else if ("prev".equals(a)) open(adjacent(-1));
    else if ("pick".equals(a) || (media == null && !want))
      open(in.getIntExtra("index", Math.max(0, index)));
    else if (playing || want) pause(false);
    else play();
    return START_NOT_STICKY;
  }

  void open(int n) {
    if (songs.isEmpty()) return;
    release();
    retried = false;
    attempted = null;
    Sound.queue(this);
    index = Math.floorMod(n, songs.size());
    getSharedPreferences("music", 0).edit().putInt("index", index).apply();
    error = "";
    want = true;
    publish();
    Song song = songs.get(index);
    if (song.remote == null) {
      prepare(null);
      return;
    }
    int token = generation;
    network.execute(
        () -> {
          if (token != generation) return;
          try {
            int version = Netease.epoch;
            String account =
                Netease.prefer(this, song.remote) ? Netease.resolve(this, song.remote) : null;
            if (token != generation) return;
            String url = account != null ? account : Sound.playURL(this, song.remote, token);
            handler.post(
                () -> {
                  if (token == generation) {
                    if (account != null && version != Netease.epoch) {
                      failed();
                      return;
                    }
                    accountPlayback = account != null;
                    prepare(url);
                  }
                });
          } catch (Exception e) {
            handler.post(
                () -> {
                  if (token == generation) failed();
                });
          }
        });
  }

  void prepare(String url) {
    attempted = url;
    try {
      MediaPlayer m = media = new MediaPlayer();
      m.setAudioAttributes(attrs);
      m.setOnPreparedListener(
          p -> {
            if (p != media) return;
            ready = true;
            sound.configure();
            if (pendingSeek > 0) {
              p.seekTo(Math.min(pendingSeek, p.getDuration()));
              pendingSeek = 0;
            }
            if (want) play();
            else publish();
          });
      m.setOnCompletionListener(
          p -> {
            if (p == media) {
              if (Sound.endSong) {
                Sound.setTimer(0);
                pause(false);
                seek(0);
              } else open(Sound.prefs(this).getInt("playMode", 0) == 2 ? index : adjacent(1));
            }
          });
      m.setOnErrorListener(
          (p, what, extra) -> {
            if (p == media) failed();
            return true;
          });
      if (url == null) m.setDataSource(this, Uri.parse(songs.get(index).uri));
      else m.setDataSource(url);
      m.prepareAsync();
      handler.postDelayed(
          () -> {
            if (m == media && !ready) failed();
          },
          20000);
    } catch (Exception e) {
      failed();
    }
  }

  void failed() {
    if (attempted != null && !retried && want && Sound.prefs(this).getBoolean("autoRoute", true)) {
      Song song = songs.get(index);
      String bad = attempted;
      try {
        if (ready) pendingSeek = position();
      } catch (Exception ignored) {
      }
      release();
      retried = true;
      want = true;
      int token = generation;
      network.execute(
          () -> {
            try {
              String url = Sound.fallback(this, song.remote, token, bad, new java.io.IOException());
              handler.post(
                  () -> {
                    if (token == generation) prepare(url);
                  });
            } catch (Exception e) {
              handler.post(
                  () -> {
                    if (token == generation) failed();
                  });
            }
          });
      return;
    }
    pendingSeek = 0;
    error = songs.get(index).remote == null ? "无法播放，请重新选择文件或检查音频格式" : "当前来源无法播放，请点「换源」选择其他版本";
    Toast.makeText(this, error, Toast.LENGTH_LONG).show();
    finishPlayback();
  }

  void play() {
    if (playing || media == null) return;
    want = true;
    resume = false;
    if (!ready) return;
    publish();
    if (audio.requestAudioFocus(focus) != AudioManager.AUDIOFOCUS_REQUEST_GRANTED) {
      pause(false);
      return;
    }
    try {
      media.start();
      sound.started();
      playing = true;
      publish();
    } catch (Exception e) {
      failed();
    }
  }

  void pause(boolean temporary) {
    sound.account();
    resume = temporary;
    want = false;
    if (playing && media != null) media.pause();
    playing = false;
    if (!temporary) audio.abandonAudioFocusRequest(focus);
    if (index >= 0) publish();
  }

  int position() {
    return ready ? media.getCurrentPosition() : 0;
  }

  int duration() {
    return ready ? Math.max(0, media.getDuration()) : 0;
  }

  void seek(int pos) {
    if (ready) {
      media.seekTo(pos);
      publish();
    }
  }

  PendingIntent command(String action) {
    return PendingIntent.getService(
        this, 0, new Intent(this, Player.class).setAction(action), PendingIntent.FLAG_IMMUTABLE);
  }

  void publish() {
    Widget.refresh(this);
    String title = songs.get(index).title;
    session.setMetadata(
        new MediaMetadata.Builder()
            .putString(MediaMetadata.METADATA_KEY_TITLE, title)
            .putString(MediaMetadata.METADATA_KEY_ARTIST, songs.get(index).detail())
            .putLong(MediaMetadata.METADATA_KEY_DURATION, duration())
            .build());
    session.setPlaybackState(
        new PlaybackState.Builder()
            .setActions(
                PlaybackState.ACTION_PLAY
                    | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE
                    | PlaybackState.ACTION_SKIP_TO_NEXT
                    | PlaybackState.ACTION_SKIP_TO_PREVIOUS
                    | PlaybackState.ACTION_SEEK_TO
                    | PlaybackState.ACTION_STOP)
            .setState(
                playing
                    ? PlaybackState.STATE_PLAYING
                    : want ? PlaybackState.STATE_BUFFERING : PlaybackState.STATE_PAUSED,
                position(),
                playing ? 1 : 0)
            .build());
    Notification note =
        new Notification.Builder(this, "play")
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(songs.get(index).detail())
            .setContentIntent(
                PendingIntent.getActivity(
                    this, 0, new Intent(this, Home.class), PendingIntent.FLAG_IMMUTABLE))
            .setOnlyAlertOnce(true)
            .setOngoing(playing)
            .addAction(android.R.drawable.ic_media_previous, "上一首", command("prev"))
            .addAction(
                playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                playing ? "暂停" : "播放",
                command("toggle"))
            .addAction(android.R.drawable.ic_media_next, "下一首", command("next"))
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "停止", command("quit"))
            .setStyle(
                new Notification.MediaStyle()
                    .setMediaSession(session.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2))
            .build();
    startForeground(7, note);
    if (!playing && !want) stopForeground(STOP_FOREGROUND_DETACH);
  }

  void release() {
    sound.clear();
    accountPlayback = false;
    generation++;
    if (media != null) media.release();
    media = null;
    ready = playing = resume = want = false;
  }

  void finishPlayback() {
    release();
    stopForeground(STOP_FOREGROUND_REMOVE);
    stopSelf();
  }

  public void onDestroy() {
    live = null;
    Widget.refresh(this);
    Sound.setTimer(0);
    release();
    network.shutdownNow();
    handler.removeCallbacksAndMessages(null);
    audio.abandonAudioFocusRequest(focus);
    unregisterReceiver(unplug);
    session.release();
    stopForeground(STOP_FOREGROUND_REMOVE);
    super.onDestroy();
  }
}
