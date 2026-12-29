package app.vercel.dtsmoney;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioRecord;
import android.media.AudioRecordingConfiguration;
import android.media.MediaRecorder;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.util.Log;
import java.util.List;

/**
 * Listens for her name while the app is closed. The sound stays in this phone's memory for a second and is never kept or sent.
 * One microphone: whoever else records (a call, a voice note, the page's own talk with her) gets it at once, and she listens again afterwards.
 */
public final class EarService extends Service {
  static final String TAG = "DtsEar", OFF = "off", DEAF = "deaf";
  private static final String LISTENS = "listens", CALLED = "called";
  private static final int ID = 1, ID_CALLED = 2, ID_AGAIN = 3;
  /** Android's own "OK Google" may hold the microphone day and night; it takes it from nobody. */
  private static final int HOTWORD = 1999;
  /** What the screen of the switch shows. */
  static volatile String state = "";

  private Thread thread;
  private volatile boolean over;
  private volatile int mine = -1;
  private volatile boolean others;
  /** Somebody records without end though no call is on (some phones' own assistant): then she listens beside it. Android gives the sound to whoever is in front, so she takes it from nobody. */
  private static final long ENDLESS_MS = 4 * 60_000L;
  private volatile long since;
  /** So many pieces of nothing at all, not even the noise of a quiet room (10 s): Android gives her silence only. */
  private static final int NOTHING = 250;
  private long renewed = -1_000_000_000L;
  private AudioManager audio;
  private final AudioManager.AudioRecordingCallback watch = new AudioManager.AudioRecordingCallback() {
    @Override public void onRecordingConfigChanged(List<AudioRecordingConfiguration> all) { look(all); }
  };
  /** Android gives the number of its own hotword (`HOTWORD`) to apps, and no name for it: that is all lint says here. */
  @SuppressLint("WrongConstant")
  private void look(List<AudioRecordingConfiguration> all) {
    boolean any = false;
    for (AudioRecordingConfiguration c : all) if (c.getClientAudioSessionId() != mine && c.getClientAudioSource() != HOTWORD && !(Build.VERSION.SDK_INT >= 29 && c.isClientSilenced())) any = true;
    long now = SystemClock.elapsedRealtime();
    if (!any) since = 0; else if (since == 0) since = now;
    others = any && now - since < ENDLESS_MS;
  }

  static boolean mayListen(Context c) { return c.checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED; }
  static void start(Context c) { c.startForegroundService(new Intent(c, EarService.class)); }
  static void stop(Context c) { c.stopService(new Intent(c, EarService.class)); }

  @Override public IBinder onBind(Intent intent) { return null; }

  @Override public void onCreate() {
    audio = getSystemService(AudioManager.class);
    audio.registerAudioRecordingCallback(watch, new Handler(Looper.getMainLooper()));
  }

