package fr.homehub.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.BroadcastReceiver;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.widget.RemoteViews;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.NumberFormat;
import java.util.Locale;
import org.json.JSONException;
import org.json.JSONObject;

public class HubWidget extends AppWidgetProvider {
    private static final class RefusedException extends IOException { }

    static void requestUpdate(Context c) {
        int[] ids = AppWidgetManager.getInstance(c).getAppWidgetIds(new ComponentName(c, HubWidget.class));
        c.sendBroadcast(updateIntent(c, ids));
    }

    private static Intent updateIntent(Context c, int[] ids) {
        return new Intent(c, HubWidget.class).setAction(AppWidgetManager.ACTION_APPWIDGET_UPDATE)
            .putExtra(AppWidgetManager.EXTRA_APPWIDGET_IDS, ids);
    }

    @Override public void onUpdate(final Context c, final AppWidgetManager m, final int[] ids) {
        final Config conf = Config.load(c);
        String last = Config.prefs(c).getString("last", null);
        show(c, m, ids, conf, last, false); // dernières valeurs connues, sans attendre
        if (conf == null) return;
        final BroadcastReceiver.PendingResult pending = goAsync();
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    String json = fetch(conf);
                    new JSONObject(json);
                    Config.prefs(c).edit().putString("last", json).apply();
                    show(c, m, ids, conf, json, false);
                } catch (RefusedException e) {
                    Config.prefs(c).edit().remove("last").apply();
                    show(c, m, ids, conf, null, true);
                } catch (Exception e) {
                    // Pas de réseau : on garde l'affichage précédent.
                } finally {
                    pending.finish();
                }
            }
        }).start();
    }

    private static String fetch(Config conf) throws IOException, JSONException {
        HttpURLConnection h = (HttpURLConnection) new URL(conf.api + "/rest/v1/rpc/widget_summary").openConnection();
        try {
            h.setConnectTimeout(4000); h.setReadTimeout(4000);
            h.setRequestMethod("POST"); h.setDoOutput(true);
            h.setRequestProperty("apikey", conf.key);
            h.setRequestProperty("Content-Type", "application/json");
            h.getOutputStream().write(new JSONObject().put("p_token", conf.token).toString().getBytes("UTF-8"));
            int status = h.getResponseCode();
            if (status == 401 || status == 403) throw new RefusedException();
            if (status != 200) throw new IOException("HTTP " + status);
            InputStream in = h.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] b = new byte[4096];
            for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
            return out.toString("UTF-8");
        } finally {
            h.disconnect();
        }
    }

    private static void show(Context c, AppWidgetManager m, int[] ids, Config conf, String json, boolean refused) {
        RemoteViews v = new RemoteViews(c.getPackageName(), R.layout.widget);
        String[] text = describe(json, conf != null, refused);
        v.setTextViewText(R.id.title, text[0]);
        v.setTextViewText(R.id.detail, text[1]);
        v.setTextViewText(R.id.shopping, text[2]);
        if (conf == null || refused) {
            PendingIntent p = PendingIntent.getActivity(c, 9, new Intent(c, ConfigActivity.class), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            for (int id : new int[] { R.id.summary, R.id.common, R.id.personal, R.id.shopping, R.id.cards }) v.setOnClickPendingIntent(id, p);
        } else {
            v.setOnClickPendingIntent(R.id.summary, open(c, 1, conf.app));
            v.setOnClickPendingIntent(R.id.common, open(c, 2, conf.app + "?action=commun"));
            v.setOnClickPendingIntent(R.id.personal, open(c, 3, conf.app + "?action=individuel"));
            v.setOnClickPendingIntent(R.id.shopping, open(c, 4, conf.app + "#courses"));
            v.setOnClickPendingIntent(R.id.cards, open(c, 5, conf.app + "#cartes"));
        }
        v.setOnClickPendingIntent(R.id.refresh, PendingIntent.getBroadcast(c, 0, updateIntent(c, ids), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
        m.updateAppWidget(ids, v);
    }

    /** Titre, détail et libellé du bouton Courses. */
    static String[] describe(String json, boolean configured, boolean refused) {
        if (!configured) return new String[] { "Relier Home Hub", "Touche ici pour coller le code", "Courses" };
        if (refused) return new String[] { "Code expiré", "Crée un nouveau code dans les réglages", "Courses" };
        if (json == null) return new String[] { "Home Hub", "En attente du réseau", "Courses" };
        try {
            JSONObject o = new JSONObject(json);
            NumberFormat eur = NumberFormat.getCurrencyInstance(Locale.FRANCE);
            String title;
            if (o.isNull("balance")) title = "Compte à relier";
            else {
                double b = o.getDouble("balance");
                title = Math.abs(b) < 0.005 ? "Rien à rembourser" : (b > 0 ? "À recevoir " : "À rembourser ") + eur.format(Math.abs(b));
            }
            double due = o.isNull("due") ? 0 : o.getDouble("due");
            String detail = due > 0 ? "Reste à verser : " + eur.format(due) : "Dépenses communes : " + eur.format(o.getDouble("common"));
            int todo = o.getInt("todo");
            return new String[] { title, detail, todo > 0 ? "Courses " + todo : "Courses" };
        } catch (JSONException e) {
            return new String[] { "Home Hub", "Données illisibles", "Courses" };
        }
    }

    private static PendingIntent open(Context c, int code, String url) {
        Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addCategory(Intent.CATEGORY_BROWSABLE).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        // Si Home Hub est installé depuis Chrome, on l'ouvre directement plutôt qu'un onglet.
        for (ResolveInfo r : c.getPackageManager().queryIntentActivities(i, PackageManager.MATCH_ALL)) {
            if (r.activityInfo.packageName.startsWith("org.chromium.webapk")) { i.setPackage(r.activityInfo.packageName); break; }
        }
        return PendingIntent.getActivity(c, code, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }
}
