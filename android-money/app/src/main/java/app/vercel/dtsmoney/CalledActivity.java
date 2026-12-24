package app.vercel.dtsmoney;

import android.app.Activity;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Her name was heard: the screen goes on, a locked phone asks its own question first, then the app opens and she talks. */
public final class CalledActivity extends Activity {
  private boolean gone;
  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    if (Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
    else getWindow().addFlags(WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON);
    getSystemService(NotificationManager.class).cancel(2);
    KeyguardManager guard = getSystemService(KeyguardManager.class);
    if (!guard.isKeyguardLocked()) { open(); return; }
    guard.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
      @Override public void onDismissSucceeded() { open(); }
      @Override public void onDismissCancelled() { finish(); }
      @Override public void onDismissError() { finish(); }
    });
  }
  private void open() {
    if (gone) return;
    gone = true;
    // The time makes each call an address of its own: the page follows a link once.
    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://dtsmoney.vercel.app/money?in=android&ask=call&word=" + Kept.word(this) + "&at=" + System.currentTimeMillis()), this, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    finish();
  }
}
