const path = require('path');
const fs = require('fs');
// SQLite intégré à Node.js (>= 22.13) : aucun module natif à compiler
const { DatabaseSync } = require('node:sqlite');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

const raw = new DatabaseSync(path.join(DATA_DIR, 'boutique.db'));
raw.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
// Réglages de performance : écritures rapides et sûres en WAL, cache mémoire plus grand, fichiers temporaires en mémoire
raw.exec('PRAGMA synchronous = NORMAL; PRAGMA cache_size = -20000; PRAGMA temp_store = MEMORY; PRAGMA mmap_size = 134217728;');

// Petite surcouche : prepare / exec / transaction (même usage que better-sqlite3)
let txDepth = 0;
const db = {
  prepare: (sql) => raw.prepare(sql),
  exec: (sql) => raw.exec(sql),
  close: () => raw.close(),
  transaction(fn) {
    return (...args) => {
      if (txDepth > 0) return fn(...args);
      raw.exec('BEGIN IMMEDIATE');
      txDepth++;
      try {
        const result = fn(...args);
        raw.exec('COMMIT');
        return result;
      } catch (e) {
        raw.exec('ROLLBACK');
        throw e;
      } finally {
        txDepth--;
      }
    };
  },
};

db.exec(`
CREATE TABLE IF NOT EXISTS categories (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  icon TEXT DEFAULT 'category',
  image TEXT,
  position INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  sku TEXT,
  brand TEXT,
  category_id INTEGER REFERENCES categories(id) ON DELETE SET NULL,
  price INTEGER NOT NULL,
  old_price INTEGER,
  stock INTEGER NOT NULL DEFAULT 0,
  badge TEXT,
  description TEXT,
  specs TEXT,
  images TEXT NOT NULL DEFAULT '[]',
  featured INTEGER NOT NULL DEFAULT 0,
  is_new INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1,
  rating REAL DEFAULT 5,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  city TEXT NOT NULL,
  address TEXT NOT NULL,
  notes TEXT,
  delivery_mode TEXT NOT NULL,
  delivery_fee INTEGER NOT NULL DEFAULT 0,
  subtotal INTEGER NOT NULL,
  total INTEGER NOT NULL,
  items_count INTEGER NOT NULL,
  deposit_required INTEGER NOT NULL DEFAULT 0,
  deposit_amount INTEGER NOT NULL DEFAULT 0,
  wave_ref TEXT,
  wave_phone TEXT,
  deposit_status TEXT NOT NULL DEFAULT 'non_requis',
  status TEXT NOT NULL DEFAULT 'nouvelle',
  admin_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS order_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER,
  name TEXT NOT NULL,
  sku TEXT,
  image TEXT,
  price INTEGER NOT NULL,
  qty INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS settings (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE TABLE IF NOT EXISTS repairs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  brand TEXT NOT NULL,
  model TEXT NOT NULL,
  issues TEXT NOT NULL DEFAULT '[]',
  description TEXT,
  customer_name TEXT NOT NULL,
  phone TEXT NOT NULL,
  agency TEXT NOT NULL,
  appointment_date TEXT NOT NULL, -- AAAA-MM-JJ
  appointment_time TEXT NOT NULL, -- HH:MM
  status TEXT NOT NULL DEFAULT 'nouvelle',
  quote_amount INTEGER,
  admin_note TEXT,
  notified INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS repairs_slot ON repairs (agency, appointment_date, appointment_time);

CREATE TABLE IF NOT EXISTS promo_codes (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  code TEXT NOT NULL UNIQUE COLLATE NOCASE,
  type TEXT NOT NULL DEFAULT 'percent', -- 'percent' ou 'fixed'
  value INTEGER NOT NULL,
  min_order INTEGER NOT NULL DEFAULT 0,
  max_discount INTEGER, -- plafond de remise pour les %
  max_uses INTEGER, -- NULL = illimité
  used_count INTEGER NOT NULL DEFAULT 0,
  starts_at TEXT,
  expires_at TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  description TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
`);

