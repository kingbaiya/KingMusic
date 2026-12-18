package app.kingmusic.player;

import java.io.*;
import java.nio.file.*;
import java.util.*;
import org.json.JSONObject;

public class TransferCheck {
  static void check(boolean x) {
    if (!x) throw new AssertionError();
  }

  public static void main(String[] args) throws Exception {
    check(
        !TransferLink.local("127.0.0.1")
            && !TransferLink.local("192.168.0.257")
            && TransferLink.local("172.16.0.33")
            && !TransferLink.local("100.64.0.1"));
    TransferLink link = new TransferLink("127.0.0.1", Integer.parseInt(args[0]));
    check(!link.query("/pair").getBoolean("approved"));
    System.out.println(link.code());
    for (int i = 0; i < 80; i++) {
      JSONObject s = link.query("/pair");
      if (s.getBoolean("approved") && !s.getBoolean("reading")) break;
      Thread.sleep(100);
    }
    Map<String, TransferLink.Item> rows = link.list();
    check(rows.size() == 1);
    if (link.query("/pair").optBoolean("extra")) {
      String h = rows.keySet().iterator().next();
      JSONObject b =
          new JSONObject()
              .put("kind", "profile")
              .put("merge", true)
              .put("likes", new org.json.JSONArray().put(h));
      check(link.rpc(b).getJSONArray("likes").getString(0).equals(h));
      for (int n = 0; n < 90; n++) {
        if (link.rpc(new JSONObject().put("kind", "status")).optBoolean("connected")) break;
        Thread.sleep(100);
      }
      check(link.rpc(new JSONObject().put("kind", "volume").put("value", 0.37)).optBoolean("ok"));
      boolean done = false;
      for (int n = 0; n < 60; n++) {
        if (link.rpc(new JSONObject().put("kind", "status")).optDouble("volume") == 0.37) {
          done = true;
          break;
        }
        Thread.sleep(100);
      }
      check(done);
    }
    TransferLink.Item first = rows.values().iterator().next();
    check(
        Arrays.equals(
            link.range(first, 17, 1024),
            Arrays.copyOfRange(Files.readAllBytes(Paths.get(args[1],"a.mp3")), 17, 1041)));
    File local = link.download(first, new File(args[1]), null);
    check(
        Arrays.equals(
            Files.readAllBytes(local.toPath()), Files.readAllBytes(Paths.get(args[1],"a.mp3"))));
    check(link.query("/lyrics/" + first.hash).getString("text").contains("Hello"));
    File other = new File(args[1],"b.mp3");
    TransferLink.Digest d = link.copy(new FileInputStream(other), null, TransferLink.LIMIT, null);
    TransferLink.Item push = new TransferLink.Item(d.hash, "同名", "歌手", "mp3", d.bytes);
    link.upload(push, new FileInputStream(other), null, null);
    link.upload(push, null, "[00:01.50]同步", null);
    check(link.list().size() == 2);
    link.query("/close");
    System.out.println("Transfer check passed");
  }
}