  @Override public int onStartCommand(Intent intent, int flags, int id) {
    if (intent != null && OFF.equals(intent.getAction())) { Kept.on(this, false); Back.lookNoMore(this); stopSelf(); return START_NOT_STICKY; }
    // Android itself starts her again after it needed the memory. That way she would stand there "ON" and hear nothing (Android 11 and later).
    if (intent == null && Build.VERSION.SDK_INT >= 30) { state = ""; Back.bring(this); stopSelf(); return START_NOT_STICKY; }
    Ear.Taught taught = Ear.Taught.read(Kept.numbers(this));
    try {
      if (Build.VERSION.SDK_INT >= 30) startForeground(ID, listening(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
      else startForeground(ID, listening());
    } catch (RuntimeException e) {
      // Android 14 and later: a microphone is not switched on from the background (after a restart, or when the phone had closed this).
      Log.w(TAG, "not from the background", e);
      if (Kept.on(this)) again(this);
      stopSelf();
      return START_NOT_STICKY;
    }
    if (!Kept.on(this) || taught == null || !mayListen(this)) { stopSelf(); return START_NOT_STICKY; }
    getSystemService(NotificationManager.class).cancel(ID_AGAIN);
    Back.look(this);
    end();
    over = false;
    state = "waits";
    thread = new Thread(() -> listen(taught), "ear");
    thread.start();
    return START_STICKY;
  }

  /** The app was swiped away: many phones close everything of it with that, a moment later. Looked after at once, not at the next quarter of an hour. */
  @Override public void onTaskRemoved(Intent root) { if (Kept.on(this)) Back.look(this, 4_000); }

  @Override public void onDestroy() {
    end();
    audio.unregisterAudioRecordingCallback(watch);
    state = "";
  }

  private void end() {
    over = true;
    Thread was = thread;
    thread = null;
    if (was == null) return;
    was.interrupt();
    try { was.join(1_500); } catch (InterruptedException e) { Thread.currentThread().interrupt(); }
  }

  /** The thread's own flag: a newer thread may have begun meanwhile. */
  private boolean done() { return over || Thread.currentThread() != thread && thread != null; }

  private void listen(Ear.Taught taught) {
    android.os.Process.setThreadPriority(android.os.Process.THREAD_PRIORITY_AUDIO);
    PowerManager.WakeLock awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "dtsmoney:ear");
    awake.setReferenceCounted(false);
    try {
      while (!done()) {
        look(audio.getActiveRecordingConfigurations());
        if (others || audio.getMode() != AudioManager.MODE_NORMAL) { state = "waits"; Thread.sleep(700); continue; }
        awake.acquire(24 * 60 * 60_000L);
        boolean heard;
        try (Ear ear = new Ear(this, taught)) { heard = open(ear); }
        catch (Exception e) { if (e instanceof InterruptedException) throw (InterruptedException) e; Log.w(TAG, "the microphone", e); state = "waits"; heard = false; Thread.sleep(3_000); }
        finally { awake.release(); }
        if (heard && !done()) { Log.i(TAG, "called"); called(); state = "waits"; Thread.sleep(10_000); }
      }
    } catch (InterruptedException e) { /* switched off */ }
  }

  /** Until the name is heard (true), or somebody else needs the microphone. */
  private boolean open(Ear ear) throws Exception {
    // Taken back in the phone's settings meanwhile: asked again after a pause, never a crash.
    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) throw new IllegalStateException("not allowed");
    int least = AudioRecord.getMinBufferSize(Ear.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT);
    AudioRecord mic = new AudioRecord(MediaRecorder.AudioSource.VOICE_RECOGNITION, Ear.RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, Math.max(least, Ear.RATE * 2));
    try {
      if (mic.getState() != AudioRecord.STATE_INITIALIZED) throw new IllegalStateException("not given");
      mine = mic.getAudioSessionId();
      mic.startRecording();
      if (mic.getRecordingState() != AudioRecord.RECORDSTATE_RECORDING) throw new IllegalStateException("not started");
      state = "listens";
      Log.i(TAG, "listens");
      short[] piece = new short[Ear.PIECE];
      for (int count = 0, nothing = 0; !done() && !others; count++) {
        for (int at = 0; at < piece.length; ) {
          int n = mic.read(piece, at, piece.length - at);
          if (n <= 0) throw new IllegalStateException("read " + n);
          at += n;
        }
        if (count % 25 == 0 && audio.getMode() != AudioManager.MODE_NORMAL) return false;
        boolean sound = false;
        for (short s : piece) if (s != 0) { sound = true; break; }
        nothing = sound ? 0 : nothing + 1;
        if (sound && DEAF.equals(state)) state = "listens";
        if (nothing >= NOTHING && since == 0 && !DEAF.equals(state)) {
          Log.w(TAG, "only silence");
          state = DEAF;
          // The phone's own microphone switch gives silence too: a screen helps nothing there, so not again and again.
          if (SystemClock.elapsedRealtime() - renewed > 10 * 60_000L) { renewed = SystemClock.elapsedRealtime(); Back.bring(this); }
        }
        if (ear.push(piece)) return true;
      }
      return false;
    } finally { mine = -1; try { mic.stop(); } catch (IllegalStateException e) { /* it never began */ } mic.release(); }
  }

