# FB – Frarnc's All Biz · Boutique en ligne

Site e-commerce complet (boutique + panier + suivi de commande + back-office) inspiré des maquettes Google Stitch, aux couleurs de la marque : **jaune, blanc, noir et bleu**.

- **Node.js + Express** pour le serveur et l'API
- **SQLite** intégré à Node.js (`node:sqlite`) pour la base de données : un simple fichier, aucun module natif à compiler
- **Tailwind CSS** compilé localement (`public/assets/css/tailwind.css`), HTML et JavaScript sans framework

## Fonctionnalités

**Boutique**
- Intro animée du logo FAB (lettres + éclair), une fois par session. Ajoutez `?intro=1` à l'URL pour la revoir.
- Accueil : hero avec compte à rebours, rayons, meilleures catégories, Deals du jour, nouveautés, sections thématiques
- Catalogue avec recherche, filtres (catégorie, prix, promo, stock) et tri ; produits affichés **par prix croissant** par défaut (les ruptures de stock en dernier)
- Fiche produit : galerie, caractéristiques, stock, produits similaires, bouton de commande WhatsApp
- Panier et commande en 3 étapes : récapitulatif, livraison (Abidjan / retrait / intérieur), paiement
- Page de suivi de commande (référence + téléphone)
- Responsive, avec barre de navigation en bas de l'écran sur mobile et bouton WhatsApp flottant

**Paiement (règles métier)**
- Toutes les commandes sont **payées à la livraison**.
- Si le client commande **plus de 10 articles**, un **acompte via Wave** est exigé (30 % du total par défaut). Le client envoie l'acompte au numéro Wave de la boutique et saisit la référence de la transaction, au moment de la commande ou plus tard depuis la page de suivi. L'admin vérifie le paiement dans Wave Business, puis clique sur « Valider l'acompte » : la commande passe alors en « Confirmée ».
- Le seuil (10), le pourcentage (30 %), le numéro Wave et le lien de paiement Wave se modifient dans **Admin › Réglages & paiement**.
- Le serveur recalcule toujours les prix, vérifie le stock et décrémente le stock à la commande. L'annulation d'une commande remet les articles en stock.

**Catalogue Xiaomi**
- 103 produits (smartphones Xiaomi / Redmi / POCO, tablettes, objets connectés, TV & Box TV, caméras, accessoires, maison, style de vie) issus du catalogue fourni par Xiaomi à la boutique : `catalog/xiaomi.json` (prix déjà majorés de 5 000 FCFA) et photos optimisées en WebP dans `public/assets/products/`
- Importé automatiquement une seule fois au démarrage (les produits déjà présents ne sont pas touchés)
- Catégorie « iPhone & Apple » : 12 produits (AirPods, Apple Watch, iPhone 17 / Air / 17 Pro) dans `catalog/apple.json`, prix +5 000 FCFA, importés **masqués** : ajoutez une photo puis cochez « En ligne » dans l'admin
- Fiche produit : choix de la couleur (même prix, indiquée sur la commande, le reçu et le PDF), capacités affichées avec le prix de la version de base, fiche technique repliable

