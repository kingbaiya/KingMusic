package app.kingmusic.player;

import java.io.*;
import java.net.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.security.cert.CertificateException;
import java.security.cert.X509Certificate;
import java.util.*;
import javax.net.ssl.*;
import org.json.*;

final class TransferLink {
  static final int PORT = 17324;
  static final long LIMIT = 512L * 1024 * 1024;

  static final class Item {
    final String hash, title, artist, ext;
    final long bytes;

    Item(String hash, String title, String artist, String ext, long bytes) throws IOException {
      if (!hash.matches("[0-9a-f]{64}")
          || !ext.matches("mp3|wav|flac|m4a|ogg|opus|oga|weba|aac")
          || bytes < 1) throw new IOException("不支持的歌曲");
      this.hash = hash;
      this.title = title;
      this.artist = artist;
      this.ext = ext;
      this.bytes = bytes;
    }

    String name() {
      return artist.isEmpty() ? title : artist + " - " + title;
    }
  }

  static boolean local(String address) {
    String[] parts = address.split("\\.", -1);
    if (parts.length != 4) return false;
    for (String x : parts)
      if (!x.matches("0|[1-9][0-9]{0,2}") || Integer.parseInt(x) > 255) return false;
    int a = Integer.parseInt(parts[0]), b = Integer.parseInt(parts[1]);
    return a == 10 || a == 192 && b == 168 || a == 172 && b >= 16 && b <= 31;
  }

  final String base;
  final byte[] secret = new byte[32];
  final SSLSocketFactory factory;
  volatile byte[] pinned;
  volatile boolean stopped;
  volatile HttpsURLConnection current;
  private static final String HEX = "0123456789abcdef";

  static String hex(byte[] b) {
    StringBuilder s = new StringBuilder();
    for (byte v : b) s.append(HEX.charAt((v >> 4) & 15)).append(HEX.charAt(v & 15));
    return s.toString();
  }

  TransferLink(String ip, int port) throws Exception {
    if (!local(ip) && !ip.equals("127.0.0.1")) throw new IOException("无效地址");
    base = "https://" + ip + ":" + port;
    new SecureRandom().nextBytes(secret);
    SSLContext ctx = SSLContext.getInstance("TLS");
    // Pin the first ephemeral certificate in this session only. The desktop must
    // compare its certificate+token code with the phone before any file access.
    ctx.init(
        null,
        new TrustManager[] {
          new X509TrustManager() {
            public X509Certificate[] getAcceptedIssuers() {
              return new X509Certificate[0];
            }

            public void checkClientTrusted(X509Certificate[] chain, String auth)
                throws CertificateException {
              throw new CertificateException();
            }

            public synchronized void checkServerTrusted(X509Certificate[] chain, String auth)
                throws CertificateException {
              if (chain == null || chain.length != 1) throw new CertificateException();
              try {
                chain[0].verify(chain[0].getPublicKey());
              } catch (GeneralSecurityException e) {
                throw new CertificateException(e);
              }
              byte[] der = chain[0].getEncoded();
              if (pinned == null) pinned = der;
              else if (!MessageDigest.isEqual(pinned, der))
                throw new CertificateException("Desktop changed");
            }
          }
        },
        new SecureRandom());
    factory = ctx.getSocketFactory();
  }

  String code() throws Exception {
    MessageDigest d = MessageDigest.getInstance("SHA-256");
    d.update(pinned);
    String s = hex(d.digest(secret)).toUpperCase(Locale.ROOT);
    return s.substring(0, 4) + " " + s.substring(4, 8) + " " + s.substring(8, 12);
  }

  void cancel() {
    stopped = true;
    HttpsURLConnection h = current;
    if (h != null) h.disconnect();
  }

  void check() throws InterruptedIOException {
    if (stopped || Thread.currentThread().isInterrupted()) throw new InterruptedIOException();
  }

  HttpsURLConnection open(String path, String method) throws IOException {
    check();
    HttpsURLConnection h = (HttpsURLConnection) new URL(base + path).openConnection(Proxy.NO_PROXY);
    current = h;
    h.setSSLSocketFactory(factory);
    h.setHostnameVerifier(
        (hostname, session) -> {
          try {
            return pinned != null
                && MessageDigest.isEqual(pinned, session.getPeerCertificates()[0].getEncoded());
          } catch (Exception e) {
            return false;
          }
        });
    h.setUseCaches(false);
    h.setInstanceFollowRedirects(false);
    h.setConnectTimeout(6000);
    h.setReadTimeout(25000);
    h.setRequestProperty("Authorization", "Bearer " + hex(secret));
    h.setRequestProperty("Accept-Encoding", "identity");
    h.setRequestMethod(method);
    return h;
  }

  static final class Denied extends IOException {}

  void ok(HttpsURLConnection h) throws Exception {
    int status = h.getResponseCode();
    if (status == 403 || status == 401) throw new Denied();
    if (status != 200) throw new IOException("传输失败 " + status);
  }

