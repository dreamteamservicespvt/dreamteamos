package app.vercel.dtsmoney;

import android.app.StatusBarManager;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Intent;
import android.graphics.drawable.Icon;
import android.os.Build;
import android.os.Bundle;
import android.view.View;

/**
 * Puts the widget and the tile where they belong: the phone asks its own question, nobody has to search a list. The page opens it with the word that lets a
 * tap turn the microphone on (`src/money/device.isCall`); like every link it may come from anybody, so the word is kept only when a button here is tapped.
 */
public final class HomeActivity extends Screen {
  private String word;
  private boolean asked, tiled;

  @Override protected void onCreate(Bundle saved) { super.onCreate(saved); take(getIntent()); draw(); }
  @Override protected void onNewIntent(Intent intent) { super.onNewIntent(intent); setIntent(intent); take(intent); draw(); }
  @Override protected void onResume() { super.onResume(); draw(); }

  private void take(Intent intent) { String w = intent.getStringExtra("word"); word = w != null && w.matches("[0-9a-f]{32}") ? w : null; }
  private void keep() { if (word != null) Kept.word(this, word); }
  private AppWidgetManager widgets() { return getSystemService(AppWidgetManager.class); }
  private ComponentName widget() { return new ComponentName(this, NidhiWidget.class); }
  private boolean there() { AppWidgetManager w = widgets(); return w != null && w.getAppWidgetIds(widget()).length > 0; }

  private void pin() {
    keep();
    asked = true;
    AppWidgetManager w = widgets();
    if (w != null && w.isRequestPinAppWidgetSupported()) w.requestPinAppWidget(widget(), null, null);
    draw();
  }
  private void tile() {
    keep();
    if (Build.VERSION.SDK_INT < 33) return;
    getSystemService(StatusBarManager.class).requestAddTileService(new ComponentName(this, TalkTile.class), "Tell " + Kept.name(this), Icon.createWithResource(this, R.drawable.mic), getMainExecutor(),
        said -> { tiled = said == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ADDED || said == StatusBarManager.TILE_ADD_REQUEST_RESULT_TILE_ALREADY_ADDED; draw(); });
  }

  private void draw() {
    String name = Kept.name(this);
    AppWidgetManager w = widgets();
    boolean can = w != null && w.isRequestPinAppWidgetSupported(), there = there();
    page.removeAllViews();
    text(name + " in one tap", 30, R.color.ink, true, 0);
    text("Tap the microphone on your home screen and speak. If the app is locked, your finger or face first.", 16, R.color.soft, false, 6);
    // As it will look; its buttons stay still here.
    View looks = NidhiWidget.views(this, true).apply(this, page);
    looks.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO_HIDE_DESCENDANTS);
    android.widget.LinearLayout.LayoutParams p = below(20);
    p.height = dp(76);
    page.addView(looks, p);
    if (there) { keep(); card("It is on your home screen", "Hold it to move it or make it smaller.", null, null, true); }
    else if (can) button("Add to the home screen", true, v -> pin());
    if (!there && (!can || asked)) card("Not there yet?", "Hold an empty place on the home screen, tap Widgets, find DTS Money and drag it out.", can ? null : "OK", can ? null : v -> { keep(); finish(); }, false);
    if (Build.VERSION.SDK_INT >= 33) {
      text("From inside any app", 17, R.color.ink, true, 26);
      if (tiled) card("It is in your quick settings", "Pull down from the top of the screen and tap Tell " + name + ".", null, null, true);
      else card("Quick settings button", "Pull down from the top of the screen and tap Tell " + name + ".", "Add the button", v -> tile(), false);
    }
    button("Close", false, v -> finish());
  }
}
