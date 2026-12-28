require('./load-env');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const express = require('express');
const multer = require('multer');
const compression = require('compression');
const { db, getSettings, uniqueSlug, slugify, seedIfEmpty, migrateCatalogV2, migrateCatalogV3, migrateCatalogV4, migrateCatalogV5, migrateCatalogV6, DATA_DIR, seedRepairDevices, fixBrandName } = require('./db');
const notify = require('./notify');
const pdfLib = require('./pdf');
const { buildOrderPdf, buildRepairPdf } = pdfLib;
const crm = require('./crm');
const stock = require('./stock');
const report = require('./report');
const supplier = require('./supplier');
const cash = require('./cash');
const importExcel = require('./import-excel');
const imei = require('./imei');
const seo = require('./seo');
const backup = require('./backup');
const restore = require('./restore');

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';
// Clé secrète : variable d'environnement, sinon générée une fois et conservée en base
// (les sessions admin et les liens PDF restent valides après un redémarrage)
function persistentSecret() {
  const row = db.prepare("SELECT value FROM settings WHERE key = 'secret_key'").get();
  if (row && row.value) return row.value;
  const v = crypto.randomBytes(32).toString('hex');
  db.prepare("INSERT INTO settings (key, value) VALUES ('secret_key', ?)").run(v);
  return v;
}
let SESSION_SECRET = process.env.SESSION_SECRET || persistentSecret(); // relue après une restauration
// Adresse publique du site : ignorée si ce n'est pas une vraie URL ou si c'est une valeur d'exemple
const PUBLIC_URL = (() => {
  const v = String(process.env.PUBLIC_URL || '').trim().replace(/\/+$/, '');
  if (!v) return '';
  if (!/^https?:\/\/[^/\s]+\.[^/\s]+/i.test(v) || /votre-domaine|votre-site|example\.(com|ci)|localhost\.invalid/i.test(v)) {
    console.warn(`⚠️  PUBLIC_URL ignorée (« ${v} » n'est pas l'adresse réelle du site) : l'adresse de la requête sera utilisée.`);
    return '';
  }
  return v;
})();
const UPLOAD_DIR = process.env.UPLOAD_DIR || path.join(DATA_DIR, 'uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
// Photos des téléphones à réparer : hors du dossier public, visibles seulement depuis l'admin / l'atelier
const REPAIR_PHOTO_DIR = path.join(DATA_DIR, 'repair-photos');
fs.mkdirSync(REPAIR_PHOTO_DIR, { recursive: true });

if (!process.env.ADMIN_PASSWORD) {
  console.warn('⚠️  ADMIN_PASSWORD non défini : mot de passe admin par défaut « admin123 ». Changez-le dans .env !');
}
if (seedIfEmpty()) console.log('✓ Base initialisée (catégories de la boutique)');
if (fixBrandName()) console.log('✓ Nom de la boutique corrigé : Frarence’s All Biz');
const rd = seedRepairDevices();
if (rd) console.log(`✓ Réparation : ${rd.brands} marque(s) et ${rd.models} modèle(s) ajoutés à la base`);
const migrated = migrateCatalogV2();
const v3 = migrateCatalogV3();
if (v3) console.log(`✓ Catalogue Xiaomi importé : ${v3.added} produit(s) ajouté(s), ${v3.skipped} déjà présent(s)`);
const v4 = migrateCatalogV4();
if (v4) console.log(`✓ Produits Apple importés (masqués, photos à ajouter) : ${v4.added} ajouté(s), ${v4.skipped} déjà présent(s)`);
const v5 = migrateCatalogV5();
if (v5) console.log(`✓ Catalogue v5 : ${v5.removed} référence(s) retirée(s), ${v5.tablets_added} tablette(s) ajoutée(s), ${v5.variants} produit(s) avec capacités`);
const v6 = migrateCatalogV6();
if (v6) console.log(`✓ Fiches techniques officielles : ${v6.updated} produit(s) complété(s), ${v6.skipped} déjà renseigné(s)`);
if (migrated) console.log(`✓ Catalogue v2 : ${migrated.products_removed} produit(s) de démo retiré(s), ${migrated.categories_removed} ancienne(s) catégorie(s) supprimée(s), ${migrated.categories_added} ajoutée(s)`);

const app = express();
app.disable('x-powered-by');
// Adresse de l'espace admin (variable ADMIN_PATH, ex. « espace-fab-7k2x ») : /admin est alors introuvable
const cleanPath = (v, def) => { const p = String(v || def).replace(/^\/+|\/+$/g, '').replace(/[^a-zA-Z0-9_-]/g, ''); return '/' + (p || def); };
const ADMIN_PATH = cleanPath(process.env.ADMIN_PATH, 'admin');
// Espace réservé aux réparateurs (variable REPAIR_PATH, « atelier » par défaut)
const REPAIR_PATH = cleanPath(process.env.REPAIR_PATH, 'atelier') === ADMIN_PATH ? '/atelier' : cleanPath(process.env.REPAIR_PATH, 'atelier');
// Super CRM de la patronne (variable CRM_PATH, « supercrm » par défaut) : réservé aux administrateurs
const CRM_PATH = [ADMIN_PATH, REPAIR_PATH].includes(cleanPath(process.env.CRM_PATH, 'supercrm')) ? '/supercrm' : cleanPath(process.env.CRM_PATH, 'supercrm');
// Espace dédié de la vendeuse (variable VENTE_PATH, « vente » par défaut) : le Super CRM reste réservé à la patronne
const VENTE_PATH = [ADMIN_PATH, REPAIR_PATH, CRM_PATH].includes(cleanPath(process.env.VENTE_PATH, 'vente')) ? '/vente' : cleanPath(process.env.VENTE_PATH, 'vente');
// En-têtes de sécurité
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  if (req.secure || req.headers['x-forwarded-proto'] === 'https') res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  next();
});
app.set('trust proxy', 1); // derrière l'hébergeur (Render, Railway, Nginx…)
// Compression gzip des pages, scripts et données (5 à 10 fois moins lourd sur mobile)
app.use(compression({ threshold: 1024 }));
// Compteur de modifications : les calculs mis en cache (tableau de bord) sont refaits dès qu'une donnée change
let dataVersion = 0;
app.use((req, res, next) => { if (req.method !== 'GET' && req.method !== 'HEAD') res.on('finish', () => { dataVersion++; }); next(); });
const jsonSmall = express.json({ limit: '1mb' });
const jsonLarge = express.json({ limit: '15mb' }); // import de catalogue
app.use((req, res, next) => (req.path === '/api/admin/import' ? jsonLarge : jsonSmall)(req, res, next));

// ---------- Helpers ----------
const ORDER_STATUSES = ['nouvelle', 'en_attente_acompte', 'confirmee', 'en_livraison', 'livree', 'annulee'];
const DEPOSIT_STATUSES = ['non_requis', 'en_attente', 'a_verifier', 'valide', 'refuse'];
const BADGES = ['nouveau', 'top_deal', 'bestseller', 'promo', 'precommande'];

function toInt(v, def = 0) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? n : def;
}
function str(v, max = 500) {
  return v == null ? '' : String(v).trim().slice(0, max);
}
// ---------- Vente flash ----------
// Dates « AAAA-MM-JJTHH:MM » en heure d'Abidjan (= UTC)
function flashState() {
  const s = getSettings();
  const now = new Date().toISOString().slice(0, 16);
  const live = s.flash_active === '1' && !!s.flash_end && now < s.flash_end && (!s.flash_start || s.flash_start <= now);
  const items = new Map(db.prepare('SELECT product_id, flash_price FROM flash_items').all().map((r) => [r.product_id, r.flash_price]));
  return { live, title: s.flash_title || 'Vente flash', start: s.flash_start || '', end: s.flash_end || '', items };
}

// flash : état de la vente flash à appliquer (prix public) ; absent pour l'admin (prix catalogue)
function parseProduct(row, flash) {
  if (!row) return row;
  let images = [];
  let variants = [];
  try { images = JSON.parse(row.images || '[]'); } catch { images = []; }
  try { variants = JSON.parse(row.variants || '[]'); } catch { variants = []; }
  const out = { ...row, images, variants, featured: !!row.featured, is_new: !!row.is_new, active: !!row.active, flash: false };
  if (flash && typeof flash === 'object') delete out.cost_price; // site public : le prix d'achat reste interne
  if (flash && flash.live && flash.items.has(row.id)) {
    const fp = flash.items.get(row.id);
    const delta = row.price - fp;
    if (delta > 0) {
      out.old_price = Math.max(row.old_price || 0, row.price);
      out.price = fp;
      out.variants = variants.map((v) => ({ ...v, old_price: Math.max(v.old_price || 0, v.price), price: Math.max(0, v.price - delta) }));
      out.flash = true;
    }
  }
  return out;
}
function publicSettings() {
  const s = getSettings();
  return {
    store_name: s.store_name,
    announcement: s.announcement,
    phone: s.phone,
    whatsapp: s.whatsapp,
    email: s.email,
    address: s.address,
    deposit_threshold: toInt(s.deposit_threshold, 10),
    deposit_percent: toInt(s.deposit_percent, 30),
    wave_number: s.wave_number,
    wave_link: s.wave_link,
    wave_name: s.wave_name,
    pickup_address: s.pickup_address,
    installment_percent: toInt(s.installment_percent, 30),
    flash: (() => { const f = flashState(); return { live: f.live, title: f.title, end: f.end, count: f.live ? f.items.size : 0 }; })(),
    banner_image: s.banner_image,
    snow_mode: s.snow_mode || 'auto',
    // Seuls les modes activés dans les réglages sont proposés (Abidjan toujours actif)
    delivery: Object.fromEntries(Object.entries({
      abidjan: { label: 'Livraison Abidjan', fee: toInt(s.fee_abidjan), info: 'À domicile ou au bureau sous 24h ouvrées' },
      retrait: s.enable_retrait === '1' && { label: 'Retrait en agence', fee: toInt(s.fee_retrait), info: s.pickup_address },
      interieur: s.enable_interieur === '1' && { label: 'Intérieur du pays', fee: toInt(s.fee_interieur), info: 'Bouaké, San Pedro, Yamoussoukro… sous 48h – 72h' },
    }).filter(([, v]) => v)),
  };
}
function computeDeposit(itemsCount, total, settings) {
  const required = itemsCount > settings.deposit_threshold;
  return { required, amount: required ? Math.ceil((total * settings.deposit_percent) / 100) : 0 };
}

// ---------- Auth admin ----------
// Deux types de comptes :
//  - « root » : super admin de secours, identifiant « admin » + ADMIN_PASSWORD (variable d'environnement) ;
//  - comptes nominatifs (table admin_users) : numéro + mot de passe ; première connexion / oubli par code WhatsApp.
// Cookie de session signé (HMAC) : sujet.expiration.version.signature — la version déconnecte toutes les sessions.
const SESSION_HOURS = 12;
function sign(payload) {
  return crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('hex');
}
function makeToken(sub, version = 1) {
  const exp = Date.now() + SESSION_HOURS * 3600 * 1000;
  const payload = `${sub}.${exp}.${version}`;
  return `${payload}.${sign(payload)}`;
}
function readToken(token) {
  if (!token) return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const payload = parts.slice(0, 3).join('.');
  const a = Buffer.from(parts[3]);
  const b = Buffer.from(sign(payload));
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  if (Number(parts[1]) <= Date.now()) return null;
  return { sub: parts[0], version: Number(parts[2]) };
}
function getCookie(req, name) {
  const h = req.headers.cookie || '';
  for (const c of h.split(';')) {
    const [k, ...v] = c.trim().split('=');
    if (k === name) return decodeURIComponent(v.join('='));
  }
  return null;
}
// Session courante → { id, name, role, phone, must_change_password } ou null
function currentAdmin(req) {
  const t = readToken(getCookie(req, 'fab_admin'));
  if (!t) return null;
  if (t.sub === 'root') return { id: 0, name: 'Super admin', role: 'superadmin', phone: '', must_change_password: false, root: true };
  const m = /^u(\d+)$/.exec(t.sub);
  if (!m) return null;
  const u = db.prepare('SELECT * FROM admin_users WHERE id = ? AND active = 1').get(Number(m[1]));
  if (!u || u.token_version !== t.version) return null;
  return { id: u.id, name: u.name, role: u.role, phone: u.phone, agency: u.agency || '', must_change_password: !!u.must_change_password };
}
function setSession(req, res, sub, version) {
  const secure = req.secure || req.headers['x-forwarded-proto'] === 'https';
  res.setHeader('Set-Cookie', `fab_admin=${makeToken(sub, version)}; HttpOnly; Path=/; Max-Age=${SESSION_HOURS * 3600}; SameSite=Strict${secure ? '; Secure' : ''}`);
}
function requireAdmin(req, res, next) {
  const a = currentAdmin(req);
  if (!a) return res.status(401).json({ error: 'Non autorisé' });
  // Tant que le mot de passe n'est pas créé, seules la création du mot de passe et la déconnexion sont permises
  if (a.must_change_password && !['/password', '/logout', '/me'].includes(req.path)) return res.status(403).json({ error: 'Créez votre mot de passe pour continuer.', must_change_password: true });
  // Réparateur : uniquement l'onglet Réparations et son mot de passe
  if (a.role === 'reparateur' && !(req.path.startsWith('/repairs') || req.path.startsWith('/sav/') || req.path.startsWith('/parts') || req.path === '/password')) return res.status(403).json({ error: 'Accès réservé aux réparations.' });
  // Vendeuse : SAV (dépôts, sorties, partenaires), caisse et dépenses
  if (a.role === 'vendeur' && !(/^\/(repairs|sav\/|parts|pos|expenses|cash\/)/.test(req.path) || req.path === '/password')) return res.status(403).json({ error: 'Accès réservé à la boutique (SAV et caisse).' });
  req.admin = a;
  next();
}
const requireSuper = (req, res, next) => (req.admin && req.admin.role === 'superadmin' ? next() : res.status(403).json({ error: 'Réservé au super admin.' }));

// Mots de passe : scrypt + sel aléatoire
function hashPassword(pwd) {
  const salt = crypto.randomBytes(16);
  const h = crypto.scryptSync(pwd, salt, 64);
  return `scrypt$${salt.toString('hex')}$${h.toString('hex')}`;
}
function checkPassword(pwd, stored) {
  const [alg, salt, hash] = String(stored || '').split('$');
  if (alg !== 'scrypt' || !salt || !hash) return false;
  const h = crypto.scryptSync(pwd, Buffer.from(salt, 'hex'), 64);
  const ref = Buffer.from(hash, 'hex');
  return ref.length === h.length && crypto.timingSafeEqual(ref, h);
}
function passwordProblem(pwd) {
  if (pwd.length < 8) return 'Le mot de passe doit contenir au moins 8 caractères.';
  if (!/[a-zA-Z]/.test(pwd) || !/\d/.test(pwd)) return 'Le mot de passe doit contenir des lettres et des chiffres.';
  if (/^(.)\1+$/.test(pwd) || /^(12345678|password|motdepasse|azerty12)/i.test(pwd)) return 'Ce mot de passe est trop simple.';
  return null;
}
const phoneKey = (p) => notify.intl(p);

// Limitation des tentatives (par IP et par numéro)
const attempts = new Map();
function tooMany(key, max, windowMin) {
  const now = Date.now();
  const rec = attempts.get(key) || { n: 0, t: now };
  if (now - rec.t > windowMin * 60000) { rec.n = 0; rec.t = now; }
  attempts.set(key, rec);
  return rec.n >= max;
}
const hit = (key) => { const r = attempts.get(key); if (r) r.n++; };
const clearHits = (key) => attempts.delete(key);

// Connexion à l'admin : journal d'activité (tableau de bord) + Telegram du super admin.
// Plus de WhatsApp ici : seul ce qui vient du site (commandes, RDV) part sur WhatsApp.
function loginAlert(who, how, req) {
  const when = new Date().toLocaleString('fr-FR', { timeZone: 'Africa/Abidjan', dateStyle: 'short', timeStyle: 'short' });
  try { db.prepare("INSERT INTO activity (user_name, kind, text) VALUES (?, 'login', ?)").run(who, `Connexion (${how})`); } catch { /* */ }
  notify.sendTelegram(`🔐 Connexion à l'admin : *${who}* (${how}) le ${when}.\nSi ce n'est pas vous, changez le mot de passe et désactivez l'accès.`)
    .catch((e) => console.error('✗ Alerte connexion :', e.message));
}

