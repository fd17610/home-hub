package fr.homehub.widget;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import org.json.JSONObject;

/**
 * Demande aux services Google du téléphone une adresse où la base peut réveiller le widget.
 * Même mécanisme que les notifications des navigateurs (Web Push), sans compte Firebase.
 */
final class Push {
    static final String KID = "0:home-hub";
    private static final long MINUTE = 60_000, DAY = 24 * 60 * MINUTE;

    /** À chaque réponse de la base : s'inscrit si besoin, et renouvelle l'adresse une fois par jour. */
    static void ensure(Context c, Config conf, String key) {
        if (key == null || key.isEmpty() || key.equals("null")) return;
        AppWidgetManager m = AppWidgetManager.getInstance(c);
        if (m.getAppWidgetIds(new ComponentName(c, HubWidget.class)).length == 0) return;
        SharedPreferences p = Config.prefs(c);
        long now = System.currentTimeMillis();
        boolean done = key.equals(p.getString("push_key", null)) && now - p.getLong("push_at", 0) < DAY;
        if (done || now - p.getLong("push_try", 0) < 10 * MINUTE) return;
        p.edit().putLong("push_try", now).putString("push_wanted", key).apply();
        c.sendBroadcast(new Intent("com.google.iid.TOKEN_REQUEST").setPackage("com.google.android.gms")
            .putExtra("scope", "GCM").putExtra("sender", key)
            .putExtra("subscription", key).putExtra("X-subscription", key)
            .putExtra("subtype", "wp:home-hub").putExtra("X-subtype", "wp:home-hub").putExtra("kid", KID)
            .putExtra("app", PendingIntent.getBroadcast(c, 0, new Intent(), PendingIntent.FLAG_IMMUTABLE)));
    }

    /** La réponse des services Google : « 0:home-hub:adresse ». */
    static String token(String registration) {
        return registration != null && registration.startsWith(KID + ":") ? registration.substring(KID.length() + 1) : null;
    }

    static void subscribe(Context c, Config conf, String token) throws Exception {
        Api.call(conf, "widget_subscribe", new JSONObject().put("p_endpoint", "https://fcm.googleapis.com/fcm/send/" + token));
        SharedPreferences p = Config.prefs(c);
        p.edit().putString("push_key", p.getString("push_wanted", null)).putLong("push_at", System.currentTimeMillis()).apply();
    }

    static boolean active(Context c) { return Config.prefs(c).getString("push_key", null) != null; }
}
