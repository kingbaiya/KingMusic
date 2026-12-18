package app.kingmusic.player;

import java.nio.*;
import java.nio.charset.*;
import java.util.*;
import java.util.regex.*;

final class Lrc {
  static final Pattern stamp = Pattern.compile("\\[(\\d{1,3}):([0-5]\\d)(?:[.:](\\d{1,3}))?\\]");
  static final Pattern offset =
      Pattern.compile("\\[offset:([+-]?\\d{1,7})\\]", Pattern.CASE_INSENSITIVE);
  final ArrayList<String> text = new ArrayList<>();
  final ArrayList<Integer> times = new ArrayList<>();

  static String decode(byte[] b) {
    if (b.length >= 2 && ((b[0] == -1 && b[1] == -2) || (b[0] == -2 && b[1] == -1)))
      return new String(b, StandardCharsets.UTF_16);
    try {
      return StandardCharsets.UTF_8
          .newDecoder()
          .decode(ByteBuffer.wrap(b))
          .toString()
          .replace("\ufeff", "");
    } catch (CharacterCodingException e) {
      return new String(b, Charset.forName("GB18030"));
    }
  }

  Lrc(String raw) {
    TreeMap<Integer, String> timed = new TreeMap<>();
    Matcher m = offset.matcher(raw);
    int off = m.find() ? Integer.parseInt(m.group(1)) : 0;
    for (String line : raw.split("\\r?\\n")) {
      if (line.length() > 1500 || timed.size() >= 4000 || text.size() >= 4000) continue;
      String words = stamp.matcher(line).replaceAll("").trim();
      if (words.isEmpty() || words.matches("\\[[a-zA-Z]+:.*\\]")) continue;
      text.add(words);
      Matcher st = stamp.matcher(line);
      while (st.find()) {
        int millis = (Integer.parseInt(st.group(1)) * 60 + Integer.parseInt(st.group(2))) * 1000;
        if (st.group(3) != null) millis += Integer.parseInt((st.group(3) + "000").substring(0, 3));
        int time = Math.max(0, millis - off);
        if (timed.containsKey(time)) timed.put(time, timed.get(time) + "\n" + words);
        else timed.put(time, words);
      }
    }
    if (!timed.isEmpty()) {
      times.addAll(timed.keySet());
      text.clear();
      text.addAll(timed.values());
    }
  }

  int line(int position) {
    int n = Collections.binarySearch(times, position);
    return n >= 0 ? n : -n - 2;
  }
}