app.post('/api/admin/login', (req, res) => {
  const ip = `ip:${req.ip}`;
  if (tooMany(ip, 10, 15)) return res.status(429).json({ error: 'Trop de tentatives, réessayez dans 15 minutes.' });
  const id = str(req.body && req.body.phone, 40).trim();
  const pwd = str(req.body && req.body.password, 200);
  // Super admin de secours
  if (!id || id.toLowerCase() === 'admin') {
    const a = crypto.createHash('sha256').update(pwd).digest();
    const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
    if (!crypto.timingSafeEqual(a, b)) { hit(ip); return res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' }); }
    clearHits(ip);
    setSession(req, res, 'root', 1);
    loginAlert('Super admin', 'mot de passe', req);
    return res.json({ ok: true, defaultPassword: !process.env.ADMIN_PASSWORD });
  }
  const phone = phoneKey(id);
  const acc = `acc:${phone}`;
  if (tooMany(acc, 5, 15)) return res.status(429).json({ error: 'Compte temporairement bloqué après plusieurs erreurs. Réessayez dans 15 minutes ou demandez un code WhatsApp.' });
  const u = db.prepare('SELECT * FROM admin_users WHERE phone = ? AND active = 1').get(phone);
  if (u && !u.password_hash) return res.status(400).json({ error: 'Première connexion : demandez votre code WhatsApp.', needs_otp: true });
  if (!u || !checkPassword(pwd, u.password_hash)) { hit(ip); hit(acc); return res.status(401).json({ error: 'Identifiant ou mot de passe incorrect.' }); }
  clearHits(ip); clearHits(acc);
  db.prepare("UPDATE admin_users SET last_login_at = datetime('now') WHERE id = ?").run(u.id);
  setSession(req, res, `u${u.id}`, u.token_version);
  loginAlert(u.name, 'mot de passe', req);
  res.json({ ok: true, must_change_password: !!u.must_change_password });
});

// Code de connexion à usage unique envoyé par WhatsApp (première connexion / mot de passe oublié)
const otpHash = (phone, code) => crypto.createHmac('sha256', SESSION_SECRET).update(`otp:${phone}:${code}`).digest('hex');
app.post('/api/admin/otp/request', async (req, res) => {
  const phone = phoneKey(str(req.body && req.body.phone, 40));
  const generic = { ok: true, message: 'Si ce numéro a un accès administrateur, un code vient de lui être envoyé sur WhatsApp.' };
  if (phone.length < 10) return res.status(400).json({ error: 'Numéro invalide.' });
  if (tooMany(`otpip:${req.ip}`, 10, 60) || tooMany(`otp:${phone}`, 5, 60)) return res.status(429).json({ error: 'Trop de demandes de code. Réessayez plus tard.' });
  hit(`otpip:${req.ip}`); hit(`otp:${phone}`);
  const last = db.prepare('SELECT created_at FROM admin_otps WHERE phone = ? ORDER BY id DESC LIMIT 1').get(phone);
  if (last && Date.now() - last.created_at < 60000) return res.status(429).json({ error: 'Patientez une minute avant de redemander un code.' });
  const u = db.prepare('SELECT * FROM admin_users WHERE phone = ? AND active = 1').get(phone);
  if (!u) return res.json(generic); // ne révèle pas si le numéro existe
  if (!notify.canSendDirect()) return res.status(503).json({ error: 'Envoi WhatsApp indisponible (Green-API non configuré). Contactez le super admin.' });
  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  db.prepare('UPDATE admin_otps SET used = 1 WHERE phone = ? AND used = 0').run(phone);
  db.prepare('INSERT INTO admin_otps (phone, code_hash, expires_at, created_at) VALUES (?, ?, ?, ?)').run(phone, otpHash(phone, code), Date.now() + 10 * 60000, Date.now());
  try {
    await notify.sendDirect(phone, `🔐 *FAB Admin* — votre code de connexion : *${code}*\nIl expire dans 10 minutes. Ne le communiquez à personne.`);
  } catch (e) {
    console.error('✗ Envoi du code :', e.message);
    return res.status(502).json({ error: 'Le code n’a pas pu être envoyé sur WhatsApp. Réessayez dans un instant.' });
  }
  res.json(generic);
});
app.post('/api/admin/otp/verify', (req, res) => {
  const phone = phoneKey(str(req.body && req.body.phone, 40));
  const code = str(req.body && req.body.code, 10).replace(/\D/g, '');
  if (tooMany(`ip:${req.ip}`, 10, 15)) return res.status(429).json({ error: 'Trop de tentatives, réessayez dans 15 minutes.' });
  const otp = db.prepare('SELECT * FROM admin_otps WHERE phone = ? AND used = 0 ORDER BY id DESC LIMIT 1').get(phone);
  const fail = (msg) => { hit(`ip:${req.ip}`); return res.status(401).json({ error: msg }); };
  if (!otp || otp.expires_at < Date.now()) return fail('Code expiré ou inexistant : demandez un nouveau code.');
  if (otp.attempts >= 5) { db.prepare('UPDATE admin_otps SET used = 1 WHERE id = ?').run(otp.id); return fail('Trop d’essais : demandez un nouveau code.'); }
  const ok = code.length === 6 && crypto.timingSafeEqual(Buffer.from(otpHash(phone, code)), Buffer.from(otp.code_hash));
  if (!ok) { db.prepare('UPDATE admin_otps SET attempts = attempts + 1 WHERE id = ?').run(otp.id); return fail('Code incorrect.'); }
  const u = db.prepare('SELECT * FROM admin_users WHERE phone = ? AND active = 1').get(phone);
  if (!u) return fail('Accès désactivé.');
  db.prepare('UPDATE admin_otps SET used = 1 WHERE id = ?').run(otp.id);
  // Connexion par code = mot de passe à (re)créer
  db.prepare("UPDATE admin_users SET must_change_password = 1, last_login_at = datetime('now') WHERE id = ?").run(u.id);
  clearHits(`acc:${phone}`);
  setSession(req, res, `u${u.id}`, u.token_version);
  loginAlert(u.name, 'code WhatsApp', req);
  res.json({ ok: true, must_change_password: true });
});
app.post('/api/admin/logout', (req, res) => {
  res.setHeader('Set-Cookie', 'fab_admin=; HttpOnly; Path=/; Max-Age=0; SameSite=Strict');
  res.json({ ok: true });
});
app.get('/api/admin/me', (req, res) => {
  const a = currentAdmin(req);
  // Liens entre espaces : l'adresse (secrète) du back-office n'est donnée qu'aux administrateurs connectés
  // Chaque rôle n'a que le lien de son espace : patronne (Super CRM + back-office), vendeuse, atelier
  const mgr = a && ['superadmin', 'admin'].includes(a.role);
  const links = !a ? {} : mgr ? { crm: CRM_PATH + '/', admin: ADMIN_PATH + '/' } : a.role === 'vendeur' ? { vente: VENTE_PATH + '/' } : { atelier: REPAIR_PATH + '/' };
  res.json({ authenticated: !!a, user: a, links, defaultPassword: !process.env.ADMIN_PASSWORD, otp_available: notify.canSendDirect() });
});

app.get('/healthz', (req, res) => res.json({ ok: true }));

// ---------- Codes promo ----------
function evaluatePromo(rawCode, subtotal) {
  const code = str(rawCode, 40).toUpperCase();
  if (!code) return null;
  const p = db.prepare('SELECT * FROM promo_codes WHERE code = ?').get(code);
  const today = new Date().toISOString().slice(0, 10);
  if (!p || !p.active) throw new Error(`Le code « ${code} » n'est pas valide.`);
  if (p.starts_at && today < p.starts_at) throw new Error(`Le code « ${code} » n'est pas encore actif.`);
  if (p.expires_at && today > p.expires_at) throw new Error(`Le code « ${code} » a expiré.`);
  if (p.max_uses != null && p.used_count >= p.max_uses) throw new Error(`Le code « ${code} » a atteint sa limite d'utilisation.`);
  if (subtotal < p.min_order) throw new Error(`Le code « ${code} » est valable dès ${p.min_order.toLocaleString('fr-FR')} CFA d'achat.`);
  let discount = p.type === 'fixed' ? p.value : Math.floor((subtotal * p.value) / 100);
  if (p.type === 'percent' && p.max_discount) discount = Math.min(discount, p.max_discount);
  discount = Math.max(0, Math.min(discount, subtotal));
  const label = p.type === 'fixed' ? `-${p.value.toLocaleString('fr-FR')} CFA` : `-${p.value}%`;
  return { id: p.id, code: p.code.toUpperCase(), discount, label, description: p.description };
}

// ---------- Récap PDF ----------
const pdfToken = (ref) => crypto.createHmac('sha256', SESSION_SECRET).update(`pdf:${ref}`).digest('hex').slice(0, 32);
// Adresse publique : PUBLIC_URL, sinon déduite de la requête (derrière le proxy de l'hébergeur)
const baseUrlOf = (req) => (PUBLIC_URL || (req ? `${req.protocol}://${req.get('host')}` : '')).replace(/\/$/, '');
const pdfUrlOf = (base, ref) => (base ? `${base}/r/${encodeURIComponent(ref)}.pdf?k=${pdfToken(ref)}` : null);
const receiptPath = (ref) => `/r/${encodeURIComponent(ref)}.pdf?k=${pdfToken(ref)}&type=recu`;

async function orderAlert(o, base) {
  const pdfUrl = pdfUrlOf(base, o.ref);
  const text = notify.orderMessage(o, base, pdfUrl);
  let file = null;
  try {
    const buffer = await buildOrderPdf(o, getSettings());
    file = { buffer, filename: `Commande-${o.ref}.pdf`, url: pdfUrl && /^https:/.test(pdfUrl) ? pdfUrl : null, caption: `Récap commande ${o.ref}` };
  } catch (e) { console.error('✗ Génération PDF échouée :', e.message); }
  return notify.sendWhatsApp(text, file);
}

// Envoi des alertes WhatsApp sans bloquer la réponse au client
function notifyAsync(kind, ref, base) {
  setImmediate(async () => {
    try {
      const o = loadOrder(ref);
      if (!o) return;
      const r = kind === 'deposit' ? await notify.sendWhatsApp(notify.depositMessage(o, base)) : await orderAlert(o, base);
      if (!r.skipped && kind === 'order') db.prepare('UPDATE orders SET notified = 1 WHERE id = ?').run(o.id);
      if (!r.skipped) console.log(`✓ Alerte WhatsApp envoyée (${kind} ${ref})${r.fileSent ? ' + PDF' : ''}`);
    } catch (e) {
      console.error(`✗ Alerte WhatsApp échouée (${kind} ${ref}) :`, e.message);
    }
  });
}

// Lien signé (envoyé dans l'alerte WhatsApp) : ouvre le PDF sans connexion admin
// Reçu de vente boutique : la vente + les autres achats du même client le même jour
function loadSaleGroup(ref) {
  const s = db.prepare('SELECT * FROM sales WHERE ref = ?').get(ref);
  if (!s) return null;
  let lines = [s];
  if (s.customer_name && s.customer_name.trim()) {
    lines = db.prepare(`SELECT * FROM sales WHERE day = ? AND lower(trim(customer_name)) = lower(trim(?))
      AND (? IS NULL OR customer_phone IS NULL OR customer_phone = ?) ORDER BY id`).all(s.day, s.customer_name, s.customer_phone, s.customer_phone);
    if (!lines.some((x) => x.id === s.id)) lines.push(s);
  }
  const first = lines[0];
  return { ref: s.ref, created_at: s.created_at, customer_name: (first.customer_name || '').trim() || null, customer_phone: first.customer_phone || s.customer_phone, user_name: s.user_name, lines };
}
const saleReceiptPath = (ref) => `/r/${encodeURIComponent(ref)}.pdf?k=${pdfToken(ref)}`;
async function sendSalePdf(req, res, ref, signed) {
  if (signed) {
    const k = String(req.query.k || ''), expected = pdfToken(ref);
    if (k.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(expected))) return res.status(403).send('Lien invalide');
  }
  const g = loadSaleGroup(ref);
  if (!g) return res.status(404).send('Vente introuvable');
  const pdf = await pdfLib.buildSaleReceiptPdf(g, getSettings());
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="Recu-${ref}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}
app.get('/r/:file', async (req, res, next) => {
  const m = /^((?:FAB|REP|SAV|PAR|DEP|V)-[A-Z0-9]{6})\.pdf$/i.exec(req.params.file);
  if (!m) return next();
  const ref = m[1].toUpperCase();
  if (/^(REP|SAV|PAR)-/.test(ref)) return sendRepairPdf(req, res, ref);
  if (ref.startsWith('DEP-')) return sendDepositPdf(req, res, ref);
  if (ref.startsWith('V-')) return sendSalePdf(req, res, ref, true);
  const k = String(req.query.k || '');
  const expected = pdfToken(ref);
  if (k.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(expected))) return res.status(403).send('Lien invalide');
  const o = loadOrder(ref);
  if (!o) return res.status(404).send('Commande introuvable');
  const receipt = req.query.type === 'recu';
  const pdf = await buildOrderPdf(o, getSettings(), receipt ? 'recu' : 'bon');
  const name = `${receipt ? 'Recu' : 'Commande'}-${ref}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${name}"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
});

// ---------- Réparations ----------
const REPAIR_STATUSES = ['nouvelle', 'confirmee', 'en_diagnostic', 'en_reparation', 'prete', 'recuperee', 'annulee'];
// Marques non prises en charge : elles ont leur propre SAV officiel à Abidjan
const REPAIR_EXCLUDED = ['tecno', 'itel', 'infinix'];
const REPAIR_ISSUES = {
  ecran: 'Écran cassé / tactile défaillant',
  batterie: 'Batterie (se décharge vite, gonflée)',
  charge: 'Ne charge plus (connecteur)',
  allumage: 'Ne s’allume plus',
  camera: 'Caméra (floue, ne marche plus)',
  son: 'Haut-parleur / écouteur interne',
  micro: 'Micro (on ne m’entend pas)',
  boutons: 'Boutons (volume, marche)',
  eau: 'Tombé dans l’eau / oxydation',
  biometrie: 'Face ID / empreinte digitale',
  vitre_arriere: 'Vitre arrière cassée',
  reseau: 'Réseau / Wi-Fi / Bluetooth',
  logiciel: 'Logiciel (bloqué, lent, mise à jour)',
  autre: 'Autre problème',
};
function repairSettings() {
  const s = getSettings();
  const agencies = String(s.repair_agencies || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [name, address] = l.split('|').map((x) => (x || '').trim());
    return { name, address: address || '' };
  });
  return {
    agencies,
    days: String(s.repair_days || '1,2,3,4,5,6').split(',').map((d) => toInt(d, -1)).filter((d) => d >= 0 && d <= 6),
    open: /^\d{2}:\d{2}$/.test(s.repair_open) ? s.repair_open : '09:00',
    close: /^\d{2}:\d{2}$/.test(s.repair_close) ? s.repair_close : '18:00',
    slotMinutes: Math.min(Math.max(toInt(s.repair_slot_minutes, 60), 15), 240),
    capacity: Math.max(toInt(s.repair_slot_capacity, 2), 1),
    daysAhead: Math.min(Math.max(toInt(s.repair_days_ahead, 14), 1), 60),
  };
}
const toMin = (hhmm) => { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; };
const toHHMM = (min) => `${String(Math.floor(min / 60)).padStart(2, '0')}:${String(min % 60).padStart(2, '0')}`;
// Abidjan est à UTC+0 toute l'année : la date/heure UTC est l'heure locale
const todayAbj = () => new Date().toISOString().slice(0, 10);
function repairDateAllowed(date, cfg) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(`${date}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) return false;
  const diff = Math.round((d - new Date(`${todayAbj()}T00:00:00Z`)) / 86400000);
  return diff >= 0 && diff <= cfg.daysAhead && cfg.days.includes(d.getUTCDay());
}
function repairSlots(agency, date, cfg) {
  const taken = db.prepare(`SELECT appointment_time AS t, COUNT(*) AS n FROM repairs
    WHERE agency = ? AND appointment_date = ? AND status != 'annulee' GROUP BY appointment_time`).all(agency, date);
  const used = Object.fromEntries(taken.map((r) => [r.t, r.n]));
  const now = new Date();
  const nowMin = now.getUTCHours() * 60 + now.getUTCMinutes();
  const out = [];
  for (let m = toMin(cfg.open); m + cfg.slotMinutes <= toMin(cfg.close); m += cfg.slotMinutes) {
    const t = toHHMM(m);
    const past = date === todayAbj() && m <= nowMin + 30; // au moins 30 min à l'avance
    out.push({ time: t, available: !past && (used[t] || 0) < cfg.capacity });
  }
  return out;
}
function loadRepair(ref) {
  const r = db.prepare('SELECT * FROM repairs WHERE ref = ?').get(ref);
  if (!r) return null;
  try { r.issues = JSON.parse(r.issues || '[]'); } catch { r.issues = []; }
  r.issue_labels = r.issues.map((k) => REPAIR_ISSUES[k] || k);
  try { r.photos = JSON.parse(r.photos || '[]'); } catch { r.photos = []; }
  r.photo_paths = r.photos.map((f) => path.join(REPAIR_PHOTO_DIR, f)).filter((f) => fs.existsSync(f));
  const ag = repairSettings().agencies.find((x) => x.name === r.agency);
  r.agency_address = ag ? ag.address : '';
  return r;
}
const repairReceiptPath = (ref) => `/r/${encodeURIComponent(ref)}.pdf?k=${pdfToken(ref)}&type=recu`;
const serviceReceiptPath = (ref) => `/r/${encodeURIComponent(ref)}.pdf?k=${pdfToken(ref)}&type=prestation`;
// Reçu de prestation (après la réparation) : montants, résultat, signature de retrait
function serviceReceipt(r) {
  const partner = r.partner_id ? db.prepare('SELECT * FROM partners WHERE id = ?').get(r.partner_id) : null;
  const tech = r.assigned_to ? db.prepare('SELECT name FROM admin_users WHERE id = ?').get(r.assigned_to) : null;
  return pdfLib.buildServiceReceiptPdf({ ...r, partner, tech_name: tech ? tech.name : null, signature_path: crmApi.signaturePath ? crmApi.signaturePath(r.signature) : null }, getSettings());
}
// Dépôt groupé : bon de dépôt ou reçu de prestation de tous les téléphones (lien signé)
async function sendDepositPdf(req, res, ref) {
  const k = String(req.query.k || '');
  const expected = pdfToken(ref);
  if (k.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(expected))) return res.status(403).send('Lien invalide');
  const type = req.query.type === 'prestation' ? 'prestation' : 'depot';
  const pdf = crmApi.depositPdf ? await crmApi.depositPdf(ref, type) : null;
  if (!pdf) return res.status(404).send('Dépôt introuvable');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${type === 'prestation' ? 'Recu-prestation' : 'Bon-de-depot'}-${ref}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}
