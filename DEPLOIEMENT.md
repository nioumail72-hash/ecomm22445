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

## Brancher votre nom de domaine (ex. `frarancesallbiz.ci`)

1. Achetez le domaine chez un registraire. Pour un `.ci`, passez par un revendeur agréé NIC.CI ; pour un `.com`, Namecheap, OVH, etc.
2. Sur Railway (**Settings → Networking → Custom Domain**) ou Render (**Settings → Custom Domains**), ajoutez votre domaine. L'hébergeur vous indique un enregistrement **CNAME** à créer chez le registraire.
3. Le certificat HTTPS est généré automatiquement.
4. Mettez à jour la variable `PUBLIC_URL` avec la nouvelle adresse.

---

## Alertes WhatsApp à chaque commande

### Avec CallMeBot (gratuit, 2 minutes)
1. Enregistrez le numéro **+34 644 51 95 23** dans les contacts de **votre** téléphone. Vérifiez que ce numéro est toujours valable sur https://www.callmebot.com/blog/free-api-whatsapp-messages/.
2. Envoyez-lui sur WhatsApp le message : `I allow callmebot to send me messages`
3. Vous recevez en réponse une **apikey**, par exemple `123456`.
4. Renseignez `CALLMEBOT_PHONE` (votre numéro avec `+225`) et `CALLMEBOT_APIKEY` chez l'hébergeur, puis redéployez.
5. Dans l'admin, ouvrez **Réglages & paiement** et cliquez sur **Envoyer un message de test**.

Pour prévenir **plusieurs personnes**, chacune refait les étapes 1 à 3. Utilisez ensuite une seule variable :
`CALLMEBOT_RECIPIENTS=2250788008600:123456,2250575407540:654321`

Vous recevrez :
- à chaque nouvelle commande : client, adresse, articles, code promo, total, acompte Wave et lien direct vers la commande ;
- à chaque acompte Wave déclaré par un client : la référence de transaction à vérifier.

Si une alerte échoue, la commande est tout de même enregistrée. Vous pourrez la renvoyer depuis la fiche commande (bouton « Renvoyer »).

### Avec l'API officielle WhatsApp Cloud de Meta (plus robuste, plus long à configurer)
Il faut un compte Meta Business, un numéro dédié et, pour les messages envoyés en premier par l'entreprise, un **modèle de message approuvé** avec une variable `{{1}}`. Renseignez ensuite :
`META_WA_TOKEN`, `META_WA_PHONE_ID`, `META_WA_TO` (vos numéros), `META_WA_TEMPLATE` (nom du modèle) et `META_WA_LANG` (`fr`).

---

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
- Railway : utilisez les **backups** du volume (onglet du volume).
- VPS : planifiez une copie quotidienne de `data/`, par exemple avec `rsync` ou `rclone` vers Google Drive.
