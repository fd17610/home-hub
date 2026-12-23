package fr.homehub.widget;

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

    static String call(Config conf, String function, JSONObject args) throws Exception {
        HttpURLConnection h = (HttpURLConnection) new URL(conf.api + "/rest/v1/rpc/" + function).openConnection();
        try {
            h.setConnectTimeout(8000); h.setReadTimeout(8000);
            h.setRequestMethod("POST"); h.setDoOutput(true);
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

    private static String read(InputStream in) throws IOException {
        if (in == null) return "";
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] b = new byte[4096];
        for (int n; (n = in.read(b)) > 0; ) out.write(b, 0, n);
        return out.toString("UTF-8");
    }
}
