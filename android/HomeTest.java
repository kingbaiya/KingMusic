package app.kingmusic.player;

import static org.junit.Assert.*;

import android.content.Context;
import android.view.View;
import android.widget.*;
import java.util.Collections;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.*;
import org.robolectric.android.controller.ActivityController;
import org.robolectric.annotation.Config;

@RunWith(RobolectricTestRunner.class)
@Config(
    sdk = {28, 35},
    manifest = Config.NONE)
public class HomeTest {
  @Test
  public void decodingAndOrigins() throws Exception {
    Check.offline();
  }

  @Test
  public void companionAndStudio() throws Exception {
    Player.Song tagged = new Player.Song("content://test/1", "歌曲", "歌手", 0, "专辑");
    assertEquals("歌手 · 专辑", tagged.detail());
    assertNull(tagged.remote);
    java.util.Map<String, String> ids = new java.util.HashMap<>();
    ids.put("h", "mobile");
    ids.put("b", "two");
    org.json.JSONArray out =
        Companion.join(
            new org.json.JSONArray().put("two").put("mine"),
            0,
            new org.json.JSONArray().put("h").put("b").put("other"),
            ids,
            false);
    assertEquals("[\"mobile\",\"two\",\"mine\"]", out.toString());
    try (ActivityController<Studio> c = Robolectric.buildActivity(Studio.class).setup()) {
      Studio a = c.get();
      for (String page : new String[] {"发现", "设置", "队列", "音乐库", "听歌报告", "私人 FM", "下载"}) {
        a.go(page);
        assertTrue(a.body.getChildCount() > 1);
      }
    }
  }

  @Test
  public void accountPersistence() throws Exception {
    Context c = RuntimeEnvironment.getApplication();
    AccountVault vault = new AccountVault(c);
    vault.clear();
    Netease.clear();
    javax.crypto.KeyGenerator gen = javax.crypto.KeyGenerator.getInstance("AES");
    gen.init(256);
    javax.crypto.SecretKey key = gen.generateKey();
    String fake = "MUSIC_U=test-marker";
    Online.Item t = new Online.Item(0, "123", "歌名", "歌手", 180);
    try {
      vault.save(fake, key);
      assertTrue(Netease.prefer(c, t));
      assertTrue(vault.exists());
      assertFalse(
          new String(vault.record.readFully(), java.nio.charset.StandardCharsets.UTF_8)
              .contains(fake));
      assertEquals(fake, new AccountVault(c).read(key));
      try {
        vault.read(gen.generateKey());
        fail("unexpected key");
      } catch (java.security.GeneralSecurityException expected) {
      }
    } finally {
      vault.clear();
    }
    assertFalse(Netease.prefer(c, t));
  }

  @Test
  public void nativeAccountRouting() throws Exception {
    try (ActivityController<Studio> controller = Robolectric.buildActivity(Studio.class).setup()) {
      Studio studio = controller.get();
      studio.go("设置");
      java.util.ArrayList<View> matches = new java.util.ArrayList<>();
      studio.body.findViewsWithText(matches, "扫码登录网易云", View.FIND_VIEWS_WITH_TEXT);
      assertEquals(1, matches.size());
      Online.Item cloud = new Online.Item(0, "123", "名称", "歌手", 200);
      assertFalse(Netease.prefer(studio, cloud));
      Netease.nickname = "测试";
      Netease.member = true;
      studio.go("设置");
      assertTrue(Netease.prefer(studio, cloud));
      assertFalse(Netease.prefer(studio, new Online.Item(1, "123", "名称", "歌手", 200)));
      assertFalse(Netease.prefer(studio, new Online.Item(0, "bad", "名称", "歌手", 200)));
      Sound.prefs(studio).edit().putBoolean("neteaseFirst", false).commit();
      assertFalse(Netease.prefer(studio, cloud));
      Sound.prefs(studio).edit().remove("neteaseFirst").commit();
    } finally {
      Netease.clear();
    }
  }

  @Test
  public void syncPreview() throws Exception {
    try (ActivityController<Sync> c = Robolectric.buildActivity(Sync.class).setup()) {
      Sync s = c.get();
      s.address.setText("8.8.8.8");
      s.start.performClick();
      assertNull(s.connection);
      assertTrue(s.info.getText().toString().contains("私网"));
      s.rows.add(
          new Sync.Row(
              new TransferLink.Item(
                  String.join("", Collections.nCopies(64, "a")), "海风", "歌手", "mp3", 2200),
              null));
      s.rows.add(
          new Sync.Row(
              new TransferLink.Item(
                  String.join("", Collections.nCopies(64, "b")), "星星", "", "flac", 4000),
              "content://storage/file"));
      s.preview("双向补齐");
      assertEquals(2, s.list.getCount());
      assertTrue(s.summary.getText().toString().contains("待上传 1"));
      s.filter.setText("海");
      assertEquals(1, s.list.getCount());
      s.all.performClick();
      assertTrue(s.rows.get(0).selected);
      assertFalse(s.rows.get(1).selected);
      assertNotNull(s.adapter.getView(0, null, s.list));
      s.filter.setText("");
      assertEquals(2, s.list.getCount());
    }
  }

