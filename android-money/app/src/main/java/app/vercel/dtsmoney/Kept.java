package app.vercel.dtsmoney;

import android.content.Context;
import android.content.SharedPreferences;

/** What this phone keeps for "Hey": her name, the numbers of it, and whether she listens outside the app. */
final class Kept {
  private Kept() {}
  private static SharedPreferences all(Context c) { return c.getSharedPreferences("hey", Context.MODE_PRIVATE); }
  static String name(Context c) { return all(c).getString("name", "Nidhi"); }
  static String numbers(Context c) { return all(c).getString("numbers", ""); }
  static boolean on(Context c) { return all(c).getBoolean("on", false); }
  static void on(Context c, boolean on) { all(c).edit().putBoolean("on", on).apply(); }
  static void teach(Context c, String name, String numbers) { all(c).edit().putString("name", name).putString("numbers", numbers).apply(); }
}
