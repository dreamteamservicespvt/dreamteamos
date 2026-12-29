package app.vercel.dtsmoney;

import android.app.Activity;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.WindowManager;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/**
 * Her name was heard, or the widget or the tile was tapped: the screen goes on, a locked phone asks its own question first, then the app opens, and she talks
 * (or the form of an expense, or her camera: `WHAT`).
 */
public final class CalledActivity extends Activity {
  static final String WHAT = "what", TALK = "talk", EXPENSE = "expense", BILL = "bill", SAID = "said";
  /** When this screen was last seen. Some phones refuse it without a word (`EarService.called`). */
  static volatile long seen;
  private boolean gone;
  static Intent to(Context c, String what) { return new Intent(c, CalledActivity.class).putExtra(WHAT, what).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK); }
  private String asks(String what) {
    if (EXPENSE.equals(what)) return "&add=expense";
    if (BILL.equals(what)) return "&ask=picture";
    // Without the page's word the microphone does not go on by itself: she points at it.
    return Kept.word(this).isEmpty() ? "&ask=talk" : "&ask=call&word=" + Kept.word(this) + (getIntent().getBooleanExtra(SAID, false) ? "&said=1" : "");
  }
  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    seen = android.os.SystemClock.elapsedRealtime();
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
    startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://dtsmoney.vercel.app/money?in=android&app=5" + asks(getIntent().getStringExtra(WHAT)) + "&at=" + System.currentTimeMillis()), this, LauncherActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    finish();
  }
}
