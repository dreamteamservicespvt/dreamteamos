package app.vercel.dtsmoney;

import android.Manifest;
import android.app.Activity;
import android.app.NotificationManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/**
 * The switch of "Hey Nidhi" outside the app. The page opens it with her name and the numbers of it (`HeyRows`). A link can come from anybody, so what it brings is
 * looked at, and kept and used only when the person taps the button here.
 */
public final class HeyActivity extends Activity {
  private static final int MIC = 1, NEWS = 2;
  private String name, numbers, word;
  private LinearLayout page;
  private final Handler clock = new Handler(Looper.getMainLooper());
  private final Runnable again = new Runnable() { @Override public void run() { draw(); clock.postDelayed(this, 1_500); } };
  private String drawn = "";

  @Override protected void onCreate(Bundle saved) {
    super.onCreate(saved);
    ScrollView all = new ScrollView(this);
    all.setFillViewport(true);
    all.setBackgroundColor(getColor(R.color.back));
    page = new LinearLayout(this);
    page.setOrientation(LinearLayout.VERTICAL);
    all.addView(page);
    all.setOnApplyWindowInsetsListener((v, in) -> {
      if (Build.VERSION.SDK_INT >= 30) { android.graphics.Insets b = in.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout()); v.setPadding(b.left, b.top, b.right, b.bottom); }
      else v.setPadding(in.getSystemWindowInsetLeft(), in.getSystemWindowInsetTop(), in.getSystemWindowInsetRight(), in.getSystemWindowInsetBottom());
      return in;
    });
    page.setPadding(dp(20), dp(24), dp(20), dp(24));
    setContentView(all);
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
  private void go(Intent intent) { try { startActivity(intent); } catch (RuntimeException e) { try { startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (RuntimeException none) { /* a phone without settings */ } } }

  private void draw() {
    boolean ready = Ear.Taught.read(numbers) != null, on = isOn(), same = same(), over = Settings.canDrawOverlays(this), stay = mayStay();
    String now = ready + "|" + on + "|" + same + "|" + over + "|" + stay + "|" + EarService.state + "|" + name;
    if (now.equals(drawn)) return;
    drawn = now;
    page.removeAllViews();
    text("“Hey " + name + "”", 30, R.color.ink, true, 0);
    text("App close lo unna, vere app lo unna, peru pilisthe " + name + " vastundi.", 16, R.color.soft, false, 6);
    if (!ready) {
      card("Mundu peru nerpinchandi", "DTS Money → " + name + " room → ⋯ → “Hey " + name + "” on chesi, 3 sarlu cheppandi. Tharvatha ikkadiki randi.", null, null, false);
      button("Close", false, v -> finish());
      return;
    }
    if (on) card("listens".equals(EarService.state) ? "Ippudu vintundi" : "Vere app mic vaadutundi, adi ayyaka vintundi", "Okasari “Hey " + name + "” ani pilichi chudandi.", null, null, true);
    if (!same && !Kept.numbers(this).isEmpty()) card("Kotha voice vachindi", "Meeru ippude DTS Money lo nerpinchara? Kakapothe Close nokkandi: patha voice ne untundi.", "Close", v -> finish(), false);
    if (!on || !same) button(!same && !Kept.numbers(this).isEmpty() ? "Kotha peru / voice vaadu" : "On cheyyi", true, v -> turnOn());
    if (on) {
      text("Baaga pani cheyyadaniki", 17, R.color.ink, true, 26);
      if (over) card("App daggara open avvadam: OK", null, null, null, true);
      else card("Vere apps paina open avvali", "Idi ivvakapothe peru pilichinappudu notification matrame vastundi. List lo DTS Money ni on cheyyandi.", "Allow", v -> go(new Intent(Settings.ACTION_MANAGE_OVERLAY_PERMISSION, mine())), false);
      if (stay) card("Battery: OK", null, null, null, true);
      else card("Battery aapakudadu", "Idi ivvakapothe konni phones konchem sepatiki deenni aapesthayi.", "Allow", v -> go(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, mine())), false);
      button("Off cheyyi", false, v -> turnOff());
    }
    text("Mic sound phone lone untundi: record avvadu, ekkadiki velladu. Paina oka notification eppudu untundi. Battery konchem ekkuva avuthundi. Phone restart ayyaka, vache notification okasari nokkandi.", 14, R.color.soft, false, 22);
  }

  // ── Drawing ──
  private int dp(float n) { return Math.round(n * getResources().getDisplayMetrics().density); }
  private LinearLayout.LayoutParams below(int top) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.topMargin = dp(top); return p; }
  private GradientDrawable shape(int color, int round) { GradientDrawable d = new GradientDrawable(); d.setColor(getColor(color)); d.setCornerRadius(dp(round)); return d; }
  private TextView words(String s, int size, int color, boolean bold) {
    TextView t = new TextView(this);
    t.setText(s); t.setTextSize(size); t.setTextColor(getColor(color)); t.setLineSpacing(0, 1.15f);
    if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
    return t;
  }
  private void text(String s, int size, int color, boolean bold, int top) { page.addView(words(s, size, color, bold), below(top)); }
  private Button made(String s, boolean main, View.OnClickListener tap) {
    Button b = new Button(this);
    b.setText(s); b.setAllCaps(false); b.setTextSize(17); b.setMinHeight(dp(52)); b.setStateListAnimator(null);
    b.setTextColor(main ? 0xFFFFFFFF : getColor(R.color.go));
    b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33808080), shape(main ? R.color.go : R.color.card, 16), null));
    b.setOnClickListener(tap);
    return b;
  }
  private void button(String s, boolean main, View.OnClickListener tap) { page.addView(made(s, main, tap), below(18)); }
  private void card(String title, String more, String does, View.OnClickListener tap, boolean good) {
    LinearLayout c = new LinearLayout(this);
    c.setOrientation(LinearLayout.VERTICAL);
    c.setPadding(dp(18), dp(16), dp(18), dp(16));
    c.setBackground(shape(R.color.card, 20));
    c.addView(words((good ? "✓  " : "") + title, 17, good ? R.color.good : R.color.ink, true));
    if (more != null) c.addView(words(more, 15, R.color.soft, false), below(4));
    if (does != null) { Button b = made(does, true, tap); b.setGravity(Gravity.CENTER); c.addView(b, below(12)); }
    page.addView(c, below(12));
  }
}
