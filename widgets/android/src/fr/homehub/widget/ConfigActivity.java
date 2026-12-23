package fr.homehub.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.Intent;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;

/** Un seul écran : coller le code du widget. */
public class ConfigActivity extends Activity {
    private int widgetId;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        widgetId = getIntent().getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
        final boolean placing = widgetId != AppWidgetManager.INVALID_APPWIDGET_ID;
        // Retour sans valider : Android n'ajoute pas le widget.
        if (placing) setResult(RESULT_CANCELED, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
        final boolean known = Config.load(this) != null;

        int pad = Math.round(20 * getResources().getDisplayMetrics().density);
        LinearLayout box = new LinearLayout(this);
        box.setOrientation(LinearLayout.VERTICAL);
        box.setPadding(pad, pad, pad, pad);
        final TextView info = new TextView(this);
        info.setTextSize(16);
        info.setText(known
            ? "Le widget est déjà relié. " + (Push.active(this) ? "Les messages y arrivent aussitôt." : "Les messages y arrivent toutes les 15 minutes environ.") + "\n\nColle un nouveau code pour le remplacer, ou laisse le champ vide pour garder l’actuel."
            : "Dans Home Hub, ouvre Réglages > Widget, crée le code et copie-le. Colle-le ensuite ici.");
        final EditText field = new EditText(this);
        field.setHint("Code du widget");
        field.setMaxLines(4);
        field.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_FLAG_MULTI_LINE | InputType.TYPE_TEXT_FLAG_NO_SUGGESTIONS);
        Button save = new Button(this);
        save.setText("Enregistrer");
        save.setOnClickListener(new View.OnClickListener() {
            @Override public void onClick(View v) {
                String code = field.getText().toString().trim();
                if (code.isEmpty() && known) { done(placing); return; }
                if (Config.parse(code) == null) {
                    info.setText("Ce code est illisible. Copie-le en entier depuis Réglages > Widget.");
                    return;
                }
                Config.prefs(ConfigActivity.this).edit().clear().putString("code", code).apply();
                if (!placing) info.setText("Code enregistré. Ajoute maintenant le widget : appui long sur l’écran d’accueil, Widgets, Home Hub Widget.");
                field.setText("");
                done(placing);
            }
        });
        box.addView(info); box.addView(field); box.addView(save);
        setContentView(box);
    }

    private void done(boolean placing) {
        HubWidget.draw(this);
        final Config conf = Config.load(this);
        final android.content.Context app = getApplicationContext();
        if (conf != null) new Thread(new Runnable() {
            @Override public void run() { try { Feed.fetch(app, conf); } catch (Exception e) { /* prochaine mise à jour */ } }
        }).start();
        if (placing) {
            setResult(RESULT_OK, new Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId));
            finish();
        }
    }
}
