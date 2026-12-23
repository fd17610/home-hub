package fr.homehub.widget;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Reçoit l'adresse du widget, puis les réveils quand le fil change. */
public class PushReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, final Intent i) {
        final Context c = context.getApplicationContext();
        final Config conf = Config.load(c);
        if (conf == null || i.getAction() == null) return;
        final String token = Push.token(i.getStringExtra("registration_id"));
        final boolean registration = i.getAction().endsWith(".REGISTRATION");
        if (registration && token == null) {
            String error = i.getStringExtra("error");
            Config.prefs(c).edit().putString("push_state", (Config.prefs(c).getString("push_state", "") + " old:" + (error == null ? "format" : error))).apply();
            return;
        }
        if (!registration) Config.prefs(c).edit().putString("push_state", "received").apply();
        final PendingResult pending = goAsync();
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    if (registration) Push.subscribe(c, conf, token);
                    else Feed.fetch(c, conf);
                } catch (Exception e) { /* sans réseau, la mise à jour régulière prendra le relais */ }
                finally { if (pending != null) pending.finish(); }
            }
        }).start();
    }
}