  @Test
  public void mobileNavigationAndArtwork() throws Exception {
    Player.songs.clear();
    Player.index = -1;
    Player.loaded = true;
    Player.queue.clear();
    try (ActivityController<Home> c = Robolectric.buildActivity(Home.class).setup()) {
      Home h = c.get();
      assertEquals(Home.HOME, h.page);
      assertEquals(View.VISIBLE, h.home.getVisibility());
      assertEquals(View.GONE, h.list.getVisibility());
      assertEquals(4, h.nav.getChildCount());
      Online.Item sample =
          Studio.tracks(
                  new org.json.JSONArray(
                      "[{id:123,name:'海岸',dt:168000,al:{picUrl:'https://p1.music.126.net/album.jpg'}}]"))
              .get(0);
      assertTrue(sample.picture.endsWith("?param=400y400"));
      assertTrue(
          new Online.Item(0, "1", "歌", "歌手", 0)
              .photo(new org.json.JSONObject().put("cover", "https://example.org/cover"))
              .picture
              .isEmpty());
      h.home.loaded = true;
      h.home.picks.add(sample);
      h.home.songs.add(sample);
      h.home.render();
      assertEquals(1, h.home.adapter.getCount());
      assertEquals(1, h.home.captions.size());
      h.tabs[0].performClick();
      assertEquals(View.GONE, h.home.getVisibility());
      Player.songs.add(new Player.Song("content://local/track", "夜航"));
      Player.index = 0;
      h.refresh();
      h.mini.performClick();
      assertEquals(4, h.page);
      assertEquals(View.GONE, h.nav.getVisibility());
      assertEquals(View.VISIBLE, h.rail.getVisibility());
      h.setLyric(h.selected().uri, "[00:01]第一行\n[00:20]第二行");
      assertEquals(View.GONE, h.rail.getVisibility());
      h.lyricMore.performClick();
      assertEquals(View.VISIBLE, h.rail.getVisibility());
      h.onBackPressed();
      assertEquals(0, h.page);
      h.resize(true, true);
      assertEquals(View.GONE, h.mini.getVisibility());
      h.resize(false, false);
      assertEquals(View.VISIBLE, h.mini.getVisibility());
      h.onBackPressed();
      assertEquals(Home.HOME, h.page);
    } finally {
      Player.loaded = false;
      Player.songs.clear();
      Player.index = -1;
    }
  }

  @Test
  public void screensAndUpgrade() {
    Context context = RuntimeEnvironment.getApplication();
    context
        .getSharedPreferences("music", 0)
        .edit()
        .clear()
        .putString("tracks", "[[\"content://storage/one\",\"歌手 - 歌曲\"]]")
        .putInt("index", 0)
        .commit();
    Player.loaded = false;
    Player.songs.clear();
    try (ActivityController<Home> c = Robolectric.buildActivity(Home.class).setup()) {
      Home h = c.get();
      assertEquals(Home.HOME, h.page);
      h.tabs[0].performClick();
      assertEquals(1, h.list.getCount());
      assertEquals(View.VISIBLE, h.playAll.getVisibility());
      assertNull(h.selected().remote);
      h.tabs[1].performClick();
      assertEquals(1, h.page);
      assertEquals(10, h.stripe.getChildCount());
      h.tabs[1].performClick();
      h.stripe.getChildAt(0).performClick();
      assertFalse(h.enabled[0]);
      h.tabs[2].performClick();
      assertEquals(0, h.list.getCount());
      h.like.performClick();
      assertEquals(1, h.list.getCount());
      h.tabs[3].performClick();
      h.filter.setText("夜航");
      h.action.performClick();
      h.addSong.performClick();
      assertEquals(1, h.list.getCount());
      assertEquals("夜航", h.playlist);
      h.tabs[4].performClick();
      h.setLyric(h.selected().uri, "[00:05.00]第一行\n[00:13.00]第二行");
      assertEquals(2, h.list.getCount());
      View first = h.adapter.getView(0, null, h.list);
      assertNotNull(first);
      h.tabs[1].performClick();
      h.results.add(new Online.Item(0, "123", "歌名", "歌手", 120));
      h.refresh();
      assertNotNull(h.adapter.getView(0, first, h.list));
      h.activate(0);
      assertEquals(2, Player.songs.size());
    }
    Player.loaded = false;
    Player.songs.clear();
    try (ActivityController<Home> c = Robolectric.buildActivity(Home.class).setup()) {
      Home h = c.get();
      assertEquals(Home.HOME, h.page);
      h.tabs[0].performClick();
      assertEquals(1, h.list.getCount());
      assertFalse(h.enabled[0]);
      assertNotNull(Player.songs.get(1).remote);
      h.go(2);
      assertEquals(1, h.list.getCount());
      h.go(3);
      assertEquals(1, h.list.getCount());
      h.addSong.performClick();
      assertEquals(0, h.list.getCount());
      h.go(4);
      assertEquals(2, h.list.getCount());
    }
  }
}