**Réparation de smartphones (`/reparation`)**
- Parcours en 4 étapes : téléphone (14 marques, environ 190 modèles + « autre ») → panne (14 problèmes types + description libre) → animation « éclair » de vérification → rendez-vous (atelier, date, créneau) → confirmation
- Vue 3D du téléphone : vraie photo animée pour les modèles du catalogue (Xiaomi / Redmi / POCO), sinon maquette 3D tournante avec le bloc photo propre à la marque
- Tecno, itel et Infinix non pris en charge (SAV officiel des marques) : refus clair côté client et côté serveur
- Créneaux calculés selon les horaires, les jours d'ouverture et la capacité par créneau (réglables dans l'admin), sans double réservation
- Reçu PDF de réservation pour le client (télécharger, partager, WhatsApp, ajout à l'agenda .ics) ; fiche atelier PDF et alerte WhatsApp pour la boutique
- Admin › Réparations : rendez-vous à venir / du jour, statuts (diagnostic, réparation, prêt…), devis, déplacement du RDV, notes
- Admin › Réparations › **Modèles & photos** : ajout / masquage de marques et de modèles, une photo par modèle (glisser-déposer, envoi ou URL) affichée en 3D sur la page Réparation ; sans photo, maquette 3D aux couleurs de la marque
- **Photos du téléphone** : le client peut joindre jusqu'à 3 photos des dégâts, compressées dans son navigateur (JPEG 1280 px, environ 100 à 400 Ko) ; stockées hors du dossier public (`data/repair-photos/`), visibles dans l'admin / l'atelier et en page 2 de la fiche PDF
- **Vérification IMEI** (IMEI.info) : champ IMEI facultatif pour le client (contrôle des 15 chiffres), vérification depuis la fiche réparation ou l'outil « Vérifier un IMEI » (modèle exact, liste noire… selon le service), résultat enregistré sur la réparation, plafond quotidien réglable ; IMEI indiqué sur l'alerte WhatsApp et la fiche PDF

**Vente flash, capacités, paiement par tranche (retours de la patronne)**
- Admin › Vente flash : titre, début / fin, produits et prix flash ; le site affiche automatiquement la section « Vente flash », les badges FLASH et les comptes à rebours pendant la période, puis les masque
- Capacités RAM + stockage avec un prix chacune (ex. 8/256 = 215 000, 8/512 = 245 000) : choix sur la fiche produit, « Dès … » sur les cartes, capacité indiquée sur la commande et les PDF ; import CSV : colonne `capacites` (« 6/128=143000 | 8/256=163000 »)
- Paiement par tranche : option dans le panier (acompte indicatif de 30 %, réglable), mention sur les fiches produits et dans l'aide, signalé dans l'admin, l'alerte WhatsApp et le PDF
- Sous-catégories (Tablettes › Tablette éducative / Tablette professionnelle) ; « À la une » alimente la bannière animée de l'accueil
- Modèle de fiche technique (écran, processeur, RAM, stockage, photo, batterie…) insérable en un clic dans le formulaire produit

**Accès administrateurs sécurisés**
- Super admin (identifiant « admin » + `ADMIN_PASSWORD`) et comptes nominatifs (Admin › Utilisateurs) : invitation WhatsApp, première connexion par code à 6 chiffres envoyé par WhatsApp (Green-API), création obligatoire du mot de passe, « mot de passe oublié » par code
- Rôle **Réparateur** : espace séparé `/atelier/` (variable `REPAIR_PATH`), sans accès à l'admin, limité aux réparations (filtré sur son atelier + réparations qui lui sont assignées) ; chaque nouvelle demande de son atelier et la fiche PDF lui sont envoyées sur WhatsApp ; l'admin peut assigner une réparation à un réparateur (alerte + PDF), un réparateur peut se l'attribuer
- Adresse secrète de l'admin (`ADMIN_PATH`), alerte WhatsApp à chaque connexion, limitation des tentatives, mots de passe chiffrés (scrypt), en-têtes de sécurité

**Codes promo**
- Remise en pourcentage (avec plafond éventuel) ou en montant fixe
- Conditions : achat minimum, dates de début et de fin, nombre maximum d'utilisations
- Le client saisit le code dans le panier et voit la remise s'appliquer en direct ; le serveur revérifie le code au moment de la commande
- Suivi dans l'admin : nombre d'utilisations et total des remises accordées. Une commande annulée libère l'utilisation du code.
- Code de démonstration : `FAB10` (-10 % dès 20 000 CFA, remise plafonnée à 50 000 CFA)

**Alertes WhatsApp**
- Un message WhatsApp est envoyé au propriétaire à chaque nouvelle commande (client, adresse, articles, total, code promo, acompte, lien vers la commande) et à chaque acompte Wave déclaré par un client
- Envoi via Green-API (recommandé), CallMeBot (gratuit) ou l'API officielle WhatsApp Cloud de Meta ; configuration dans [DEPLOIEMENT.md](DEPLOIEMENT.md)
- **Récapitulatif PDF** de la commande (bon de commande / livraison avec logo, articles, totaux, acompte, zones de signature) : lien sécurisé dans chaque alerte, et fichier PDF joint directement dans WhatsApp avec Green-API
- Bouton « Envoyer un message de test » dans les réglages, bouton « Renvoyer » sur chaque commande
- Sur la page de confirmation, le client peut aussi envoyer sa commande sur le WhatsApp de la boutique en un clic

**Reçu client**
- Après chaque commande, le client peut **télécharger son reçu PDF**, le **partager** (menu de partage du téléphone, fichier PDF joint : WhatsApp, e-mail, etc.) ou l'envoyer sur **WhatsApp** en un clic. Le reçu est aussi disponible depuis la page de suivi.

**Référencement Google (SEO)**
- Adresses produit propres : `/produit/<nom-du-produit>` (les anciens liens `?slug=` redirigent en 301)
- Titre, description, lien canonique, aperçu de partage (WhatsApp, Facebook…) générés côté serveur pour chaque page, catégorie et produit (prix en FCFA, disponibilité)
- Données structurées schema.org : boutique locale (adresse, téléphone, zone desservie), produit + prix + stock, fil d'Ariane, service de réparation, recherche du site
- `/sitemap.xml` (pages, catégories, produits avec photo) et `/robots.txt` ; panier, commande, recherches et API non indexés
- L'adresse technique `*.up.railway.app` redirige vers le nom de domaine (`PUBLIC_URL`)

**Flocons de neige ❄️**
- Animation légère de flocons cristallins et paillettes dorées, du 1er décembre au 6 janvier (Réglages › Boutique : automatique / toujours / désactivé)
- Chaque visiteur peut les masquer (bouton ❄ en bas à gauche) ; coupée automatiquement si l'appareil demande moins d'animations

**Import de catalogue**
- Admin › Importer des produits : fichier CSV (Excel / Google Sheets) avec modèle téléchargeable, aperçu avant import, **majoration automatique** (5 000 FCFA par défaut) ajoutée au prix fournisseur, création automatique des catégories, mise à jour par référence ou remplacement complet du catalogue
- Ajustement de prix en masse (par catégorie ou sur tout le catalogue)

**Back-office (`/admin`)**
- **Tableau de bord de la patronne** : chiffre d'affaires par activité (SAV particuliers, SAV partenaires, ventes boutique, ventes site), bénéfice net, dépenses, « reste », comparaison avec la période précédente, CA des 12 dernières semaines, jour par jour, classements (produits les plus vendus, modèles les plus réparés, pannes, pièces, réparations les plus chères), dépenses par catégorie, activité de l'équipe, points à surveiller, journal d'activité, export Excel (CSV) et impression
- **Ajout et modification de produits** : photos par glisser-déposer (ou URL), image principale et ordre des photos, prix barré avec remise calculée, stock, badge, Deal du jour / Nouveauté / en ligne, aperçu en direct de la carte produit, duplication
- Commandes : filtres par statut, recherche, détail, changement de statut, validation ou refus de l'acompte Wave, appel ou message WhatsApp au client
- Gestion des catégories
- Réglages : paiement, frais et modes de livraison (Retrait en agence et Intérieur du pays activables, désactivés par défaut), coordonnées, bandeau, bannière
- Bouton « Voir le PDF » / téléchargement sur chaque commande
- **Suppression des commandes et réparations de test** (super admin uniquement) : cases à cocher dans les listes (ou bouton 🗑 dans la fiche), articles remis en stock et code promo libéré pour les commandes non annulées, photos effacées pour les réparations

**Super CRM (`/supercrm/`, variable `CRM_PATH`)** — réservé à la patronne (super admin / admin) ; le back-office garde la boutique en ligne et un raccourci « Super CRM ».

**Espace vendeuse (`/vente/`, variable `VENTE_PATH`)** — même application en mode « vente » : uniquement SAV, recherche client, partenaires, caisse, point de caisse, ses dépenses et le stock. La vendeuse est renvoyée ici depuis `/supercrm/` ou le back-office, la patronne est renvoyée vers `/supercrm/`, le réparateur reste sur `/atelier/`. Côté serveur : prix d'achat, bénéfices, dépenses des autres, corrections/modifications de pièces et partenaires (réparateur) sont refusés.

**Applications installables (PWA)** — la boutique, le Super CRM, l'espace vendeuse, l'atelier et l'admin s'installent chacun comme une application (icône FAB, fenêtre à part) sur ordinateur (Chrome / Edge), Android (Chrome) et iPhone (Safari › Partager › Sur l'écran d'accueil). Bouton « Installer l'application » dans le menu et sur l'écran de connexion. Le service worker ne garde aucune donnée en cache : il affiche seulement une page « Pas de connexion » hors ligne.

**Prix fournisseurs (patronne, `#fournisseurs`)** — la patronne envoie la photo ou la capture WhatsApp d'une liste de prix (jusqu'à 5 photos). Claude lit les téléphones, variantes et prix, les rapproche des produits existants, puis elle choisit ligne par ligne : mettre à jour le prix d'achat, le prix de vente et le stock d'un produit, ou créer un nouveau produit (créé masqué par défaut). Rien n'est enregistré sans sa confirmation. La lecture des photos nécessite la variable `ANTHROPIC_API_KEY` ; sans clé, elle importe le fichier **Excel (.xlsx, .xls) ou CSV** de la liste (colonnes modèle + prix détectées automatiquement, ainsi que marque, capacité, quantité, prix de gros/détail).

