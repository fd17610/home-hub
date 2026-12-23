package fr.homehub.widget;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import android.text.method.DigitsKeyListener;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowManager;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.CompoundButton;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.RadioButton;
import android.widget.RadioGroup;
import android.widget.TextView;
import android.widget.Toast;
import java.math.BigDecimal;
import java.text.NumberFormat;
import java.util.Locale;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/** La petite fenêtre du widget : montant, libellé, pour qui, et c'est ajouté. */
public class AddActivity extends Activity {
    private Config conf;
    private EditText amount, label;
    private TextView error;
    private Button save;
    private RadioGroup who;
    /** Gardé d'un essai à l'autre : une dépense renvoyée après une coupure n'est pas créée deux fois. */
    private String id = UUID.randomUUID().toString();

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        conf = Config.load(this);
        if (conf == null) { startActivity(new Intent(this, ConfigActivity.class)); finish(); return; }
        if (state != null) id = state.getString("id", id);
        setContentView(R.layout.add);
        getWindow().setLayout(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        getWindow().setGravity(Gravity.BOTTOM);
        getWindow().setSoftInputMode(WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE | WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE);
        amount = findViewById(R.id.amount); label = findViewById(R.id.label);
        error = findViewById(R.id.error); save = findViewById(R.id.save); who = findViewById(R.id.who);
        // Le clavier numérique d'Android refuse la virgule sans ce réglage.
        amount.setKeyListener(DigitsKeyListener.getInstance("0123456789.,"));
        amount.requestFocus();
        save.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) { send(); }
        });
        label.setOnEditorActionListener(new TextView.OnEditorActionListener() {
            @Override public boolean onEditorAction(TextView v, int action, KeyEvent e) {
                if (action != EditorInfo.IME_ACTION_DONE) return false;
                send(); return true;
            }
        });
        fill(Config.prefs(this).getString("form", null));
        refresh();
    }

    @Override protected void onSaveInstanceState(Bundle out) { super.onSaveInstanceState(out); out.putString("id", id); }

    @Override protected void onStop() { super.onStop(); if (conf != null) HubWidget.drawSoon(getApplicationContext()); }

    /** Montant tapé, ou null s'il n'est pas lisible. */
    static BigDecimal parse(String s) {
        try {
            BigDecimal v = new BigDecimal(s.trim().replace(',', '.'));
            return v.signum() > 0 && v.scale() <= 2 && v.compareTo(new BigDecimal(1000000)) < 0 ? v : null;
        } catch (NumberFormatException e) { return null; }
    }

    /** Personnes et libellés fréquents, tels que reçus la dernière fois. */
    private void fill(String json) {
        String chosen = chosen();
        who.removeAllViews();
        addChoice(getString(R.string.common), null, chosen == null);
        LinearLayout labels = findViewById(R.id.labels);
        labels.removeAllViews();
        try {
            JSONObject o = new JSONObject(json == null ? "{}" : json);
            JSONArray people = o.optJSONArray("people"), names = o.optJSONArray("labels");
            for (int i = 0; people != null && i < people.length(); i++) {
                JSONObject p = people.getJSONObject(i);
                boolean me = p.getString("id").equals(o.optString("me"));
                addChoice(me ? "Pour moi" : "Pour " + p.getString("name"), p.getString("id"), p.getString("id").equals(chosen));
            }
            for (int i = 0; names != null && i < names.length(); i++) {
                final String name = names.getString(i);
                Button b = new Button(this);
                style(b, R.drawable.button);
                b.setTextColor(getColor(R.color.ink)); b.setText(name);
                b.setOnClickListener(new View.OnClickListener() {
                    @Override public void onClick(View v) { label.setText(name); label.setSelection(name.length()); }
                });
                labels.addView(b, spaced());
            }
        } catch (JSONException e) { /* au pire, il reste « Commun » */ }
        findViewById(R.id.labels_box).setVisibility(labels.getChildCount() > 0 ? View.VISIBLE : View.GONE);
    }

    private void addChoice(String text, String person, boolean on) {
        RadioButton b = new RadioButton(this);
        b.setId(View.generateViewId());
        b.setButtonDrawable(null);
        style(b, R.drawable.choice);
        b.setTextColor(getColorStateList(R.color.choice_text)); b.setText(text); b.setTag(person);
        who.addView(b, new RadioGroup.LayoutParams(spaced()));
        if (on) who.check(b.getId());
    }

    private void style(TextView b, int background) {
        int x = dp(14);
        b.setBackgroundResource(background); b.setPadding(x, 0, x, 0); b.setMinWidth(0); b.setMinimumWidth(0);
        b.setAllCaps(false); b.setTextSize(15); b.setGravity(Gravity.CENTER); b.setStateListAnimator(null);
    }

    private LinearLayout.LayoutParams spaced() {
        LinearLayout.LayoutParams p = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, dp(44));
        p.setMarginEnd(dp(8));
        return p;
    }

    private int dp(int n) { return Math.round(n * getResources().getDisplayMetrics().density); }

    private String chosen() {
        CompoundButton b = who.findViewById(who.getCheckedRadioButtonId());
        return b == null ? null : (String) b.getTag();
    }

    private void refresh() {
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    final String before = Config.prefs(AddActivity.this).getString("form", null);
                    final String json = Feed.fetch(getApplicationContext(), conf);
                    if (json.equals(before)) return;
                    runOnUiThread(new Runnable() { @Override public void run() { if (!isDestroyed()) fill(json); } });
                } catch (Api.RefusedException e) {
                    say(e);
                } catch (Exception e) { /* sans réseau, on garde les derniers choix */ }
            }
        }).start();
    }

    private void send() {
        if (!save.isEnabled()) return;
        final BigDecimal value = parse(amount.getText().toString());
        if (value == null) { show("Indique un montant, par exemple 42,50."); amount.requestFocus(); return; }
        final String text = label.getText().toString().trim();
        final JSONObject args = new JSONObject();
        try {
            String person = chosen();
            args.put("p_id", id).put("p_amount", value.toPlainString()).put("p_description", text).put("p_for", person == null ? JSONObject.NULL : person);
        } catch (JSONException e) { return; }
        error.setVisibility(View.GONE);
        save.setEnabled(false); save.setText("Envoi…");
        new Thread(new Runnable() {
            @Override public void run() {
                try {
                    Api.call(getApplicationContext(), conf, "widget_add_expense", args);
                    runOnUiThread(new Runnable() {
                        @Override public void run() {
                            String sum = NumberFormat.getCurrencyInstance(Locale.FRANCE).format(value);
                            Toast.makeText(getApplicationContext(), (text.isEmpty() ? "" : text + ", ") + sum + " ajoutés", Toast.LENGTH_LONG).show();
                            finish();
                        }
                    });
                    try { Feed.fetch(getApplicationContext(), conf); } catch (Exception e) { /* le widget se mettra à jour plus tard */ }
                } catch (Exception e) { say(e); }
            }
        }).start();
    }

    private void say(final Exception e) {
        runOnUiThread(new Runnable() {
            @Override public void run() {
                if (isDestroyed()) return;
                save.setEnabled(true); save.setText(R.string.save);
                boolean refused = e instanceof Api.RefusedException;
                if (refused && ((Api.RefusedException) e).badCode) {
                    show("Le code du widget n’est plus valable. Crée-en un nouveau dans Home Hub, Réglages, puis touche ici pour le coller.");
                    error.setOnClickListener(new View.OnClickListener() {
                        @Override public void onClick(View v) { startActivity(new Intent(AddActivity.this, ConfigActivity.class)); finish(); }
                    });
                } else show(refused ? e.getMessage() : "Pas de connexion. Rien n’est perdu : réessaie dans un instant.");
            }
        });
    }

    private void show(String s) { error.setText(s); error.setVisibility(View.VISIBLE); }
}
