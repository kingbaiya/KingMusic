package app.kingmusic.player;

import android.app.*;
import android.appwidget.*;
import android.content.*;
import android.widget.RemoteViews;

public class Widget extends AppWidgetProvider {
  public static void refresh(Context c) {
    AppWidgetManager a = AppWidgetManager.getInstance(c);
    if (a == null) return;
    int[] ids = a.getAppWidgetIds(new ComponentName(c, Widget.class));
    if (ids != null && ids.length > 0) new Widget().onUpdate(c, a, ids);
  }

  public void onUpdate(Context c, AppWidgetManager mgr, int[] ids) {
    Player.load(c);
    RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.widget);
    r.setTextViewText(
        R.id.song, Player.index >= 0 ? Player.songs.get(Player.index).title : "KingMusic");
    PendingIntent open =
        PendingIntent.getActivity(c, 7, new Intent(c, Home.class), PendingIntent.FLAG_IMMUTABLE);
    r.setOnClickPendingIntent(R.id.song, open);
    r.setTextViewText(R.id.play, Player.live != null && Player.live.playing ? "暂停" : "播放");
    int[] buttons = {R.id.prev, R.id.play, R.id.next};
    String[] commands = {"prev", "toggle", "next"};
    for (int n = 0; n < 3; n++)
      r.setOnClickPendingIntent(
          buttons[n],
          Player.songs.isEmpty()
              ? open
              : PendingIntent.getForegroundService(
                  c,
                  10 + n,
                  new Intent(c, Player.class).setAction(commands[n]),
                  PendingIntent.FLAG_IMMUTABLE));
    mgr.updateAppWidget(ids, r);
  }
}
