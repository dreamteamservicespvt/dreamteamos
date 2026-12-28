package app.vercel.dtsmoney;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The phone was started anew, or the app was updated. Android lets nobody hear anything from here: `Back` puts up a screen for a moment. */
public final class BootReceiver extends BroadcastReceiver {
  @Override public void onReceive(Context c, Intent intent) {
    String what = intent.getAction();
    if (!Intent.ACTION_BOOT_COMPLETED.equals(what) && !Intent.ACTION_MY_PACKAGE_REPLACED.equals(what)) return;
    // Android may bring this news minutes late: switched on by a finger meanwhile, she listens already.
    if (!Kept.on(c) || !EarService.mayListen(c) || !EarService.state.isEmpty()) return;
    Back.bring(c);
  }
}
