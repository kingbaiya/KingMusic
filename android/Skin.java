package app.kingmusic.player;

import android.content.*;
import android.content.res.ColorStateList;
import android.graphics.*;
import android.graphics.drawable.*;
import android.os.*;
import android.view.*;
import android.widget.*;
import java.util.concurrent.*;

final class Skin {
  static final int BG = 0xff0c1017,
      CARD = 0xff161e29,
      MINT = 0xff60e6c1,
      WHITE = 0xfff5f8fc,
      MUTED = 0xff95a5b7,
      EDGE = 0x18ffffff,
      ACTIVE = 0xff183531;

  static int dp(Context c, int n) {
    return Math.round(c.getResources().getDisplayMetrics().density * n);
  }

  static GradientDrawable tint(Bitmap art) {
    int r = 0, g = 0, b = 0;
    for (int i = 1; i <= 4; i++)
      for (int j = 1; j <= 4; j++) {
        int px = art.getPixel(art.getWidth() * i / 5, art.getHeight() * j / 5);
        r += Color.red(px);
        g += Color.green(px);
        b += Color.blue(px);
      }
    int hue = Color.rgb(12 + r / 43, 19 + g / 43, 28 + b / 43);
    return new GradientDrawable(
        GradientDrawable.Orientation.TL_BR, new int[] {hue, 0xff17212e, BG});
  }

  static GradientDrawable backdrop() {
    return new GradientDrawable(
        GradientDrawable.Orientation.TR_BL, new int[] {0xff163130, 0xff101722, BG, 0xff11101b});
  }

  static GradientDrawable panel(Context c, int color, int radius, int line) {
    GradientDrawable b = new GradientDrawable();
    b.setColor(color);
    b.setCornerRadius(dp(c, radius));
    if (line != 0) b.setStroke(Math.max(1, dp(c, 1)), line);
    return b;
  }

  static void surface(View v, int color, int radius, int edge) {
    GradientDrawable box = panel(v.getContext(), color, radius, edge);
    v.setBackground(
        new RippleDrawable(
            ColorStateList.valueOf(0x3060e6c1), box, panel(v.getContext(), WHITE, radius, 0)));
  }

  static Drawable icon(Context c, int id, int tint, int size) {
    Drawable d;
    try {
      d = c.getDrawable(id).mutate();
    } catch (android.content.res.Resources.NotFoundException missing) {
      return null;
    }
    d.setTint(tint);
    d.setBounds(0, 0, dp(c, size), dp(c, size));
    return d;
  }

  static void leading(TextView t, int id, int color, int size) {
    t.setCompoundDrawables(icon(t.getContext(), id, color, size), null, null, null);
    t.setCompoundDrawablePadding(dp(t.getContext(), 8));
  }

  static void glyph(TextView b, int id, String label, int color, int size) {
    b.setText("");
    b.setContentDescription(label);
    b.setPadding(0, 0, 0, 0);
    b.setGravity(Gravity.CENTER);
    b.setCompoundDrawables(null, null, null, null);
    Drawable image = icon(b.getContext(), id, color, size);
    b.setForeground(
        image == null
            ? null
            : new android.graphics.drawable.LayerDrawable(new Drawable[] {image}) {
              public int getIntrinsicWidth() {
                return dp(b.getContext(), size);
              }

              public int getIntrinsicHeight() {
                return dp(b.getContext(), size);
              }
            });
    b.setForegroundGravity(Gravity.CENTER);
  }

  static TextView key(Context c, int id, String label, Runnable on) {
    TextView b = new TextView(c);
    b.setFocusable(true);
    b.setOnClickListener(v -> on.run());
    surface(b, 0, 28, 0);
    glyph(b, id, label, WHITE, 22);
    return b;
  }

  // Fallback art is drawn at the displayed size, including when the phone is offline.
  static class Landscape extends Drawable {
    final Paint p = new Paint(Paint.ANTI_ALIAS_FLAG);
    final int seed;
    static final int[][] colors = {
      {0xff142944, 0xff66c9bd, 0xff21576b, 0xff112838},
      {0xff453968, 0xfff9a286, 0xff995977, 0xff442f53},
      {0xff182d56, 0xff789ff5, 0xff405285, 0xff1b244c},
      {0xff432b39, 0xfff8be70, 0xffac604c, 0xff492937},
      {0xff303c59, 0xffafa1f6, 0xff655792, 0xff302c50}
    };

    Landscape(String key) {
      seed = key.hashCode() & 0x7fffffff;
    }

