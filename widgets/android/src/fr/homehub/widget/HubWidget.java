package fr.homehub.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.view.View;
import android.widget.RemoteViews;
import java.util.List;

/** Derniers échanges, champ pour écrire et bouton pour ajouter un paiement. S'adapte à la taille choisie. */
public class HubWidget extends AppWidgetProvider {
    /** Redessine tous les widgets posés avec les dernières données connues. */
    static void draw(Context c) {
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        for (int id : m.getAppWidgetIds(new ComponentName(c, HubWidget.class))) draw(c, m, id);
    }

    @Override public void onUpdate(final Context c, AppWidgetManager m, int[] ids) {
        for (int id : ids) draw(c, m, id);
        final Config conf = Config.load(c);
        if (conf == null) return;
        RefreshJob.schedule(c);
        final BroadcastReceiver.PendingResult pending = goAsync();
        new Thread(new Runnable() {
            @Override public void run() {
                try { Feed.fetch(c, conf); } catch (Exception e) { /* sans réseau, l'affichage précédent reste */ }
                finally { if (pending != null) pending.finish(); }
            }
        }).start();
    }

    @Override public void onDisabled(Context c) { RefreshJob.cancel(c); }

    @Override public void onAppWidgetOptionsChanged(Context c, AppWidgetManager m, int id, Bundle options) { draw(c, m, id); }

    private static void draw(Context c, AppWidgetManager m, int id) {
        Bundle o = m.getAppWidgetOptions(id);
        // En mode portrait, Android donne la largeur dans MIN et la hauteur dans MAX.
        int w = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MIN_WIDTH, 0), h = o.getInt(AppWidgetManager.OPTION_APPWIDGET_MAX_HEIGHT, 0);
        m.updateAppWidget(id, views(c, w > 0 ? w : 320, h > 0 ? h : 150));
    }

    static RemoteViews views(Context c, int width, int height) {
        boolean ready = Config.load(c) != null;
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        // Hauteur restante au-dessus des boutons, par lignes de 46 dp.
        int rows = (height - 72) / 46;
        List<Feed.Entry> feed = Feed.read(ready ? Config.prefs(c).getString("form", null) : null);
        v.setViewVisibility(R.id.top, rows > 0 ? View.VISIBLE : View.GONE);
        v.setViewVisibility(R.id.empty, feed.isEmpty() ? View.VISIBLE : View.GONE);
        if (!ready) v.setTextViewText(R.id.empty, "Touche ici pour relier Home Hub");
        // Sur une seule rangée d'icônes, chaque dp compte.
        int pad = Math.round((height < 68 ? 3 : 10) * c.getResources().getDisplayMetrics().density);
        v.setViewPadding(android.R.id.background, pad, pad, pad, pad);
        v.removeAllViews(R.id.feed);
        for (Feed.Entry e : feed.subList(Math.max(0, feed.size() - Math.max(0, rows)), feed.size())) v.addView(R.id.feed, row(c, e));
        v.setViewVisibility(R.id.write_text, width >= 170 ? View.VISIBLE : View.GONE);
        v.setTextViewText(R.id.write_text, c.getString(width >= 300 ? R.string.write : R.string.message));
        v.setViewVisibility(R.id.pay_text, width >= 230 ? View.VISIBLE : View.GONE);
        PendingIntent chat = open(c, 2, ready ? ChatActivity.class : ConfigActivity.class);
        v.setOnClickPendingIntent(R.id.top, chat);
        v.setOnClickPendingIntent(R.id.write, chat);
        v.setOnClickPendingIntent(R.id.pay, open(c, 1, ready ? AddActivity.class : ConfigActivity.class));
        return v;
    }

    private static RemoteViews row(Context c, Feed.Entry e) {
        RemoteViews r = new RemoteViews(c.getPackageName(), R.layout.row);
        r.setInt(R.id.avatar, "setColorFilter", e.color);
        r.setTextViewText(R.id.initial, e.name.substring(0, e.name.offsetByCodePoints(0, 1)).toUpperCase());
        r.setTextViewText(R.id.who, (e.mine ? "Moi" : e.name) + ", " + Feed.when(e.at));
        r.setTextViewText(R.id.text, e.text);
        r.setTextViewText(R.id.amount, e.amount == null ? "" : e.amount);
        r.setViewVisibility(R.id.amount, e.amount == null ? View.GONE : View.VISIBLE);
        return r;
    }

    private static PendingIntent open(Context c, int code, Class<?> screen) {
        return PendingIntent.getActivity(c, code, new Intent(c, screen).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