async function sendRepairPdf(req, res, ref) {
  const k = String(req.query.k || '');
  const expected = pdfToken(ref);
  if (k.length !== expected.length || !crypto.timingSafeEqual(Buffer.from(k), Buffer.from(expected))) return res.status(403).send('Lien invalide');
  const r = loadRepair(ref);
  if (!r) return res.status(404).send('Réservation introuvable');
  const pdf = req.query.type === 'prestation' ? await serviceReceipt(r) : await buildRepairPdf(r, getSettings(), req.query.type === 'recu' ? 'recu' : 'bon');
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${req.query.type === 'prestation' ? 'Recu-prestation' : 'Reparation'}-${ref}.pdf"`);
  res.setHeader('Cache-Control', 'private, no-store');
  res.send(pdf);
}
async function repairAlert(r, base) {
  const pdfUrl = base ? `${base}/r/${encodeURIComponent(r.ref)}.pdf?k=${pdfToken(r.ref)}` : null;
  let file = null;
  try {
    const buffer = await buildRepairPdf(r, getSettings(), 'bon');
    file = { buffer, filename: `Reparation-${r.ref}.pdf`, url: pdfUrl && /^https:/.test(pdfUrl) ? pdfUrl : null, caption: `Réparation ${r.ref}` };
  } catch (e) { console.error('✗ PDF réparation :', e.message); }
  const out = await notify.sendWhatsApp(notify.repairMessage(r, base, pdfUrl), file);
  // Les réparateurs de l'atelier concerné reçoivent aussi la demande et la fiche PDF sur leur WhatsApp
  const techs = repairersFor(r.agency).filter((t) => t.notify);
  if (techs.length) out.repairers = await notify.sendToPhones(techs.map((t) => t.phone), notify.repairMessage(r, base, pdfUrl, { path: REPAIR_PATH, label: 'Atelier' }), file);
  return out;
}
// Réparateurs actifs rattachés à un atelier (ou à tous les ateliers)
function repairersFor(agency) {
  return db.prepare(`SELECT * FROM admin_users WHERE role = 'reparateur' AND active = 1 AND (agency IS NULL OR agency = '' OR agency = ?) ORDER BY name`).all(agency || '');
}
// Alerte ciblée à un réparateur (assignation)
async function repairerAlert(tech, r, base) {
  const pdfUrl = base ? `${base}/r/${encodeURIComponent(r.ref)}.pdf?k=${pdfToken(r.ref)}` : null;
  let file = null;
  try { file = { buffer: await buildRepairPdf(r, getSettings(), 'bon'), filename: `Reparation-${r.ref}.pdf`, url: pdfUrl && /^https:/.test(pdfUrl) ? pdfUrl : null, caption: `Réparation ${r.ref}` }; } catch { /* */ }
  return notify.sendToPhones([tech.phone], `👨‍🔧 *${tech.name}, une réparation vous est assignée*\n\n${notify.repairMessage(r, base, pdfUrl, { path: REPAIR_PATH, label: 'Atelier' })}`, file);
}

app.get('/api/repair/config', (req, res) => {
  const cfg = repairSettings();
  res.json({ excluded: REPAIR_EXCLUDED, issues: REPAIR_ISSUES, agencies: cfg.agencies, days: cfg.days, days_ahead: cfg.daysAhead, open: cfg.open, close: cfg.close, today: todayAbj() });
});
// Marques et modèles de la page Réparation (gérés dans Admin › Réparations › Modèles & photos)
function repairCatalog(all = false) {
  const brands = db.prepare(`SELECT * FROM repair_brands ${all ? '' : 'WHERE active = 1'} ORDER BY sort, name`).all();
  const devices = db.prepare(`SELECT * FROM repair_devices ${all ? '' : 'WHERE active = 1'} ORDER BY sort, model`).all();
  return brands.map((b) => ({ ...b, models: devices.filter((d) => d.brand_id === b.id) }));
}
app.get('/api/repair/models', (req, res) => {
  res.set('Cache-Control', 'public, max-age=60');
  res.json(repairCatalog().map((b) => ({ name: b.name, cam: b.cam, color: b.color, models: b.models.map((d) => ({ name: d.model, image: d.image || null })) })));
});
app.get('/api/repair/slots', (req, res) => {
  const cfg = repairSettings();
  const agency = str(req.query.agency, 120);
  const date = str(req.query.date, 10);
  if (!cfg.agencies.some((a) => a.name === agency)) return res.status(400).json({ error: 'Atelier inconnu.' });
  if (!repairDateAllowed(date, cfg)) return res.json({ date, closed: true, slots: [] });
  res.json({ date, slots: repairSlots(agency, date, cfg) });
});
// Photos du client : 3 au maximum, déjà compressées par le navigateur (JPEG ~1280 px)
const repairPhotoUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 2 * 1024 * 1024, files: 3, fields: 5 } }).array('photos', 3);
const photoType = (buf) => buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff ? 'jpg'
  : buf.slice(0, 4).toString('hex') === '89504e47' ? 'png'
  : buf.slice(0, 4).toString() === 'RIFF' && buf.slice(8, 12).toString() === 'WEBP' ? 'webp' : null;