    public void draw(Canvas canvas) {
      Rect b = getBounds();
      if (b.isEmpty()) return;
      canvas.save();
      canvas.translate(b.left, b.top);
      canvas.scale(b.width() / 100f, b.height() / 100f);
      int[] c = colors[seed % colors.length];
      p.setShader(new LinearGradient(0, 0, 12, 76, c[0], c[1], Shader.TileMode.CLAMP));
      canvas.drawRect(0, 0, 100, 100, p);
      p.setShader(null);
      p.setColor(0xfff7e4bc);
      canvas.drawCircle(24 + seed % 54, 27 + seed % 16, 13 + seed % 7, p);
      for (int j = 0; j < 3; j++) {
        Path wave = new Path();
        wave.moveTo(0, 100);
        for (int x = 0; x <= 100; x += 2) {
          double angle = x * .055 + (seed % 100) * .45 + j * 2;
          wave.lineTo(x, (float) (55 + j * 12 + Math.sin(angle) * 9 + Math.sin(2 * angle) * 3));
        }
        wave.lineTo(100, 100);
        wave.close();
        p.setColor(j == 2 ? c[3] : c[2]);
        p.setAlpha(j == 0 ? 140 : 255);
        canvas.drawPath(wave, p);
      }
      p.setColor(0x88ffffff);
      for (int i = 0; i < 13; i++)
        canvas.drawCircle(
            (seed % 67 + i * 23) % 98, 4 + (i * 37) % 29, i % 3 == 0 ? .66f : .36f, p);
      canvas.restore();
    }

    public int getOpacity() {
      return PixelFormat.OPAQUE;
    }

    public void setAlpha(int a) {}

    public void setColorFilter(ColorFilter f) {}
  }

  static final android.util.LruCache<String, Bitmap> art =
      new android.util.LruCache<String, Bitmap>(12 * 1024 * 1024) {
        protected int sizeOf(String k, Bitmap b) {
          return b.getAllocationByteCount();
        }
      };
  static final ThreadPoolExecutor workers =
      new ThreadPoolExecutor(
          3,
          3,
          30,
          TimeUnit.SECONDS,
          new LinkedBlockingQueue<Runnable>(48),
          new ThreadPoolExecutor.DiscardOldestPolicy());

  static class Cover extends ImageView {
    volatile String key = "";
    String url = "";
    Player.Song song;
    java.util.function.Consumer<Bitmap> ready;
    final Path clip = new Path();
    final int corners;

    Cover(Context c, int radius) {
      super(c);
      corners = dp(c, radius);
      setScaleType(ScaleType.CENTER_CROP);
      setBackground(panel(c, CARD, radius, 0));
      setClipToOutline(true);
      setImportantForAccessibility(IMPORTANT_FOR_ACCESSIBILITY_NO);
    }

    protected void onSizeChanged(int w, int h, int oldW, int oldH) {
      super.onSizeChanged(w, h, oldW, oldH);
      clip.reset();
      clip.addRoundRect(0, 0, w, h, corners, corners, Path.Direction.CW);
    }

    protected void onDraw(Canvas c) {
      c.save();
      c.clipPath(clip);
      super.onDraw(c);
      c.restore();
    }

    void bind(Player.Song s) {
      bind(s == null ? "KingMusic" : s.uri, "", s);
    }

    void bind(Online.Item s) {
      bind(s.key(), s.picture, null);
    }

    void bind(String id, String address, Player.Song track) {
      if (id.equals(key) && url.equals(address) && track == song) return;
      key = id;
      url = address;
      song = track;
      Bitmap b = art.get(id);
      if (b != null) setImageBitmap(b);
      else {
        setImageDrawable(new Landscape(id));
        if (isAttachedToWindow()) load();
      }
    }

    protected void onAttachedToWindow() {
      super.onAttachedToWindow();
      load();
    }

    void load() {
      String id = key, address = url;
      Player.Song track = song;
      Bitmap hit = art.get(id);
      if (hit != null) {
        setImageBitmap(hit);
        return;
      }
      if (track == null && address.isEmpty()) return;
      Context app = getContext().getApplicationContext();
      workers.execute(
          () -> {
            if (!id.equals(key)) return;
            Bitmap found = art.get(id);
            if (found == null) {
              if (track != null) found = Sound.cover(app, track);
              else
                try {
                  java.net.HttpURLConnection h =
                      Online.connect(
                          Online.checked(
                              address,
                              "p[0-9]+\\.music\\.126\\.net|y\\.gtimg\\.cn|imge\\.kugou\\.com|d\\.musicapp\\.migu\\.cn"));
                  try {
                    if (h.getResponseCode() == 200)
                      found = Sound.decode(Online.read(h.getInputStream(), 4000000));
                  } finally {
                    h.disconnect();
                  }
                } catch (Exception ignored) {
                }
            }
            if (found != null) {
              final Bitmap img = found;
              art.put(id, img);
              new Handler(Looper.getMainLooper())
                  .post(
                      () -> {
                        if (id.equals(key)) {
                          setImageBitmap(img);
                          if (ready != null) ready.accept(img);
                        }
                      });
            }
          });
    }
  }
}