  private void called() {
    Vibrator v = getSystemService(Vibrator.class);
    if (v != null) v.vibrate(VibrationEffect.createWaveform(new long[] {0, 45, 70, 45}, -1));
    Kept.heard(this, System.currentTimeMillis());
    boolean said = Reply.say(this);
    Intent open = new Intent(this, CalledActivity.class).putExtra(CalledActivity.SAID, said).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_NO_USER_ACTION);
    if (Settings.canDrawOverlays(this)) { 
      long before = CalledActivity.seen;
      try {
        startActivity(open);
        // Xiaomi, Vivo and others have one more switch for this and throw the screen away without a word: then the notification has to show itself.
        for (int i = 0; i < 15 && CalledActivity.seen == before; i++) Thread.sleep(100);
        if (CalledActivity.seen != before) return;
        Log.w(TAG, "the phone showed no screen");
      } catch (InterruptedException e) { Thread.currentThread().interrupt(); return; } catch (RuntimeException e) { Log.w(TAG, "not opened", e); }
    }
    // Without "display over other apps" only the notification may show itself.
    PendingIntent tap = PendingIntent.getActivity(this, 2, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    channels(this);
    getSystemService(NotificationManager.class).notify(ID_CALLED, new Notification.Builder(this, CALLED).setSmallIcon(R.drawable.badge).setContentTitle(Kept.name(this) + " is here")
        .setContentText("Tap to talk").setCategory(Notification.CATEGORY_CALL).setAutoCancel(true).setTimeoutAfter(30_000).setContentIntent(tap).setFullScreenIntent(tap, true).build());
  }

  private static void channels(Context c) {
    NotificationManager m = c.getSystemService(NotificationManager.class);
    NotificationChannel quiet = new NotificationChannel(LISTENS, "Hey: listening", NotificationManager.IMPORTANCE_LOW);
    quiet.setShowBadge(false);
    m.createNotificationChannel(quiet);
    NotificationChannel loud = new NotificationChannel(CALLED, "Hey: you called", NotificationManager.IMPORTANCE_HIGH);
    loud.setSound(android.provider.Settings.System.DEFAULT_NOTIFICATION_URI, new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).build());
    m.createNotificationChannel(loud);
  }

  private static PendingIntent screen(Context c) {
    return PendingIntent.getActivity(c, 1, new Intent(c, HeyActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }

  private Notification listening() {
    channels(this);
    PendingIntent off = PendingIntent.getService(this, 3, new Intent(this, EarService.class).setAction(OFF), PendingIntent.FLAG_IMMUTABLE);
    Notification.Builder b = new Notification.Builder(this, LISTENS).setSmallIcon(R.drawable.badge).setContentTitle("“Hey " + Kept.name(this) + "” ON")
        .setContentText("The sound stays on this phone.").setOngoing(true).setContentIntent(screen(this))
        .addAction(new Notification.Action.Builder(null, "Turn off", off).build());
    if (Build.VERSION.SDK_INT >= 31) b.setForegroundServiceBehavior(Notification.FOREGROUND_SERVICE_IMMEDIATE);
    return b.build();
  }

  /** Her own notifications go. The app's others (a bill to pay, the week) come through the same app and stay. */
  static void quiet(Context c) {
    NotificationManager m = c.getSystemService(NotificationManager.class);
    for (int id : new int[] {ID, ID_CALLED, ID_AGAIN}) m.cancel(id);
  }

  /** After a restart of the phone: one tap, and she listens again. */
  static void again(Context c) {
    channels(c);
    c.getSystemService(NotificationManager.class).notify(ID_AGAIN, new Notification.Builder(c, CALLED).setSmallIcon(R.drawable.badge).setContentTitle("“Hey " + Kept.name(c) + "” stopped")
        .setContentText("Tap to turn it on again").setAutoCancel(true)
        .setContentIntent(PendingIntent.getActivity(c, 4, new Intent(c, HeyAgain.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT)).build());
  }
}
