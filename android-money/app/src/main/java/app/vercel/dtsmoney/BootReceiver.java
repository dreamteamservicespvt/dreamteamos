package app.vercel.dtsmoney;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

/** The phone was started anew, or the app was updated. Android 14 and later let nobody open a microphone from here: a tap on the notification does. */
public final class BootReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent intent) {
    String what = intent.getAction();
    if (!Intent.ACTION_BOOT_COMPLETED.equals(what) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(what)) return;
    // Android may bring this news minutes late: switched on by a finger meanwhile, she listens already.
    if (!Kept.on(c) || !EarService.mayListen(c) || !EarService.state.isEmpty()) return;
    if (Build.VERSION.SDK_INT >= 34) { EarService.again(c); return; }
    try { EarService.start(c); } catch (RuntimeException e) { EarService.again(c); }
  }
}
