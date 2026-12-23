package fr.homehub.widget;

import android.content.Context;
import android.content.SharedPreferences;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import org.json.JSONObject;

/** Appelle une fonction de la base avec le jeton du widget. */
final class Api {
    /** Refus de la base, avec un message à montrer. */
    static final class RefusedException extends IOException {
        final boolean badCode;
        RefusedException(String message, boolean badCode) { super(message); this.badCode = badCode; }
    }

    static String call(Context c, Config conf, String function, JSONObject args) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(conf.api + "/rest/v1/rpc/" + function).openConnection();
        try {
            h.setConnectTimeout(8000); h.setReadTimeout(8000);
            h.setRequestMethod("POST"); h.setDoOutput(true);
            // Version et état technique du widget, sans donnée personnelle, pour comprendre une panne à distance.
            h.setRequestProperty("User-Agent", "HomeHubWidget/6 (" + state(c) + ")");
            h.setRequestProperty("apikey", conf.key);
            h.setRequestProperty("Content-Type", "application/json");
            h.getOutputStream().write(args.put("p_token", conf.token).toString().getBytes("UTF-8"));
            int status = h.getResponseCode();
            if (status >= 200 && status < 300) return read(h.getInputStream());
            if (status == 401 || status == 403) throw new RefusedException("Code expiré", true);
            String body = read(h.getErrorStream());
            if (status == 400 && body.startsWith("{")) throw new RefusedException(new JSONObject(body).optString("message", "Dépense refusée"), false);
            throw new IOException("HTTP " + status);
        } finally {
            h.disconnect();
        }
    }

    /** « widget=trouvés/retenus/résultat push=état ». */
    private static String state(Context c) {
        SharedPreferences p = Config.prefs(c);
        String s = "widget=" + p.getString("draw", "-") + " push=" + p.getString("push_state", "-");
        return s.replaceAll("[^A-Za-z0-9=/_:. -]", "");
    }

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[4096];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        return out.toString("UTF-8");
    }
}