app.post('/api/repairs', (req, res, next) => {
  if (!req.is('multipart/form-data')) return next();
  repairPhotoUpload(req, res, (err) => {
    if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Photo trop lourde (2 Mo maximum).' : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? '3 photos maximum.' : 'Envoi des photos impossible.' });
    try { req.body = JSON.parse(req.body.data || '{}'); } catch { return res.status(400).json({ error: 'Demande invalide.' }); }
    next();
  });
}, (req, res) => {
  try {
    const ipKey = `rep:${req.ip}`;
    if (tooMany(ipKey, 8, 60)) throw new Error('Trop de demandes envoyées : réessayez dans une heure ou contactez-nous sur WhatsApp.');
    const b = req.body || {};
    const files = (req.files || []).map((f) => ({ buf: f.buffer, ext: photoType(f.buffer) }));
    if (files.some((f) => !f.ext)) throw new Error('Format de photo non accepté (JPEG, PNG ou WebP).');
    const cfg = repairSettings();
    const brand = str(b.brand, 60);
    const model = str(b.model, 80);
    if (!brand || !model) throw new Error('Indiquez la marque et le modèle du téléphone.');
    if (REPAIR_EXCLUDED.some((x) => brand.toLowerCase().includes(x))) {
      throw new Error(`Les téléphones ${brand} sont pris en charge par le service après-vente officiel de la marque.`);
    }
    const issues = (Array.isArray(b.issues) ? b.issues : []).filter((k) => REPAIR_ISSUES[k]).slice(0, 14);
    const imeiNum = imei.clean(b.imei);
    if (imeiNum && !imei.valid(imeiNum)) throw new Error('Numéro IMEI invalide : vérifiez les 15 chiffres (tapez *#06# sur le téléphone) ou laissez le champ vide.');
    const description = str(b.description, 1500);
    if (!issues.length && !description) throw new Error('Sélectionnez au moins un problème ou décrivez la panne.');
    if (issues.includes('autre') && !description) throw new Error('Décrivez le problème dans le champ « Autre ».');
    const name = str(b.customer_name, 120);
    const phone = str(b.phone, 40);
    if (!name || phone.replace(/\D/g, '').length < 8) throw new Error('Indiquez votre nom et un numéro de téléphone valide.');
    const agency = str(b.agency, 120);
    if (!cfg.agencies.some((a) => a.name === agency)) throw new Error('Choisissez un atelier.');
    const date = str(b.date, 10);
    const time = str(b.time, 5);
    if (!repairDateAllowed(date, cfg)) throw new Error('Date de rendez-vous indisponible.');
    const ref = db.transaction(() => {
      const slot = repairSlots(agency, date, cfg).find((x) => x.time === time);
      if (!slot || !slot.available) throw new Error('Ce créneau vient d’être réservé : choisissez-en un autre.');
      let r;
      do { r = makeRef().replace('FAB-', 'REP-'); } while (db.prepare('SELECT 1 FROM repairs WHERE ref = ?').get(r));
      db.prepare(`INSERT INTO repairs (ref, brand, model, issues, description, customer_name, phone, agency, appointment_date, appointment_time, imei)
        VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(r, brand, model, JSON.stringify(issues), description, name, phone, agency, date, time, imeiNum || null);
      return r;
    })();
    hit(ipKey);
    if (files.length) {
      const names = files.map((f, i) => { const n = `${ref}-${i + 1}-${crypto.randomBytes(4).toString('hex')}.${f.ext}`; fs.writeFileSync(path.join(REPAIR_PHOTO_DIR, n), f.buf); return n; });
      db.prepare('UPDATE repairs SET photos = ? WHERE ref = ?').run(JSON.stringify(names), ref);
    }
    const base = baseUrlOf(req);
    setImmediate(async () => {
      try {
        const r = loadRepair(ref);
        const out = await repairAlert(r, base);
        if (!out.skipped) { db.prepare('UPDATE repairs SET notified = 1 WHERE ref = ?').run(ref); console.log(`✓ Alerte WhatsApp réparation ${ref}${out.fileSent ? ' + PDF' : ''}`); }
      } catch (e) { console.error(`✗ Alerte réparation ${ref} :`, e.message); }
    });
    res.status(201).json({ ref, receipt_url: repairReceiptPath(ref) });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
app.get('/api/repairs/:ref', (req, res) => {
  const r = loadRepair(str(req.params.ref, 20).toUpperCase());
  if (!r || digits(r.phone) !== digits(req.query.phone)) return res.status(404).json({ error: 'Réservation introuvable. Vérifiez la référence et le numéro.' });
  // Liste blanche : rien d'interne (notes, partenaire, signature, montants détaillés…)
  const pub = Object.fromEntries(['ref', 'brand', 'model', 'issues', 'issue_labels', 'description', 'customer_name', 'phone', 'agency', 'agency_address',
    'appointment_date', 'appointment_time', 'status', 'quote_amount', 'total_amount', 'outcome', 'imei', 'source', 'created_at', 'updated_at'].map((k) => [k, r[k]]));
  res.json({ ...pub, receipt_url: repairReceiptPath(r.ref) });
});

// ---------- API publique ----------
app.get('/api/settings', (req, res) => res.json(publicSettings()));

function listCategories() {
  // product_count d'une catégorie parente inclut ses sous-catégories
  return db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.active = 1 AND (p.category_id = c.id
      OR p.category_id IN (SELECT id FROM categories s WHERE s.parent_id = c.id))) AS product_count
    FROM categories c ORDER BY c.position, c.name`).all();
}
app.get('/api/categories', (req, res) => res.json(listCategories()));

// Liste des produits publics selon les filtres (utilisée par l'API et par les pages envoyées par le serveur)
function listProducts(query) {
  const where = ['p.active = 1'];
  const params = {};
  if (query.category) {
    where.push('(c.slug = @category OR c.parent_id = (SELECT id FROM categories WHERE slug = @category))');
    params.category = str(query.category, 80);
  }
  const flash = flashState();
  if (query.flash) {
    if (!flash.live) return [];
    where.push('p.id IN (SELECT product_id FROM flash_items)');
  }
  if (query.q) {
    where.push('(p.name LIKE @q OR p.brand LIKE @q OR p.sku LIKE @q OR p.description LIKE @q)');
    params.q = `%${str(query.q, 100)}%`;
  }
  if (query.featured) where.push('p.featured = 1');
  if (query.is_new) where.push('p.is_new = 1');
  if (query.promo) where.push('p.old_price > p.price');
  if (query.min) { where.push('p.price >= @min'); params.min = toInt(query.min); }
  if (query.max) { where.push('p.price <= @max'); params.max = toInt(query.max); }
  if (query.instock) where.push('p.stock > 0');
  const sorts = {
    recent: 'p.created_at DESC, p.id DESC',
    price_asc: 'p.price ASC',
    price_desc: 'p.price DESC',
    discount: '(CAST(COALESCE(p.old_price, p.price) - p.price AS REAL) / COALESCE(p.old_price, p.price)) DESC',
    name: 'p.name ASC',
    featured: 'p.featured DESC, p.is_new DESC, p.id DESC',
  };
  // Par défaut : prix croissant (les produits disponibles passent toujours avant les ruptures de stock)
  const sortKey = sorts[query.sort] ? query.sort : 'price_asc';
  const order = `(p.stock > 0) DESC, ${sorts[sortKey]}, p.id DESC`;
  const limit = Math.min(Math.max(toInt(query.limit, 60), 1), 200);
  const rows = db.prepare(`SELECT p.*, c.name AS category_name, c.slug AS category_slug
    FROM products p LEFT JOIN categories c ON c.id = p.category_id
    WHERE ${where.join(' AND ')} ORDER BY ${order} LIMIT ${limit}`).all(params);
  const list = rows.map((r) => parseProduct(r, flash));
  // Prix réellement affiché (vente flash comprise)
  if (sortKey === 'price_asc' || sortKey === 'price_desc') {
    const dir = sortKey === 'price_asc' ? 1 : -1;
    list.sort((a, b) => ((b.stock > 0) - (a.stock > 0)) || dir * (a.price - b.price));
  }
  return list;
}
app.get('/api/products', (req, res) => res.json(listProducts(req.query)));

app.get('/api/products/:idOrSlug', (req, res) => {
  const key = req.params.idOrSlug;
  const row = db.prepare(`SELECT p.*, c.name AS category_name, c.slug AS category_slug
    FROM products p LEFT JOIN categories c ON c.id = p.category_id
    WHERE (p.id = ? OR p.slug = ?) AND p.active = 1`).get(toInt(key, -1), key);
  if (!row) return res.status(404).json({ error: 'Produit introuvable' });
  const flash = flashState();
  res.json({ ...parseProduct(row, flash), related: relatedProducts(row, flash) });
});
function relatedProducts(row, flash) {
  return db.prepare(`SELECT * FROM products WHERE active = 1 AND category_id IS ? AND id != ? ORDER BY (stock > 0) DESC, price ASC LIMIT 6`)
    .all(row.category_id, row.id).map((r) => parseProduct(r, flash));
}

// Validation d'un panier (prix réels côté serveur)
// Couleurs proposées pour un produit (ligne « Couleurs disponibles: a, b » des caractéristiques)
function colorsOf(p) {
  const m = /^Couleurs disponibles\s*:\s*(.+)$/im.exec(p.specs || '');
  return m ? m[1].split(',').map((x) => x.trim()).filter(Boolean) : [];
}

function priceCart(items) {
  if (!Array.isArray(items) || items.length === 0) throw new Error('Votre panier est vide.');
  if (items.length > 100) throw new Error('Panier trop volumineux.');
  const get = db.prepare('SELECT * FROM products WHERE id = ? AND active = 1');
  const lines = [];
  const perProduct = new Map(); // quantité totale par produit (toutes couleurs confondues)
  const flash = flashState();
  for (const it of items) {
    const qty = toInt(it.qty);
    if (qty < 1 || qty > 999) throw new Error('Quantité invalide.');
    const raw = get.get(toInt(it.id));
    if (!raw) throw new Error('Un produit de votre panier n\'est plus disponible.');
    const p = parseProduct(raw, flash); // prix effectif (vente flash comprise)
    // Capacité RAM/ROM : obligatoire si le produit en propose plusieurs
    let capacity = str(it.capacity, 60);
    let unitPrice = p.price;
    if (p.variants.length) {
      const v = p.variants.find((x) => x.label.toLowerCase() === capacity.toLowerCase()) || (p.variants.length === 1 && !capacity ? p.variants[0] : null);
      if (!v) throw new Error(capacity ? `Capacité « ${capacity} » indisponible pour « ${p.name} ».` : `Choisissez la capacité de « ${p.name} ».`);
      capacity = v.label; unitPrice = v.price;
    } else capacity = '';
    const colors = colorsOf(p);
    let variant = str(it.variant, 80);
    if (variant && !colors.some((c) => c.toLowerCase() === variant.toLowerCase())) throw new Error(`Couleur « ${variant} » indisponible pour « ${p.name} ».`);
    if (variant) variant = colors.find((c) => c.toLowerCase() === variant.toLowerCase());
    const total = (perProduct.get(p.id) || 0) + qty;
    perProduct.set(p.id, total);
    if (p.stock < total) throw new Error(`Stock insuffisant pour « ${p.name} » (reste ${p.stock}).`);
    const label = [p.name + (capacity ? ` ${capacity}` : ''), variant].filter(Boolean).join(' — ');
    lines.push({ product_id: p.id, variant: variant || '', capacity, name: label, sku: p.sku, image: p.images[0] || null, price: unitPrice, qty });
  }
  const subtotal = lines.reduce((s, l) => s + l.price * l.qty, 0);
  const itemsCount = lines.reduce((s, l) => s + l.qty, 0);
  return { lines, subtotal, itemsCount };
}

app.post('/api/cart/quote', (req, res) => {
  try {
    const s = publicSettings();
    const { lines, subtotal, itemsCount } = priceCart(req.body.items);
    const mode = s.delivery[req.body.delivery_mode] ? req.body.delivery_mode : 'abidjan';
    const fee = s.delivery[mode].fee;
    let promo = null, promoError = null;
    try { promo = evaluatePromo(req.body.promo_code, subtotal); } catch (e) { promoError = e.message; }
    const discount = promo ? promo.discount : 0;
    const total = subtotal - discount + fee;
    res.json({ lines, subtotal, itemsCount, delivery_fee: fee, discount, promo: promo && { code: promo.code, label: promo.label, discount }, promo_error: promoError,
      total, deposit: computeDeposit(itemsCount, total, s) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

function makeRef() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let r = 'FAB-';
  for (let i = 0; i < 6; i++) r += alphabet[crypto.randomInt(alphabet.length)];
  return r;
}

app.post('/api/orders', (req, res) => {
  try {
    const b = req.body || {};
    const s = publicSettings();
    const customer = {
      name: str(b.customer_name, 120),
      phone: str(b.phone, 40),
      city: str(b.city, 120),
      address: str(b.address, 300),
      notes: str(b.notes, 1000),
    };
    if (!customer.name || !customer.phone || !customer.city || !customer.address) {
      return res.status(400).json({ error: 'Merci de remplir nom, téléphone, commune et adresse.' });
    }
    if (customer.phone.replace(/\D/g, '').length < 8) return res.status(400).json({ error: 'Numéro de téléphone invalide.' });
    const mode = s.delivery[b.delivery_mode] ? b.delivery_mode : null;
    if (!mode) return res.status(400).json({ error: 'Mode de livraison invalide.' });

    const create = db.transaction(() => {
      const { lines, subtotal, itemsCount } = priceCart(b.items);
      const fee = s.delivery[mode].fee;
      const promo = evaluatePromo(b.promo_code, subtotal); // lève une erreur si le code est invalide
      const discount = promo ? promo.discount : 0;
      const total = subtotal - discount + fee;
      const deposit = computeDeposit(itemsCount, total, s);
      let waveRef = null, wavePhone = null, depositStatus = 'non_requis', status = 'nouvelle';
      if (deposit.required) {
        waveRef = str(b.wave_ref, 80) || null;
        wavePhone = str(b.wave_phone, 40) || null;
        depositStatus = waveRef ? 'a_verifier' : 'en_attente';
        status = 'en_attente_acompte';
      }
      let ref;
      do { ref = makeRef(); } while (db.prepare('SELECT 1 FROM orders WHERE ref = ?').get(ref));
      const info = db.prepare(`INSERT INTO orders (ref, customer_name, phone, city, address, notes, delivery_mode, delivery_fee,
        subtotal, total, items_count, deposit_required, deposit_amount, wave_ref, wave_phone, deposit_status, status, promo_code, discount, installment)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(ref, customer.name, customer.phone, customer.city, customer.address,
        customer.notes, mode, fee, subtotal, total, itemsCount, deposit.required ? 1 : 0, deposit.amount, waveRef, wavePhone, depositStatus, status,
        promo ? promo.code : null, discount, b.installment ? 1 : 0);
      if (promo) db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE id = ?').run(promo.id);
      const insItem = db.prepare('INSERT INTO order_items (order_id, product_id, name, sku, image, price, qty) VALUES (?,?,?,?,?,?,?)');
      const decStock = db.prepare('UPDATE products SET stock = stock - ? WHERE id = ?');
      for (const l of lines) {
        insItem.run(info.lastInsertRowid, l.product_id, l.name, l.sku, l.image, l.price, l.qty);
        decStock.run(l.qty, l.product_id);
      }
      return ref;
    });
    const ref = create();
    notifyAsync('order', ref, baseUrlOf(req));
    res.status(201).json({ ref, receipt_url: receiptPath(ref) });
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

function loadOrder(ref) {
  const o = db.prepare('SELECT * FROM orders WHERE ref = ?').get(ref);
  if (!o) return null;
  o.items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(o.id);
  return o;
}
const digits = (s) => String(s || '').replace(/\D/g, '').slice(-8);

// Suivi client : ref + téléphone obligatoires
app.get('/api/orders/:ref', (req, res) => {
  const o = loadOrder(str(req.params.ref, 20).toUpperCase());
  if (!o || digits(o.phone) !== digits(req.query.phone)) return res.status(404).json({ error: 'Commande introuvable. Vérifiez la référence et le numéro.' });
  const { admin_note, ...pub } = o;
  res.json({ ...pub, receipt_url: receiptPath(o.ref) });
});

// Le client renseigne la référence de sa transaction Wave après coup
app.post('/api/orders/:ref/deposit', (req, res) => {
  const o = loadOrder(str(req.params.ref, 20).toUpperCase());
  if (!o || digits(o.phone) !== digits(req.body.phone)) return res.status(404).json({ error: 'Commande introuvable.' });
  if (!o.deposit_required) return res.status(400).json({ error: 'Aucun acompte requis pour cette commande.' });
  if (o.deposit_status === 'valide') return res.status(400).json({ error: 'Acompte déjà validé.' });
  const waveRef = str(req.body.wave_ref, 80);
  if (!waveRef) return res.status(400).json({ error: 'Référence de transaction Wave requise.' });
  db.prepare(`UPDATE orders SET wave_ref = ?, wave_phone = ?, deposit_status = 'a_verifier', updated_at = datetime('now') WHERE id = ?`)
    .run(waveRef, str(req.body.wave_phone, 40) || o.wave_phone, o.id);
  notifyAsync('deposit', o.ref, baseUrlOf(req));
  res.json({ ok: true });
});

// ---------- API admin ----------
const admin = express.Router();
admin.use(requireAdmin);
// CRM : SAV boutique, partenaires, journal d'activité
const crmApi = { db, str, toInt, todayAbj, loadRepair, getSettings, REPAIR_ISSUES, repairSettings, pdf: pdfLib, DATA_DIR, pdfToken, dataVersion: () => dataVersion, saleReceiptPath };
admin.get('/pos/sales/:ref/receipt.pdf', (req, res) => sendSalePdf(req, res, str(req.params.ref, 12).toUpperCase(), false));
crm.mount(admin, crmApi);
stock.mount(admin, crmApi); // stock de pièces, caisse boutique, dépenses
report.mount(admin, crmApi); // tableau de bord de la patronne
supplier.mount(admin, crmApi); // listes de prix des fournisseurs (photo → produits)
cash.mount(admin, crmApi); // points de caisse (vendeuse → patronne)
importExcel.mount(admin, crmApi); // migration du fichier Excel des ventes

// Mon mot de passe (création à la première connexion, ou changement)
admin.post('/password', (req, res) => {
  if (req.admin.root) return res.status(400).json({ error: 'Le mot de passe du super admin se change via la variable ADMIN_PASSWORD de l’hébergeur.' });
  const u = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(req.admin.id);
  const pwd = str(req.body.new_password, 200);
  if (!u.must_change_password && !checkPassword(str(req.body.current_password, 200), u.password_hash)) return res.status(400).json({ error: 'Mot de passe actuel incorrect.' });
  const problem = passwordProblem(pwd);
  if (problem) return res.status(400).json({ error: problem });
  if (u.password_hash && checkPassword(pwd, u.password_hash)) return res.status(400).json({ error: 'Choisissez un mot de passe différent de l’ancien.' });
  // Nouvelle version de session : toutes les autres sessions sont déconnectées
  db.prepare('UPDATE admin_users SET password_hash = ?, must_change_password = 0, token_version = token_version + 1 WHERE id = ?').run(hashPassword(pwd), u.id);
  setSession(req, res, `u${u.id}`, u.token_version + 1);
  res.json({ ok: true });
});

// Utilisateurs de l'admin (super admin uniquement)
admin.get('/users', requireSuper, (req, res) => {
  res.json(db.prepare('SELECT id, name, phone, role, agency, notify, active, must_change_password, (password_hash IS NOT NULL) AS has_password, last_login_at, created_at FROM admin_users ORDER BY id').all());
});
admin.post('/users', requireSuper, (req, res) => {
  const name = str(req.body.name, 80);
  const phone = phoneKey(str(req.body.phone, 40));
  const role = ['superadmin', 'reparateur', 'vendeur'].includes(req.body.role) ? req.body.role : 'admin';
  const agency = role === 'reparateur' ? str(req.body.agency, 120) : '';
  if (!name) return res.status(400).json({ error: 'Nom requis.' });
  if (phone.length < 10) return res.status(400).json({ error: 'Numéro WhatsApp invalide (ex. 07 88 00 86 00 ou +225…).' });
  if (db.prepare('SELECT 1 FROM admin_users WHERE phone = ?').get(phone)) return res.status(400).json({ error: 'Ce numéro a déjà un accès.' });
  const info = db.prepare('INSERT INTO admin_users (name, phone, role, agency, notify) VALUES (?, ?, ?, ?, ?)').run(name, phone, role, agency || null, req.body.notify === false ? 0 : 1);
  res.status(201).json({ id: info.lastInsertRowid });
});
admin.put('/users/:id', requireSuper, (req, res) => {
  const u = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(toInt(req.params.id));
  if (!u) return res.status(404).json({ error: 'Utilisateur introuvable.' });
  const name = req.body.name !== undefined ? str(req.body.name, 80) || u.name : u.name;
  const role = ['superadmin', 'admin', 'reparateur', 'vendeur'].includes(req.body.role) ? req.body.role : u.role;
  const active = req.body.active === undefined ? u.active : (req.body.active ? 1 : 0);
  const agency = req.body.agency !== undefined ? str(req.body.agency, 120) || null : u.agency;
  const notifyOn = req.body.notify === undefined ? u.notify : (req.body.notify ? 1 : 0);
  // Désactivation ou changement de rôle : déconnexion immédiate
  const bump = active !== u.active || role !== u.role ? 1 : 0;
  db.prepare('UPDATE admin_users SET name = ?, role = ?, active = ?, agency = ?, notify = ?, token_version = token_version + ? WHERE id = ?').run(name, role, active, agency, notifyOn, bump, u.id);
  res.json({ ok: true });
});
admin.post('/users/:id/reset', requireSuper, (req, res) => {
  const r = db.prepare('UPDATE admin_users SET password_hash = NULL, must_change_password = 1, token_version = token_version + 1 WHERE id = ?').run(toInt(req.params.id));
  if (!r.changes) return res.status(404).json({ error: 'Utilisateur introuvable.' });
  res.json({ ok: true });
});
admin.delete('/users/:id', requireSuper, (req, res) => {
  db.prepare('DELETE FROM admin_users WHERE id = ?').run(toInt(req.params.id));
  res.json({ ok: true });
});
// Invitation WhatsApp : lien vers l'admin + marche à suivre
function inviteText(u, link, tempPwd) {
  const intro = u.role === 'reparateur'
    ? `👋 Bonjour ${u.name}, votre accès *réparateur* à *${getSettings().store_name}* est prêt. Vous recevrez sur WhatsApp les nouvelles demandes de réparation${u.agency ? ` (${u.agency})` : ''} avec leur fiche PDF.`
    : u.role === 'vendeur'
      ? `👋 Bonjour ${u.name}, votre accès *boutique* (SAV, partenaires, caisse) à *${getSettings().store_name}* est prêt.`
      : `👋 Bonjour ${u.name}, votre accès à l'administration de *${getSettings().store_name}* est prêt.`;
  const steps = tempPwd
    ? `1. Ouvrez : ${link}\n2. Numéro : ${u.phone.startsWith('225') ? u.phone.slice(3) : '+' + u.phone}\n3. Mot de passe provisoire : *${tempPwd}*\n4. Créez ensuite votre propre mot de passe.`
    : `1. Ouvrez : ${link}\n2. Cliquez sur « Première connexion », saisissez ce numéro\n3. Entrez le code reçu ici sur WhatsApp, puis créez votre mot de passe.`;
  return `${intro}\n\n${steps}\n\nGardez ce lien pour vous.`;
}
const linkFor = (req, u) => `${baseUrlOf(req)}${u.role === 'reparateur' ? REPAIR_PATH : u.role === 'vendeur' ? VENTE_PATH : ADMIN_PATH}/`;
admin.post('/users/:id/invite', requireSuper, async (req, res) => {
  const u = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(toInt(req.params.id));
  if (!u) return res.status(404).json({ error: 'Utilisateur introuvable.' });
  try {
    await notify.sendDirect(u.phone, inviteText(u, linkFor(req, u)));
    res.json({ ok: true });
  } catch (e) { res.status(502).json({ error: e.message, fallback: true }); }
});
// Secours sans Green-API : mot de passe provisoire à transmettre depuis son propre WhatsApp
admin.post('/users/:id/temp-password', requireSuper, (req, res) => {
  const u = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(toInt(req.params.id));
  if (!u) return res.status(404).json({ error: 'Utilisateur introuvable.' });
  const abc = 'ABCDEFGHJKMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const pwd = Array.from(crypto.randomBytes(10), (b) => abc[b % abc.length]).join('');
  db.prepare('UPDATE admin_users SET password_hash = ?, must_change_password = 1, token_version = token_version + 1 WHERE id = ?').run(hashPassword(pwd), u.id);
  res.json({ ok: true, password: pwd, phone: u.phone, message: inviteText(u, linkFor(req, u), pwd) });
});

const upload = multer({
  storage: multer.diskStorage({
    destination: UPLOAD_DIR,
    filename: (req, file, cb) => {
      const ext = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp', 'image/gif': '.gif', 'image/avif': '.avif' }[file.mimetype] || '.img';
      cb(null, `${Date.now()}-${crypto.randomBytes(6).toString('hex')}${ext}`);
    },
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 8 },
  fileFilter: (req, file, cb) => cb(null, /^image\/(jpeg|png|webp|gif|avif)$/.test(file.mimetype)),
});

admin.post('/upload', upload.array('images', 8), (req, res) => {
  res.json({ urls: (req.files || []).map((f) => `/uploads/${f.filename}`) });
});

admin.get('/stats', (req, res) => {
  const one = (sql) => db.prepare(sql).get();
  res.json({
    products: one('SELECT COUNT(*) AS n FROM products').n,
    repairs_pending: one(`SELECT COUNT(*) AS n FROM repairs WHERE status IN ('nouvelle','confirmee','en_diagnostic','en_reparation','prete')`).n,
    repairs_today: db.prepare(`SELECT COUNT(*) AS n FROM repairs WHERE appointment_date = ? AND status != 'annulee'`).get(todayAbj()).n,
    low_stock: one('SELECT COUNT(*) AS n FROM products WHERE stock <= 3 AND active = 1').n,
    orders: one('SELECT COUNT(*) AS n FROM orders').n,
    pending: one(`SELECT COUNT(*) AS n FROM orders WHERE status IN ('nouvelle','en_attente_acompte','confirmee','en_livraison')`).n,
    deposits_to_check: one(`SELECT COUNT(*) AS n FROM orders WHERE deposit_status = 'a_verifier'`).n,
    revenue: one(`SELECT COALESCE(SUM(total),0) AS n FROM orders WHERE status = 'livree'`).n,
    revenue_pending: one(`SELECT COALESCE(SUM(total),0) AS n FROM orders WHERE status IN ('nouvelle','en_attente_acompte','confirmee','en_livraison')`).n,
    recent: db.prepare('SELECT ref, customer_name, total, status, deposit_status, created_at FROM orders ORDER BY id DESC LIMIT 8').all(),
  });
});

admin.get('/products', (req, res) => {
  const rows = db.prepare(`SELECT p.*, c.name AS category_name FROM products p
    LEFT JOIN categories c ON c.id = p.category_id ORDER BY p.id DESC`).all();
  res.json(rows.map(parseProduct));
});

// Capacités RAM/ROM : tableau [{label, price, old_price}] ou texte « 6/128=143000 | 8/256=163000 »
function capLabel(l) {
  const m = /^\s*(\d+)\s*(?:go|gb)?\s*[/+]\s*(\d+)\s*(?:go|gb|to|tb)?\s*$/i.exec(l);
  if (!m) return str(l, 60);
  const rom = Number(m[2]);
  return `${m[1]} Go + ${rom >= 1024 && rom % 1024 === 0 ? rom / 1024 + ' To' : rom + ' Go'}`;
}
function parseVariants(input) {
  let list = [];
  if (Array.isArray(input)) list = input;
  else if (typeof input === 'string' && input.trim()) {
    list = input.split(/[|\n;]/).map((part) => {
      const [label, price, old] = part.split('=').map((x) => (x || '').trim());
      return { label, price, old_price: old };
    });
  }
  const out = [];
  for (const v of list) {
    const label = capLabel(String(v.label || ''));
    const price = parseInt(String(v.price ?? '').replace(/[^\d]/g, ''), 10);
    if (!label || !Number.isFinite(price) || price <= 0) continue;
    const old = parseInt(String(v.old_price ?? '').replace(/[^\d]/g, ''), 10);
    if (out.some((x) => x.label.toLowerCase() === label.toLowerCase())) continue;
    out.push(Number.isFinite(old) && old > price ? { label, price, old_price: old } : { label, price });
  }
  return out.slice(0, 12);
}

function productFromBody(b, existingId) {
  const name = str(b.name, 200);
  if (!name) throw new Error('Le nom du produit est obligatoire.');
  const variants = parseVariants(b.variants);
  // Avec des capacités, le prix affiché (« dès ») est celui de la moins chère
  const price = variants.length ? Math.min(...variants.map((v) => v.price)) : toInt(b.price, -1);
  if (price < 0) throw new Error('Prix invalide.');
  const oldPrice = b.old_price === '' || b.old_price == null ? null : toInt(b.old_price, 0) || null;
  let images = Array.isArray(b.images) ? b.images : [];
  images = images.map((u) => str(u, 1000)).filter((u) => /^(\/uploads\/|\/assets\/|https?:\/\/)/.test(u)).slice(0, 10);
  const categoryId = b.category_id ? toInt(b.category_id) : null;
  if (categoryId && !db.prepare('SELECT 1 FROM categories WHERE id = ?').get(categoryId)) throw new Error('Catégorie invalide.');
  return {
    name,
    slug: uniqueSlug('products', name, existingId),
    sku: str(b.sku, 80) || null,
    brand: str(b.brand, 80) || null,
    category_id: categoryId,
    price,
    old_price: oldPrice && oldPrice > price ? oldPrice : null,
    stock: Math.max(0, toInt(b.stock, 0)),
    cost_price: b.cost_price === '' || b.cost_price == null ? null : Math.max(0, toInt(b.cost_price, 0)) || null,
    badge: BADGES.includes(b.badge) ? b.badge : null,
    description: str(b.description, 5000),
    specs: str(b.specs, 5000),
    images: JSON.stringify(images),
    variants: JSON.stringify(variants),
    featured: b.featured ? 1 : 0,
    is_new: b.is_new ? 1 : 0,
    active: b.active === false ? 0 : 1,
  };
}

admin.post('/products', (req, res) => {
  try {
    const p = productFromBody(req.body);
    const info = db.prepare(`INSERT INTO products (name, slug, sku, brand, category_id, price, old_price, stock, cost_price, badge, description, specs, images, variants, featured, is_new, active)
      VALUES (@name, @slug, @sku, @brand, @category_id, @price, @old_price, @stock, @cost_price, @badge, @description, @specs, @images, @variants, @featured, @is_new, @active)`).run(p);
    res.status(201).json({ id: info.lastInsertRowid });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

admin.put('/products/:id', (req, res) => {
  try {
    const id = toInt(req.params.id);
    if (!db.prepare('SELECT 1 FROM products WHERE id = ?').get(id)) return res.status(404).json({ error: 'Produit introuvable' });
    const p = productFromBody(req.body, id);
    db.prepare(`UPDATE products SET name=@name, slug=@slug, sku=@sku, brand=@brand, category_id=@category_id, price=@price, old_price=@old_price,
      stock=@stock, cost_price=@cost_price, badge=@badge, description=@description, specs=@specs, images=@images, variants=@variants, featured=@featured, is_new=@is_new, active=@active,
      updated_at=datetime('now') WHERE id=@id`).run({ ...p, id });
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// ---------- Import de catalogue (CSV converti en JSON côté admin) ----------
const yes = (v) => /^(1|oui|yes|true|x|vrai)$/i.test(String(v ?? '').trim());
const money = (v) => {
  const n = parseInt(String(v ?? '').replace(/[^\d]/g, ''), 10);
  return Number.isFinite(n) ? n : null;
};
admin.post('/import', (req, res) => {
  const rows = Array.isArray(req.body.rows) ? req.body.rows.slice(0, 3000) : [];
  if (!rows.length) return res.status(400).json({ error: 'Aucune ligne à importer.' });
  const markup = Math.max(0, toInt(req.body.markup, 0));
  const replace = !!req.body.replace;
  const report = { created: 0, updated: 0, categories_created: 0, deleted: 0, errors: [] };
  const findCat = db.prepare('SELECT id FROM categories WHERE lower(name) = lower(?) OR slug = ?');
  const insCat = db.prepare('INSERT INTO categories (name, slug, icon, position) VALUES (?, ?, ?, (SELECT COALESCE(MAX(position),0)+1 FROM categories))');
  const bySku = db.prepare('SELECT id FROM products WHERE sku = ? COLLATE NOCASE');
  const ins = db.prepare(`INSERT INTO products (name, slug, sku, brand, category_id, price, old_price, stock, badge, description, specs, images, variants, featured, is_new, active)
    VALUES (@name, @slug, @sku, @brand, @category_id, @price, @old_price, @stock, @badge, @description, @specs, @images, @variants, @featured, @is_new, @active)`);
  const upd = db.prepare(`UPDATE products SET name=@name, slug=@slug, sku=@sku, brand=@brand, category_id=@category_id, price=@price, old_price=@old_price,
    stock=@stock, badge=@badge, description=@description, specs=@specs, images=@images, variants=@variants, featured=@featured, is_new=@is_new, active=@active, updated_at=datetime('now') WHERE id=@id`);
  try {
    db.transaction(() => {
      if (replace) report.deleted = db.prepare('DELETE FROM products').run().changes;
      rows.forEach((r, i) => {
        const line = i + 2; // ligne 1 = en-têtes
        try {
          const name = str(r.name, 200);
          if (!name) throw new Error('nom manquant');
          // Capacités : « 6/128=143000 | 8/256=163000 » (prix fournisseur, la majoration s'applique aussi)
          const capVariants = parseVariants(r.variants || '').map((v) => ({ ...v, price: v.price + markup, ...(v.old_price ? { old_price: v.old_price + markup } : {}) }));
          const base = capVariants.length ? Math.min(...capVariants.map((v) => v.price)) - markup : money(r.price);
          if (base == null) throw new Error('prix manquant ou invalide');
          const oldBase = money(r.old_price);
          let categoryId = null;
          const catName = str(r.category, 80);
          if (catName) {
            const found = findCat.get(catName, slugify(catName));
            if (found) categoryId = found.id;
            else { categoryId = insCat.run(catName, uniqueSlug('categories', catName), str(r.category_icon, 40) || 'category').lastInsertRowid; report.categories_created++; }
          }
          const images = String(r.images || '').split(/[|\n]/).map((u) => u.trim()).filter((u) => /^(https?:\/\/|\/uploads\/|\/assets\/)/.test(u)).slice(0, 10);
          const price = base + markup;
          const oldPrice = oldBase != null && oldBase > 0 ? oldBase + markup : null;
          const sku = str(r.sku, 80) || null;
          const existing = sku && !replace ? bySku.get(sku) : null;
          const row = {
            name, sku, brand: str(r.brand, 80) || null, category_id: categoryId,
            price, old_price: oldPrice && oldPrice > price ? oldPrice : null,
            stock: r.stock === '' || r.stock == null ? 10 : Math.max(0, toInt(r.stock, 0)),
            badge: BADGES.includes(String(r.badge || '').toLowerCase()) ? String(r.badge).toLowerCase() : null,
            description: str(r.description, 5000),
            specs: str(String(r.specs || '').split('|').map((x) => x.trim()).filter(Boolean).join('\n'), 5000),
            images: JSON.stringify(images),
            variants: JSON.stringify(capVariants),
            featured: yes(r.featured) ? 1 : 0, is_new: yes(r.is_new) ? 1 : 0,
            active: r.active === undefined || r.active === '' ? 1 : yes(r.active) ? 1 : 0,
          };
          if (existing) {
            // Mise à jour : seules les colonnes renseignées dans le fichier remplacent les valeurs actuelles
            const cur = db.prepare('SELECT * FROM products WHERE id = ?').get(existing.id);
            const has = (k) => r[k] !== undefined && String(r[k]).trim() !== '';
            const merged = {
              ...row,
              sku: cur.sku,
              brand: has('brand') ? row.brand : cur.brand,
              category_id: has('category') ? row.category_id : cur.category_id,
              old_price: has('old_price') ? row.old_price : (cur.old_price && cur.old_price > price ? cur.old_price : null),
              stock: has('stock') ? row.stock : cur.stock,
              badge: has('badge') ? row.badge : cur.badge,
              description: has('description') ? row.description : cur.description,
              specs: has('specs') ? row.specs : cur.specs,
              images: has('images') ? row.images : cur.images,
              variants: has('variants') ? row.variants : cur.variants,
              price: has('variants') || has('price') ? row.price : cur.price,
              featured: has('featured') ? row.featured : cur.featured,
              is_new: has('is_new') ? row.is_new : cur.is_new,
              active: has('active') ? row.active : cur.active,
            };
            upd.run({ ...merged, slug: uniqueSlug('products', name, existing.id), id: existing.id });
            report.updated++;
          }
          else { ins.run({ ...row, slug: uniqueSlug('products', name) }); report.created++; }
        } catch (e) {
          report.errors.push({ line, name: str(r.name, 60), error: e.message });
        }
      });
    })();
    res.json(report);
  } catch (e) { res.status(400).json({ error: e.message }); }
});

// Ajustement de prix en masse (ex. +5 000 CFA sur toute une catégorie)
admin.post('/products/bulk-price', (req, res) => {
  const amount = toInt(req.body.amount, 0);
  if (!amount) return res.status(400).json({ error: 'Montant invalide.' });
  const cat = req.body.category_id ? toInt(req.body.category_id) : null;
  const where = cat ? 'WHERE category_id = ?' : '';
  const info = db.prepare(`UPDATE products SET price = MAX(price + ?, 0),
    old_price = CASE WHEN old_price IS NULL THEN NULL ELSE MAX(old_price + ?, 0) END, updated_at = datetime('now') ${where}`)
    .run(...(cat ? [amount, amount, cat] : [amount, amount]));
  res.json({ updated: info.changes });
});

admin.delete('/products/:id', (req, res) => {
  db.prepare('DELETE FROM products WHERE id = ?').run(toInt(req.params.id));
  res.json({ ok: true });
});

admin.post('/categories', (req, res) => {
  const name = str(req.body.name, 80);
  if (!name) return res.status(400).json({ error: 'Nom requis' });
  const pos = db.prepare('SELECT COALESCE(MAX(position),0)+1 AS n FROM categories').get().n;
  const parent = req.body.parent_id ? toInt(req.body.parent_id) : null;
  const info = db.prepare('INSERT INTO categories (name, slug, icon, image, position, parent_id) VALUES (?,?,?,?,?,?)')
    .run(name, uniqueSlug('categories', name), str(req.body.icon, 40) || 'category', str(req.body.image, 1000) || null, pos, parent);
  res.status(201).json({ id: info.lastInsertRowid });
});
admin.put('/categories/:id', (req, res) => {
  const id = toInt(req.params.id);
  const name = str(req.body.name, 80);
  if (!name) return res.status(400).json({ error: 'Nom requis' });
  let parent = req.body.parent_id ? toInt(req.body.parent_id) : null;
  if (parent === id || (parent && db.prepare('SELECT parent_id FROM categories WHERE id = ?').get(parent)?.parent_id)) parent = null; // un seul niveau
  db.prepare('UPDATE categories SET name = ?, icon = ?, image = ?, parent_id = ? WHERE id = ?')
    .run(name, str(req.body.icon, 40) || 'category', str(req.body.image, 1000) || null, parent, id);
  res.json({ ok: true });
});
admin.delete('/categories/:id', (req, res) => {
  db.prepare('DELETE FROM categories WHERE id = ?').run(toInt(req.params.id));
  res.json({ ok: true });
});

admin.get('/orders', (req, res) => {
  const where = [];
  const params = {};
  if (ORDER_STATUSES.includes(req.query.status)) { where.push('status = @status'); params.status = req.query.status; }
  if (req.query.deposit === 'a_verifier') where.push(`deposit_status = 'a_verifier'`);
  if (req.query.q) { where.push('(ref LIKE @q OR customer_name LIKE @q OR phone LIKE @q)'); params.q = `%${str(req.query.q, 80)}%`; }
  const rows = db.prepare(`SELECT * FROM orders ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY id DESC LIMIT 500`).all(params);
  res.json(rows);
});
admin.get('/orders/:ref/pdf', async (req, res) => {
  const o = loadOrder(str(req.params.ref, 20));
  if (!o) return res.status(404).json({ error: 'Commande introuvable' });
  const pdf = await buildOrderPdf(o, getSettings());
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="Commande-${o.ref}.pdf"`);
  res.send(pdf);
});
admin.get('/orders/:ref', (req, res) => {
  const o = loadOrder(str(req.params.ref, 20));
  if (!o) return res.status(404).json({ error: 'Commande introuvable' });
  res.json(o);
});
admin.put('/orders/:ref', (req, res) => {
  const o = loadOrder(str(req.params.ref, 20));
  if (!o) return res.status(404).json({ error: 'Commande introuvable' });
  const status = ORDER_STATUSES.includes(req.body.status) ? req.body.status : o.status;
  const depositStatus = DEPOSIT_STATUSES.includes(req.body.deposit_status) ? req.body.deposit_status : o.deposit_status;
  const note = req.body.admin_note != null ? str(req.body.admin_note, 2000) : o.admin_note;
  db.transaction(() => {
    // Remise en stock si annulation (et retrait si on « dés-annule »)
    if (status === 'annulee' && o.status !== 'annulee') {
      for (const it of o.items) if (it.product_id) db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(it.qty, it.product_id);
      if (o.promo_code) db.prepare('UPDATE promo_codes SET used_count = MAX(used_count - 1, 0) WHERE code = ?').run(o.promo_code);
    } else if (o.status === 'annulee' && status !== 'annulee') {
      for (const it of o.items) if (it.product_id) db.prepare('UPDATE products SET stock = MAX(stock - ?, 0) WHERE id = ?').run(it.qty, it.product_id);
      if (o.promo_code) db.prepare('UPDATE promo_codes SET used_count = used_count + 1 WHERE code = ?').run(o.promo_code);
    }
    db.prepare(`UPDATE orders SET status = ?, deposit_status = ?, admin_note = ?, updated_at = datetime('now') WHERE id = ?`)
      .run(status, depositStatus, note, o.id);
  })();
  res.json({ ok: true });
});

// Suppression définitive (super admin) : commandes et réparations de test
// Une commande non annulée remet ses articles en stock et libère son code promo (comme une annulation).
admin.post('/orders/delete', requireSuper, (req, res) => {
  const refs = (Array.isArray(req.body.refs) ? req.body.refs : []).map((r) => str(r, 20)).filter(Boolean).slice(0, 500);
  const restock = req.body.restock !== false;
  let deleted = 0;
  db.transaction(() => {
    for (const ref of refs) {
      const o = loadOrder(ref);
      if (!o) continue;
      if (restock && o.status !== 'annulee') {
        for (const it of o.items) if (it.product_id) db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(it.qty, it.product_id);
        if (o.promo_code) db.prepare('UPDATE promo_codes SET used_count = MAX(used_count - 1, 0) WHERE code = ?').run(o.promo_code);
      }
      db.prepare('DELETE FROM order_items WHERE order_id = ?').run(o.id);
      deleted += db.prepare('DELETE FROM orders WHERE id = ?').run(o.id).changes;
    }
  })();
  console.log(`🗑  ${deleted} commande(s) supprimée(s) par ${req.admin.name}`);
  res.json({ ok: true, deleted });
});
admin.post('/repairs-delete', requireSuper, (req, res) => {
  const refs = (Array.isArray(req.body.refs) ? req.body.refs : []).map((r) => str(r, 20)).filter(Boolean).slice(0, 500);
  let deleted = 0;
  for (const ref of refs) {
    const r = loadRepair(ref);
    if (!r) continue;
    deleted += db.prepare('DELETE FROM repairs WHERE id = ?').run(r.id).changes;
    db.prepare('DELETE FROM imei_checks WHERE repair_ref = ?').run(r.ref);
    for (const f of r.photo_paths) { try { fs.unlinkSync(f); } catch { /* déjà absente */ } }
    // Signature partagée par un dépôt groupé : supprimée seulement quand plus aucun téléphone ne l'utilise
    if (r.signature && crmApi.signaturePath && !db.prepare('SELECT 1 FROM repairs WHERE signature = ?').get(r.signature)) { try { fs.unlinkSync(crmApi.signaturePath(r.signature)); } catch { /* */ } }
  }
  console.log(`🗑  ${deleted} réparation(s) supprimée(s) par ${req.admin.name}`);
  res.json({ ok: true, deleted });
});

// Télécharger toute la boutique (base + photos) en un ZIP (super admin)
admin.get('/backup', requireSuper, backup({
  db, DATA_DIR, UPLOAD_DIR,
  log: (req, n) => { if (crmApi.logActivity) crmApi.logActivity(req, 'backup', null, `Sauvegarde complète téléchargée (${n} fichiers)`); },
}));
// Remettre une sauvegarde en place, sans redémarrage (super admin)
admin.use('/restore', requireSuper, restore({
  db, DATA_DIR, UPLOAD_DIR,
  onRestored: (req, photos) => {
    SESSION_SECRET = process.env.SESSION_SECRET || persistentSecret(); // liens PDF de la sauvegarde de nouveau valides
    dataVersion++;
    if (crmApi.logActivity) crmApi.logActivity(req, 'restore', null, `Sauvegarde restaurée (${photos} photos)`);
  },
}));

// Réinitialisation des données d'essai (super admin) : ventes caisse, SAV, encaissements/points, dépenses.
// Une copie complète de la base est faite avant (DATA_DIR/sauvegardes).
const RESET_PARTS = {
  ventes: 'Ventes en caisse (y compris les fichiers Excel importés)',
  sav: 'SAV boutique et partenaires (dépôts, pièces utilisées, points partenaires)',
  rdv: 'Rendez-vous réparation pris sur le site',
  caisse: 'Encaissements et points de caisse',
  depenses: 'Dépenses',
};
function resetCounts() {
  const n = (sql) => db.prepare(sql).get().n;
  return {
    ventes: n('SELECT COUNT(*) AS n FROM sales'),
    sav: n("SELECT COUNT(*) AS n FROM repairs WHERE source != 'site'"),
    rdv: n("SELECT COUNT(*) AS n FROM repairs WHERE source = 'site'"),
    caisse: n('SELECT COUNT(*) AS n FROM payments') + n('SELECT COUNT(*) AS n FROM cash_points'),
    depenses: n('SELECT COUNT(*) AS n FROM expenses'),
  };
}
admin.get('/reset-data', requireSuper, (req, res) => {
  const c = resetCounts();
  res.json(Object.entries(RESET_PARTS).map(([key, label]) => ({ key, label, count: c[key] })));
});
admin.post('/reset-data', requireSuper, (req, res) => {
  const want = new Set((Array.isArray(req.body.parts) ? req.body.parts : []).filter((k) => RESET_PARTS[k]));
  if (!want.size) return res.status(400).json({ error: 'Choisissez ce qu’il faut effacer.' });
  if (String(req.body.confirm || '').trim().toUpperCase() !== 'EFFACER') return res.status(400).json({ error: 'Tapez EFFACER pour confirmer.' });
  // Sauvegarde avant effacement
  const dir = path.join(DATA_DIR, 'sauvegardes');
  fs.mkdirSync(dir, { recursive: true });
  const backup = path.join(dir, `avant-reinitialisation-${new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19)}.db`);
  try { db.exec(`VACUUM INTO '${backup.replace(/'/g, "''")}'`); } catch (e) { return res.status(500).json({ error: 'Sauvegarde impossible, rien n’a été effacé : ' + e.message }); }
  const before = resetCounts();
  const repairs = [];
  const del = (sql, ...a) => db.prepare(sql).run(...a).changes;
  db.transaction(() => {
    if (want.has('ventes')) {
      // le stock des produits vendus en caisse est remis
      for (const x of db.prepare('SELECT product_id, SUM(qty) AS q FROM sales WHERE stock_moved = 1 AND product_id IS NOT NULL GROUP BY product_id').all()) db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(x.q, x.product_id);
      del("DELETE FROM payments WHERE kind IN ('sale','sale_pay')");
      del('DELETE FROM sales');
    }
    const kinds = [want.has('sav') && "source != 'site'", want.has('rdv') && "source = 'site'"].filter(Boolean);
    if (kinds.length) {
      for (const r of db.prepare(`SELECT ref FROM repairs WHERE ${kinds.join(' OR ')}`).all()) repairs.push(loadRepair(r.ref));
      const refs = repairs.map((r) => r.ref);
      for (let i = 0; i < refs.length; i += 500) {
        const part = refs.slice(i, i + 500), q = part.map(() => '?').join(',');
        // pièces sorties du stock pour ces réparations : remises en stock (moins celles déjà retournées)
        for (const m of db.prepare(`SELECT part_id, SUM(CASE kind WHEN 'out' THEN qty WHEN 'return' THEN -qty ELSE 0 END) AS q FROM part_moves WHERE part_id IS NOT NULL AND repair_ref IN (${q}) GROUP BY part_id`).all(...part)) if (m.q > 0) db.prepare("UPDATE parts SET qty = qty + ?, updated_at = datetime('now') WHERE id = ?").run(m.q, m.part_id);
        del(`DELETE FROM part_moves WHERE kind IN ('out','return','external') AND repair_ref IN (${q})`, ...part);
        del(`DELETE FROM payments WHERE kind = 'sav' AND ref IN (${q})`, ...part);
        del(`DELETE FROM imei_checks WHERE repair_ref IN (${q})`, ...part);
        del(`DELETE FROM repairs WHERE ref IN (${q})`, ...part);
      }
      if (want.has('sav')) {
        del("DELETE FROM payments WHERE kind = 'partner'");
        del('DELETE FROM partner_statements');
        del("DELETE FROM part_moves WHERE kind = 'external'"); // pièces achetées ailleurs sans réparation liée
      }
    }
    if (want.has('caisse')) { del('DELETE FROM payments'); del('DELETE FROM cash_points'); }
    if (want.has('depenses')) del('DELETE FROM expenses');
  })();
  // fichiers des réparations effacées (photos, signatures)
  for (const r of repairs) {
    for (const f of r.photo_paths) { try { fs.unlinkSync(f); } catch { /* */ } }
    if (r.signature && crmApi.signaturePath && !db.prepare('SELECT 1 FROM repairs WHERE signature = ?').get(r.signature)) { try { fs.unlinkSync(crmApi.signaturePath(r.signature)); } catch { /* */ } }
  }
  const after = resetCounts();
  const done = [...want].map((k) => ({ key: k, label: RESET_PARTS[k], deleted: before[k] - after[k] }));
  if (crmApi.logActivity) crmApi.logActivity(req, 'reset', null, `Réinitialisation : ${done.map((d) => `${d.label} (${d.deleted})`).join(' · ')}`);
  dataVersion++;
  console.log(`🧹 Réinitialisation par ${req.admin.name} : ${[...want].join(', ')} — sauvegarde ${backup}`);
  res.json({ ok: true, done, backup: path.basename(backup) });
});

// Codes promo
function promoFromBody(b) {
  const code = str(b.code, 40).toUpperCase().replace(/\s+/g, '');
  if (!/^[A-Z0-9_-]{3,40}$/.test(code)) throw new Error('Code invalide : 3 à 40 caractères (lettres, chiffres, - ou _).');
  const type = b.type === 'fixed' ? 'fixed' : 'percent';
  const value = toInt(b.value, 0);
  if (value <= 0) throw new Error('La valeur de la remise doit être supérieure à 0.');
  if (type === 'percent' && value > 100) throw new Error('Un pourcentage ne peut pas dépasser 100.');
  const date = (v) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v, 10)) ? str(v, 10) : null);
  const opt = (v) => (v === '' || v == null ? null : Math.max(0, toInt(v, 0)) || null);
  return {
    code, type, value,
    min_order: Math.max(0, toInt(b.min_order, 0)),
    max_discount: type === 'percent' ? opt(b.max_discount) : null,
    max_uses: opt(b.max_uses),
    starts_at: date(b.starts_at),
    expires_at: date(b.expires_at),
    active: b.active === false || b.active === 'false' || b.active === 0 ? 0 : 1,
    description: str(b.description, 300) || null,
  };
}
admin.get('/promos', (req, res) => {
  const rows = db.prepare(`SELECT p.*, (SELECT COALESCE(SUM(discount),0) FROM orders o WHERE o.promo_code = p.code AND o.status != 'annulee') AS total_discount
    FROM promo_codes p ORDER BY p.id DESC`).all();
  res.json(rows);
});
admin.post('/promos', (req, res) => {
  try {
    const p = promoFromBody(req.body);
    if (db.prepare('SELECT 1 FROM promo_codes WHERE code = ?').get(p.code)) throw new Error('Ce code existe déjà.');
    const info = db.prepare(`INSERT INTO promo_codes (code, type, value, min_order, max_discount, max_uses, starts_at, expires_at, active, description)
      VALUES (@code, @type, @value, @min_order, @max_discount, @max_uses, @starts_at, @expires_at, @active, @description)`).run(p);
    res.status(201).json({ id: info.lastInsertRowid });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
admin.put('/promos/:id', (req, res) => {
  try {
    const id = toInt(req.params.id);
    const p = promoFromBody(req.body);
    if (db.prepare('SELECT 1 FROM promo_codes WHERE code = ? AND id != ?').get(p.code, id)) throw new Error('Ce code existe déjà.');
    db.prepare(`UPDATE promo_codes SET code=@code, type=@type, value=@value, min_order=@min_order, max_discount=@max_discount, max_uses=@max_uses,
      starts_at=@starts_at, expires_at=@expires_at, active=@active, description=@description WHERE id=@id`).run({ ...p, id });
    res.json({ ok: true });
  } catch (e) { res.status(400).json({ error: e.message }); }
});
admin.delete('/promos/:id', (req, res) => {
  db.prepare('DELETE FROM promo_codes WHERE id = ?').run(toInt(req.params.id));
  res.json({ ok: true });
});

// Alertes WhatsApp
admin.get('/notifications', async (req, res) => res.json({ ...notify.status(), green: await notify.greenInfo(), public_url: PUBLIC_URL || null }));
admin.post('/notifications/test', async (req, res) => {
  try {
    const r = await notify.sendWhatsApp(`✅ Test d'alerte — ${getSettings().store_name}\nLes nouvelles commandes vous seront notifiées ici, avec le récap PDF.`);
    if (r.skipped) return res.status(400).json({ error: r.reason });
    res.json({ ok: true, ...r });
  } catch (e) { res.status(502).json({ error: e.message }); }
});
admin.get('/notifications/telegram-chats', requireSuper, async (req, res) => {
  try { res.json(await notify.telegramChats()); } catch (e) { res.status(502).json({ error: e.message }); }
});
admin.post('/notifications/test-telegram', requireSuper, async (req, res) => {
  try {
    const r = await notify.sendTelegram(`✅ *Test d'alerte Telegram* — ${getSettings().store_name}\nVous recevrez ici les commandes, acomptes, réparations et connexions, avec les PDF.`);
    if (!r) return res.status(400).json({ error: 'Telegram non configuré (TELEGRAM_BOT_TOKEN et TELEGRAM_CHAT_ID).' });
    res.json(r);
  } catch (e) { res.status(502).json({ error: e.message }); }
});
admin.post('/orders/:ref/notify', async (req, res) => {
  const o = loadOrder(str(req.params.ref, 20));
  if (!o) return res.status(404).json({ error: 'Commande introuvable' });
  try {
    const r = await orderAlert(o, baseUrlOf(req));
    if (r.skipped) return res.status(400).json({ error: r.reason });
    db.prepare('UPDATE orders SET notified = 1 WHERE id = ?').run(o.id);
    res.json({ ok: true, fileSent: r.fileSent, fileError: r.fileError });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// Réparations (admin)
admin.get('/repairs', (req, res) => {
  const where = []; const params = {};
  if (REPAIR_STATUSES.includes(req.query.status)) { where.push('status = @status'); params.status = req.query.status; }
  if (req.query.when === 'today') { where.push('appointment_date = @today'); params.today = todayAbj(); }
  if (req.query.when === 'upcoming') { where.push("appointment_date >= @today AND status NOT IN ('recuperee','annulee')"); params.today = todayAbj(); }
  if (req.query.q) { where.push('(ref LIKE @q OR customer_name LIKE @q OR phone LIKE @q OR model LIKE @q OR brand LIKE @q OR imei LIKE @q OR depositor LIKE @q OR deposit_ref LIKE @q)'); params.q = `%${str(req.query.q, 80)}%`; }
  if (req.admin.role === 'reparateur' && req.admin.agency) { where.push('(agency = @myagency OR assigned_to = @me)'); params.myagency = req.admin.agency; params.me = req.admin.id; }
  if (req.query.mine) { where.push('assigned_to = @me2'); params.me2 = req.admin.id; }
  if (['site', 'boutique', 'partenaire'].includes(req.query.source)) { where.push('source = @source'); params.source = req.query.source; }
  if (req.query.open) where.push("status NOT IN ('recuperee','annulee')");
  if (req.query.partner) { where.push('partner_id = @partner'); params.partner = toInt(req.query.partner); }
  const order = req.query.when ? 'appointment_date ASC, appointment_time ASC' : 'id DESC';
  const rows = db.prepare(`SELECT * FROM repairs ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY ${order} LIMIT 500`).all(params);
  const names = Object.fromEntries(db.prepare('SELECT id, name FROM admin_users').all().map((u) => [u.id, u.name]));
  // Dépôts groupés : nombre de téléphones enregistrés ensemble
  const deps = [...new Set(rows.map((r) => r.deposit_ref).filter(Boolean))];
  const depCount = deps.length ? Object.fromEntries(db.prepare(`SELECT deposit_ref, COUNT(*) AS n FROM repairs WHERE deposit_ref IN (${deps.map(() => '?').join(',')}) GROUP BY deposit_ref`).all(...deps).map((x) => [x.deposit_ref, x.n])) : {};
  res.json(rows.map((r) => { let issues = []; try { issues = JSON.parse(r.issues); } catch { /* */ } const { signature, imei_check, ...x } = r; return { ...x, deposit_count: depCount[r.deposit_ref] || 1, has_signature: !!signature, issues, issue_labels: issues.map((k) => REPAIR_ISSUES[k] || k), assigned_name: names[r.assigned_to] || null }; }));
});
// Liste des réparateurs (pour l'assignation)
admin.get('/repairs-team', (req, res) => {
  res.json(db.prepare(`SELECT id, name, phone, agency, notify, active FROM admin_users WHERE role = 'reparateur' ORDER BY name`).all());
});
const canSeeRepair = (req, r) => req.admin.role !== 'reparateur' || !req.admin.agency || r.agency === req.admin.agency || r.assigned_to === req.admin.id;
admin.get('/repairs/:ref/pdf', async (req, res) => {
  const r = loadRepair(str(req.params.ref, 20));
  if (!r) return res.status(404).json({ error: 'Réservation introuvable' });
  const type = req.query.type === 'prestation' ? 'prestation' : req.query.type === 'recu' && ((r.source || 'site') !== 'site' || (r.appointment_date && r.appointment_time)) ? 'recu' : 'bon';
  const pdf = type === 'prestation' ? await serviceReceipt(r) : await buildRepairPdf(r, getSettings(), type);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="${type === 'bon' ? 'Fiche-atelier' : 'Recu'}-${r.ref}.pdf"`);
  res.send(pdf);
});
admin.get('/repairs/:ref/photos/:name', (req, res) => {
  const r = loadRepair(str(req.params.ref, 20));
  if (!r || !canSeeRepair(req, r) || !r.photos.includes(req.params.name)) return res.status(404).end();
  res.set('Cache-Control', 'private, max-age=86400');
  res.sendFile(path.join(REPAIR_PHOTO_DIR, req.params.name));
});
admin.get('/repairs/:ref', (req, res) => {
  const r = loadRepair(str(req.params.ref, 20));
  if (!r || !canSeeRepair(req, r)) return res.status(404).json({ error: 'Réservation introuvable' });
  const { photo_paths, ...out } = r;
  const partner = r.partner_id ? db.prepare('SELECT id, name FROM partners WHERE id = ?').get(r.partner_id) : null;
  const users = Object.fromEntries(db.prepare('SELECT id, name FROM admin_users').all().map((u) => [u.id, u.name]));
  const deposit = r.deposit_ref ? db.prepare('SELECT ref, brand, model, status FROM repairs WHERE deposit_ref = ? ORDER BY id').all(r.deposit_ref) : [];
  res.json({ ...out, partner, deposit: deposit.length > 1 ? { ref: r.deposit_ref, items: deposit } : null, created_by_name: users[r.created_by] || null, out_by_name: users[r.out_by] || null, receipt_url: repairReceiptPath(r.ref), service_receipt_url: serviceReceiptPath(r.ref) });
});
admin.put('/repairs/:ref', async (req, res) => {
  const r = loadRepair(str(req.params.ref, 20));
  if (!r || !canSeeRepair(req, r)) return res.status(404).json({ error: 'Réservation introuvable' });
  const b = req.body || {};
  const status = REPAIR_STATUSES.includes(b.status) ? b.status : r.status;
  const quote = b.quote_amount === '' || b.quote_amount === null ? null : b.quote_amount !== undefined ? Math.max(0, toInt(b.quote_amount, 0)) : r.quote_amount;
  const note = b.admin_note !== undefined ? str(b.admin_note, 2000) : r.admin_note;
  let date = r.appointment_date, time = r.appointment_time;
  if (b.appointment_date && b.appointment_time && (b.appointment_date !== r.appointment_date || b.appointment_time !== r.appointment_time)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(b.appointment_date) || !/^\d{2}:\d{2}$/.test(b.appointment_time)) return res.status(400).json({ error: 'Date ou heure invalide.' });
    date = b.appointment_date; time = b.appointment_time; // l'atelier peut déplacer un RDV librement
  }
  // Assignation à un réparateur (par l'admin ; un réparateur peut se l'attribuer lui-même)
  let assigned = r.assigned_to;
  if (b.assigned_to !== undefined) {
    const want = b.assigned_to === '' || b.assigned_to === null ? null : toInt(b.assigned_to, 0);
    if (req.admin.role === 'reparateur' && want !== null && want !== req.admin.id) return res.status(403).json({ error: 'Vous ne pouvez vous attribuer que vos propres réparations.' });
    if (want !== null && !db.prepare("SELECT 1 FROM admin_users WHERE id = ? AND role = 'reparateur' AND active = 1").get(want)) return res.status(400).json({ error: 'Réparateur inconnu.' });
    assigned = want;
  }
  // Montants de la prestation (pièce + main d'œuvre) et résultat
  const amt = (k) => (b[k] === undefined ? r[k] : b[k] === '' || b[k] === null ? null : Math.max(0, toInt(b[k], 0)));
  const part = amt('part_amount'), labor = amt('labor_amount');
  const total = part !== null || labor !== null ? (part || 0) + (labor || 0) : amt('total_amount');
  const outcome = ['repare', 'non_repare'].includes(b.outcome) ? b.outcome : b.outcome === '' ? null : r.outcome;
  const mb = b.motherboard === undefined ? r.motherboard : (b.motherboard && b.motherboard !== '0' ? 1 : 0);
  if (r.statement_id && total !== r.total_amount) return res.status(400).json({ error: 'Montant verrouillé : cette réparation est déjà dans un point partenaire.' });
  // Correction de la panne (libellés cochés + description) : boutique et patronne, pas le réparateur
  let issues = r.issues, desc = r.description;
  if (b.issues !== undefined || b.description !== undefined) {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Seule la boutique peut corriger la panne enregistrée.' });
    if (b.issues !== undefined) issues = (Array.isArray(b.issues) ? b.issues : []).filter((k) => REPAIR_ISSUES[k]).slice(0, 8);
    if (b.description !== undefined) desc = str(b.description, 1000).trim() || null;
    if (!issues.length && !desc) return res.status(400).json({ error: 'Indiquez au moins une panne ou une description.' });
  }
  db.prepare(`UPDATE repairs SET status = ?, quote_amount = ?, admin_note = ?, appointment_date = ?, appointment_time = ?, assigned_to = ?,
    part_amount = ?, labor_amount = ?, total_amount = ?, outcome = ?, motherboard = ?, issues = ?, description = ?, updated_at = datetime('now') WHERE id = ?`)
    .run(status, quote, note, date, time, assigned, part, labor, total, outcome, mb, JSON.stringify(issues), desc, r.id);
  if ((JSON.stringify(issues) !== JSON.stringify(r.issues) || desc !== r.description) && crmApi.logActivity) {
    crmApi.logActivity(req, 'repair_issue', r.ref, `Panne corrigée — ${r.brand} ${r.model} (${r.customer_name}) : ${[...issues.map((k) => REPAIR_ISSUES[k] || k), desc].filter(Boolean).join(', ')}`.slice(0, 300));
  }
  if (status !== r.status && crmApi.logActivity) crmApi.logActivity(req, 'repair_status', r.ref, `${r.brand} ${r.model} — ${r.customer_name} : statut « ${status} »`);
  let alerted = null;
  if (assigned && assigned !== r.assigned_to && assigned !== req.admin.id && (r.source || 'site') === 'site') {
    const tech = db.prepare('SELECT * FROM admin_users WHERE id = ?').get(assigned);
    try { alerted = await repairerAlert(tech, loadRepair(r.ref), baseUrlOf(req)); } catch (e) { alerted = { failed: [{ error: e.message }] }; }
  }
  res.json({ ok: true, alerted });
});
admin.post('/repairs/:ref/notify', async (req, res) => {
  if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à l’administration.' });
  const r = loadRepair(str(req.params.ref, 20));
  if (!r) return res.status(404).json({ error: 'Réservation introuvable' });
  try {
    const out = await repairAlert(r, baseUrlOf(req));
    if (out.skipped) return res.status(400).json({ error: out.reason });
    db.prepare('UPDATE repairs SET notified = 1 WHERE id = ?').run(r.id);
    res.json({ ok: true, fileSent: out.fileSent, fileError: out.fileError });
  } catch (e) { res.status(502).json({ error: e.message }); }
});

// Vente flash : réglages + produits et prix flash
admin.get('/flash', (req, res) => {
  const f = flashState();
  const items = db.prepare(`SELECT f.product_id, f.flash_price, p.name, p.price, p.stock, p.images, p.active FROM flash_items f
    JOIN products p ON p.id = f.product_id ORDER BY p.name`).all().map((r) => ({ ...r, images: JSON.parse(r.images || '[]') }));
  const s = getSettings();
  res.json({ active: s.flash_active === '1', live: f.live, title: f.title, start: f.start, end: f.end, items, now: new Date().toISOString().slice(0, 16) });
});
admin.put('/flash', (req, res) => {
  const b = req.body || {};
  const dt = (v) => (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(str(v, 16)) ? str(v, 16) : '');
  const start = dt(b.start), end = dt(b.end);
  if (b.active && !end) return res.status(400).json({ error: 'Indiquez la date de fin de la vente flash.' });
  if (start && end && end <= start) return res.status(400).json({ error: 'La fin doit être après le début.' });
  const items = (Array.isArray(b.items) ? b.items : []).slice(0, 60);
  const get = db.prepare('SELECT id, name, price FROM products WHERE id = ?');
  const clean = [];
  for (const it of items) {
    const p = get.get(toInt(it.product_id));
    if (!p) continue;
    const fp = toInt(it.flash_price, 0);
    if (fp <= 0 || fp >= p.price) return res.status(400).json({ error: `Prix flash invalide pour « ${p.name} » : il doit être inférieur au prix normal (${p.price.toLocaleString('fr-FR')} CFA).` });
    clean.push([p.id, fp]);
  }
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  db.transaction(() => {
    up.run('flash_active', b.active ? '1' : '0');
    up.run('flash_title', str(b.title, 80) || 'Vente flash de la semaine');
    up.run('flash_start', start);
    up.run('flash_end', end);
    db.prepare('DELETE FROM flash_items').run();
    const ins = db.prepare('INSERT INTO flash_items (product_id, flash_price) VALUES (?, ?)');
    for (const [id, fp] of clean) ins.run(id, fp);
  })();
  res.json({ ok: true, live: flashState().live });
});

// ---------- Réparation : marques, modèles et photos ----------
const imgOk = (u) => { const v = str(u, 1000).trim(); return !v ? null : /^(\/uploads\/|\/assets\/|https:\/\/)/.test(v) ? v : undefined; };
const excludedBrand = (n) => REPAIR_EXCLUDED.some((x) => n.toLowerCase().includes(x));
const CAMS = ['apple', 'samsung', 'xiaomi', 'pixel', 'round', 'default'];
admin.get('/repair-models', (req, res) => res.json({ brands: repairCatalog(true), cams: CAMS }));
admin.post('/repair-brands', (req, res) => {
  const name = str(req.body.name, 60).trim();
  if (!name) return res.status(400).json({ error: 'Nom de marque obligatoire.' });
  if (excludedBrand(name)) return res.status(400).json({ error: `${name} n'est pas pris en charge (SAV officiel de la marque).` });
  if (db.prepare('SELECT 1 FROM repair_brands WHERE name = ?').get(name)) return res.status(400).json({ error: 'Cette marque existe déjà.' });
  const sort = db.prepare('SELECT COALESCE(MAX(sort), 0) + 1 AS n FROM repair_brands').get().n;
  const cam = CAMS.includes(req.body.cam) ? req.body.cam : 'default';
  const color = /^#[0-9a-f]{6}$/i.test(req.body.color) ? req.body.color : '#1D4ED8';
  const r = db.prepare('INSERT INTO repair_brands (name, cam, color, sort) VALUES (?,?,?,?)').run(name, cam, color, sort);
  res.status(201).json({ id: Number(r.lastInsertRowid) });
});
admin.put('/repair-brands/:id', (req, res) => {
  const b = db.prepare('SELECT * FROM repair_brands WHERE id = ?').get(toInt(req.params.id));
  if (!b) return res.status(404).json({ error: 'Marque introuvable.' });
  const name = req.body.name !== undefined ? str(req.body.name, 60).trim() : b.name;
  if (!name) return res.status(400).json({ error: 'Nom de marque obligatoire.' });
  if (excludedBrand(name)) return res.status(400).json({ error: `${name} n'est pas pris en charge (SAV officiel de la marque).` });
  if (db.prepare('SELECT 1 FROM repair_brands WHERE name = ? AND id != ?').get(name, b.id)) return res.status(400).json({ error: 'Cette marque existe déjà.' });
  const cam = CAMS.includes(req.body.cam) ? req.body.cam : b.cam;
  const color = /^#[0-9a-f]{6}$/i.test(req.body.color || '') ? req.body.color : b.color;
  const active = req.body.active !== undefined ? (req.body.active ? 1 : 0) : b.active;
  const sort = req.body.sort !== undefined ? toInt(req.body.sort, b.sort) : b.sort;
  db.prepare('UPDATE repair_brands SET name = ?, cam = ?, color = ?, active = ?, sort = ? WHERE id = ?').run(name, cam, color, active, sort, b.id);
  res.json({ ok: true });
});
admin.delete('/repair-brands/:id', (req, res) => {
  db.transaction(() => {
    db.prepare('DELETE FROM repair_devices WHERE brand_id = ?').run(toInt(req.params.id));
    db.prepare('DELETE FROM repair_brands WHERE id = ?').run(toInt(req.params.id));
  })();
  res.json({ ok: true });
});
admin.post('/repair-devices', (req, res) => {
  const b = db.prepare('SELECT * FROM repair_brands WHERE id = ?').get(toInt(req.body.brand_id));
  if (!b) return res.status(400).json({ error: 'Choisissez une marque.' });
  const models = String(req.body.model || '').split(/\n|;/).map((m) => str(m, 80).trim()).filter(Boolean).slice(0, 100);
  if (!models.length) return res.status(400).json({ error: 'Nom du modèle obligatoire.' });
  const image = imgOk(req.body.image);
  if (image === undefined) return res.status(400).json({ error: 'Adresse de photo invalide (https://… ou photo envoyée).' });
  let added = 0;
  db.transaction(() => {
    const ins = db.prepare('INSERT OR IGNORE INTO repair_devices (brand_id, model, image, sort) VALUES (?,?,?,?)');
    for (const m of models) added += ins.run(b.id, m, models.length === 1 ? image : null, -1).changes;
  })();
  if (!added) return res.status(400).json({ error: 'Ce modèle existe déjà pour cette marque.' });
  res.status(201).json({ ok: true, added });
});
admin.put('/repair-devices/:id', (req, res) => {
  const d = db.prepare('SELECT * FROM repair_devices WHERE id = ?').get(toInt(req.params.id));
  if (!d) return res.status(404).json({ error: 'Modèle introuvable.' });
  const model = req.body.model !== undefined ? str(req.body.model, 80).trim() : d.model;
  if (!model) return res.status(400).json({ error: 'Nom du modèle obligatoire.' });
  const image = req.body.image !== undefined ? imgOk(req.body.image) : d.image;
  if (image === undefined) return res.status(400).json({ error: 'Adresse de photo invalide (https://… ou photo envoyée).' });
  const active = req.body.active !== undefined ? (req.body.active ? 1 : 0) : d.active;
  if (db.prepare('SELECT 1 FROM repair_devices WHERE brand_id = ? AND model = ? AND id != ?').get(d.brand_id, model, d.id)) return res.status(400).json({ error: 'Ce modèle existe déjà pour cette marque.' });
  db.prepare('UPDATE repair_devices SET model = ?, image = ?, active = ? WHERE id = ?').run(model, image, active, d.id);
  res.json({ ok: true });
});
admin.delete('/repair-devices/:id', (req, res) => {
  db.prepare('DELETE FROM repair_devices WHERE id = ?').run(toInt(req.params.id));
  res.json({ ok: true });
});

// ---------- Vérification IMEI (IMEI.info) — accessible aux réparateurs (chemins /repairs…) ----------
function imeiServices() {
  return String(getSettings().imei_services || '').split('\n').map((l) => l.trim()).filter(Boolean).map((l) => {
    const [id, ...rest] = l.split('|');
    return { id: id.trim().replace(/[^\w-]/g, ''), label: rest.join('|').trim() || `Service ${id.trim()}` };
  }).filter((x) => x.id !== '');
}
const imeiUsedToday = () => db.prepare("SELECT COUNT(*) AS n FROM imei_checks WHERE date(created_at, '+0 hours') = date('now')").get().n;
async function runImeiCheck(req, number, service, ref) {
  const services = imeiServices();
  const svc = String(service || (services[0] && services[0].id) || '').replace(/[^\w-]/g, '');
  if (!svc) throw Object.assign(new Error('Aucun service IMEI configuré : renseignez-les dans Réglages › Vérification IMEI.'), { status: 400 });
  if (services.length && !services.some((x) => x.id === svc)) throw Object.assign(new Error('Service IMEI non autorisé.'), { status: 400 });
  const limit = Math.max(toInt(getSettings().imei_daily_limit, 30), 0);
  if (imeiUsedToday() >= limit) throw Object.assign(new Error(`Plafond de ${limit} vérification(s) IMEI par jour atteint (modifiable dans Réglages).`), { status: 429 });
  if (!imei.valid(number)) throw Object.assign(new Error('IMEI invalide : 15 chiffres attendus (tapez *#06# sur le téléphone).'), { status: 400 });
  const who = req.admin.root ? 'Super admin' : req.admin.name;
  try {
    const out = await imei.check(number, svc);
    const label = (services.find((x) => x.id === svc) || {}).label || `Service ${svc}`;
    const saved = { ...out, label, checked_by: who, checked_at: new Date().toISOString() };
    delete saved.raw;
    db.prepare('INSERT INTO imei_checks (imei, service, repair_ref, by_user, ok, result) VALUES (?,?,?,?,?,?)').run(out.imei, svc, ref || null, who, out.ok ? 1 : 0, JSON.stringify(out.raw).slice(0, 20000));
    return saved;
  } catch (e) {
    db.prepare('INSERT INTO imei_checks (imei, service, repair_ref, by_user, ok, result) VALUES (?,?,?,?,0,?)').run(imei.clean(number), svc, ref || null, who, e.message.slice(0, 500));
    throw Object.assign(e, { status: 502 });
  }
}
admin.get('/repairs-imei/config', async (req, res) => {
  const limit = Math.max(toInt(getSettings().imei_daily_limit, 30), 0);
  const out = { configured: !!imei.config(), services: imeiServices(), limit, used_today: imeiUsedToday() };
  if (out.configured && req.query.balance && req.admin.role !== 'reparateur') {
    try { out.account = await imei.account(); } catch (e) { out.account_error = e.message; }
  }
  res.json(out);
});
admin.post('/repairs-imei/check', async (req, res) => {
  try { res.json(await runImeiCheck(req, imei.clean(req.body.imei), req.body.service)); }
  catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});
admin.post('/repairs/:ref/imei', async (req, res) => {
  const r = loadRepair(str(req.params.ref, 20));
  if (!r || !canSeeRepair(req, r)) return res.status(404).json({ error: 'Réservation introuvable' });
  const number = imei.clean(req.body.imei !== undefined ? req.body.imei : r.imei);
  if (number && !imei.valid(number)) return res.status(400).json({ error: 'IMEI invalide : 15 chiffres attendus (tapez *#06# sur le téléphone).' });
  if (req.body.save_only) {
    db.prepare("UPDATE repairs SET imei = ?, updated_at = datetime('now') WHERE id = ?").run(number || null, r.id);
    return res.json({ ok: true });
  }
  try {
    const out = await runImeiCheck(req, number, req.body.service, r.ref);
    db.prepare("UPDATE repairs SET imei = ?, imei_check = ?, imei_checked_at = datetime('now'), updated_at = datetime('now') WHERE id = ?").run(number, JSON.stringify(out), r.id);
    res.json(out);
  } catch (e) { res.status(e.status || 500).json({ error: e.message }); }
});

admin.get('/settings', (req, res) => {
  const { secret_key, ...s } = getSettings();
  res.json(s);
});
admin.put('/settings', (req, res) => {
  const allowed = ['store_name', 'announcement', 'phone', 'whatsapp', 'email', 'address', 'deposit_threshold', 'deposit_percent',
    'wave_number', 'wave_link', 'wave_name', 'fee_abidjan', 'fee_interieur', 'fee_retrait', 'pickup_address', 'banner_image', 'enable_retrait', 'enable_interieur', 'installment_percent',
    'repair_agencies', 'repair_days', 'repair_open', 'repair_close', 'repair_slot_minutes', 'repair_slot_capacity', 'repair_days_ahead', 'imei_services', 'imei_daily_limit', 'snow_mode', 'sav_min_boutique', 'sav_hint_boutique', 'sav_partner_mb_min', 'sav_partner_other_min', 'sav_partner_other_max'];
  const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
  db.transaction(() => {
    for (const k of allowed) if (req.body[k] !== undefined) up.run(k, str(req.body[k], ['repair_agencies', 'imei_services'].includes(k) ? 2000 : 500));
  })();
  res.json({ ok: true });
});

app.use('/api/admin', admin);
app.use('/api', (req, res) => res.status(404).json({ error: 'Route inconnue' }));

// ---------- Fichiers statiques ----------
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '30d' }));

// ---------- Référencement (SEO) ----------
// L'adresse technique *.up.railway.app redirige vers le nom de domaine public (évite le contenu en double)
app.use((req, res, next) => {
  if (!PUBLIC_URL || req.method !== 'GET' || req.path === '/healthz' || req.path.startsWith('/api/')) return next();
  const host = String(req.get('host') || '').toLowerCase();
  if (host.endsWith('.up.railway.app') && !PUBLIC_URL.toLowerCase().includes(host)) return res.redirect(301, PUBLIC_URL + req.originalUrl);
  next();
});
const sendSeo = (res, html, status = 200) => { res.status(status).set({ 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'public, max-age=120' }).send(html); };
const notFoundPage = (res) => res.status(404).sendFile(path.join(__dirname, 'public', '404.html'));

// Remplit un bloc vide <div id="…" …></div> d'une page avec des produits
const fill = (id, list, tpl) => [new RegExp(`(<div id="${id}"[^>]*>)</div>`), (m, open) => `${open}${list.map(tpl).join('')}</div>`];

app.get(['/', '/index.html'], (req, res) => {
  const base = baseUrlOf(req); const st = getSettings();
  const cats = listCategories().filter((c) => !c.parent_id && c.product_count > 0);
  const news = listProducts({ is_new: '1', sort: 'recent', limit: 10 }).slice(0, 5).sort((a, b) => a.price - b.price);
  sendSeo(res, seo.render('index.html', base, {
    title: "FAB – Frarence's All Biz | Smartphones Xiaomi & objets connectés à Abidjan",
    description: 'Smartphones Xiaomi, Redmi et POCO, tablettes, TV et objets connectés à Abidjan. Réparation de smartphones, livraison express, paiement à la livraison.',
    canonical: `${base}/`,
    jsonld: [seo.storeLd(base, st), { '@context': 'https://schema.org', '@type': 'WebSite', name: st.store_name, url: `${base}/`, inLanguage: 'fr-CI',
      potentialAction: { '@type': 'SearchAction', target: `${base}/boutique?q={search_term_string}`, 'query-input': 'required name=search_term_string' } }],
    body: [
      ['<ul id="rayons" class="py-1 text-[13px]"></ul>', `<ul id="rayons" class="py-1 text-[13px]">${cats.map(seo.rayon).join('')}</ul>`],
      fill('news', news, seo.card),
      fill('sec-phones', listProducts({ category: 'smartphones', limit: 3 }), seo.mini),
      fill('sec-iot', listProducts({ category: 'objets-connectes', limit: 3 }), seo.mini),
    ],
  }, st));
});

app.get(['/boutique', '/boutique.html'], (req, res) => {
  const base = baseUrlOf(req); const st = getSettings();
  const cat = req.query.category ? db.prepare('SELECT * FROM categories WHERE slug = ?').get(str(req.query.category, 80)) : null;
  const filtered = Object.keys(req.query).some((k) => k !== 'category');
  const count = cat ? db.prepare('SELECT COUNT(*) AS n FROM products p WHERE p.active = 1 AND (p.category_id = ? OR p.category_id IN (SELECT id FROM categories WHERE parent_id = ?))').get(cat.id, cat.id).n
    : db.prepare('SELECT COUNT(*) AS n FROM products WHERE active = 1').get().n;
  const canonical = cat ? `${base}/boutique?category=${encodeURIComponent(cat.slug)}` : `${base}/boutique`;
  const list = listProducts({ ...req.query, limit: 200 });
  const cats = listCategories().filter((c) => c.product_count > 0);
  const crumbs = [{ name: 'Accueil', item: `${base}/` }, { name: 'Boutique', item: `${base}/boutique` }];
  if (cat) crumbs.push({ name: cat.name, item: canonical });
  sendSeo(res, seo.render('boutique.html', base, {
    title: cat ? `${cat.name} à Abidjan – Prix en FCFA | FAB Frarence's All Biz` : "Boutique : smartphones, tablettes, TV & objets connectés | FAB Abidjan",
    description: cat
      ? `${cat.name} au meilleur prix à Abidjan : ${count} produit(s) disponible(s), du moins cher au plus cher. Livraison express, paiement à la livraison.`
      : `Tout le catalogue FAB : ${count} produits Xiaomi, Redmi, POCO, Apple, tablettes, TV et accessoires. Prix en FCFA, livraison express à Abidjan.`,
    canonical,
    robots: filtered || (cat && !count) ? 'noindex, follow' : undefined, // filtres et rayons vides : hors de Google
    jsonld: [{ '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, ...c })) }],
    body: [
      ...(cat ? [
        ['class="text-xl font-extrabold">Tous nos produits</h1>', `class="text-xl font-extrabold">${seo.esc(cat.name)}</h1>`],
        ['class="text-ink font-semibold">Boutique</span>', `class="text-ink font-semibold">${seo.esc(cat.name)}</span>`],
      ] : []),
      ['>Chargement…</p>', `>${list.length} produit${list.length > 1 ? 's' : ''}</p>`],
      ['<div id="f-cats" class="space-y-1"></div>', `<div id="f-cats" class="space-y-1">${cats.map((c) => seo.filterCat(c, cat && cat.slug)).join('')}</div>`],
      fill('grid', list, seo.card),
    ],
  }, st));
});

// Ancienne adresse produit (?slug=) → adresse propre /produit/<slug>
app.get(['/produit', '/produit.html'], (req, res) => {
  const slug = str(req.query.slug, 200);
  if (slug) return res.redirect(301, `/produit/${encodeURIComponent(slug)}`);
  if (req.query.id) { const p = db.prepare('SELECT slug FROM products WHERE id = ?').get(toInt(req.query.id)); if (p) return res.redirect(301, `/produit/${encodeURIComponent(p.slug)}`); }
  res.redirect(302, '/boutique');
});
app.get('/produit/:slug', (req, res) => {
  const row = db.prepare(`SELECT p.*, c.name AS category_name, c.slug AS category_slug FROM products p LEFT JOIN categories c ON c.id = p.category_id
    WHERE p.slug = ? AND p.active = 1`).get(str(req.params.slug, 200));
  if (!row) return notFoundPage(res);
  const base = baseUrlOf(req); const st = getSettings();
  const flash = flashState();
  const p = parseProduct(row, flash);
  const related = relatedProducts(row, flash);
  const url = `${base}/produit/${encodeURIComponent(p.slug)}`;
  const images = (p.images || []).slice(0, 5).map((u) => seo.abs(base, u));
  const prices = (p.variants && p.variants.length ? p.variants.map((v) => v.price) : [p.price]).filter((x) => x > 0);
  const low = Math.min(...prices), high = Math.max(...prices);
  const inStock = p.stock > 0;
  const availability = `https://schema.org/${inStock ? 'InStock' : 'OutOfStock'}`;
  const brand = p.brand || String(p.name).split(' ')[0];
  const desc = seo.plain(p.description);
  const offer = prices.length > 1 && low !== high
    ? { '@type': 'AggregateOffer', priceCurrency: 'XOF', lowPrice: low, highPrice: high, offerCount: prices.length, availability, url }
    : { '@type': 'Offer', priceCurrency: 'XOF', price: low, availability, url, itemCondition: 'https://schema.org/NewCondition', seller: { '@type': 'Organization', name: st.store_name } };
  const crumbs = [{ name: 'Accueil', item: `${base}/` }, { name: 'Boutique', item: `${base}/boutique` }];
  if (p.category_slug) crumbs.push({ name: p.category_name, item: `${base}/boutique?category=${encodeURIComponent(p.category_slug)}` });
  crumbs.push({ name: p.name, item: url });
  const priceTxt = (low !== high ? 'Dès ' : '') + seo.fmtPrice(low);
  const img = images[0] ? `<img src="${seo.esc(p.images[0])}" alt="${seo.esc(p.name)}" class="max-h-full max-w-full object-contain" fetchpriority="high">` : '';
  sendSeo(res, seo.render('produit.html', base, {
    title: `${p.name} – ${priceTxt} à Abidjan | FAB`,
    description: seo.cut(`${p.name} à ${priceTxt} chez FAB à Abidjan${inStock ? ', en stock' : ''}. ${desc || 'Livraison express à Abidjan, paiement à la livraison.'}`),
    canonical: url,
    image: images[0],
    type: 'product',
    extraHead: [`<meta property="product:price:amount" content="${low}">`, '<meta property="product:price:currency" content="XOF">', `<meta property="product:availability" content="${inStock ? 'in stock' : 'out of stock'}">`],
    jsonld: [
      { '@context': 'https://schema.org', '@type': 'Product', name: p.name, image: images, description: seo.cut(desc || p.name, 500), sku: p.sku || String(p.id),
        brand: { '@type': 'Brand', name: brand }, category: p.category_name || undefined, offers: offer },
      { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: crumbs.map((c, i) => ({ '@type': 'ListItem', position: i + 1, ...c })) },
    ],
    // Contenu visible dès le chargement (remplacé ensuite par la fiche complète)
    body: [
      ['<div class="skeleton aspect-square rounded-xl"></div>', `<div class="aspect-square rounded-xl bg-white border border-ink-200 grid place-items-center p-6">${img}</div>`],
      ['<div class="space-y-3"><div class="skeleton h-8 rounded w-3/4"></div><div class="skeleton h-5 rounded w-1/3"></div><div class="skeleton h-24 rounded"></div></div>',
        `<div class="space-y-3"><h1 class="text-2xl md:text-3xl font-extrabold">${seo.esc(p.name)}</h1><div class="text-2xl font-extrabold text-cobalt">${seo.esc(priceTxt)}</div><p class="text-ink-600 text-[15px] leading-relaxed">${seo.esc(seo.cut(desc, 400))}</p></div>`],
      ['<section id="details" class="mt-8"></section>', `<section id="details" class="mt-8">${seo.details(p)}</section>`],
      ...(related.length ? [['<section id="related-wrap" class="mt-10 hidden">', '<section id="related-wrap" class="mt-10">'], fill('related', related, seo.card)] : []),
    ],
  }, st));
});

app.get(['/reparation', '/reparation.html'], (req, res) => {
  const base = baseUrlOf(req); const st = getSettings();
  sendSeo(res, seo.render('reparation.html', base, {
    title: 'Réparation de smartphones à Abidjan – iPhone, Samsung, Xiaomi | FAB',
    description: 'Écran cassé, batterie, connecteur de charge… Réparation de smartphones toutes marques à Abidjan (Treichville). Diagnostic gratuit, devis avant réparation, RDV en ligne.',
    canonical: `${base}/reparation`,
    jsonld: [seo.storeLd(base, st), { '@context': 'https://schema.org', '@type': 'Service', serviceType: 'Réparation de smartphones', name: 'Réparation de smartphones à Abidjan',
      provider: { '@id': `${base}/#boutique` }, areaServed: { '@type': 'City', name: 'Abidjan' }, url: `${base}/reparation`,
      description: 'Remplacement d’écran, batterie, connecteur de charge, caméra, haut-parleur… pour iPhone, Samsung, Xiaomi, Redmi, POCO, Google Pixel, Huawei, Honor, Oppo et plus. Hors Tecno, itel et Infinix.' }],
  }, st));
});
app.get(['/aide', '/aide.html'], (req, res) => {
  const base = baseUrlOf(req); const st = getSettings();
  sendSeo(res, seo.render('aide.html', base, {
    title: 'Aide : livraison à Abidjan, paiement à la livraison, paiement par tranche | FAB',
    description: 'Livraison express à Abidjan, paiement à la livraison, acompte Wave pour les grosses commandes, paiement par tranche, retours et conditions de vente FAB.',
    canonical: `${base}/aide`,
  }, st));
});
for (const [route, file] of [[['/panier', '/panier.html'], 'panier.html'], [['/commande', '/commande.html'], 'commande.html']]) {
  app.get(route, (req, res) => {
    const base = baseUrlOf(req);
    const html = seo.render(file, base, { title: file === 'panier.html' ? 'Mon panier | FAB' : 'Ma commande | FAB', description: 'FAB – Frarence’s All Biz, Abidjan.', robots: 'noindex, follow' }, getSettings());
    res.set('Cache-Control', 'no-store'); sendSeo(res, html);
  });
}

app.get('/robots.txt', (req, res) => {
  res.type('text/plain').send(`User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /panier\nDisallow: /commande\nDisallow: /r/\n\nSitemap: ${baseUrlOf(req)}/sitemap.xml\n`);
});
app.get('/sitemap.xml', (req, res) => {
  const base = baseUrlOf(req);
  const x = (u) => u.replace(/&/g, '&amp;');
  const day = (d) => (d ? String(d).slice(0, 10) : undefined);
  const urls = [
    { loc: `${base}/`, freq: 'daily', pr: '1.0' },
    { loc: `${base}/boutique`, freq: 'daily', pr: '0.9' },
    { loc: `${base}/reparation`, freq: 'weekly', pr: '0.9' },
    { loc: `${base}/aide`, freq: 'monthly', pr: '0.4' },
    ...listCategories().filter((c) => c.product_count > 0).map((c) => ({ loc: `${base}/boutique?category=${encodeURIComponent(c.slug)}`, freq: 'daily', pr: '0.8' })),
    ...db.prepare('SELECT slug, name, images, updated_at FROM products WHERE active = 1 ORDER BY id').all().map((p) => {
      let imgs = []; try { imgs = JSON.parse(p.images || '[]'); } catch { /* */ }
      return { loc: `${base}/produit/${encodeURIComponent(p.slug)}`, mod: day(p.updated_at), freq: 'weekly', pr: '0.7', img: imgs[0] ? seo.abs(base, imgs[0]) : null, title: p.name };
    }),
  ];
  res.type('application/xml').set('Cache-Control', 'public, max-age=3600').send(`<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${urls.map((u) => `  <url><loc>${x(u.loc)}</loc>${u.mod ? `<lastmod>${u.mod}</lastmod>` : ''}<changefreq>${u.freq}</changefreq><priority>${u.pr}</priority>${u.img ? `<image:image><image:loc>${x(u.img)}</image:loc><image:title>${seo.esc(u.title)}</image:title></image:image>` : ''}</url>`).join('\n')}
</urlset>`);
});
// Espace admin servi uniquement à son adresse (jamais indexé, jamais en cache)
const adminDir = path.join(__dirname, 'public', 'admin');
const noStore = (res) => { res.setHeader('Cache-Control', 'no-store'); res.setHeader('X-Robots-Tag', 'noindex, nofollow'); };
// Scripts de l'admin / du CRM : toujours vérifiés (ETag), mais re-téléchargés seulement s'ils ont changé
const noCache = (res) => { res.setHeader('Cache-Control', 'no-cache'); res.setHeader('X-Robots-Tag', 'noindex, nofollow'); };
// (Express ne distingue pas « /x » et « /x/ » : un seul gestionnaire, redirection vers la version avec « / »)
app.get(ADMIN_PATH, (req, res) => {
  if (!req.originalUrl.split('?')[0].endsWith('/')) return res.redirect(301, ADMIN_PATH + '/');
  noStore(res);
  res.sendFile(path.join(adminDir, 'index.html'));
});
app.get(ADMIN_PATH + '/admin.js', (req, res) => { noCache(res); res.sendFile(path.join(adminDir, 'admin.js')); });
for (const f of ['crm.js', 'crm-stock.js', 'crm-dashboard.js', 'crm-cash.js', 'crm-import.js', 'crm-supplier.js']) app.get([ADMIN_PATH + '/' + f, REPAIR_PATH + '/' + f, CRM_PATH + '/' + f, VENTE_PATH + '/' + f], (req, res) => { noCache(res); res.sendFile(path.join(adminDir, f)); });
// Espace atelier (réparateurs) : même application, en mode « atelier »
const atelierDir = path.join(__dirname, 'public', 'atelier');
app.get(REPAIR_PATH, (req, res) => {
  if (!req.originalUrl.split('?')[0].endsWith('/')) return res.redirect(301, REPAIR_PATH + '/');
  noStore(res);
  res.sendFile(path.join(atelierDir, 'index.html'));
});
app.get(REPAIR_PATH + '/app.js', (req, res) => { noCache(res); res.sendFile(path.join(adminDir, 'admin.js')); });
// Super CRM : même application, en mode « crm » (tableau de bord, SAV, partenaires, stock, caisse, dépenses)
const crmDir = path.join(__dirname, 'public', 'crm');
app.get(CRM_PATH, (req, res) => {
  if (!req.originalUrl.split('?')[0].endsWith('/')) return res.redirect(301, CRM_PATH + '/');
  noStore(res);
  res.sendFile(path.join(crmDir, 'index.html'));
});
app.get(CRM_PATH + '/app.js', (req, res) => { noCache(res); res.sendFile(path.join(adminDir, 'admin.js')); });
// Espace vendeuse : même application, en mode « vente » (SAV, caisse, dépenses, point de caisse — rien de la patronne)
const venteDir = path.join(__dirname, 'public', 'vente');
app.get(VENTE_PATH, (req, res) => {
  if (!req.originalUrl.split('?')[0].endsWith('/')) return res.redirect(301, VENTE_PATH + '/');
  noStore(res);
  res.sendFile(path.join(venteDir, 'index.html'));
});
app.get(VENTE_PATH + '/app.js', (req, res) => { noCache(res); res.sendFile(path.join(adminDir, 'admin.js')); });
// ---------- Applications installables (PWA) : une par espace + la boutique ----------
const PWA_APPS = [
  { path: CRM_PATH, name: 'FAB Super CRM', short: 'FAB CRM', desc: 'Tableau de bord, SAV, ventes, caisse et stock' },
  { path: VENTE_PATH, name: 'FAB Boutique – Vendeuse', short: 'FAB Vente', desc: 'Ventes, SAV, caisse et point de caisse' },
  { path: REPAIR_PATH, name: 'FAB Atelier', short: 'FAB Atelier', desc: 'Réparations et stock de pièces' },
  { path: ADMIN_PATH, name: 'FAB Admin', short: 'FAB Admin', desc: 'Back-office de la boutique en ligne' },
  { path: '', name: "FAB – Frarence's All Biz", short: 'FAB', desc: 'Smartphones, accessoires et réparation à Abidjan', shop: true },
];
const PWA_ICONS = [
  { src: '/assets/img/app/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
  { src: '/assets/img/app/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
  { src: '/assets/img/app/maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
];
const swSource = (name) => `// Service worker FAB : rend l'application installable et affiche une page claire sans connexion.
// Aucune donnée n'est mise en cache : tout vient toujours du serveur.
const OFFLINE = ${JSON.stringify(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name} – hors ligne</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#0B0B0F;color:#fff;font-family:system-ui,sans-serif;text-align:center;padding:24px}b{color:#F5B21B}button{margin-top:18px;height:44px;padding:0 22px;border:0;border-radius:8px;background:#F5B21B;font-weight:800;font-size:15px}</style></head><body><div><div style="font-size:42px">📶</div><h1 style="font-size:20px">Pas de connexion Internet</h1><p>Vérifiez le Wi-Fi ou les données mobiles,<br>puis réessayez.</p><button onclick="location.reload()">Réessayer</button><p style="margin-top:24px;font-size:12px;opacity:.6"><b>FAB</b> – Frarence's All Biz</p></div></body></html>`)};
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || e.request.mode !== 'navigate') return;
  e.respondWith(fetch(e.request).catch(() => new Response(OFFLINE, { headers: { 'Content-Type': 'text/html; charset=utf-8' } })));
});
`;
for (const a of PWA_APPS) {
  app.get(`${a.path}/manifest.webmanifest`, (req, res) => {
    res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(JSON.stringify({
      id: `${a.path}/`, name: a.name, short_name: a.short, description: a.desc, lang: 'fr', dir: 'ltr',
      start_url: `${a.path}/`, scope: `${a.path}/`, display: 'standalone', orientation: 'any',
      background_color: a.shop ? '#FFFFFF' : '#0B0B0F', theme_color: '#0B0B0F', icons: PWA_ICONS,
      ...(a.shop ? { categories: ['shopping'] } : { categories: ['business', 'productivity'] }),
    }));
  });
  app.get(`${a.path}/sw.js`, (req, res) => {
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    res.send(swSource(a.name));
  });
}
if (CRM_PATH !== '/crm') app.use('/crm', (req, res) => res.status(404).sendFile(path.join(__dirname, 'public', '404.html')));
if (REPAIR_PATH !== '/atelier') app.use('/atelier', (req, res) => res.status(404).sendFile(path.join(__dirname, 'public', '404.html')));
if (ADMIN_PATH !== '/admin') app.use('/admin', (req, res) => res.status(404).sendFile(path.join(__dirname, 'public', '404.html')));
app.use('/assets/products', express.static(path.join(__dirname, 'public', 'assets', 'products'), { maxAge: '7d' }));
app.use(express.static(path.join(__dirname, 'public'), { extensions: ['html'], index: 'index.html' }));
app.use((req, res) => res.status(404).sendFile(path.join(__dirname, 'public', '404.html')));

app.use((err, req, res, next) => {
  console.error(err);
  if (err instanceof multer.MulterError) return res.status(400).json({ error: 'Fichier invalide ou trop volumineux (5 Mo max).' });
  res.status(500).json({ error: 'Erreur serveur' });
});

// Une erreur imprévue ne doit jamais arrêter le site pour tout le monde : on la journalise et on continue
process.on('unhandledRejection', (e) => console.error('✗ Promesse rejetée non gérée :', e && e.stack ? e.stack : e));
process.on('uncaughtException', (e) => console.error('✗ Erreur imprévue :', e && e.stack ? e.stack : e));
const server = app.listen(PORT, () => console.log(`🚀 Boutique en ligne sur http://localhost:${PORT}  —  admin : http://localhost:${PORT}${ADMIN_PATH}/  —  atelier : http://localhost:${PORT}${REPAIR_PATH}/  —  CRM : http://localhost:${PORT}${CRM_PATH}/  —  vendeuse : http://localhost:${PORT}${VENTE_PATH}/`));
// Connexions gardées ouvertes un peu plus longtemps que le proxy de l'hébergeur (évite des erreurs 502 aléatoires)
server.keepAliveTimeout = 65000;
server.headersTimeout = 66000;
server.requestTimeout = 120000;
// Redéploiement : on termine les requêtes en cours puis on ferme proprement la base
const shutdown = (sig) => {
  console.log(`↩︎ ${sig} : arrêt propre…`);
  server.close(() => { try { db.exec('PRAGMA optimize'); db.close(); } catch { /* */ } process.exit(0); });
  setTimeout(() => process.exit(0), 10000).unref();
};
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
