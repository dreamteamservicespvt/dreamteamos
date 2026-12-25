package app.vercel.dtsmoney;

import android.annotation.SuppressLint;
import android.app.PendingIntent;
import android.content.Intent;
import android.os.Build;
import android.service.quicksettings.Tile;
import android.service.quicksettings.TileService;

/** "Tell Nidhi" among the phone's quick settings (pull down from the top): the same as the widget's microphone, from inside any other app. */
public final class TalkTile extends TileService {
  @Override public void onStartListening() {
    Tile t = getQsTile();
    if (t == null) return;
    t.setLabel("Tell " + Kept.name(this));
    t.setState(Tile.STATE_INACTIVE);
    t.updateTile();
  }
  /** Below Android 14 only the older call exists; lint warns of it for the newer ones. */
  @SuppressLint("StartActivityAndCollapseDeprecated")
  @Override public void onClick() {
    Intent open = CalledActivity.to(this, CalledActivity.TALK);
    if (Build.VERSION.SDK_INT >= 34) startActivityAndCollapse(PendingIntent.getActivity(this, 14, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
    else startActivityAndCollapse(open);
  }
}
