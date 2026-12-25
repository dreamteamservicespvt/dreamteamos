package app.vercel.dtsmoney;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import com.google.androidbrowserhelper.trusted.LauncherActivity;

/** Words marked in another app go to the page the way shared ones do. They are read there, on the phone; nothing is saved without a tap. */
public final class TextActivity extends Activity {
  private static final int MOST = 2_000;
  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    CharSequence marked = getIntent().getCharSequenceExtra(Intent.EXTRA_PROCESS_TEXT);
    if (marked != null && marked.length() > 0) {
      String text = marked.length() > MOST ? marked.subSequence(0, MOST).toString() : marked.toString();
      startActivity(new Intent(Intent.ACTION_SEND).setClass(this, LauncherActivity.class).setType("text/plain").putExtra(Intent.EXTRA_TEXT, text).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
    }
    finish();
  }
}
