package fr.homehub.widget;

import android.app.Activity;
import android.appwidget.AppWidgetManager;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.text.InputType;
import android.view.View;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import java.util.HashSet;
import java.util.Set;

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
                // Tout repart de zéro, sauf la liste des widgets posés.
                Set<String> ids = new HashSet<>(Config.prefs(ConfigActivity.this).getStringSet("ids", new HashSet<String>()));
                Config.prefs(ConfigActivity.this).edit().clear().putString("code", code).putStringSet("ids", ids).apply();
                if (!placing) info.setText("Code enregistré. Ajoute maintenant le widget : appui long sur l’écran d’accueil, Widgets, Home Hub Widget.");
                field.setText("");
                done(placing);
            }
        });
        box.addView(info); box.addView(field); box.addView(save);
        // Beaucoup de téléphones (Xiaomi surtout) bloquent les mises à jour tant que ce réglage n'est pas activé.
        TextView back = new TextView(this);
        back.setTextSize(16);
        back.setPadding(0, pad, 0, 0);
        back.setText("Pour que les messages arrivent quand le téléphone est en veille, active « Démarrage automatique » pour Home Hub Widget, et choisis « Aucune restriction » pour la batterie.");
        Button auto = new Button(this);
        auto.setText("Ouvrir les réglages de démarrage");
        auto.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { openBackgroundSettings(); } });
        Button details = new Button(this);
        details.setText("Ouvrir les réglages de batterie");
        details.setOnClickListener(new View.OnClickListener() { @Override public void onClick(View v) { openDetails(); } });
        box.addView(back); box.addView(auto); box.addView(details);
        ScrollView page = new ScrollView(this);
        page.addView(box);
        page.setFitsSystemWindows(true);
        setContentView(page);
    }

    private void openDetails() {
        startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)));
    }

    /** Écran « Démarrage automatique » de Xiaomi, sinon la fiche de l'application. */
    private void openBackgroundSettings() {
        try {
            startActivity(new Intent().setComponent(new ComponentName("com.miui.securitycenter", "com.miui.permcenter.autostart.AutoStartManagementActivity")));
        } catch (ActivityNotFoundException | SecurityException e) { openDetails(); }
    }

    private void done(boolean placing) {
        if (placing) HubWidget.remember(this, new int[] { widgetId }, true);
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