  synchronized JSONObject rpc(JSONObject body) throws Exception {
    byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
    if (bytes.length > 700000) throw new IOException();
    HttpsURLConnection h = open("/companion", "POST");
    try {
      h.setDoOutput(true);
      h.setFixedLengthStreamingMode(bytes.length);
      h.setRequestProperty("Content-Type", "application/json");
      try (OutputStream out = h.getOutputStream()) {
        out.write(bytes);
      }
      ok(h);
      return new JSONObject(
          new String(Online.read(h.getInputStream(), 8000000), StandardCharsets.UTF_8));
    } finally {
      h.disconnect();
    }
  }

  byte[] range(Item item, long pos, int count) throws IOException {
    HttpsURLConnection h = open("/audio/" + item.hash, "GET");
    try {
      long end = Math.min(item.bytes, pos + count) - 1;
      h.setRequestProperty("Range", "bytes=" + pos + "-" + end);
      if (h.getResponseCode() != 206
          || !("bytes " + pos + "-" + end + "/" + item.bytes)
              .equals(h.getHeaderField("Content-Range"))) throw new IOException();
      byte[] b = new byte[(int) (end - pos + 1)];
      try (DataInputStream in = new DataInputStream(h.getInputStream())) {
        in.readFully(b);
      }
      return b;
    } finally {
      h.disconnect();
    }
  }

  JSONObject query(String path) throws Exception {
    boolean post = path.equals("/pair") || path.equals("/close");
    HttpsURLConnection h = open(path, post ? "POST" : "GET");
    try {
      if (post) {
        h.setDoOutput(true);
        h.setFixedLengthStreamingMode(0);
        h.getOutputStream().close();
      }
      ok(h);
      return new JSONObject(
          new String(Online.read(h.getInputStream(), 2000000), StandardCharsets.UTF_8));
    } finally {
      h.disconnect();
    }
  }

  LinkedHashMap<String, Item> list() throws Exception {
    LinkedHashMap<String, Item> items = new LinkedHashMap<>();
    for (int offset = 0; offset < 200000; ) {
      JSONObject page = query("/list/" + offset);
      JSONArray a = page.getJSONArray("items");
      for (int i = 0; i < a.length(); i++) {
        JSONObject row = a.getJSONObject(i);
        Item item =
            new Item(
                row.getString("hash"),
                row.getString("title"),
                row.getString("artist"),
                row.getString("ext"),
                row.getLong("bytes"));
        items.put(item.hash, item);
      }
      if (!page.getBoolean("more")) return items;
      if (a.length() == 0) break;
      offset += a.length();
    }
    throw new IOException("曲库超出范围");
  }

  interface Progress {
    void onBytes(long done);
  }

  static final class Digest {
    final long bytes;
    final String hash;

    Digest(long n, String h) {
      bytes = n;
      hash = h;
    }
  }

  Digest copy(InputStream in, OutputStream out, long limit, Progress progress) throws Exception {
    MessageDigest sha = MessageDigest.getInstance("SHA-256");
    byte[] b = new byte[65536];
    int len;
    long n = 0;
    try (InputStream src = in) {
      if (src == null) throw new IOException();
      while ((len = src.read(b)) != -1) {
        check();
        n += len;
        if (n > limit) throw new IOException("超出大小限制");
        sha.update(b, 0, len);
        if (out != null) out.write(b, 0, len);
        if (progress != null) progress.onBytes(n);
      }
    }
    return new Digest(n, hex(sha.digest()));
  }

  File download(Item item, File dir, Progress progress) throws Exception {
    File target = new File(dir, item.hash + "." + item.ext);
    if (target.isFile()
        && target.length() == item.bytes
        && copy(new FileInputStream(target), null, item.bytes, null).hash.equals(item.hash))
      return target;
    if (dir.getUsableSpace() < item.bytes + 16777216L) throw new IOException("可用空间不足");
    File tmp = File.createTempFile("sync", ".part", dir);
    HttpsURLConnection h = open("/audio/" + item.hash, "GET");
    try {
      ok(h);
      Digest result;
      try (FileOutputStream out = new FileOutputStream(tmp)) {
        result = copy(h.getInputStream(), out, item.bytes, progress);
        out.getFD().sync();
      }
      check();
      if (result.bytes != item.bytes || !result.hash.equals(item.hash))
        throw new IOException("校验失败");
      java.nio.file.Files.move(tmp.toPath(), target.toPath());
      return target;
    } finally {
      h.disconnect();
      tmp.delete();
    }
  }

  void upload(Item item, InputStream input, String lyric, Progress progress) throws Exception {
    boolean lrc = lyric != null;
    byte[] raw = lrc ? lyric.getBytes(StandardCharsets.UTF_8) : null;
    try (InputStream src = input) {
      HttpsURLConnection h = open("/push/" + item.hash + "." + (lrc ? "lrc" : item.ext), "PUT");
      try {
        h.setRequestProperty(
            "X-Track-Name",
            Base64.getEncoder().encodeToString(item.name().getBytes(StandardCharsets.UTF_8)));
        h.setDoOutput(true);
        h.setFixedLengthStreamingMode(lrc ? raw.length : item.bytes);
        try (OutputStream out = h.getOutputStream()) {
          if (lrc) out.write(raw);
          else {
            Digest d = copy(src, out, item.bytes, progress);
            if (!d.hash.equals(item.hash)) throw new IOException("文件已变化");
          }
        }
        ok(h);
        h.getInputStream().close();
      } finally {
        h.disconnect();
      }
    }
  }
}
