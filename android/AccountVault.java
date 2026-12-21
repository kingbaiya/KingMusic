package app.kingmusic.player;

import android.content.Context;
import android.os.ParcelFileDescriptor;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.AtomicFile;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.JSONObject;

// Runs in :netease. Only ciphertext is stored on disk. Neither the key nor
// credential crosses the account service's external socket.
final class AccountVault {
  static final String ALIAS = "app.kingmusic.netease.v1";
  final AtomicFile record;

  AccountVault(Context c) {
    record = new AtomicFile(new File(c.getNoBackupFilesDir(), "netease-v1.bin"));
  }

  boolean exists() {
    return record.getBaseFile().isFile() || new File(record.getBaseFile() + ".bak").isFile();
  }

  private SecretKey key(boolean create) throws Exception {
    KeyStore store = KeyStore.getInstance("AndroidKeyStore");
    store.load(null);
    SecretKey key = (SecretKey) store.getKey(ALIAS, null);
    if (key != null) return key;
    if (!create) throw new IOException();
    KeyGenerator generator =
        KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
    generator.init(
        new KeyGenParameterSpec.Builder(
                ALIAS, KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build());
    return generator.generateKey();
  }

  void save(String value, SecretKey key) throws Exception {
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.ENCRYPT_MODE, key);
    byte[] encrypted = cipher.doFinal(value.getBytes(StandardCharsets.UTF_8));
    byte[] iv = cipher.getIV();
    if (iv.length != 12) throw new IOException();
    FileOutputStream out = record.startWrite();
    try {
      out.write(iv);
      out.write(encrypted);
      record.finishWrite(out);
    } catch (Exception e) {
      record.failWrite(out);
      throw e;
    }
  }

  String read(SecretKey key) throws Exception {
    byte[] bytes = record.readFully();
    if (bytes.length <= 28 || bytes.length > 131072) throw new IOException();
    Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
    cipher.init(Cipher.DECRYPT_MODE, key, new GCMParameterSpec(128, bytes, 0, 12));
    return new String(cipher.doFinal(bytes, 12, bytes.length - 12), StandardCharsets.UTF_8);
  }

  void clear() throws IOException {
    record.delete();
    if (exists()) throw new IOException();
  }

  private JSONObject handle(JSONObject q) throws Exception {
    JSONObject result = new JSONObject().put("ok", true);
    switch (q.getString("op")) {
      case "read":
        if (exists()) result.put("value", read(key(false)));
        break;
      case "write":
        save(q.getString("value"), key(true));
        break;
      case "clear":
        clear();
        break;
      default:
        throw new IOException();
    }
    return result;
  }

  // Anonymous Unix socket pair shared only by the two threads in this process.
  void connect() throws Exception {
    ParcelFileDescriptor[] pair = ParcelFileDescriptor.createSocketPair();
    android.system.Os.setenv("KING_VAULT_FD", String.valueOf(pair[1].detachFd()), true);
    new Thread(
            () -> {
              try (ParcelFileDescriptor endpoint = pair[0];
                  BufferedReader reader =
                      new BufferedReader(
                          new InputStreamReader(
                              new FileInputStream(endpoint.getFileDescriptor()),
                              StandardCharsets.UTF_8));
                  BufferedWriter writer =
                      new BufferedWriter(
                          new OutputStreamWriter(
                              new FileOutputStream(endpoint.getFileDescriptor()),
                              StandardCharsets.UTF_8))) {
                for (String line; (line = reader.readLine()) != null; ) {
                  String response;
                  try {
                    response = handle(new JSONObject(line)).toString();
                  } catch (Exception e) {
                    response = "{\"ok\":false}";
                  }
                  writer.write(response);
                  writer.newLine();
                  writer.flush();
                }
              } catch (IOException ignored) {
              }
            },
            "KingMusic-KeyStore")
        .start();
  }
}
