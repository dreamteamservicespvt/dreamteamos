package app.vercel.dtsmoney;

import android.app.Activity;
import android.content.Intent;
import android.content.res.ColorStateList;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.graphics.drawable.RippleDrawable;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowInsets;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

/** The look the app's own few screens share: a page of cards and big buttons, light and dark. */
abstract class Screen extends Activity {
  LinearLayout page;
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
  }
  void go(Intent intent) { try { startActivity(intent); } catch (RuntimeException e) { try { startActivity(new Intent(Settings.ACTION_SETTINGS)); } catch (RuntimeException none) { /* a phone without settings */ } } }

  // ── Drawing ──
  int dp(float n) { return Math.round(n * getResources().getDisplayMetrics().density); }
  LinearLayout.LayoutParams below(int top) { LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(-1, -2); p.topMargin = dp(top); return p; }
  GradientDrawable shape(int color, int round) { GradientDrawable d = new GradientDrawable(); d.setColor(getColor(color)); d.setCornerRadius(dp(round)); return d; }
  TextView words(String s, int size, int color, boolean bold) {
    TextView t = new TextView(this);
    t.setText(s); t.setTextSize(size); t.setTextColor(getColor(color)); t.setLineSpacing(0, 1.15f);
    if (bold) t.setTypeface(Typeface.create("sans-serif-medium", Typeface.BOLD));
    return t;
  }
  void text(String s, int size, int color, boolean bold, int top) { page.addView(words(s, size, color, bold), below(top)); }
  Button made(String s, boolean main, View.OnClickListener tap) {
    Button b = new Button(this);
    b.setText(s); b.setAllCaps(false); b.setTextSize(17); b.setMinHeight(dp(52)); b.setStateListAnimator(null);
    b.setTextColor(main ? 0xFFFFFFFF : getColor(R.color.go));
    b.setBackground(new RippleDrawable(ColorStateList.valueOf(0x33808080), shape(main ? R.color.go : R.color.card, 16), null));
    b.setOnClickListener(tap);
    return b;
  }
  void button(String s, boolean main, View.OnClickListener tap) { page.addView(made(s, main, tap), below(18)); }
  void card(String title, String more, String does, View.OnClickListener tap, boolean good) {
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
