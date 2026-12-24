# Home Hub

Application web du foyer : compte commun réparti selon les revenus, dépenses, remboursements, liste de courses, planning des repas, recettes, frigo et cartes de fidélité. Elle s'installe sur le téléphone et fonctionne sans réseau.

## Comment les calculs sont faits

- **Part de chacun** : revenu du mois divisé par le total des revenus. Un revenu vaut pour son mois et les suivants, jusqu'à la prochaine modification. Les mois précédents ne changent jamais.
- **Compte commun** (facultatif, à activer dans Réglages) : montant mensuel × part de chacun, plus les achats individuels payés avec ce compte, moins les versements déjà faits.
- **Remboursements** : ce que chacun a payé de sa poche pour le commun, moins sa part, plus ou moins les avances. Les achats payés par le compte commun n'entrent pas dans ce calcul.
- Tout est calculé en centimes, sans perte d'arrondi.

## Saisie rapide, fil et dépenses récurrentes

- **Saisie rapide** : `leclerc 42,50`, `resto 30 pour chloé`, `hier essence 60`. La catégorie vient des achats précédents. Règles dans `src/lib/quick.ts`.
- **Fil** : messages et dépenses du foyer au même endroit. Un texte qui ressemble à une dépense est proposé comme telle.
- **Dépenses récurrentes** : ajoutées chaque matin par la base (`run_recurring`, tâche pg_cron). Un mois clôturé est passé.
- **Notifications** : la base appelle la fonction `notifier` à chaque message ou dépense ; à activer sur chaque téléphone.

## Repas, recettes et frigo

- **Recettes** : un ingrédient par ligne (`200 g de farine`, `3 œufs`, `sel`). Les quantités suivent le nombre de personnes.
- **Import par lien** : la fonction Supabase `recette` lit la page (données schema.org/Recipe) et remplit le formulaire. Elle se déploie sans vérification JWT, car elle demande elle-même à la base si la personne appartient à un foyer. Sur Android, « Partager > Home Hub » envoie le lien directement.
- **Planning** : midi et soir, avec une recette ou un texte libre. « Créer la liste de courses » additionne les ingrédients, retire les réserves et ce qui est déjà dans la liste, puis montre le résultat avant de l'ajouter.
- **Frigo** : frigo, congélateur et placard, avec quantités et dates. « C'est cuisiné » retire les ingrédients du repas ; la fin des courses propose d'y ranger les achats. Chaque heure, `notify_expiring` prévient les foyers dont c'est l'heure d'alerte (la veille à 18 h par défaut, à changer dans Réglages).
- **Idées de repas** : dans Frigo et à l'ajout d'un repas. Les recettes du carnet et celles proposées par l'application (`src/lib/baseRecipes.ts`) sont classées selon les réserves, en commençant par ce qui périme.
- Règles dans `src/lib/kitchen.ts`.

## Mise en ligne

1. **Supabase** (fait) : projet « Home Hub » à Paris, créé avec les fichiers de `supabase/migrations`, dans l'ordre. La fonction `supabase/functions/notifier` envoie les notifications ; elle se déploie sans vérification JWT, car elle contrôle elle-même un secret connu de la base seule. Au premier déploiement, l'appeler une fois avec `{"setup": true}` et ce secret pour créer les clés d'envoi.
2. **Connexion à la base** (fait) : `.env.production` contient l'adresse du projet et la clé *publishable*, publiques par nature.
3. **GitHub Pages** : dans *Settings > Pages*, choisir *GitHub Actions* comme source. Chaque envoi sur `main` lance les tests puis met l'application en ligne. Le dépôt doit rester public avec un compte GitHub gratuit.
4. **Supabase > Authentication > URL Configuration** : mettre `https://fd17610.github.io/home-hub/` dans *Site URL* et *Redirect URLs*.
5. Ouvrir l'adresse sur chaque téléphone, puis menu de Chrome > Ajouter à l'écran d'accueil > Installer.
6. La première personne crée son compte avec l'adresse e-mail utilisée pour Supabase, puis le foyer. Sans service d'envoi d'e-mails ajouté au projet, Supabase n'écrit qu'aux membres de son équipe : pour les autres personnes, créer le compte dans *Authentication > Users > Add user* avec *Auto Confirm User*. Elles se connectent puis rejoignent le foyer avec le code affiché dans Réglages.
7. Quand tout le monde est inscrit, désactiver *Allow new users to sign up* dans Supabase.

Sans les deux variables, l'application s'ouvre en démonstration avec des données fictives.

## Reprendre les données Google Sheets

Ajouter `apps-script/ExportBudget.gs` au projet Apps Script, exécuter `exporterBudget`, télécharger le fichier obtenu, puis Réglages > Importer. L'import peut être relancé sans créer de doublons. L'ancien code est conservé dans `apps-script/ancien`, sans sa clé API.

## Widget Android

Il montre les derniers échanges et ouvre deux petites fenêtres : ajouter un paiement, écrire dans le fil. La base le réveille à chaque changement par les services Google du téléphone (Web Push, table `widget_push`), avec une mise à jour toutes les 15 minutes environ en secours. Il utilise les fonctions `widget_form`, `widget_subscribe`, `widget_add_expense` et `widget_send_message`. L'application propose le fichier `home-hub-widget.apk` dans Réglages > Widget. Son code est dans `widgets/android` et se compile avec `build.sh`. La clé de signature n'est pas dans ce dépôt.

## Développement

```
npm install
npm run dev      # démonstration, ou base réelle avec un fichier .env.local (voir .env.example)
npm test         # calculs, synchronisation, règles d'accès sur un vrai Postgres
npm run build
```

## Sécurité

Chaque table est protégée par des règles d'accès (RLS) : seules les personnes du foyer lisent et modifient ses données. Le widget utilise un jeton remplaçable, qui permet seulement de lire un résumé et les 30 derniers éléments du fil, et d'ajouter une dépense ou un message au nom de son propriétaire, dont la base ne garde que l'empreinte. Ne jamais mettre la clé `service_role` ou `secret` de Supabase dans ce dépôt.
