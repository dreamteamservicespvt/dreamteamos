package app.vercel.dtsmoney;

import android.content.Context;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.util.Log;

/** "Yes?" in her own voice the moment her name was heard, also while the phone is locked: the app behind it needs some seconds to open. */
final class Reply {
  private Reply() {}
  private static MediaPlayer now;
  /** The voices of the page (`src/utils/nidhi.NIDHI_VOICES`); any other word is the first. */
  private static int file(String voice) {
    if ("te-in-concierge-7".equals(voice)) return R.raw.yes_soft;
    if ("te-in-training-1".equals(voice)) return R.raw.yes_clear;
    return R.raw.yes_lively;
  }
  static synchronized boolean say(Context c) {
    hush();
    try {
      AudioAttributes how = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build();
      MediaPlayer p = MediaPlayer.create(c.getApplicationContext(), file(Kept.voice(c)), how, 0);
      if (p == null) return false;
      p.setOnCompletionListener(x -> hush());
      now = p;
      p.start();
      Log.i(EarService.TAG, "says yes");
      return true;
    } catch (RuntimeException e) { Log.w(EarService.TAG, "no voice", e); return false; }
  }
  private static synchronized void hush() { if (now != null) { now.release(); now = null; } }
}
