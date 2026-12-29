package app.vercel.dtsmoney;

import android.content.Context;
import android.content.SharedPreferences;

/** What this phone keeps for "Hey": her name, the numbers of it, and whether she listens outside the app. */
final class Kept {
  private Kept() {}
  private static SharedPreferences all(Context c) { return c.getSharedPreferences("hey", Context.MODE_PRIVATE); }
  static String name(Context c) { return all(c).getString("name", "Nidhi"); }
  static String numbers(Context c) { return all(c).getString("numbers", ""); }
  /** Said to the page when her name was called, so that it knows the call is ours (`src/money/device.isCall`). */
  static String word(Context c) { return all(c).getString("word", ""); }
  static void word(Context c, String word) { all(c).edit().putString("word", word).apply(); }
  static boolean on(Context c) { return all(c).getBoolean("on", false); }
  static void on(Context c, boolean on) { all(c).edit().putBoolean("on", on).apply(); }
  /** Which of her voices says "yes" (`Reply`). */
  static String voice(Context c) { return all(c).getString("voice", ""); }
  static void voice(Context c, String voice) { all(c).edit().putString("voice", voice).apply(); }
  /** When her name was heard last; 0 = never. */
  static long heard(Context c) { return all(c).getLong("heard", 0); }
  static void heard(Context c, long at) { all(c).edit().putLong("heard", at).apply(); }
  /** The maker's own list was opened once by itself. */
  static boolean listed(Context c) { return all(c).getBoolean("listed", false); }
  static void listed(Context c, boolean yes) { all(c).edit().putBoolean("listed", yes).apply(); }
  static void teach(Context c, String name, String numbers, String word) { all(c).edit().putString("word", word).putString("name", name).putString("numbers", numbers).apply(); }
}
