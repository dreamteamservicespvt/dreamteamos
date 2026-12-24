package app.vercel.dtsmoney;

import android.content.Context;
import android.util.Base64;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Hears the taught name in the microphone's sound (cpp/wake.cpp). One thread at a time. */
final class Ear implements AutoCloseable {
  static final int PIECE = 640, RATE = 16_000;
  private static final int WIDE = 96;
  static { System.loadLibrary("ear"); }
  private static native long make(byte[] file, int[] rows, float[] data, int[] sizes, double limit);
  private static native boolean push(long ear, short[] piece);
  private static native void free(long ear);

  /** The numbers of the name as the page keeps them (`wakeWord.packed`), read and looked at: they come in by a link, so from anybody. */
  static final class Taught {
    final int[] rows, sizes; final float[] data; final double limit;
    private Taught(int[] rows, int[] sizes, float[] data, double limit) { this.rows = rows; this.sizes = sizes; this.data = data; this.limit = limit; }
    /** Null when it is not that. */
    static Taught read(String text) {
      if (text == null || text.length() > 200_000) return null;
      try {
        JSONObject all = new JSONObject(text);
        double limit = all.getDouble("limit");
        JSONArray takes = all.getJSONArray("takes");
        if (all.getInt("v") != 2 || !(limit > 0 && limit < 0.8) || takes.length() < 3 || takes.length() > 8) return null;
        int[] sizes = new int[takes.length()], rows = new int[64];
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        int n = 0;
        for (int t = 0; t < sizes.length; t++) {
          JSONArray take = takes.getJSONArray(t);
          sizes[t] = take.length();
          if (sizes[t] == 0) return null;
          for (int i = 0; i < sizes[t]; i++) {
            byte[] raw = Base64.decode(take.getString(i), Base64.DEFAULT);
            int long_ = raw.length / WIDE;
            if (n == rows.length || raw.length % WIDE != 0 || long_ < 2 || long_ >= 60) return null;
            rows[n++] = long_;
            bytes.write(raw, 0, raw.length);
          }
        }
        byte[] raw = bytes.toByteArray();
        float[] data = new float[raw.length];
        for (int i = 0; i < raw.length; i++) data[i] = ((raw[i] & 255) - 128) / 230f;
        return new Taught(java.util.Arrays.copyOf(rows, n), sizes, data, limit);
      } catch (JSONException | IllegalArgumentException e) { return null; }
    }
  }

  private long ear;
  Ear(Context context, Taught taught) throws IOException {
    ByteArrayOutputStream file = new ByteArrayOutputStream(700_000);
    try (InputStream in = context.getAssets().open("ear.raw")) {
      byte[] part = new byte[65_536];
      for (int n; (n = in.read(part)) > 0; ) file.write(part, 0, n);
    }
    ear = make(file.toByteArray(), taught.rows, taught.data, taught.sizes, taught.limit);
    if (ear == 0) throw new IOException("the ear cannot be made");
  }
  boolean push(short[] piece) { return push(ear, piece); }
  @Override public void close() { if (ear != 0) free(ear); ear = 0; }
}
