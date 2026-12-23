package fr.homehub.widget;

import android.content.Context;
import android.graphics.Color;
import java.text.NumberFormat;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Date;
import java.util.List;
import java.util.Locale;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** Messages et dépenses du foyer, tels que reçus la dernière fois (du plus ancien au plus récent). */
final class Feed {
    static final class Entry {
        String id, name, text, amount; long at; int color; boolean mine;
    }

    static List<Entry> read(String json) {
        List<Entry> out = new ArrayList<>();
        if (json == null) return out;
        try {
            JSONObject o = new JSONObject(json);
            JSONArray a = o.optJSONArray("feed");
            for (int i = 0; a != null && i < a.length(); i++) {
                JSONObject x = a.getJSONObject(i);
                Entry e = new Entry();
                e.id = x.getString("id"); e.at = x.getLong("at"); e.text = x.getString("text");
                e.mine = !x.isNull("by") && x.getString("by").equals(o.optString("me"));
                e.name = x.isNull("name") ? "Compte commun" : x.getString("name");
                try { e.color = Color.parseColor(x.getString("color")); } catch (Exception bad) { e.color = 0xFF566660; }
                e.amount = x.isNull("amount") ? null : NumberFormat.getCurrencyInstance(Locale.FRANCE).format(x.getDouble("amount"));
                out.add(e);
            }
        } catch (JSONException e) { /* réponse illisible : on garde ce qui a pu être lu */ }
        return out;
    }

    /** « 13:25 » aujourd'hui, « hier », puis « 19 déc. ». */
    static String when(long at) {
        Calendar day = Calendar.getInstance();
        day.set(Calendar.HOUR_OF_DAY, 0); day.set(Calendar.MINUTE, 0); day.set(Calendar.SECOND, 0); day.set(Calendar.MILLISECOND, 0);
        if (at >= day.getTimeInMillis()) return new SimpleDateFormat("HH:mm", Locale.FRANCE).format(new Date(at));
        day.add(Calendar.DAY_OF_MONTH, -1);
        return at >= day.getTimeInMillis() ? "hier" : new SimpleDateFormat("d MMM", Locale.FRANCE).format(new Date(at));
    }

    /** À appeler hors de l'écran principal. Renvoie les données fraîches et les garde pour la prochaine ouverture. */
    static String fetch(Context c, Config conf) throws Exception {
        String json = Api.call(c, conf, "widget_form", new JSONObject());
        String key = new JSONObject(json).optString("push_key");
        boolean same = json.equals(Config.prefs(c).getString("form", null));
        Config.prefs(c).edit().putString("form", json).apply();
        if (!same) HubWidget.draw(c);
        Push.ensure(c, conf, key);
        return json;
    }
}
