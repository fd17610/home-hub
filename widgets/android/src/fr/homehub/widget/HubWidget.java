package fr.homehub.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.widget.RemoteViews;

/** Un seul bouton : il ouvre la fenêtre d'ajout, ou l'écran du code s'il manque. */
public class HubWidget extends AppWidgetProvider {
    static void requestUpdate(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        show(c, m, m.getAppWidgetIds(new ComponentName(c, HubWidget.class)));
    }

    @Override public void onUpdate(Context c, AppWidgetManager m, int[] ids) { show(c, m, ids); }

    private static void show(Context c, AppWidgetManager m, int[] ids) {
        boolean ready = Config.load(c) != null;
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        v.setTextViewText(R.id.title, ready ? c.getString(R.string.add) : "Relier Home Hub");
        Intent i = new Intent(c, ready ? AddActivity.class : ConfigActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        v.setOnClickPendingIntent(android.R.id.background, PendingIntent.getActivity(c, ready ? 1 : 9, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        m.updateAppWidget(ids, v);
    }
}
