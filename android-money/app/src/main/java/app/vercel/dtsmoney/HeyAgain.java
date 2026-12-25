package app.vercel.dtsmoney;

import android.content.Intent;
import android.os.Bundle;

/**
 * The same screen, opened by our own notification "tap to turn it on again": that tap is the finger that switches her on, so there is no second one. Closed to
 * every other app (the manifest) and deaf to what comes with it: on `HeyActivity` a word for this would let any app or web page switch the microphone on.
 */
public final class HeyAgain extends HeyActivity {
  private boolean tapped;

  @Override protected void onCreate(Bundle saved) { super.onCreate(saved); tapped = saved == null; }
  @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); tapped = true; }
  /** Here and not earlier: Android 14 opens a microphone only for a screen that is seen. */
  @Override protected void onResume() {
    super.onResume();
    if (!tapped) return;
    tapped = false;
    if (Ear.Taught.read(Kept.numbers(this)) != null) turnOn();
  }
  @Override void take(Intent intent) { super.take(new Intent()); }
}
