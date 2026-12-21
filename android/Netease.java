package app.kingmusic.player;

import android.app.Service;
import android.content.*;
import android.net.LocalSocket;
import android.net.LocalSocketAddress;
import android.os.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public final class Netease extends Service {
  private static native int startNode(String script);

  private final Binder binder = new Binder();
  private static volatile ServiceConnection connection;
  static volatile String nickname, warning;
  static volatile boolean member;
  static volatile int epoch;

  // Only bind when signing in or restoring a previously saved account.
  @Override
  public IBinder onBind(Intent intent) {
    return binder;
  }

  @Override
  public void onCreate() {
    super.onCreate();
    new Thread(
            null,
            () -> {
              try {
                File dir = getDir("account", 0);
                File script = new File(dir, "account.cjs");
                File tmp = new File(dir, "account.tmp");
                try (InputStream in = getAssets().open("account.cjs");
                    FileOutputStream out = new FileOutputStream(tmp)) {
                  byte[] b = new byte[32768];
                  for (int n; (n = in.read(b)) != -1; ) out.write(b, 0, n);
                }
                if (!tmp.setReadOnly() || !tmp.renameTo(script)) throw new IOException();
                android.system.Os.setenv("TMPDIR", getCacheDir().getAbsolutePath(), true);
                System.loadLibrary("c++_shared");
                System.loadLibrary("node");
                System.loadLibrary("kingnode");
                new AccountVault(this).connect();
                startNode(script.getAbsolutePath());
              } catch (Exception | LinkageError ignored) {
              }
            },
            "KingMusic-Account",
            8 * 1024 * 1024)
        .start();
  }

  private static synchronized void bind(Context context) throws IOException {
    if (connection != null) return;
    Context app = context.getApplicationContext();
    ServiceConnection c =
        new ServiceConnection() {
          public void onServiceConnected(ComponentName name, IBinder b) {}

          public void onServiceDisconnected(ComponentName name) {
            clear();
          }
        };
    if (!app.bindService(new Intent(app, Netease.class), c, Context.BIND_AUTO_CREATE))
      throw new IOException();
    connection = c;
  }

  static synchronized void clear() {
    nickname = warning = null;
    member = false;
    epoch++;
  }

  static JSONObject call(Context c, String op, String arg) throws Exception {
    bind(c);
    int version = epoch;
    JSONObject req = new JSONObject().put("op", op);
    if ("poll".equals(op)) req.put("ticket", arg);
    if ("play".equals(op)) req.put("id", arg);
    File path = new File(c.getDir("account", 0), "account.sock");
    LocalSocketAddress addr =
        new LocalSocketAddress(path.getAbsolutePath(), LocalSocketAddress.Namespace.FILESYSTEM);
    for (int i = 0; i < 60; i++) {
      try (LocalSocket socket = new LocalSocket()) {
        try {
          socket.connect(addr);
        } catch (IOException e) {
          Thread.sleep(100);
          continue;
        }
        socket.setSoTimeout(48000);
        socket.getOutputStream().write((req.toString() + "\n").getBytes(StandardCharsets.UTF_8));
        BufferedReader reader =
            new BufferedReader(
                new InputStreamReader(socket.getInputStream(), StandardCharsets.UTF_8));
        JSONObject r = new JSONObject(reader.readLine());
        synchronized (Netease.class) {
          if (version != epoch) throw new IOException();
          JSONObject profile = r.optJSONObject("profile");
          if (profile != null || op.equals("status")) warning = r.optString("warning", "");
          if (profile != null) {
            nickname = profile.getString("nickname");
            member = profile.optBoolean("member");
          } else if (r.optBoolean("expired") && "play".equals(op)) clear();
          else if (op.equals("status")) {
            nickname = null;
            member = false;
          }
        }
        return r;
      }
    }
    throw new IOException();
  }

  static boolean saved(Context context) {
    return new AccountVault(context).exists();
  }

  static void restore(Context c) {
    if (nickname != null || !saved(c)) return;
    try {
      call(c, "status", "");
    } catch (Exception ignored) {
    }
  }

  static boolean prefer(Context context, Online.Item song) {
    return song.source == 0
        && song.id.matches("[1-9][0-9]{0,17}")
        && (nickname != null || saved(context))
        && Sound.prefs(context).getBoolean("neteaseFirst", true);
  }

  static String resolve(Context context, Online.Item song) {
    try {
      JSONObject result = call(context, "play", song.id);
      return Online.checked(result.getString("url"), "([a-zA-Z0-9-]+\\.)+music\\.126\\.net");
    } catch (Exception e) {
      return null;
    }
  }
}
