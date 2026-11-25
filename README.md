# FAB – Frarance's All Biz · Boutique en ligne

Site e-commerce complet (boutique + panier + suivi de commande + back-office) inspiré des maquettes Google Stitch, aux couleurs de la marque : **jaune, blanc, noir et bleu**.

- **Node.js + Express** pour le serveur et l'API
- **SQLite** (`better-sqlite3`) pour la base de données : un simple fichier, sans serveur à installer
- **Tailwind CSS** compilé localement (`public/assets/css/tailwind.css`), HTML et JavaScript sans framework

## Fonctionnalités

**Boutique**
- Intro animée du logo FAB (lettres + éclair), une fois par session. Ajoutez `?intro=1` à l'URL pour la revoir.
- Accueil : hero avec compte à rebours, rayons, meilleures catégories, Deals du jour, nouveautés, sections thématiques
- Catalogue avec recherche, filtres (catégorie, prix, promo, stock) et tri
- Fiche produit : galerie, caractéristiques, stock, produits similaires, bouton de commande WhatsApp
- Panier et commande en 3 étapes : récapitulatif, livraison (Abidjan / retrait / intérieur), paiement
- Page de suivi de commande (référence + téléphone)
- Responsive, avec barre de navigation en bas de l'écran sur mobile et bouton WhatsApp flottant

**Paiement (règles métier)**
- Toutes les commandes sont **payées à la livraison**.
- Si le client commande **plus de 10 articles**, un **acompte via Wave** est exigé (30 % du total par défaut). Le client envoie l'acompte au numéro Wave de la boutique et saisit la référence de la transaction, au moment de la commande ou plus tard depuis la page de suivi. L'admin vérifie le paiement dans Wave Business, puis clique sur « Valider l'acompte » : la commande passe alors en « Confirmée ».
- Le seuil (10), le pourcentage (30 %), le numéro Wave et le lien de paiement Wave se modifient dans **Admin › Réglages & paiement**.
- Le serveur recalcule toujours les prix, vérifie le stock et décrémente le stock à la commande. L'annulation d'une commande remet les articles en stock.

**Back-office (`/admin`)**
- Tableau de bord : commandes en cours, acomptes à vérifier, chiffre d'affaires, stock faible
- **Ajout et modification de produits** : photos par glisser-déposer (ou URL), image principale et ordre des photos, prix barré avec remise calculée, stock, badge, Deal du jour / Nouveauté / en ligne, aperçu en direct de la carte produit, duplication
- Commandes : filtres par statut, recherche, détail, changement de statut, validation ou refus de l'acompte Wave, appel ou message WhatsApp au client
- Gestion des catégories
- Réglages : paiement, frais de livraison, coordonnées, bandeau, bannière

## Installation

Prérequis : Node.js 20.12 ou plus récent.

```bash
npm install
cp .env.example .env   # puis modifiez ADMIN_PASSWORD et SESSION_SECRET
npm start
```

- Boutique : http://localhost:3000
- Admin : http://localhost:3000/admin (mot de passe = `ADMIN_PASSWORD` ; `admin123` par défaut, à changer impérativement avant la mise en ligne)

Au premier démarrage, la base est créée dans `data/boutique.db` avec 22 produits de démonstration. Leurs images viennent de la maquette Stitch : remplacez-les par vos vraies photos depuis l'admin.
Les photos envoyées depuis l'admin sont enregistrées dans `data/uploads/`. **Sauvegardez le dossier `data/`** : il contient toute la boutique.

### Modifier le design

Après une modification de classes Tailwind dans `public/`, recompilez le CSS :

```bash
npm run build:css
```

## Mise en ligne

L'application doit tourner sur un hébergement Node.js avec un **disque persistant** pour le dossier `data/` : VPS, Railway avec un volume, Render avec un disque persistant, etc.
Variables d'environnement : `PORT`, `ADMIN_PASSWORD`, `SESSION_SECRET` et éventuellement `DATA_DIR`.

## Structure

```
server.js          API (publique + admin) et serveur de fichiers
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
