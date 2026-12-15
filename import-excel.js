// Migration du fichier Excel de la patronne (VENTE HEBDOMADAIRE) vers la caisse boutique :
// 1) aperçu : lecture du fichier, colonnes reconnues, avertissements, doublons ; 2) import des lignes validées.
const crypto = require('crypto');
const multer = require('multer');
const { readXlsx, excelDate } = require('./xlsx-lite');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 8 * 1024 * 1024, files: 1 } }).single('file');
const norm = (s) => String(s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// Colonnes reconnues (mots-clés de l'en-tête)
const COLS = [
  ['date', (h) => h.startsWith('date') || h === 'jour'],
  ['label', (h) => /marque|produit|telephone|article|modele|designation|libelle/.test(h)],
  ['qty', (h) => /^(quantite|qte|qty|nombre|nbre)/.test(h)],
  ['unit_price', (h) => /prix unitaire|prix de vente|^pu$|prix vente/.test(h)],
  ['total', (h) => /^(vendu|total|montant|chiffre)/.test(h)],
  ['unit_cost', (h) => /prix gros|achat unitaire|cout unitaire|prix fournisseur/.test(h)],
  ['cost_total', (h) => /prix d achat|prix achat|cout total|cout/.test(h)],
  ['provenance', (h) => /provenance|origine|source/.test(h)],
  ['status', (h) => /^(etat|statut|paiement|reglement)/.test(h)],
  ['customer', (h) => /client/.test(h)],
];
const STATUS = (v) => { const s = norm(v); if (!s) return null; if (/acompte|avance|partiel/.test(s)) return 'acompte'; if (/credit|dette|doit|non pay|pas pay|impaye/.test(s)) return 'credit'; if (/pay|solde|regle|ok/.test(s)) return 'paye'; return null; };
const PROV = (v) => (/commande|fournisseur|achete|exterieur/.test(norm(v)) ? 'commande' : 'stock');
const num = (v) => { if (typeof v === 'number') return v; const s = String(v ?? '').replace(/[\s  ]/g, '').replace(/f(cfa)?$/i, '').replace(',', '.'); return s && !isNaN(+s) ? +s : null; };
const toDay = (v) => {
  if (typeof v === 'number' && v > 20000 && v < 80000) return excelDate(v);
  const s = String(v ?? '').trim();
  let m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(s);
  if (m) { const y = m[3].length === 2 ? '20' + m[3] : m[3]; return `${y}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
  m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
};

function mount(admin, d) {
  const { db, str, todayAbj } = d;
  const isManager = (req) => ['superadmin', 'admin'].includes(req.admin.role);
  const log = (...a) => (d.logActivity ? d.logActivity(...a) : null);

  // Lecture : on cherche, dans chaque feuille, la ligne d'en-tête (date + produit) et les lignes de vente qui suivent
  function parse(buf) {
    const sheets = readXlsx(buf);
    const out = [];
    for (const sh of sheets) {
      let hi = -1, map = null;
      for (let i = 0; i < Math.min(sh.rows.length, 20); i++) {
        const m = {};
        sh.rows[i].forEach((c, j) => { const h = norm(c); if (!h) return; const hit = COLS.find(([k, t]) => m[k] === undefined && t(h)); if (hit) m[hit[0]] = j; });
        if (m.date !== undefined && m.label !== undefined && (m.unit_price !== undefined || m.total !== undefined)) { hi = i; map = m; break; }
      }
      if (hi < 0) continue;
      const headers = Object.fromEntries(Object.entries(map).map(([k, j]) => [k, String(sh.rows[hi][j]).trim()]));
      const rows = [];
      for (let i = hi + 1; i < sh.rows.length; i++) {
        const r = sh.rows[i];
        const get = (k) => (map[k] === undefined ? null : r[map[k]]);
        const label = String(get('label') ?? '').trim();
        if (!label || /^total/i.test(label)) continue;
        const qty = Math.round(num(get('qty')) || 1);
        let unit = num(get('unit_price'));
        const total = num(get('total'));
        if (!unit && total && qty) unit = Math.round(total / qty);
        let cost = num(get('unit_cost'));
        const costTotal = num(get('cost_total'));
        if (!cost && costTotal && qty) cost = Math.round(costTotal / qty);
        const rawStatus = get('status');
        rows.push({
          line: i + 1, sheet: sh.name, day: toDay(get('date')), raw_date: get('date'), label: label.slice(0, 120), qty, unit_price: Math.round(unit || 0), unit_cost: Math.round(cost || 0),
          provenance: PROV(get('provenance')), status: STATUS(rawStatus) || 'paye', status_given: !!STATUS(rawStatus), raw_status: rawStatus, customer: String(get('customer') ?? '').trim().slice(0, 80) || null,
        });
      }
      out.push({ sheet: sh.name, header_line: hi + 1, headers, rows });
    }
    return out;
  }
  // Avertissements et doublons (ventes déjà présentes dans la caisse)
  function check(rows) {
    const today = todayAbj();
    const dup = db.prepare('SELECT ref FROM sales WHERE day = ? AND lower(label) = lower(?) AND qty = ? AND unit_price = ? LIMIT 1');
    return rows.map((r) => {
      const warn = [];
      if (!r.day) warn.push('Date illisible');
      else if (r.day > today) warn.push('Date dans le futur : vérifiez le jour ou le mois');
      else if (r.day < '2020-01-01') warn.push('Date très ancienne');
      if (!r.unit_price) warn.push('Prix de vente manquant');
      if (!r.unit_cost) warn.push("Prix d'achat manquant (bénéfice inconnu)");
      else if (r.unit_cost > r.unit_price) warn.push("Prix d'achat supérieur au prix de vente");
      if (r.qty > 20) warn.push(`Quantité inhabituelle (${r.qty})`);
      if (!r.status_given) warn.push(r.raw_status ? `État « ${r.raw_status} » non reconnu : payé` : 'État vide : considéré payé');
      const d = r.day && r.unit_price ? dup.get(r.day, r.label, r.qty, r.unit_price) : null;
      return { ...r, total: r.qty * r.unit_price, warnings: warn, duplicate: d ? d.ref : null, blocking: !r.day || !r.unit_price || r.day > today };
    });
  }

  admin.post('/import/sales/preview', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    upload(req, res, (err) => {
      if (err) return res.status(400).json({ error: 'Fichier invalide ou trop volumineux (8 Mo max).' });
      if (!req.file) return res.status(400).json({ error: 'Choisissez votre fichier Excel.' });
      if (!/\.xlsx$/i.test(req.file.originalname || '')) return res.status(400).json({ error: 'Format non pris en charge : dans Excel, faites « Enregistrer sous » › Classeur Excel (.xlsx).' });
      let sheets;
      try { sheets = parse(req.file.buffer); } catch (e) { return res.status(400).json({ error: e.message || 'Fichier Excel illisible.' }); }
      if (!sheets.length) return res.status(400).json({ error: 'Aucun tableau de ventes trouvé : la première ligne doit contenir au moins DATE, le produit (MARQUE DE TELEPHONE…) et le prix.' });
      res.json({ filename: str(req.file.originalname, 120), sheets: sheets.map((s) => ({ ...s, rows: check(s.rows) })) });
    });
  });

  admin.post('/import/sales/commit', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    const b = req.body || {};
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 2000);
    if (!rows.length) return res.status(400).json({ error: 'Aucune ligne à importer.' });
    const today = todayAbj();
    const clean = [];
    for (const [i, r] of rows.entries()) {
      const day = /^\d{4}-\d{2}-\d{2}$/.test(String(r.day)) ? r.day : null;
      const label = str(r.label, 120).trim();
      const qty = Math.max(1, Math.min(100000, Math.round(+r.qty || 1)));
      const unit = Math.max(0, Math.round(+r.unit_price || 0)), cost = Math.max(0, Math.round(+r.unit_cost || 0));
      if (!day || day > today) return res.status(400).json({ error: `Ligne ${r.line || i + 1} : date manquante ou dans le futur.` });
      if (!label || !unit) return res.status(400).json({ error: `Ligne ${r.line || i + 1} : produit ou prix manquant.` });
      const status = ['paye', 'acompte', 'credit'].includes(r.status) ? r.status : 'paye';
      clean.push({ day, label, qty, unit, cost, status, provenance: r.provenance === 'commande' ? 'commande' : 'stock', customer: str(r.customer, 80).trim() || null });
    }
    const note = `Import Excel : ${str(b.filename, 100) || 'fichier'}`;
    const ins = db.prepare(`INSERT INTO sales (ref, day, product_id, label, qty, unit_price, total, unit_cost, cost_total, provenance, payment_method, status, paid_amount, customer_name, note, stock_moved, user_id, user_name, import_id)
      VALUES (?,?,NULL,?,?,?,?,?,?,?,'especes',?,?,?,?,0,?,?,?)`);
    const batch = 'imp-' + crypto.randomBytes(6).toString('hex');
    const exists = db.prepare('SELECT 1 FROM sales WHERE ref = ?');
    const ref = () => { let r; do { r = 'V-' + Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[crypto.randomInt(31)]).join(''); } while (exists.get(r)); return r; };
    let total = 0;
    db.transaction(() => {
      for (const c of clean) {
        const t = c.qty * c.unit;
        total += t;
        ins.run(ref(), c.day, c.label, c.qty, c.unit, t, c.cost, c.qty * c.cost, c.provenance, c.status, c.status === 'paye' ? t : 0, c.customer, note, req.admin.id || null, req.admin.name || 'Super admin', batch);
      }
    })();
    const days = clean.map((c) => c.day).sort();
    log(req, 'import', null, `Import Excel : ${clean.length} vente(s) du ${days[0]} au ${days[days.length - 1]} (${str(b.filename, 80)})`, total);
    res.json({ ok: true, count: clean.length, total, from: days[0], to: days[days.length - 1] });
  });

  // Fichiers déjà importés : liste et suppression (les ventes du fichier et leurs encaissements disparaissent des calculs)
  admin.get('/import/sales/batches', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    res.json(db.prepare(`SELECT import_id AS id, MAX(note) AS note, MIN(created_at) AS at, MAX(user_name) AS user_name, COUNT(*) AS n,
      SUM(total) AS total, SUM(total - cost_total) AS profit, MIN(day) AS since, MAX(day) AS until
      FROM sales WHERE import_id IS NOT NULL GROUP BY import_id ORDER BY at DESC`).all()
      .map((b) => ({ ...b, filename: String(b.note || '').replace(/^Import Excel : /, '') })));
  });
  admin.delete('/import/sales/batches/:id', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    const id = str(req.params.id, 300);
    const rows = db.prepare('SELECT ref, total, note FROM sales WHERE import_id = ?').all(id);
    if (!rows.length) return res.status(404).json({ error: 'Import introuvable.' });
    const refs = rows.map((r) => r.ref);
    let payments = 0;
    db.transaction(() => {
      for (let i = 0; i < refs.length; i += 500) {
        const part = refs.slice(i, i + 500);
        payments += db.prepare(`DELETE FROM payments WHERE kind IN ('sale','sale_pay') AND ref IN (${part.map(() => '?').join(',')})`).run(...part).changes;
      }
      db.prepare('DELETE FROM sales WHERE import_id = ?').run(id);
    })();
    const total = rows.reduce((a, r) => a + r.total, 0);
    log(req, 'import_delete', null, `Import supprimé : ${rows[0].note.replace(/^Import Excel : /, '')} (${rows.length} vente(s))`, total);
    res.json({ ok: true, deleted: rows.length, payments, total });
  });
}

module.exports = { mount };
