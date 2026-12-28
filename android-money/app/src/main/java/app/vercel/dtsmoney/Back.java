package app.vercel.dtsmoney;

import android.app.Activity;
import android.app.AlarmManager;
import android.app.KeyguardManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.Log;
import android.view.WindowManager;

/**
 * She was switched on, and the phone has closed her (its memory was full, a restart, an update). Since Android 11 whoever is
 * started from the background hears only silence, since Android 14 it may not even start: so a screen nobody sees is put up for a moment, which "Open over other apps" allows. Without that, or while the phone is locked or dark, she
 * waits for the next look; only when it can never work by itself does a notification ask for a tap.
 */
public final class Back extends Activity {
  private static final long LOOK_MS = 15 * 60_000L, SOON_MS = 60_000L;
  private boolean done;

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    getWindow().addFlags(WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE | WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL | WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE);
  }
  @Override protected void onResume() {
    super.onResume();
    if (done) return;
    done = true;
    if (Kept.on(this) && EarService.mayListen(this)) { try { EarService.start(this); } catch (RuntimeException e) { Log.w(EarService.TAG, "not back", e); } }
    // The service has to have begun while this is still there.
    new Handler(Looper.getMainLooper()).postDelayed(this::finish, 700);
  }

  /** Brings her back if she should be there and is not. */
  static void bring(Context c) {
    if (!Kept.on(c) || !EarService.mayListen(c) || !EarService.state.isEmpty() && !EarService.DEAF.equals(EarService.state)) return;
    if (Build.VERSION.SDK_INT < 30) { try { EarService.start(c); return; } catch (RuntimeException e) { Log.w(EarService.TAG, "not from here", e); } }
    if (!Settings.canDrawOverlays(c)) { EarService.again(c); return; }
    boolean dark = !c.getSystemService(PowerManager.class).isInteractive() || c.getSystemService(KeyguardManager.class).isKeyguardLocked();
    look(c, SOON_MS);
    if (dark) return;
    try { c.startActivity(new Intent(c, Back.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_ANIMATION | Intent.FLAG_ACTIVITY_NO_USER_ACTION)); }
    catch (RuntimeException e) { Log.w(EarService.TAG, "no screen", e); EarService.again(c); }
  }

  // ── Looks now and then whether she is still there: a phone that closed the whole app tells nobody ──
  private static PendingIntent looker(Context c) { return PendingIntent.getBroadcast(c, 5, new Intent(c, Look.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT); }
  static void look(Context c, long in) { c.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.ELAPSED_REALTIME, SystemClock.elapsedRealtime() + in, looker(c)); }
  static void look(Context c) { look(c, LOOK_MS); }
  static void lookNoMore(Context c) { c.getSystemService(AlarmManager.class).cancel(looker(c)); }

  public static final class Look extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent intent) {
      if (!Kept.on(c)) return;
      look(c);
      bring(c);
    }
  }
}
