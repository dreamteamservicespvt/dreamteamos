package app.vercel.dtsmoney;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.widget.Toast;

/**
 * The switch of "Hey Nidhi" outside the app. The page opens it with her name and the numbers of it (`HeyRows`). A link can come from anybody, so what it brings is
 * looked at, and kept and used only when the person taps the button here.
 */
public class HeyActivity extends Screen {
  private static final int MIC = 1, NEWS = 2;
  private String name, numbers, word, voice = "";
  /** The two permissions without which she comes only half: asked one after the other behind the first tap, each once. */
  private boolean asking, askedOver, askedStay, askedList;
  private final Handler clock = new Handler(Looper.getMainLooper());
  private final Runnable again = new Runnable() { @Override public void run() { draw(); clock.postDelayed(this, 1_500); } };
  private String drawn = "";

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    take(getIntent());
  }
  @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); take(intent); drawn = ""; draw(); }
  @Override protected void onResume() { super.onResume(); clock.post(again); next(); }
  @Override protected void onPause() { super.onPause(); clock.removeCallbacks(again); }

  void take(Intent intent) {
    name = Kept.name(this);
    numbers = Kept.numbers(this);
    word = Kept.word(this);
    String n = intent.getStringExtra("name"), t = intent.getStringExtra("numbers"), w = intent.getStringExtra("word");
    if (n == null || t == null || w == null || !w.matches("[0-9a-f]{32}") || !n.matches("[\\p{L}\\p{M} ]{2,24}") || Ear.Taught.read(t) == null) return;
    name = n.trim();
    numbers = t;
    word = w;
    String v = intent.getStringExtra("voice");
    voice = v != null && v.matches("[a-z0-9-]{1,40}") ? v : "";
  }
  private void next() {
    if (!asking || !Kept.on(this)) return;
    if (!askedOver && !Settings.canDrawOverlays(this)) { askedOver = true; over(); return; }
    if (!askedStay && !mayStay()) { askedStay = true; stay(); return; }
    // The maker's own list is what decides on these phones, and nobody finds it alone.
    String[] l = list();
    if (!askedList && l != null) { askedList = true; if (!Kept.listed(this)) { Kept.listed(this, true); Toast.makeText(this, l[1].isEmpty() ? "Battery: choose Unrestricted" : "Find DTS Money and switch it on", Toast.LENGTH_LONG).show(); itsList(l); return; } }
    asking = false;
  }
  /** Xiaomi's own permission for a screen that opens while the app is closed. */
  private static boolean xiaomi() { return "xiaomi redmi poco".contains(Build.MANUFACTURER.toLowerCase(java.util.Locale.ROOT)); }
  private void popups() {
    try { startActivity(new Intent("miui.intent.action.APP_PERM_EDITOR").setPackage("com.miui.securitycenter").putExtra("extra_pkgname", getPackageName())); }
    catch (RuntimeException e) { go(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, mine())); }
  }
  private void over() {
    Toast.makeText(this, "Find DTS Money in the list and switch it on", Toast.LENGTH_LONG).show();
    go(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, mine()));
  }
  private void stay() { go(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, mine())); }
  /** Phones with a list of their own of the apps that may start again by themselves. No other app can look into it. */
  private static final String[][] LISTS = {
    {"xiaomi redmi poco", "com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity"},
    {"oppo realme oneplus", "com.coloros.safecenter", "com.coloros.safecenter.startupapp.StartupAppListActivity"},
    {"vivo iqoo", "com.vivo.permissionmanager", "com.vivo.permissionmanager.activity.BgStartUpManagerActivity"},
    {"huawei honor", "com.huawei.systemmanager", "com.huawei.systemmanager.startupmgr.ui.StartupNormalAppListActivity"},
    {"samsung", "", ""}, {"tecno infinix itel", "", ""},
  };
  private static String[] list() {
    String maker = Build.MANUFACTURER.toLowerCase(java.util.Locale.ROOT);
    for (String[] l : LISTS) if (java.util.Arrays.asList(l[0].split(" ")).contains(maker)) return l;
    return null;
  }
  private void itsList(String[] l) {
    Intent details = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, mine());
    if (l[1].isEmpty()) { go(details); return; }
    try { startActivity(new Intent().setClassName(l[1], l[2])); } catch (RuntimeException e) { go(details); }
  }
  /** The same name and voice as she listens for now. */
  private boolean same() { return name.equals(Kept.name(this)) && numbers.equals(Kept.numbers(this)) && word.equals(Kept.word(this)); }
  private boolean isOn() { return Kept.on(this) && EarService.mayListen(this) && !EarService.state.isEmpty(); }
  private boolean mayTell() { return Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED; }
  private boolean mayStay() { return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()); }

  final void turnOn() {
    if (!EarService.mayListen(this)) { requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, MIC); return; }
    if (!mayTell() && shouldAskNews) { shouldAskNews = false; requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NEWS); return; }
    Kept.teach(this, name, numbers, word);
    if (!voice.isEmpty()) Kept.voice(this, voice);
    asking = true;
    NidhiWidget.drawAll(this);
    Kept.on(this, true);
    EarService.state = "waits";
    EarService.start(this);
    drawn = "";
    draw();
    next();
  }
  private boolean shouldAskNews = true;
  @Override public void onRequestPermissionsResult(int code, String[] what, int[] given) {
    super.onRequestPermissionsResult(code, what, given);
    if (code == NEWS || given.length > 0 && given[0] == PackageManager.PERMISSION_GRANTED) { turnOn(); return; }
    // Refused twice, and Android asks no more: only its settings can change it.
    if (given.length > 0 && !shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)) go(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, mine()));
  }
  private void turnOff() { Kept.on(this, false); asking = false; Back.lookNoMore(this); EarService.stop(this); EarService.state = ""; EarService.quiet(this); drawn = ""; draw(); }

  private Uri mine() { return Uri.parse("package:" + getPackageName()); }

  private void draw() {
    boolean ready = Ear.Taught.read(numbers) != null, on = isOn(), same = same(), over = Settings.canDrawOverlays(this), stay = mayStay();
    String now = ready + "|" + on + "|" + same + "|" + over + "|" + stay + "|" + EarService.state + "|" + name + "|" + Kept.heard(this);
    if (now.equals(drawn)) return;
    drawn = now;
    page.removeAllViews();
    text("“Hey " + name + "”", 30, R.color.ink, true, 0);
    text("Call the name when the app is closed or another app is open, and " + name + " comes.", 16, R.color.soft, false, 6);
    if (!ready) {
      card("First teach her the name", "In DTS Money open " + name + "’s room, tap ⋯, switch on “Hey " + name + "” and say it 3 times. Then come back here.", null, null, false);
      button("Close", false, v -> finish());
      return;
    }
    boolean deaf = EarService.DEAF.equals(EarService.state);
    long at = Kept.heard(this);
    String last = at == 0 ? "" : " She last heard you: " + android.text.format.DateUtils.getRelativeTimeSpanString(at, System.currentTimeMillis(), 60_000L) + ".";
    if (on && deaf) card("The phone gives her no sound", "Pull down the quick settings: is “Mic access” off? Switch it on. Otherwise tap Turn off, then Turn on.", null, null, false);
    else if (on) card("listens".equals(EarService.state) ? "Listening now" : "Another app is using the microphone. She listens again after it.", "Try it: close the app and say “Hey " + name + "”." + last, null, null, true);
    if (!same && !Kept.numbers(this).isEmpty()) card("A new voice came in", "Did you teach it in DTS Money just now? If not, tap Close: the old voice stays.", "Close", v -> finish(), false);
    if (!on || !same) button(!same && !Kept.numbers(this).isEmpty() ? "Use the new name and voice" : "Turn on", true, v -> turnOn());
    if (on) {
      text("To work well", 17, R.color.ink, true, 26);
      if (over) card("Opening over other apps: OK", null, null, null, true);
      else card("Open over other apps", "She cannot come without this, and stays off after the phone has closed her. Switch on DTS Money in the list." + (Build.VERSION.SDK_INT >= 35 ? " If the switch is grey: hold the DTS Money icon, App info, ⋮, Allow restricted settings." : ""), "Allow", v -> over(), false);
      if (stay) card("Battery: OK", null, null, null, true);
      else card("Keep it running", "Without this some phones stop it after a while.", "Allow", v -> stay(), false);
      String[] list = list();
      if (list != null) card("On this phone also", list[1].isEmpty() ? "Battery: choose Unrestricted. Otherwise the phone closes her after a while." : "Autostart: switch on DTS Money. Otherwise the phone closes her with the app.", "Open", v -> itsList(list), false);
      if (xiaomi()) card("Open while closed", "Allow “Open new windows while running in the background” and “Show on Lock screen” for DTS Money.", "Open", v -> popups(), false);
      button("Turn off", false, v -> turnOff());
    }
    text("The sound stays on this phone: it is not recorded and goes nowhere. A notification stays at the top. It uses a little more battery. After the phone restarts she comes back by herself, within a few minutes.", 14, R.color.soft, false, 22);
  }
}
