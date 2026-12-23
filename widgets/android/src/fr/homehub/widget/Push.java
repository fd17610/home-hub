package fr.homehub.widget;

import android.app.PendingIntent;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.ServiceConnection;
import android.content.SharedPreferences;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.Message;
import android.os.Messenger;
import android.os.RemoteException;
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
        SharedPreferences p = Config.prefs(c);
        long now = System.currentTimeMillis();
        boolean done = key.equals(p.getString("push_key", null)) && now - p.getLong("push_at", 0) < DAY;
        if (done || now - p.getLong("push_try", 0) < 10 * MINUTE) return;
        p.edit().putLong("push_try", now).putString("push_wanted", key).putString("push_state", "asked").apply();
        final Context app = c.getApplicationContext();
        final Bundle ask = new Bundle();
        ask.putString("scope", "GCM");
        ask.putString("sender", key);
        ask.putString("subscription", key);
        ask.putString("X-subscription", key);
        ask.putString("subtype", "wp:home-hub");
        ask.putString("X-subtype", "wp:home-hub");
        if (!askService(app, conf, ask)) askBroadcast(app, ask);
    }

    /** Voie des téléphones récents : une question et une réponse directes avec les services Google. */
    private static boolean askService(final Context c, final Config conf, final Bundle ask) {
        final Handler main = new Handler(Looper.getMainLooper());
        final ServiceConnection[] link = new ServiceConnection[1];
        final boolean[] over = { false };
        final Runnable late = new Runnable() {
            @Override public void run() {
                if (over[0]) return;
                over[0] = true;
                c.unbindService(link[0]);
                askBroadcast(c, ask);
            }
        };
        final Messenger reply = new Messenger(new Handler(Looper.getMainLooper()) {
            @Override public void handleMessage(Message m) {
                if (over[0]) return;
                over[0] = true;
                main.removeCallbacks(late);
                c.unbindService(link[0]);
                Bundle data = m.getData() == null ? null : m.getData().getBundle("data");
                String token = data == null ? null : data.getString("registration_id");
                if (token == null) {
                    String error = data == null ? null : data.getString("error");
                    state(c, "refused:" + (error == null ? "unsupported" : error));
                    askBroadcast(c, ask);
                } else save(c, conf, token.startsWith("|ID|") ? token.substring(token.indexOf('|', 4) + 2) : token);
            }
        });
        link[0] = new ServiceConnection() {
            @Override public void onServiceConnected(ComponentName n, IBinder binder) {
                if (over[0]) return;
                if (binder == null) { main.post(late); return; }
                Message m = Message.obtain();
                m.what = 1;
                m.arg1 = 1;
                m.replyTo = reply;
                Bundle data = new Bundle();
                data.putBoolean("oneWay", false);
                data.putString("pkg", c.getPackageName());
                data.putBundle("data", ask);
                m.setData(data);
                try { new Messenger(binder).send(m); state(c, "sent"); } catch (RemoteException e) { main.post(late); }
            }
            @Override public void onServiceDisconnected(ComponentName n) { main.post(late); }
        };
        try {
            Intent i = new Intent("com.google.android.c2dm.intent.REGISTER").setPackage("com.google.android.gms");
            if (c.bindService(i, link[0], Context.BIND_AUTO_CREATE)) { main.postDelayed(late, 25_000); return true; }
            over[0] = true;
            c.unbindService(link[0]);
        } catch (RuntimeException e) { /* service absent ou refusé : on passe par l'ancienne voie */ }
        return false;
    }

    /** Ancienne voie : la réponse arrive dans PushReceiver. */
    private static void askBroadcast(Context c, Bundle ask) {
        c.sendBroadcast(new Intent("com.google.iid.TOKEN_REQUEST").setPackage("com.google.android.gms")
            .putExtras(ask).putExtra("kid", KID)
            .putExtra("app", PendingIntent.getBroadcast(c, 0, new Intent(), PendingIntent.FLAG_IMMUTABLE)));
    }

    private static void state(Context c, String s) { Config.prefs(c).edit().putString("push_state", s).apply(); }

    private static void save(final Context c, final Config conf, final String token) {
        new Thread(new Runnable() {
            @Override public void run() {
                try { subscribe(c, conf, token); } catch (Exception e) { state(c, "save:" + e.getClass().getSimpleName()); }
            }
        }).start();
    }

    /** La réponse des services Google : « 0:home-hub:adresse ». */
    static String token(String registration) {
        return registration != null && registration.startsWith(KID + ":") ? registration.substring(KID.length() + 1) : null;
    }

    static void subscribe(Context c, Config conf, String token) throws Exception {
        Api.call(c, conf, "widget_subscribe", new JSONObject().put("p_endpoint", "https://fcm.googleapis.com/fcm/send/" + token));
        SharedPreferences p = Config.prefs(c);
        p.edit().putString("push_key", p.getString("push_wanted", null)).putLong("push_at", System.currentTimeMillis()).putString("push_state", "ok").apply();
    }

    static boolean active(Context c) { return Config.prefs(c).getString("push_key", null) != null; }
}