// Migrations douces (colonnes ajoutées après la v1)
function addColumn(table, col, def) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
  if (!cols.includes(col)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
}
addColumn('orders', 'promo_code', 'TEXT');
addColumn('orders', 'discount', 'INTEGER NOT NULL DEFAULT 0');
addColumn('orders', 'notified', 'INTEGER NOT NULL DEFAULT 0');
addColumn('orders', 'installment', 'INTEGER NOT NULL DEFAULT 0'); // paiement en plusieurs fois demandé
addColumn('products', 'variants', "TEXT NOT NULL DEFAULT '[]'"); // capacités RAM/ROM avec prix : [{label, price, old_price}]
addColumn('categories', 'parent_id', 'INTEGER'); // sous-catégories (ex. Tablettes › éducative)
// Comptes administrateurs (le super admin « root » reste défini par ADMIN_PASSWORD)
db.exec(`CREATE TABLE IF NOT EXISTS admin_users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,          -- format international, chiffres uniquement (ex. 2250788008600)
  role TEXT NOT NULL DEFAULT 'admin',  -- 'admin' ou 'superadmin'
  password_hash TEXT,                  -- scrypt ; NULL tant que le mot de passe n'est pas créé
  must_change_password INTEGER NOT NULL DEFAULT 1,
  token_version INTEGER NOT NULL DEFAULT 1, -- incrémenté pour déconnecter toutes les sessions
  active INTEGER NOT NULL DEFAULT 1,
  last_login_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
addColumn('admin_users', 'agency', 'TEXT'); // réparateur : atelier rattaché (vide = tous)
addColumn('admin_users', 'notify', 'INTEGER NOT NULL DEFAULT 1'); // réparateur : reçoit les alertes WhatsApp
addColumn('repairs', 'assigned_to', 'INTEGER'); // réparateur assigné (admin_users.id)
addColumn('repairs', 'photos', "TEXT NOT NULL DEFAULT '[]'"); // photos du téléphone envoyées par le client (noms de fichiers)
addColumn('repairs', 'imei', 'TEXT'); // IMEI du téléphone (facultatif, saisi par le client ou l'atelier)
addColumn('repairs', 'imei_check', 'TEXT'); // résultat JSON de la vérification IMEI.info
addColumn('repairs', 'imei_checked_at', 'TEXT');
// ---------- CRM : SAV boutique / partenaires ----------
addColumn('repairs', 'source', "TEXT NOT NULL DEFAULT 'site'"); // site (RDV en ligne) · boutique (client sur place) · partenaire
addColumn('repairs', 'partner_id', 'INTEGER'); // entreprise partenaire
addColumn('repairs', 'depositor', 'TEXT'); // partenaire : personne qui a déposé le téléphone
addColumn('repairs', 'motherboard', 'INTEGER NOT NULL DEFAULT 0'); // panne touchant la carte mère (tarif partenaire)
addColumn('repairs', 'part_amount', 'INTEGER'); // montant facturé pour la pièce
addColumn('repairs', 'labor_amount', 'INTEGER'); // main d'œuvre
addColumn('repairs', 'total_amount', 'INTEGER'); // total de la prestation (pièce + main d'œuvre)
addColumn('repairs', 'outcome', 'TEXT'); // repare · non_repare
addColumn('repairs', 'out_at', 'TEXT'); // date de sortie (téléphone rendu)
addColumn('repairs', 'picked_by', 'TEXT'); // nom de la personne qui récupère
addColumn('repairs', 'signature', 'TEXT'); // fichier PNG de la signature au retrait
addColumn('repairs', 'payment_method', 'TEXT'); // especes · wave · orange · mtn · moov · compte (partenaire)
addColumn('repairs', 'created_by', 'INTEGER'); // compte qui a enregistré le dépôt
addColumn('repairs', 'deposit_ref', 'TEXT'); // dépôt groupé : plusieurs téléphones enregistrés ensemble (DEP-…)
db.exec('CREATE INDEX IF NOT EXISTS idx_repairs_deposit ON repairs(deposit_ref)');
addColumn('repairs', 'out_by', 'INTEGER'); // compte qui a rendu le téléphone
addColumn('repairs', 'statement_id', 'INTEGER'); // partenaire : relevé (point) dans lequel la réparation est facturée
db.exec(`CREATE TABLE IF NOT EXISTS partners (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  contact_name TEXT,
  phone TEXT,
  note TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec(`CREATE TABLE IF NOT EXISTS partner_statements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  partner_id INTEGER NOT NULL REFERENCES partners(id),
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  total INTEGER NOT NULL DEFAULT 0,
  paid_at TEXT,
  paid_method TEXT,
  created_by INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
// Journal d'activité (affiché dans le tableau de bord à la place des notifications)
db.exec(`CREATE TABLE IF NOT EXISTS activity (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  user_id INTEGER,
  user_name TEXT,
  kind TEXT NOT NULL,
  ref TEXT,
  text TEXT NOT NULL,
  amount INTEGER
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_activity_at ON activity(at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_repairs_out ON repairs(out_at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_repairs_partner ON repairs(partner_id)');
// ---------- CRM : stock de pièces, caisse boutique, dépenses ----------
addColumn('products', 'cost_price', 'INTEGER'); // prix d'achat (prix de gros) : jamais affiché sur le site
db.exec(`CREATE TABLE IF NOT EXISTS parts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'autre',
  compat TEXT,                    -- modèles compatibles (texte libre)
  qty INTEGER NOT NULL DEFAULT 0,
  cost INTEGER NOT NULL DEFAULT 0, -- prix d'achat unitaire (dernier connu)
  price INTEGER,                   -- prix facturé conseillé
  min_qty INTEGER NOT NULL DEFAULT 1, -- seuil d'alerte « stock à risque »
  active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
// Mouvements : in (entrée en stock) · out (sortie pour une réparation) · external (pièce achetée dans un autre magasin)
// · adjust (correction, casse, perte) · return (pièce remise en stock)
db.exec(`CREATE TABLE IF NOT EXISTS part_moves (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  part_id INTEGER REFERENCES parts(id) ON DELETE SET NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  qty INTEGER NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  total_cost INTEGER NOT NULL DEFAULT 0,
  repair_ref TEXT,
  supplier TEXT,
  note TEXT,
  user_id INTEGER,
  user_name TEXT
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_moves_at ON part_moves(at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_moves_repair ON part_moves(repair_ref)');
db.exec(`CREATE TABLE IF NOT EXISTS sales (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  day TEXT NOT NULL,               -- AAAA-MM-JJ
  product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
  label TEXT NOT NULL,
  qty INTEGER NOT NULL DEFAULT 1,
  unit_price INTEGER NOT NULL,
  total INTEGER NOT NULL,
  unit_cost INTEGER NOT NULL DEFAULT 0,
  cost_total INTEGER NOT NULL DEFAULT 0,
  provenance TEXT NOT NULL DEFAULT 'stock', -- stock · commande (achetée chez le fournisseur pour la vente)
  payment_method TEXT,
  status TEXT NOT NULL DEFAULT 'paye',      -- paye · acompte · credit
  paid_amount INTEGER NOT NULL DEFAULT 0,
  customer_name TEXT,
  customer_phone TEXT,
  note TEXT,
  stock_moved INTEGER NOT NULL DEFAULT 0,   -- 1 si le stock du produit a été décrémenté
  user_id INTEGER,
  user_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_sales_day ON sales(day)');
// Lot d'import Excel (pour pouvoir supprimer un fichier importé) ; anciens imports regroupés par nom de fichier
addColumn('sales', 'import_id', 'TEXT');
db.exec("UPDATE sales SET import_id = 'ancien:' || note WHERE import_id IS NULL AND note LIKE 'Import Excel :%'");
db.exec(`CREATE TABLE IF NOT EXISTS expenses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  day TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'divers',
  label TEXT NOT NULL,
  amount INTEGER NOT NULL,
  payment_method TEXT,
  user_id INTEGER,
  user_name TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_expenses_day ON expenses(day)');
// Encaissements (journal de l'argent reçu : ventes, acomptes, SAV, paiements partenaires) → points de caisse
db.exec(`CREATE TABLE IF NOT EXISTS payments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  at TEXT NOT NULL DEFAULT (datetime('now')),
  kind TEXT NOT NULL,              -- sale · sale_pay · sav · partner
  ref TEXT,
  label TEXT NOT NULL,
  amount INTEGER NOT NULL,
  method TEXT NOT NULL DEFAULT 'especes',
  user_id INTEGER,
  user_name TEXT
)`);
db.exec('CREATE INDEX IF NOT EXISTS idx_payments_at ON payments(at)');
db.exec('CREATE INDEX IF NOT EXISTS idx_payments_ref ON payments(ref)');
// Points de caisse : la vendeuse fait le point (encaissé, dépensé, espèces à remettre), la patronne le valide
db.exec(`CREATE TABLE IF NOT EXISTS cash_points (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  ref TEXT NOT NULL UNIQUE,
  user_id INTEGER,
  user_name TEXT,
  since TEXT NOT NULL,             -- début (inclus), AAAA-MM-JJ HH:MM:SS
  until TEXT NOT NULL,             -- fin (exclue)
  data TEXT NOT NULL,              -- détail figé au moment du point (JSON)
  total_in INTEGER NOT NULL DEFAULT 0,
  total_out INTEGER NOT NULL DEFAULT 0,
  expected_cash INTEGER NOT NULL DEFAULT 0,
  declared_cash INTEGER,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'envoye', -- envoye · recu
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  received_at TEXT,
  received_by TEXT,
  received_amount INTEGER,
  received_note TEXT
)`);
// Première mise en place : reprise des encaissements déjà saisis
// (une seule fois : après une réinitialisation, le journal vide ne doit pas être reconstruit)
if (!db.prepare("SELECT 1 FROM settings WHERE key = 'payments_bootstrapped'").get() && !db.prepare('SELECT COUNT(*) AS n FROM payments').get().n) {
  const ins = db.prepare('INSERT INTO payments (at, kind, ref, label, amount, method, user_id, user_name) VALUES (?,?,?,?,?,?,?,?)');
  const uname = (id) => (id ? (db.prepare('SELECT name FROM admin_users WHERE id = ?').get(id) || {}).name || null : 'Super admin');
  db.transaction(() => {
    for (const x of db.prepare('SELECT * FROM sales WHERE paid_amount > 0').all()) ins.run(x.created_at, 'sale', x.ref, `${x.qty} × ${x.label}`, x.paid_amount, x.payment_method || 'especes', x.user_id, x.user_name);
    for (const r of db.prepare("SELECT * FROM repairs WHERE status = 'recuperee' AND out_at IS NOT NULL AND total_amount > 0 AND COALESCE(payment_method, '') != 'compte' AND source != 'partenaire'").all()) ins.run(r.out_at, 'sav', r.ref, `SAV : ${r.brand} ${r.model} — ${r.customer_name}`, r.total_amount, r.payment_method || 'especes', r.out_by || null, uname(r.out_by));
    for (const t of db.prepare('SELECT s.*, p.name FROM partner_statements s JOIN partners p ON p.id = s.partner_id WHERE s.paid_at IS NOT NULL AND s.total > 0').all()) ins.run(t.paid_at, 'partner', t.ref, `Point partenaire ${t.name}`, t.total, t.paid_method || 'especes', t.created_by || null, uname(t.created_by));
  })();
}
db.prepare("INSERT OR IGNORE INTO settings (key, value) VALUES ('payments_bootstrapped', '1')").run();
// Page Réparation : marques et modèles gérés depuis l'admin (photo par modèle)
db.exec(`CREATE TABLE IF NOT EXISTS repair_brands (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE COLLATE NOCASE,
  cam TEXT NOT NULL DEFAULT 'default',   -- style du bloc photo de la maquette 3D
  color TEXT NOT NULL DEFAULT '#1D4ED8', -- teinte de la maquette 3D
  sort INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);
CREATE TABLE IF NOT EXISTS repair_devices (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  brand_id INTEGER NOT NULL REFERENCES repair_brands(id) ON DELETE CASCADE,
  model TEXT NOT NULL,
  image TEXT,
  active INTEGER NOT NULL DEFAULT 1,
  sort INTEGER NOT NULL DEFAULT 0,
  UNIQUE (brand_id, model)
);
CREATE TABLE IF NOT EXISTS imei_checks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  imei TEXT NOT NULL,
  service TEXT,
  repair_ref TEXT,
  by_user TEXT,
  ok INTEGER NOT NULL DEFAULT 0,
  result TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);`);
db.exec(`CREATE TABLE IF NOT EXISTS admin_otps (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  phone TEXT NOT NULL,
  code_hash TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  used INTEGER NOT NULL DEFAULT 0,
  created_at INTEGER NOT NULL
)`);
db.exec(`CREATE TABLE IF NOT EXISTS flash_items (
  product_id INTEGER PRIMARY KEY REFERENCES products(id) ON DELETE CASCADE,
  flash_price INTEGER NOT NULL
)`);

const DEFAULT_SETTINGS = {
  store_name: "FAB – Frarence's All Biz",
  announcement: 'Livraison express partout à Abidjan',
  phone: '07 88 00 86 00 / 05 75 40 75 40',
  whatsapp: '2250788008600',
  email: 'contact@frarancesallbiz.ci',
  address: 'Abidjan, Treichville – Gare de Bassam, centre commercial Koubessi',
  // Paiement : à la livraison, acompte Wave au-delà d'un certain nombre d'articles
  deposit_threshold: '10', // acompte exigé si le client commande PLUS de N articles
  deposit_percent: '30', // % du total à payer en acompte via Wave
  wave_number: '07 88 00 86 00',
  wave_link: '', // ex. https://pay.wave.com/m/XXXXXXXX/c/ci/
  wave_name: "Frarence's All Biz",
  fee_abidjan: '2000',
  fee_interieur: '3500',
  fee_retrait: '0',
  pickup_address: 'Treichville, gare de Bassam – centre commercial Koubessi',
  // Réparation : ateliers (une ligne « Nom | adresse »), jours (0 = dimanche … 6 = samedi), horaires, capacité par créneau
  repair_agencies: 'Abidjan – Treichville | Gare de Bassam, centre commercial Koubessi\nBouaké – Quartier Commerce | Quartier Commerce, Bouaké',
  // Vente flash (gérée depuis l'admin) : désactivée par défaut
  sav_min_boutique: '10000', // prix minimum indicatif d'une réparation en boutique
  sav_hint_boutique: 'Toutes les réparations commencent à 10 000 F ; le prix dépend du téléphone et de la pièce.',
  sav_partner_mb_min: '7000', // partenaire : réparation carte mère à partir de…
  sav_partner_other_min: '3500', // partenaire : hors carte mère, de…
  sav_partner_other_max: '5000', // … à
  snow_mode: 'auto', // flocons de neige : auto (1er déc. → 6 janv.) / on / off
  flash_active: '0',
  flash_title: 'Vente flash de la semaine',
  flash_start: '',
  flash_end: '',
  installment_percent: '30', // paiement par tranche : acompte indicatif
  repair_days: '1,2,3,4,5,6',
  repair_open: '09:00',
  repair_close: '18:00',
  repair_slot_minutes: '60',
  repair_slot_capacity: '2',
  repair_days_ahead: '14',
  imei_services: '',      // services IMEI.info : une ligne « numéro | libellé »
  imei_daily_limit: '30', // plafond de vérifications IMEI payantes par jour
  enable_retrait: '0', // « Retrait en agence » désactivé par défaut
  enable_interieur: '0', // « Intérieur du pays » désactivé par défaut
  banner_image: '/assets/products/xiaomi-17-pro-1.webp',
};

const insertSetting = db.prepare('INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)');
for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) insertSetting.run(k, v);

function getSettings() {
  const rows = db.prepare('SELECT key, value FROM settings').all();
  const out = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

function slugify(s) {
  return String(s)
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80) || 'produit';
}

function uniqueSlug(table, base, excludeId) {
  let slug = slugify(base);
  let i = 1;
  const stmt = db.prepare(`SELECT id FROM ${table} WHERE slug = ? AND id != ?`);
  while (stmt.get(slug, excludeId || 0)) slug = `${slugify(base)}-${++i}`;
  return slug;
}

function seedIfEmpty() {
  const count = db.prepare('SELECT COUNT(*) AS n FROM products').get().n;
  const catCount = db.prepare('SELECT COUNT(*) AS n FROM categories').get().n;
  if (count > 0 || catCount > 0) return false;
  const seed = require('./seed-data');
  const insCat = db.prepare('INSERT INTO categories (name, slug, icon, position) VALUES (?, ?, ?, ?)');
  db.transaction(() => {
    db.prepare(`INSERT OR IGNORE INTO promo_codes (code, type, value, min_order, max_discount, description)
      VALUES ('FAB10', 'percent', 10, 20000, 50000, 'Code de bienvenue : -10% dès 20 000 CFA (remise max 50 000 CFA)')`).run();
    seed.categories.forEach((c, i) => insCat.run(c.name, c.slug, c.icon, i));
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('catalog_version', '2')").run();
  })();
  return true;
}

/*
 * Migration « catalogue v2 » (une seule fois) : boutique recentrée sur Xiaomi.
 * - supprime uniquement les produits de démonstration d'origine (références connues) ;
 * - supprime les anciennes catégories de démo devenues vides ;
 * - crée / renomme les nouvelles catégories.
 * Les produits ajoutés par la boutique et toutes les commandes sont conservés.
 */
function migrateCatalogV2() {
  const done = db.prepare("SELECT value FROM settings WHERE key = 'catalog_version'").get();
  if (done && Number(done.value) >= 2) return null;
  const seed = require('./seed-data');
  const report = { products_removed: 0, categories_removed: 0, categories_added: 0 };
  db.transaction(() => {
    const delP = db.prepare('DELETE FROM products WHERE sku = ?');
    for (const sku of seed.legacyDemoSkus) report.products_removed += delP.run(sku).changes;
    const newSlugs = new Set(seed.categories.map((c) => c.slug));
    for (const slug of seed.legacyDemoCategories) {
      if (newSlugs.has(slug)) continue;
      const c = db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug);
      if (!c) continue;
      const used = db.prepare('SELECT COUNT(*) AS n FROM products WHERE category_id = ?').get(c.id).n;
      if (!used) report.categories_removed += db.prepare('DELETE FROM categories WHERE id = ?').run(c.id).changes;
    }
    seed.categories.forEach((c, i) => {
      const ex = db.prepare('SELECT id FROM categories WHERE slug = ?').get(c.slug);
      if (ex) db.prepare('UPDATE categories SET name = ?, icon = ?, image = NULL, position = ? WHERE id = ?').run(c.name, c.icon, i, ex.id);
      else { db.prepare('INSERT INTO categories (name, slug, icon, position) VALUES (?, ?, ?, ?)').run(c.name, c.slug, c.icon, i); report.categories_added++; }
    });
    // Les catégories conservées (ajoutées par la boutique) passent après les nouvelles
    db.prepare(`UPDATE categories SET position = position + 100 WHERE slug NOT IN (${seed.categories.map(() => '?').join(',')})`).run(...seed.categories.map((c) => c.slug));
    db.prepare("UPDATE settings SET value = 'Livraison express partout à Abidjan' WHERE key = 'announcement' AND value = 'Livraison express partout à Abidjan & intérieur'").run();
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('catalog_version', '2')").run();
  })();
  return report;
}

/*
 * Migration « catalogue v3 » (une seule fois) : import du catalogue Xiaomi fourni à la boutique
 * (catalog/xiaomi.json, prix déjà majorés de 5 000 FCFA, photos dans public/assets/products).
 * Les produits dont la référence existe déjà ne sont pas touchés.
 */
// Importe un fichier du dossier catalog/ (une seule fois, repéré par catalog_version)
function importCatalog(fileName, version, extra) {
  const done = db.prepare("SELECT value FROM settings WHERE key = 'catalog_version'").get();
  if (!done || Number(done.value) >= version || Number(done.value) < version - 1) return null;
  const file = path.join(__dirname, 'catalog', fileName);
  if (!fs.existsSync(file)) return null;
  const items = JSON.parse(fs.readFileSync(file, 'utf8'));
  const seed = require('./seed-data');
  const report = { added: 0, skipped: 0 };
  db.transaction(() => {
    // Catégories de la boutique : création si absentes, ordre du menu
    seed.categories.forEach((c, i) => {
      const ex = db.prepare('SELECT id FROM categories WHERE slug = ?').get(c.slug);
      if (!ex) db.prepare('INSERT INTO categories (name, slug, icon, position) VALUES (?, ?, ?, ?)').run(c.name, c.slug, c.icon, i);
      else db.prepare('UPDATE categories SET position = ? WHERE id = ?').run(i, ex.id);
    });
    const catId = (slug) => (db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug) || {}).id || null;
    const exists = db.prepare('SELECT 1 FROM products WHERE sku = ?');
    const ins = db.prepare(`INSERT INTO products (name, slug, sku, brand, category_id, price, old_price, stock, description, specs, images, featured, is_new, active, rating)
      VALUES (@name, @slug, @sku, @brand, @category_id, @price, @old_price, @stock, @description, @specs, @images, @featured, @is_new, @active, @rating)`);
    for (const p of items) {
      if (exists.get(p.sku)) { report.skipped++; continue; }
      ins.run({
        name: p.name, slug: uniqueSlug('products', p.name), sku: p.sku, brand: p.brand, category_id: catId(p.category),
        price: p.price, old_price: p.old_price || null, stock: p.stock, description: p.description, specs: p.specs,
        images: JSON.stringify(p.images || []), featured: p.featured ? 1 : 0, is_new: p.is_new ? 1 : 0, active: p.active ? 1 : 0, rating: p.rating || 5,
      });
      report.added++;
    }
    if (extra) extra(seed);
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('catalog_version', ?)").run(String(version));
  })();
  return report;
}

/*
 * Catalogue v3 : catalogue Xiaomi fourni à la boutique (catalog/xiaomi.json, prix +5 000 FCFA,
 * photos dans public/assets/products). Catalogue v4 : produits Apple (catalog/apple.json),
 * importés masqués tant que la boutique n'a pas ajouté ses photos.
 */
function migrateCatalogV3() {
  return importCatalog('xiaomi.json', 3, (seed) => {
    // Bannière : remplace l'ancienne image de démonstration (ordinateur) par un smartphone du catalogue
    db.prepare("UPDATE settings SET value = '/assets/products/xiaomi-17-pro-1.webp' WHERE key = 'banner_image' AND value = ?").run(seed.banner);
  });
}
function migrateCatalogV4() {
  return importCatalog('apple.json', 4);
}

/*
 * Catalogue v5 (retours de la patronne) :
 * - retire 17 références de smartphones ; - sous-catégories Tablettes (éducative / professionnelle) + nouvelles tablettes ;
 * - capacités RAM/ROM avec prix ; - « À la une » réservé à la bannière animée ; - nouvelle adresse (centre commercial Koubessi).
 */
function migrateCatalogV5() {
  const done = db.prepare("SELECT value FROM settings WHERE key = 'catalog_version'").get();
  if (!done || Number(done.value) !== 4) return null;
  const report = { removed: 0, tablets_added: 0, variants: 0 };
  const REMOVE = ['XB-XIAOMI-14-ULTRA', 'XB-XIAOMI-14-PRO', 'XB-XIAOMI-14', 'XB-REDMI-15C', 'XB-POCO-X7-PRO-5G', 'XB-POCO-M8-PRO-5G', 'XB-POCO-C85',
    'XB-REDMI-NOTE-14-PRO-PLUS-5G', 'XB-REDMI-NOTE-14-PRO', 'XB-REDMI-14C', 'XB-XIAOMI-15T-PRO',
    'XB-REDMI-NOTE-15', 'XB-REDMI-NOTE-14-PRO-5G', 'XB-REDMI-NOTE-14', 'XB-REDMI-A5', 'XB-POCO-X8-PRO-MAX'];
  const v = (label, price) => ({ label, price });
  const VARIANTS = {
    'XB-REDMI-NOTE-17': [v('6 Go + 128 Go', 143000), v('8 Go + 256 Go', 163000)],
    'XB-REDMI-NOTE-17-PRO-5G': [v('8 Go + 256 Go', 215000), v('8 Go + 512 Go', 245000)],
    'XB-REDMI-NOTE-17-PRO-MAX-5G': [v('8 Go + 512 Go', 245000)],
    'XB-REDMI-PAD-2': [v('4 Go + 128 Go', 125000)],
  };
  const TABLETS = [
    ['educative', 'Tikkcos Kool Tab 2', 'Tikkcos', [v('8 Go + 256 Go', 50000)]],
    ['educative', 'Tikkcos Tab 17 Pro', 'Tikkcos', [v('8 Go + 512 Go', 65000)]],
    ['educative', 'BOAT Tablette', 'BOAT', [v('8 Go + 512 Go', 35000)]],
    ['educative', 'Tablette Ola', 'Ola', [v('4 Go + 128 Go', 50000)]],
    ['pro', 'Samsung Galaxy Tab A11', 'Samsung', [v('4 Go + 64 Go', 90000), v('4 Go + 128 Go', 115000)]],
    ['pro', 'Villaon VPad 2', 'Villaon', [v('3 Go + 64 Go', 60000)]],
    ['pro', 'Honor Pad X7', 'Honor', [v('4 Go + 128 Go', 75000)]],
  ];
  db.transaction(() => {
    for (const sku of REMOVE) report.removed += db.prepare('DELETE FROM products WHERE sku = ?').run(sku).changes;
    // Sous-catégories de Tablettes
    let tab = db.prepare("SELECT id FROM categories WHERE slug = 'tablettes'").get();
    if (!tab) tab = { id: db.prepare("INSERT INTO categories (name, slug, icon, position) VALUES ('Tablettes', 'tablettes', 'tablet_android', 2)").run().lastInsertRowid };
    const sub = (name, slug, icon, pos) => {
      const ex = db.prepare('SELECT id FROM categories WHERE slug = ?').get(slug);
      if (ex) { db.prepare('UPDATE categories SET parent_id = ? WHERE id = ?').run(tab.id, ex.id); return ex.id; }
      return db.prepare('INSERT INTO categories (name, slug, icon, position, parent_id) VALUES (?, ?, ?, ?, ?)').run(name, slug, icon, pos, tab.id).lastInsertRowid;
    };
    const edu = sub('Tablette éducative', 'tablette-educative', 'school', 50);
    const pro = sub('Tablette professionnelle', 'tablette-professionnelle', 'work', 51);
    // Tablettes Xiaomi existantes → professionnelles (les stylets restent dans « Tablettes »)
    db.prepare("UPDATE products SET category_id = ? WHERE category_id = ? AND sku LIKE 'XB-%' AND name NOT LIKE '%Pen%'").run(pro, tab.id);
    const ins = db.prepare(`INSERT INTO products (name, slug, sku, brand, category_id, price, stock, description, specs, images, variants, is_new, active)
      VALUES (@name, @slug, @sku, @brand, @category_id, @price, 10, @description, @specs, '[]', @variants, 1, 1)`);
    for (const [kind, name, brand, variants] of TABLETS) {
      const sku = 'TB-' + slugify(name).toUpperCase();
      if (db.prepare('SELECT 1 FROM products WHERE sku = ?').get(sku)) continue;
      ins.run({
        name, slug: uniqueSlug('products', name), sku, brand, category_id: kind === 'pro' ? pro : edu,
        price: Math.min(...variants.map((x) => x.price)),
        description: `${name} : tablette ${kind === 'pro' ? 'professionnelle' : 'éducative'} neuve. Livraison express à Abidjan, paiement à la livraison ou en plusieurs fois.`,
        specs: `Marque: ${brand}\nType: Tablette ${kind === 'pro' ? 'professionnelle' : 'éducative'}\nMémoire (RAM + stockage): ${variants.map((x) => x.label).join(' / ')}`,
        variants: JSON.stringify(variants),
      });
      report.tablets_added++;
    }
    // Capacités avec prix (le prix affiché devient celui de la plus petite capacité)
    for (const [sku, variants] of Object.entries(VARIANTS)) {
      const r = db.prepare('UPDATE products SET variants = ?, price = ?, old_price = NULL WHERE sku = ?').run(JSON.stringify(variants), Math.min(...variants.map((x) => x.price)), sku);
      report.variants += r.changes;
    }
    // « À la une » = bannière animée : sélection de départ (modifiable dans l'admin)
    db.prepare('UPDATE products SET featured = 0').run();
    db.prepare(`UPDATE products SET featured = 1 WHERE sku IN ('XB-REDMI-NOTE-17-PRO-5G','XB-REDMI-NOTE-17-PRO-MAX-5G','XB-REDMI-NOTE-17','XB-POCO-F8-PRO','XB-XIAOMI-17','XB-REDMI-PAD-2-PRO-5G')`).run();
    // Nouvelle adresse (seulement si l'ancienne valeur par défaut n'a pas été modifiée)
    const setIf = (key, oldV, newV) => db.prepare('UPDATE settings SET value = ? WHERE key = ? AND value = ?').run(newV, key, oldV);
    setIf('address', 'Abidjan, Cocody Angré 8ème Tranche', 'Abidjan, Treichville – Gare de Bassam, centre commercial Koubessi');
    setIf('pickup_address', 'Angré 8ème tranche ou Treichville VGE', 'Treichville, gare de Bassam – centre commercial Koubessi');
    setIf('repair_agencies', 'Abidjan – Treichville VGE | Gare de Bassam, immeuble Redmi\nBouaké – Quartier Commerce | Quartier Commerce, Bouaké',
      'Abidjan – Treichville | Gare de Bassam, centre commercial Koubessi\nBouaké – Quartier Commerce | Quartier Commerce, Bouaké');
    // Les RDV déjà pris gardent un nom d'atelier valide
    db.prepare("UPDATE repairs SET agency = 'Abidjan – Treichville' WHERE agency = 'Abidjan – Treichville VGE'").run();
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('catalog_version', '5')").run();
  })();
  return report;
}

/*
 * Catalogue v6 : fiches techniques officielles (catalog/specs.json — mi.com, po.co, samsung.com, honor.com, apple.com).
 * On ne remplace que les fiches encore sommaires (4 lignes ou moins) : une fiche complétée dans l'admin n'est jamais écrasée.
 */
function migrateCatalogV6() {
  const done = db.prepare("SELECT value FROM settings WHERE key = 'catalog_version'").get();
  if (!done || Number(done.value) !== 5) return null;
  const file = path.join(__dirname, 'catalog', 'specs.json');
  const data = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
  const report = { updated: 0, skipped: 0 };
  const key = (l) => l.split(':')[0].trim().toLowerCase();
  db.transaction(() => {
    for (const [sku, d] of Object.entries(data)) {
      const p = db.prepare('SELECT id, specs, description FROM products WHERE sku = ?').get(sku);
      if (!p) continue;
      const lines = String(p.specs || '').split('\n').map((l) => l.trim()).filter(Boolean);
      if (lines.length > 4) { report.skipped++; continue; }
      const newKeys = new Set(d.specs.map(key));
      const specs = [...lines.filter((l) => !newKeys.has(key(l))), ...d.specs].join('\n');
      let desc = p.description || '';
      if (d.highlights && d.highlights.length && !/Points forts/i.test(desc)) {
        desc = `${desc.trim()}\n\nPoints forts :\n${d.highlights.map((h) => `• ${h}`).join('\n')}`.trim();
      }
      db.prepare("UPDATE products SET specs = ?, description = ?, updated_at = datetime('now') WHERE id = ?").run(specs, desc, p.id);
      report.updated++;
    }
    db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('catalog_version', '6')").run();
  })();
  return report;
}

// Nom officiel de la boutique : « Frarence's All Biz » (corrige l'ancienne orthographe dans les réglages déjà enregistrés)
function fixBrandName() {
  if (db.prepare("SELECT 1 FROM settings WHERE key = 'brand_fix_frarence'").get()) return 0;
  const r = db.prepare("UPDATE settings SET value = REPLACE(REPLACE(value, 'Frarance', 'Frarence'), 'FRARANCE', 'FRARENCE') WHERE key != 'secret_key' AND (value GLOB '*Frarance*' OR value GLOB '*FRARANCE*')").run();
  db.prepare("INSERT OR REPLACE INTO settings (key, value) VALUES ('brand_fix_frarence', '1')").run();
  return r.changes;
}

// Remplit la liste des appareils de la page Réparation une seule fois, à partir de public/assets/js/repair-models.js
function seedRepairDevices() {
  if (db.prepare('SELECT COUNT(*) AS n FROM repair_brands').get().n) return null;
  const vm = require('node:vm');
  const file = path.join(__dirname, 'public', 'assets', 'js', 'repair-models.js');
  if (!fs.existsSync(file)) return null;
  const box = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, 'utf8'), box, { timeout: 1000 });
  const brands = box.window.REPAIR_BRANDS || [];
  let models = 0;
  db.transaction(() => {
    const ib = db.prepare('INSERT OR IGNORE INTO repair_brands (name, cam, color, sort) VALUES (?,?,?,?)');
    const id = db.prepare('INSERT OR IGNORE INTO repair_devices (brand_id, model, sort) VALUES (?,?,?)');
    brands.forEach((b, i) => {
      ib.run(b.name, b.cam || 'default', b.color || '#1D4ED8', i);
      const bid = db.prepare('SELECT id FROM repair_brands WHERE name = ?').get(b.name).id;
      (b.models || []).forEach((m, j) => { models += id.run(bid, m, j).changes; });
    });
  })();
  return { brands: brands.length, models };
}

// Index des filtres les plus fréquents (listes, tableau de bord, points de caisse)
for (const sql of [
  'CREATE INDEX IF NOT EXISTS idx_repairs_status ON repairs(status)',
  'CREATE INDEX IF NOT EXISTS idx_repairs_created ON repairs(created_at)',
  'CREATE INDEX IF NOT EXISTS idx_repairs_source ON repairs(source, status)',
  'CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, updated_at)',
  'CREATE INDEX IF NOT EXISTS idx_orders_updated ON orders(updated_at)',
  'CREATE INDEX IF NOT EXISTS idx_order_items_order ON order_items(order_id)',
  'CREATE INDEX IF NOT EXISTS idx_sales_created ON sales(created_at)',
  'CREATE INDEX IF NOT EXISTS idx_sales_user ON sales(user_id, day)',
  'CREATE INDEX IF NOT EXISTS idx_expenses_created ON expenses(created_at)',
  'CREATE INDEX IF NOT EXISTS idx_payments_user ON payments(user_id, at)',
  'CREATE INDEX IF NOT EXISTS idx_cash_points_user ON cash_points(user_id, until)',
  'CREATE INDEX IF NOT EXISTS idx_statements_paid ON partner_statements(paid_at)',
]) { try { db.exec(sql); } catch (e) { console.error('✗ index :', e.message); } }
try { db.exec('PRAGMA optimize'); } catch { /* */ }

module.exports = { db, seedRepairDevices, fixBrandName, getSettings, slugify, uniqueSlug, seedIfEmpty, migrateCatalogV2, migrateCatalogV3, migrateCatalogV4, migrateCatalogV5, migrateCatalogV6, DATA_DIR };
