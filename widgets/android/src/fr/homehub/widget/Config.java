package fr.homehub.widget;

import android.content.Context;
import android.content.SharedPreferences;
import android.util.Base64;
import org.json.JSONObject;

/** Le code créé dans Home Hub > Réglages > Widget : adresses et jeton qui permet de lire le fil et d'y ajouter dépenses et messages. */
final class Config {
    final String api, key, token, app;

    private Config(String api, String key, String token, String app) {
        this.api = api; this.key = key; this.token = token; this.app = app;
    }

    static Config parse(String code) {
        try {
            String clean = code.replaceAll("\\s", "");
            JSONObject o = new JSONObject(new String(Base64.decode(clean, Base64.DEFAULT), "UTF-8"));
            Config c = new Config(o.getString("u"), o.getString("k"), o.getString("t"), o.getString("a"));
            return c.api.startsWith("https://") && c.app.startsWith("https://") ? c : null;
        } catch (Exception e) {
            return null;
        }
    }

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("home-hub", Context.MODE_PRIVATE); }

    static Config load(Context c) {
        String code = prefs(c).getString("code", null);
        return code == null ? null : parse(code);
    }
}
