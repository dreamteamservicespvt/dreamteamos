package app.vercel.dtsmoney;

import android.Manifest;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;

/**
 * The switch of "Hey Nidhi" outside the app. The page opens it with her name and the numbers of it (`HeyRows`). A link can come from anybody, so what it brings is
 * looked at, and kept and used only when the person taps the button here.
 */
public final class HeyActivity extends Screen {
  private static final int MIC = 1, NEWS = 2;
  private String name, numbers, word;
  private final Handler clock = new Handler(Looper.getMainLooper());
  private final Runnable again = new Runnable() { @Override public void run() { draw(); clock.postDelayed(this, 1_500); } };
  private String drawn = "";

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    take(getIntent());
  }
  @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); take(intent); drawn = ""; draw(); }
  @Override protected void onResume() { super.onResume(); clock.post(again); }
  @Override protected void onPause() { super.onPause(); clock.removeCallbacks(again); }

  private void take(Intent intent) {
    name = Kept.name(this);
    numbers = Kept.numbers(this);
    word = Kept.word(this);
    String n = intent.getStringExtra("name"), t = intent.getStringExtra("numbers"), w = intent.getStringExtra("word");
    if (n == null || t == null || w == null || !w.matches("[0-9a-f]{32}") || !n.matches("[\\p{L}\\p{M} ]{2,24}") || Ear.Taught.read(t) == null) return;
    name = n.trim();
    numbers = t;
    word = w;
  }
  /** The same name and voice as she listens for now. */
  private boolean same() { return name.equals(Kept.name(this)) && numbers.equals(Kept.numbers(this)) && word.equals(Kept.word(this)); }
  private boolean isOn() { return Kept.on(this) && EarService.mayListen(this) && !EarService.state.isEmpty(); }
  private boolean mayTell() { return Build.VERSION.SDK_INT < 33 || checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED; }
  private boolean mayStay() { return getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName()); }

  private void turnOn() {
    if (!EarService.mayListen(this)) { requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, MIC); return; }
    if (!mayTell() && shouldAskNews) { shouldAskNews = false; requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, NEWS); return; }
    Kept.teach(this, name, numbers, word);
    NidhiWidget.drawAll(this);
    Kept.on(this, true);
    EarService.state = "waits";
    EarService.start(this);
    drawn = "";
    draw();
  }
  private boolean shouldAskNews = true;
  @Override public void onRequestPermissionsResult(int code, String[] what, int[] given) {
    super.onRequestPermissionsResult(code, what, given);
    if (code == NEWS || given.length > 0 && given[0] == PackageManager.PERMISSION_GRANTED) { turnOn(); return; }
    // Refused twice, and Android asks no more: only its settings can change it.
    if (given.length > 0 && !shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO)) go(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, mine()));
  }
  private void turnOff() { Kept.on(this, false); EarService.stop(this); EarService.state = ""; getSystemService(NotificationManager.class).cancelAll(); drawn = ""; draw(); }

  private Uri mine() { return Uri.parse("package:" + getPackageName()); }

  private void draw() {
    boolean ready = Ear.Taught.read(numbers) != null, on = isOn(), same = same(), over = Settings.canDrawOverlays(this), stay = mayStay();
    String now = ready + "|" + on + "|" + same + "|" + over + "|" + stay + "|" + EarService.state + "|" + name;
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
    if (on) card("listens".equals(EarService.state) ? "Listening now" : "Another app is using the microphone. She listens again after it.", "Try it: say “Hey " + name + "”.", null, null, true);
    if (!same && !Kept.numbers(this).isEmpty()) card("A new voice came in", "Did you teach it in DTS Money just now? If not, tap Close: the old voice stays.", "Close", v -> finish(), false);
    if (!on || !same) button(!same && !Kept.numbers(this).isEmpty() ? "Use the new name and voice" : "Turn on", true, v -> turnOn());
    if (on) {
      text("To work well", 17, R.color.ink, true, 26);
      if (over) card("Opening over other apps: OK", null, null, null, true);
      else card("Open over other apps", "Without this only a notification comes when you call. Switch on DTS Money in the list.", "Allow", v -> go(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, mine())), false);
      if (stay) card("Battery: OK", null, null, null, true);
      else card("Keep it running", "Without this some phones stop it after a while.", "Allow", v -> go(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, mine())), false);
      button("Turn off", false, v -> turnOff());
    }
    text("The sound stays on this phone: it is not recorded and goes nowhere. A notification stays at the top. It uses a little more battery. After the phone restarts, tap the notification once.", 14, R.color.soft, false, 22);
  }
}