**Tableau de bord** — le **bénéfice** (ventes − prix d'achat des articles et des pièces) est affiché en premier à côté du chiffre d'affaires ; le **bénéfice net** (bénéfice − dépenses) apparaît dès que des dépenses sont saisies. Un avertissement signale les ventes sans prix d'achat.

**Retrouver un client** (Super CRM et atelier) — une seule recherche par n° de réservation (`REP-…`), de dépôt (`SAV-…`, `PAR-…`, `DEP-…`), de commande du site (`FAB-…`, boutique seulement), nom, téléphone (quel que soit le format) ou IMEI. Bouton « Client arrivé » pour un RDV pris en ligne (passe en diagnostic) et « Remettre au client » pour une commande du site retirée en boutique (le reste encaissé va dans le point de caisse). Dans les dépôts, la marque se choisit dans la liste ou se saisit librement (« Autre marque… »).
- Rôles : super admin, admin, réparateur, **vendeuse** (dépôts SAV, partenaires, caisse, dépenses, stock — sans accès aux chiffres globaux)
- **Client en boutique** : fiche SAV (client, numéro, panne, prix indicatif « à partir de 10 000 F »), remise du téléphone avec Réparé / Pas réparé, pièce + main d'œuvre = total, mode de paiement, signature à l'écran et reçu de prestation PDF
- **Partenaires** (entreprises qui déposent des téléphones) : dépôt de plusieurs téléphones d'un coup (déposant, modèle, IMEI, panne, carte mère ou non), récupération signée, **point hebdomadaire** en PDF (comme la fiche papier) et suivi des paiements
- **Stock de pièces** : entrées, sorties par réparation et par réparateur, pièces achetées dans un autre magasin, corrections d'inventaire, alertes de stock bas
- **Caisse boutique** : ventes en magasin (stock ou commande), prix d'achat → bénéfice, acomptes et crédits, dépenses par catégorie
- **Dépôt groupé** : un client ou un partenaire peut déposer plusieurs téléphones (mêmes marques ou non) en un seul enregistrement (`DEP-…`) : bon de dépôt PDF commun, page du dépôt, remise de plusieurs téléphones d'un coup avec une seule signature et un seul règlement, reçu de prestation commun (lien WhatsApp signé) ; chaque téléphone garde sa fiche (statut, pièces, statistiques)
- **Import du fichier Excel** (Super CRM › Importer mon Excel) : la fiche « VENTE HEBDOMADAIRE » (.xlsx) est lue directement (colonnes reconnues automatiquement), aperçu modifiable ligne par ligne, erreurs signalées (date dans le futur, prix manquant), doublons décochés, puis import dans la caisse boutique et le tableau de bord
- **Bouton retour** « Tableau de bord » (ou « Réparations » pour la boutique et l'atelier) en haut de chaque page
- **Point de caisse** : la vendeuse fait son point (depuis le dernier point, la journée ou une autre période) : encaissé par mode de paiement (espèces, Wave, Orange Money…), ventes, restes d'acomptes encaissés, SAV, paiements partenaires, dépenses et pièces achetées ailleurs → **espèces à remettre** ; elle saisit les espèces comptées (écart affiché) et l'envoie. La patronne le voit dans le Super CRM (badge + alerte au tableau de bord), peut regarder la caisse en direct, valide le montant reçu (écart et note), imprime avec signatures
- **Point du service après-vente** (dans le point de caisse, du jour ou de la semaine) : même disposition que la feuille hebdomadaire de la boutique — DATE | JOUR | PIÈCES | MAIN D'ŒUVRE | TOTAL | téléphones rendus | personnes reçues, ligne TOTAL — puis le détail de chaque téléphone : client et numéro, appareil et panne, technicien assigné, statut, pièces utilisées (stock ou achetées ailleurs, avec le prix d'achat), prix pièce + main d'œuvre, date de remise et règlement. Les montants comptent les téléphones rendus ce jour-là ; « personnes reçues » = clients différents qui ont déposé ce jour-là. Bouton **Télécharger en Excel** (`/cash/report.xlsx`, `/cash/points/:id/report.xlsx`) : feuilles « Point SAV », « Ventes caisse » et « Caisse ». Le message WhatsApp reprend le tableau et le détail.
- WhatsApp n'est utilisé que pour les clients du site ; tout le reste apparaît dans le tableau de bord

## Installation

Prérequis : Node.js 22.13 ou plus récent.

```bash
npm install
cp .env.example .env   # puis modifiez ADMIN_PASSWORD et SESSION_SECRET
npm start
```

- Boutique : http://localhost:3000
- Admin : http://localhost:3000/admin (mot de passe = `ADMIN_PASSWORD` ; `admin123--QSZS#` par défaut, à changer impérativement avant la mise en ligne)

Au premier démarrage, la base est créée dans `data/boutique.db` avec les catégories de la boutique (Smartphones, Tablettes, Objets connectés, TV & Box TV, Caméras connectées, Accessoires, Maison intelligente). Ajoutez les produits depuis l'admin, un par un ou par import CSV.
Les photos envoyées depuis l'admin sont enregistrées dans `data/uploads/`. **Sauvegardez le dossier `data/`** : il contient toute la boutique.

### Modifier le design

Après une modification de classes Tailwind dans `public/`, recompilez le CSS :

```bash
npm run build:css
```

## Mise en ligne

👉 Guide pas à pas : **[DEPLOIEMENT.md](DEPLOIEMENT.md)** (Railway, Render ou VPS, nom de domaine, alertes WhatsApp, checklist).

Le dépôt contient déjà la configuration nécessaire : `Dockerfile`, `railway.json` et `render.yaml`. La route `/healthz` sert aux contrôles de santé de l'hébergeur.

## Structure

```
server.js          API (publique + admin) et serveur de fichiers
notify.js          Alertes WhatsApp (Green-API / CallMeBot / WhatsApp Cloud API)
pdf.js             Récapitulatif PDF des commandes
db.js              Schéma SQLite, réglages par défaut, données de démo
seed-data.js       Produits de démonstration
public/
  index.html       Accueil (+ intro animée du logo)
  boutique.html    Catalogue
  produit.html     Fiche produit
  panier.html      Panier & commande
  commande.html    Confirmation & suivi
  aide.html        Livraison, paiement, CGV
  admin/           Back-office
  assets/          CSS, JS commun (en-tête, pied de page, panier, logo SVG), images
```
