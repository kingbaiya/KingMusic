package app.kingmusic.player;

import java.util.*;

public class Check {
  static void expect(boolean ok) {
    if (!ok) throw new AssertionError();
  }

  static void offline() throws Exception {
    Lrc l = new Lrc("[offset:100]\n[00:01.2][00:03:33]第一行\n[00:01.20]译文\n[00:04.009]第二行");
    expect(
        l.line(1099) == -1
            && l.line(1100) == 0
            && l.line(3230) == 1
            && l.line(3909) == 2
            && l.text.get(0).equals("第一行\n译文"));
    expect(new Lrc("不带时间").times.isEmpty());
    for (String enc : new String[] {"UTF-8", "GB18030", "UTF-16"})
      expect(Lrc.decode("坏女孩".getBytes(enc)).equals("坏女孩"));
    String[] fixtures = {
      "{\"code\":200,\"result\":{\"songs\":[{\"name\":\"天后\",\"id\":123,\"artists\":[{\"name\":\"陈势安\"}]}]}}",
      "{\"code\":0,\"data\":{\"song\":{\"itemlist\":[{\"name\":\"天后\",\"mid\":\"abcd\",\"singer\":\"陈势安\"}]}}}",
      "{\"status\":1,\"data\":{\"lists\":[{\"SongName\":\"天后\",\"FileHash\":\"ab0123\",\"SingerName\":\"陈势安\"}]}}",
      "{'abslist':[{'MUSICRID':'MUSIC_10','SONGNAME':'天后','ARTIST':'陈势安'}]}",
      "[{\"contentId\":\"1234\",\"songName\":\"天后\",\"singer\":\"陈势安\"}]"
    };
    for (int i = 0; i < 5; i++) {
      Online.Item x = Online.decode(i, fixtures[i]).get(0);
      expect(
          x.artist.equals("陈势安")
              && x.title.equals("天后")
              && Online.Item.from(x.key(), x.title, x.artist, 0).id.equals(x.id));
    }
    expect(Online.Item.from("content://platform/music", "a", "", 0) == null);
    for (String s :
        new String[] {
          "https://music.126.net.example.org/",
          "https://bad@a.music.126.net/",
          "http://localhost/",
          "https://a.music.126.net:8443/"
        }) {
      try {
        Online.checked(s, "[a-z]+\\.music\\.126\\.net");
        throw new AssertionError();
      } catch (java.io.IOException ok) {
      }
    }
    System.out.println("Offline lyric, encoding, source, URI and CDN checks passed");
  }

  public static void main(String[] args) throws Exception {
    offline();
    if (args.length == 0) return;
    for (int n = 0; n < 5; n++) {
      final int s = n;
      new Thread(
              () -> {
                try {
                  ArrayList<Online.Item> a = Online.search(s, args[0]);
                  System.out.println(s + " results " + a.size());
                  if (a.isEmpty()) return;
                  if (s == 0)
                    try {
                      System.out.println("lyrics " + Online.lyrics(a.get(0)).length());
                    } catch (Exception e) {
                      System.out.println("lyric fail " + e.getClass());
                    }
                  int r = 0;
                  for (Online.Item t : a.subList(0, Math.min(3, a.size())))
                    try {
                      java.net.HttpURLConnection h = Online.connect(Online.resolve(t));
                      try {
                        h.setRequestProperty("Range", "bytes=0-511");
                        int code = h.getResponseCode();
                        String mime = h.getContentType();
                        if ((code != 200 && code != 206)
                            || mime == null
                            || !mime.startsWith("audio/")) continue;
                        try (java.io.InputStream stream = h.getInputStream()) {
                          byte[] sample = new byte[512];
                          new java.io.DataInputStream(stream).readFully(sample);
                        }
                        System.out.println(
                            s
                                + " "
                                + t.title
                                + " "
                                + t.artist
                                + " "
                                + code
                                + " "
                                + mime
                                + " 512 bytes");
                        r++;
                        break;
                      } finally {
                        h.disconnect();
                      }
                    } catch (Exception e) {
                      System.out.println(
                          s + " unavailable " + e.getClass() + " " + e.getStackTrace()[1]);
                    }
                } catch (Exception e) {
                  System.out.println(s + " " + e.getClass());
                }
              })
          .start();
    }
  }
}
