package app.vercel.dtsmoney;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.os.Build;
import android.os.Bundle;
import android.util.SizeF;
import android.widget.RemoteViews;
import java.util.Map;

/** Nidhi on the phone's home screen: one tap opens the talk with the microphone on. Made narrow it is the microphone alone. */
public final class NidhiWidget extends AppWidgetProvider {
  private static final int WIDE = 230;

  static RemoteViews views(Context c, boolean wide) {
    RemoteViews v = new RemoteViews(c.getPackageName(), wide ? R.layout.widget : R.layout.widget_small);
    v.setTextViewText(R.id.talk_name, "Tell " + Kept.name(c));
    v.setContentDescription(R.id.talk, "Tell " + Kept.name(c));
    v.setOnClickPendingIntent(R.id.talk, tap(c, 11, CalledActivity.TALK));
    if (wide) {
      v.setOnClickPendingIntent(R.id.expense, tap(c, 12, CalledActivity.EXPENSE));
      v.setOnClickPendingIntent(R.id.bill, tap(c, 13, CalledActivity.BILL));
    }
    return v;
  }
  private static PendingIntent tap(Context c, int code, String what) {
    return PendingIntent.getActivity(c, code, CalledActivity.to(c, what), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
  }
  private static void draw(Context c, AppWidgetManager all, int id) {
    if (Build.VERSION.SDK_INT >= 31) { all.updateAppWidget(id, new RemoteViews(Map.of(new SizeF(60, 40), views(c, false), new SizeF(WIDE, 40), views(c, true)))); return; }
    int width = all.getAppWidgetOptions(id).getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, WIDE);
    all.updateAppWidget(id, views(c, width >= WIDE));
  }
  /** Her name was changed. */
  static void drawAll(Context c) {
    AppWidgetManager all = AppWidgetManager.getInstance(c);
    if (all == null) return;
    for (int id : all.getAppWidgetIds(new android.content.ComponentName(c, NidhiWidget.class))) draw(c, all, id);
  }
  @Override public void onUpdate(Context c, AppWidgetManager all, int[] ids) { for (int id : ids) draw(c, all, id); }
  @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager all, int id, Bundle options) { draw(c, all, id); }
}
