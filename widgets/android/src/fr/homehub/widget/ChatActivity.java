package fr.homehub.widget;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.List;
import java.util.UUID;
import org.json.JSONException;
import org.json.JSONObject;

/** Le fil dans une petite fenêtre : lire les derniers échanges et répondre. */
public class ChatActivity extends Activity {
    private static final int EVERY = 5000;
    private final Handler clock = new Handler(Looper.getMainLooper());
    private final Runnable tick = new Runnable() { @Override public void run() { refresh(); } };
    private Config conf;
    private EditText body;
    private View send;
    private TextView error;
    private String shown;
    private boolean visible, busy, again;
    /** Gardé d'un essai à l'autre : un message renvoyé après une coupure n'est pas doublé. */
    private String id = UUID.randomUUID().toString();

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        conf = Config.load(this);
        if (conf == null) { startActivity(new Intent(this, ConfigActivity.class)); finish(); return; }
        if (state != null) id = state.getString("id", id);
        setContentView(R.layout.chat);
        getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        getWindow().setGravity(Gravity.BOTTOM);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        body = findViewById(R.id.body); send = findViewById(R.id.send); error = findViewById(R.id.error);
        body.requestFocus();
        send.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { send(); } });
        findViewById(R.id.open).setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(conf.app + "#fil"))); finish(); }
                catch (android.content.ActivityNotFoundException e) { show("Aucun navigateur n’est installé sur ce téléphone."); }
            }
        });
        // Le clavier réduit la fenêtre : on reste sur les derniers messages.
        findViewById(R.id.scroll).addOnLayoutChangeListener(new View.OnLayoutChangeListener() {
            @Override public void onLayoutChange(View v, int l, int t, int r, int b, int ol, int ot, int or, int ob) { if (b - t != ob - ot) toEnd(); }
        });
        fill(Config.prefs(this).getString("form", null));
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); out.putString("id", id); }
    @Override protected void onStart() { super.onStart(); if (conf != null) { visible = true; refresh(); } }
    @Override protected void onStop() { super.onStop(); visible = false; clock.removeCallbacks(tick); if (conf != null) HubWidget.drawSoon(getApplicationContext()); }

    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    private void toEnd() {
        final ScrollView s = findViewById(R.id.scroll);
        s.post(new Runnable() { @Override public void run() { s.scrollTo(0, s.getChildAt(0).getHeight()); } });
    }

    private void fill(String json) {
        List<Feed.Entry> feed = Feed.read(json);
        if (json != null && json.equals(shown)) return;
        shown = json;
        LinearLayout list = findViewById(R.id.list);
        list.removeAllViews();
        if (feed.isEmpty()) {
            TextView t = text(getString(R.string.empty), 15, R.color.muted);
            t.setGravity(Gravity.CENTER);
            list.addView(t, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, dp(120)));
        }
        for (Feed.Entry e : feed) list.addView(e.amount == null ? bubble(e) : payment(e));
        toEnd();
    }

    private TextView text(String s, int size, int color) {
        TextView t = new TextView(this);
        t.setText(s); t.setTextSize(size); t.setTextColor(getColor(color));
        return t;
    }

    private View bubble(Feed.Entry e) {
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setBackgroundResource(e.mine ? R.drawable.button_main : R.drawable.button);
        box.setPadding(dp(13), dp(8), dp(13), dp(8));
        box.addView(text((e.mine ? "" : e.name + ", ") + Feed.when(e.at), 12, e.mine ? R.color.on_brand : R.color.muted));
        box.addView(text(e.text, 16, e.mine ? R.color.on_brand : R.color.ink));
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        p.gravity = e.mine ? Gravity.END : Gravity.START;
        p.setMargins(e.mine ? dp(48) : 0, dp(4), e.mine ? 0 : dp(48), dp(4));
        box.setLayoutParams(p);
        return box;
    }

    /** Une dépense, sur une ligne discrète au milieu des messages. */
    private View payment(Feed.Entry e) {
        LinearLayout row = new LinearLayout(this);
        row.setPadding(dp(4), dp(7), dp(4), dp(7));
        TextView left = text(e.text + ", " + (e.mine ? "moi" : e.name) + ", " + Feed.when(e.at), 14, R.color.muted);
        TextView right = text(e.amount, 14, R.color.ink);
        right.setPadding(dp(10), 0, 0, 0);
        row.addView(left, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        row.addView(right);
        return row;
    }

    private void refresh() {
        clock.removeCallbacks(tick);
        if (busy) { again = true; return; }
        busy = true;
        new Thread(new Runnable() {
            @Override public void run() {
                String json = null; Exception failed = null;
                try { json = Feed.fetch(getApplicationContext(), conf); } catch (Exception e) { failed = e; }
                final String got = json; final Exception why = failed;
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        busy = false;
                        if (isDestroyed()) return;
                        if (got != null) fill(got);
                        if (why instanceof Api.RefusedException) { say(why); return; }
                        if (visible) clock.postDelayed(tick, again ? 0 : EVERY);
                        again = false;
                    }
                });
            }
        }).start();
    }

    private void send() {
        final String text = body.getText().toString().trim();
        if (text.isEmpty() || !send.isEnabled()) return;
        final JSONObject args = new JSONObject();
        try { args.put("p_id", id).put("p_body", text); } catch (JSONException e) { return; }
        send.setEnabled(false); send.setAlpha(.5f); error.setVisibility(View.GONE);
        new Thread(new Runnable() {
            @Override public void run() {
                Exception failed = null;
                try { Api.call(getApplicationContext(), conf, "widget_send_message", args); } catch (Exception e) { failed = e; }
                final Exception why = failed;
                runOnUiThread(new Runnable() {
                    @Override public void run() {
                        if (isDestroyed()) return;
                        send.setEnabled(true); send.setAlpha(1);
                        if (why != null) { say(why); return; }
                        id = UUID.randomUUID().toString();
                        // Ce qui a été tapé pendant l'envoi est gardé.
                        if (body.getText().toString().trim().equals(text)) body.setText("");
                        refresh();
                    }
                });
            }
        }).start();
    }

    private void say(Exception e) {
        if (e instanceof Api.RefusedException && ((Api.RefusedException) e).badCode) {
            show("Le code du widget n’est plus valable. Crée-en un nouveau dans Home Hub, Réglages, puis touche ici pour le coller.");
            error.setOnClickListener(new View.OnClickListener() {
                @Override public void onClick(View v) { startActivity(new Intent(ChatActivity.this, ConfigActivity.class)); finish(); }
            });
        } else show(e instanceof Api.RefusedException ? e.getMessage() : "Pas de connexion. Ton message est toujours là : réessaie dans un instant.");
    }

    private void show(String s) { error.setText(s); error.setVisibility(View.VISIBLE); }
}
