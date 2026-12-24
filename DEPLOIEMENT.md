# Mettre la boutique FAB en ligne

Le site est une application **Node.js** qui stocke ses données (base SQLite et photos) dans un dossier. Votre hébergeur doit donc fournir un **disque persistant**. Sans lui, produits et commandes seraient effacés à chaque redéploiement.

Deux options simples, sans serveur à administrer : **Railway** (recommandé) ou **Render**. Comptez environ 5 à 10 $ par mois ; vérifiez les tarifs à jour sur leurs sites.

---

## Option A : Railway (recommandé, environ 10 minutes)

1. Créez un compte sur **https://railway.com** avec « Login with GitHub ».
2. Cliquez sur **New Project → Deploy from GitHub repo** et choisissez **`nioumail72-hash/ecomm`**.
   Railway détecte le `Dockerfile` et lance le premier déploiement.
3. **Ajoutez un volume** (indispensable) : faites un clic droit sur le service, puis **Attach Volume**, avec le chemin de montage **`/data`**.
4. Dans l'onglet **Variables**, ajoutez :

   | Variable | Valeur |
   |---|---|
   | `ADMIN_PASSWORD` | un mot de passe solide pour `/admin` |
   | `SESSION_SECRET` | une longue chaîne aléatoire (ex. tapez 40 caractères au hasard) |
   | `DATA_DIR` | `/data` |
   | `PUBLIC_URL` | l'adresse du site, ex. `https://fab-boutique.up.railway.app` |
   | `CALLMEBOT_PHONE` | votre numéro WhatsApp, ex. `+2250788008600` (voir plus bas) |
   | `CALLMEBOT_APIKEY` | la clé reçue de CallMeBot (voir plus bas) |

5. Dans **Settings → Networking**, cliquez sur **Generate Domain** pour obtenir une adresse publique en `…up.railway.app`.
6. Ouvrez l'adresse : la boutique s'affiche. L'admin est sur `/admin`.

Chaque `git push` sur la branche `main` redéploie automatiquement le site. Les données du volume `/data` sont conservées.

## Option B : Render

1. Créez un compte sur **https://render.com** avec GitHub.
2. Cliquez sur **New → Blueprint** et choisissez le dépôt `ecomm`. Le fichier `render.yaml` configure tout : disque persistant de 1 Go, route de santé et secret de session généré.
3. Render vous demande les variables `ADMIN_PASSWORD`, `PUBLIC_URL`, `CALLMEBOT_PHONE` et `CALLMEBOT_APIKEY` : renseignez-les.
4. Le disque persistant demande un plan payant (Starter).

## Option C : VPS (Contabo, OVH, Hostinger…)

```bash
git clone https://github.com/nioumail72-hash/ecomm && cd ecomm
npm ci --omit=dev
cp .env.example .env && nano .env      # ADMIN_PASSWORD, SESSION_SECRET, PUBLIC_URL…
npm i -g pm2 && pm2 start server.js --name fab && pm2 save && pm2 startup
```

Placez ensuite Nginx devant (proxy vers le port 3000) et activez le HTTPS avec Certbot.

---

## Sécuriser l'espace administrateur

1. **Adresse secrète** : ajoutez la variable `ADMIN_PATH`, par exemple `espace-fab-7k2x` (lettres, chiffres, tirets). L'admin est alors à `https://ecomm-production-b224c3fd.up.railway.app/espace-fab-7k2x/` et `/admin` affiche « page introuvable ». Ne partagez cette adresse qu'avec les personnes concernées.
2. **Super admin** : identifiant `admin` + `ADMIN_PASSWORD` (mot de passe long, uniquement connu de vous).
3. **Accès de la patronne (ou d'un employé)** : Admin › Utilisateurs › « Nouvel accès admin » (nom + numéro WhatsApp). Une invitation part sur WhatsApp ; à la première connexion, un **code à 6 chiffres** est envoyé par WhatsApp, puis la personne **crée son mot de passe**. En cas d'oubli : « Première connexion ou mot de passe oublié ? ».
4. **Réparateurs** — ils ont leur **espace séparé** `…/atelier/` (variable `REPAIR_PATH` pour changer l'adresse) et ne peuvent pas entrer dans l'admin : Admin › Utilisateurs › rôle « Réparateur », atelier (Abidjan, Bouaké ou tous) et case « alertes WhatsApp ». Chaque demande de réparation de son atelier lui arrive sur WhatsApp avec la fiche PDF ; dans son espace atelier, il ne voit que les réparations (son atelier + celles qui lui sont assignées) et peut mettre à jour le statut, le devis et les notes.
5. **Super CRM (patronne uniquement)** — `https://www.fabci.store/supercrm/` (variable `CRM_PATH`) : tableau de bord, SAV, partenaires, stock, caisse, dépenses, import Excel.
6. **Espace vendeuse** — `https://www.fabci.store/vente/` (variable `VENTE_PATH`) : SAV, retrouver un client, partenaires, caisse, point de caisse, ses propres dépenses, stock. Aucun onglet de la patronne (ni tableau de bord, ni marges, ni prix d'achat, ni dépenses des autres, ni corrections de stock). Les réparateurs restent sur `/atelier/`.
5. **Protections incluses** : codes valables 10 minutes (5 essais), blocage après plusieurs erreurs, mots de passe chiffrés (scrypt), sessions de 12 h, déconnexion de toutes les sessions au changement de mot de passe ou à la désactivation, **alerte WhatsApp à chaque connexion**.
Les codes WhatsApp nécessitent **Green-API** (variables `GREENAPI_*`).

## Lecture des listes de prix fournisseurs (photos)

L'outil « Prix fournisseurs » du CRM lit les photos de listes de prix avec Claude (Anthropic).

1. Créez une clé sur https://console.anthropic.com (Settings › API Keys) et ajoutez un peu de crédit.
2. Dans Railway › votre service › **Variables**, ajoutez `ANTHROPIC_API_KEY` = la clé. Ne la mettez jamais dans le code ni dans un fichier commité.
3. Redéployez. Coût indicatif : quelques centimes par photo.

Sans cette variable, la page affiche « Lecture automatique pas encore activée » et propose seulement l'import d'un fichier Excel (.xlsx, .xls) ou CSV, qui fonctionne sans clé.

## Vérification IMEI (réparations)

1. Sur **dash.imei.info**, créez un compte, ajoutez du crédit (« Add credits ») et copiez votre clé dans **API Manage**.
2. Chez l'hébergeur, ajoutez la variable `IMEIINFO_API_KEY` avec cette clé, puis redéployez.
3. Dans **Admin › Réglages › Vérification IMEI**, listez les services à proposer, un par ligne : `numéro | libellé` (numéros et prix dans la rubrique **Services** d'IMEI.info). Réglez le plafond de vérifications par jour.
4. Testez : Réparations › **Vérifier un IMEI** (ex. avec l'IMEI d'un téléphone de la boutique, `*#06#`).

Chaque vérification est facturée sur votre compte IMEI.info. Ne partagez jamais la clé (ni en capture d'écran) : en cas de doute, supprimez-la et générez-en une nouvelle.

## Brancher votre nom de domaine (ex. `frarancesallbiz.ci`)

1. Achetez le domaine chez un registraire. Pour un `.ci`, passez par un revendeur agréé NIC.CI ; pour un `.com`, Namecheap, OVH, etc.
2. Sur Railway (**Settings → Networking → Custom Domain**) ou Render (**Settings → Custom Domains**), ajoutez votre domaine. L'hébergeur vous indique un enregistrement **CNAME** à créer chez le registraire.
3. Le certificat HTTPS est généré automatiquement.
4. Mettez à jour la variable `PUBLIC_URL` avec la nouvelle adresse.

---

## Alertes WhatsApp à chaque commande

Vous recevez un message à chaque nouvelle commande (client, adresse, articles, code promo, total, acompte, lien vers la commande) et à chaque acompte Wave déclaré par un client.
Si l'envoi échoue, la commande est tout de même enregistrée. Le bouton « Renvoyer » de la fiche commande permet de relancer l'alerte.

Trois services sont possibles. Choisissez-en **un** et ajoutez ses variables chez l'hébergeur, puis redéployez. Ensuite, dans l'admin, ouvrez **Réglages & paiement** et cliquez sur **Envoyer un message de test**. En cas d'échec, le message d'erreur exact s'affiche.

### Option 1 : Green-API (recommandé, fiable)
Green-API envoie les messages depuis **un compte WhatsApp que vous reliez par QR code**, comme WhatsApp Web.

1. Créez un compte sur **https://green-api.com/en**, puis créez une **instance** (le plan « Developer » est gratuit).
2. Dans la console de l'instance, scannez le QR code depuis WhatsApp : **Paramètres → Appareils connectés → Connecter un appareil**.
   💡 Le mieux est d'utiliser **un numéro WhatsApp secondaire** (une 2e puce, ou WhatsApp Business sur un autre numéro) : ce numéro enverra les alertes à votre numéro principal.
3. Copiez depuis la console **idInstance**, **apiTokenInstance** et, s'il est affiché, **apiUrl**.
4. Variables à ajouter :

   | Variable | Exemple |
   |---|---|
   | `GREENAPI_ID_INSTANCE` | `7103123456` |
   | `GREENAPI_API_TOKEN` | `d75b3a66374942c5b3c019c698abc2067e151558acbd412345` |
   | `GREENAPI_TO` | `0788008600` (numéro qui **reçoit** les alertes ; plusieurs séparés par des virgules) |
   | `GREENAPI_URL` | l'**apiUrl** de la console, ex. `https://7103.api.greenapi.com` (sinon `https://api.green-api.com` par défaut) |

Le plan gratuit limite le nombre de contacts auxquels on peut écrire, ce qui suffit pour quelques numéros d'alerte. Vérifiez les conditions à jour sur leur site.

### Option 2 : CallMeBot (gratuit, mais parfois instable)
1. Sur **https://www.callmebot.com/blog/free-api-whatsapp-messages/**, récupérez le **numéro actuel du bot** (il change de temps en temps) et enregistrez-le dans vos contacts.
2. Depuis **votre** WhatsApp, envoyez-lui : `I allow callmebot to send me messages`
3. Attendez la réponse contenant votre **apikey**. Elle peut prendre quelques minutes ; si rien n'arrive, réessayez plus tard ou passez à Green-API.
4. Variables : `CALLMEBOT_PHONE` = **le numéro qui a envoyé le message** (ex. `+2250788008600` ; le format `07 88 00 86 00` est aussi accepté) et `CALLMEBOT_APIKEY` = la clé reçue.

Problèmes fréquents avec CallMeBot :
- **« APIKey is invalid »** : la clé ne correspond pas au numéro. Utilisez exactement le numéro qui a envoyé le message d'activation.
- **Le bot ne répond pas** : le service est saturé ou le numéro du bot a changé. Vérifiez le numéro sur leur page, ou utilisez Green-API.
- **« injoignable / délai dépassé »** : le service est momentanément indisponible.

### Option 3 : API officielle WhatsApp Cloud de Meta
Il faut un compte Meta Business, un numéro dédié et un **modèle de message approuvé** avec une variable `{{1}}`. Variables : `META_WA_TOKEN`, `META_WA_PHONE_ID`, `META_WA_TO`, `META_WA_TEMPLATE`, `META_WA_LANG` (`fr`).

### En plus : Telegram (pour le super admin, gratuit)
Les mêmes alertes (commandes, acomptes, réparations, connexions, avec les PDF) peuvent aussi partir sur Telegram, en parallèle de WhatsApp :
1. Dans Telegram, ouvrez **@BotFather**, envoyez `/newbot` et choisissez un nom : il vous donne un **token**.
2. Variable `TELEGRAM_BOT_TOKEN` = ce token, puis redéployez.
3. Ouvrez votre bot, appuyez sur **Démarrer** et envoyez-lui un message.
4. Admin › Réglages › **Trouver mon chat ID**, puis variable `TELEGRAM_CHAT_ID` = ce numéro (plusieurs : séparés par des virgules). Testez avec **Tester Telegram**.

Si plusieurs services sont configurés, l'ordre de priorité est Green-API, puis CallMeBot, puis Meta. `WHATSAPP_PROVIDER=greenapi|callmebot|meta` permet de forcer le choix.

---

## Être trouvé sur Google

1. Vérifiez que `PUBLIC_URL` vaut bien `https://www.fabci.store` dans Railway.
2. Ouvrez https://search.google.com/search-console, ajoutez la propriété **`https://www.fabci.store`** (méthode « Préfixe d'URL » ; validation par balise HTML ou par enregistrement TXT chez LWS).
3. Menu **Sitemaps** : envoyez `sitemap.xml`. Google découvre alors toutes les pages et tous les produits.
4. Créez (ou revendiquez) la fiche **Google Business Profile** de la boutique (adresse à Treichville, téléphone, horaires, photos) avec le lien du site : c'est ce qui fait apparaître FAB sur Google Maps et dans « réparation téléphone Abidjan ».
5. Remplissez bien les descriptions des produits dans l'admin : elles servent de texte pour Google.

L'indexation prend en général quelques jours à quelques semaines.

## Avant d'annoncer le site : checklist

- [ ] `ADMIN_PASSWORD` est défini : le bandeau jaune « mot de passe par défaut » a disparu de l'admin.
- [ ] Le volume ou disque persistant est bien monté. Pour le vérifier : ajoutez un produit, redéployez, et contrôlez que le produit est toujours là.
- [ ] Dans **Réglages** : numéro Wave, lien Wave Business, WhatsApp, téléphones, adresse et frais de livraison.
- [ ] Les produits de démonstration ont été supprimés ou remplacés par vos vrais produits et photos.
- [ ] Les codes promo sont vérifiés : le code de démo `FAB10` est actif par défaut.
- [ ] L'alerte WhatsApp de test a bien été reçue.
- [ ] Une commande test a été passée de bout en bout, puis annulée depuis l'admin.

## Sauvegardes

Toute la boutique tient dans le dossier de données : `boutique.db` et `uploads/`.
- Le plus simple : **Admin › Utilisateurs › Télécharger la sauvegarde** (super admin). Le ZIP contient `boutique.db` et les photos. Pour déménager : installez le site sur le nouvel hébergeur, connectez-vous en super admin, puis **Admin › Utilisateurs › Restaurer une sauvegarde** et choisissez le ZIP. Le fichier est vérifié, puis toutes les données sont remplacées sans redémarrage ; une copie de l'ancienne base reste dans `DATA_DIR/sauvegardes` (3 dernières).
- Railway : utilisez les **backups** du volume (onglet du volume).
- VPS : planifiez une copie quotidienne de `data/`, par exemple avec `rsync` ou `rclone` vers Google Drive.
