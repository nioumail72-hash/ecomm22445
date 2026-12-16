/* CRM FAB : stock de pièces détachées (entrées, sorties par réparation et par réparateur, achats
   dans un autre magasin, corrections), caisse de la boutique (ventes hors site) et dépenses. */
const crypto = require('crypto');

const PART_CATS = {
  ecran: 'Écran', batterie: 'Batterie', connecteur: 'Connecteur de charge', plaquette: 'Plaquette / nappe', camera: 'Caméra',
  haut_parleur: 'Haut-parleur / écouteur', vitre: 'Vitre arrière', boutons: 'Boutons', carte_mere: 'Composant carte mère', autre: 'Autre',
};
const EXP_CATS = { pieces: 'Achat de pièces', transport: 'Transport / livraison', loyer: 'Loyer', electricite: 'Électricité / internet', salaires: 'Salaires / primes', fournitures: 'Fournitures', marketing: 'Publicité', divers: 'Divers' };
const PAYMENTS = { especes: 'Espèces', wave: 'Wave', orange: 'Orange Money', mtn: 'MTN MoMo', moov: 'Moov Money' };
const MOVE = { in: 'Entrée en stock', out: 'Sortie (réparation)', external: 'Acheté ailleurs', adjust: 'Correction', return: 'Retour en stock' };

function mount(admin, d) {
  const { db, str, toInt, todayAbj } = d;
  const isManager = (req) => ['superadmin', 'admin'].includes(req.admin.role);
  const who = (req) => [req.admin.id || null, req.admin.name || 'Super admin'];
  const log = (...a) => (d.logActivity ? d.logActivity(...a) : null);
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const pos = (v, max = 100000000) => Math.min(Math.max(toInt(v, 0), 0), max);
  const repairOf = (ref) => (ref ? db.prepare('SELECT ref, brand, model, customer_name, status FROM repairs WHERE ref = ?').get(str(ref, 20)) : null);
  const addMove = db.prepare(`INSERT INTO part_moves (part_id, kind, label, qty, unit_cost, total_cost, repair_ref, supplier, note, user_id, user_name)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)`);

  // ---------- Pièces ----------
  admin.get('/parts', (req, res) => {
    const rows = db.prepare('SELECT * FROM parts ORDER BY active DESC, category, name').all();
    const used = Object.fromEntries(db.prepare(`SELECT part_id, SUM(qty) AS n FROM part_moves WHERE kind = 'out' AND at >= datetime('now', '-30 days') GROUP BY part_id`).all().map((r) => [r.part_id, r.n]));
    res.json({ parts: rows.map((p) => ({ ...p, low: p.active && p.qty <= p.min_qty, used_30d: used[p.id] || 0 })), categories: PART_CATS, kinds: MOVE });
  });
  const partBody = (b, p = {}) => ({
    name: b.name !== undefined ? str(b.name, 120).trim() : p.name,
    category: PART_CATS[b.category] ? b.category : (p.category || 'autre'),
    compat: b.compat !== undefined ? str(b.compat, 300).trim() || null : (p.compat ?? null),
    cost: b.cost !== undefined ? pos(b.cost) : (p.cost ?? 0),
    price: b.price !== undefined ? (b.price === '' ? null : pos(b.price)) : (p.price ?? null),
    min_qty: b.min_qty !== undefined ? pos(b.min_qty, 1000) : (p.min_qty ?? 1),
    active: b.active !== undefined ? (b.active ? 1 : 0) : (p.active ?? 1),
  });
  admin.post('/parts', (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Création réservée à la boutique.' });
    const v = partBody(req.body || {});
    if (!v.name) return res.status(400).json({ error: 'Nom de la pièce obligatoire.' });
    const qty = pos(req.body.qty, 10000);
    const id = db.transaction(() => {
      const r = db.prepare('INSERT INTO parts (name, category, compat, qty, cost, price, min_qty, active) VALUES (?,?,?,?,?,?,?,?)').run(v.name, v.category, v.compat, qty, v.cost, v.price, v.min_qty, v.active);
      const pid = Number(r.lastInsertRowid);
      if (qty) addMove.run(pid, 'in', v.name, qty, v.cost, qty * v.cost, null, str(req.body.supplier, 80) || null, 'Stock initial', ...who(req));
      return pid;
    })();
    log(req, 'part_new', null, `Nouvelle pièce : ${v.name}${qty ? ` (${qty} en stock)` : ''}`);
    res.status(201).json({ id });
  });
  admin.put('/parts/:id', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Modification des pièces (prix, seuils) réservée à la patronne.' });
    const p = db.prepare('SELECT * FROM parts WHERE id = ?').get(toInt(req.params.id));
    if (!p) return res.status(404).json({ error: 'Pièce introuvable.' });
    const v = partBody(req.body || {}, p);
    if (!v.name) return res.status(400).json({ error: 'Nom de la pièce obligatoire.' });
    db.prepare("UPDATE parts SET name = ?, category = ?, compat = ?, cost = ?, price = ?, min_qty = ?, active = ?, updated_at = datetime('now') WHERE id = ?").run(v.name, v.category, v.compat, v.cost, v.price, v.min_qty, v.active, p.id);
    res.json({ ok: true });
  });
  // Entrée en stock (achat chez le fournisseur)
  admin.post('/parts/:id/in', (req, res) => {
    const p = db.prepare('SELECT * FROM parts WHERE id = ?').get(toInt(req.params.id));
    if (!p) return res.status(404).json({ error: 'Pièce introuvable.' });
    const qty = pos(req.body.qty, 10000);
    if (!qty) return res.status(400).json({ error: 'Quantité invalide.' });
    const cost = req.body.unit_cost !== undefined && req.body.unit_cost !== '' ? pos(req.body.unit_cost) : p.cost;
    db.transaction(() => {
      db.prepare("UPDATE parts SET qty = qty + ?, cost = ?, updated_at = datetime('now') WHERE id = ?").run(qty, cost, p.id);
      addMove.run(p.id, 'in', p.name, qty, cost, qty * cost, null, str(req.body.supplier, 80) || null, str(req.body.note, 300) || null, ...who(req));
    })();
    log(req, 'part_in', null, `Entrée en stock : ${qty} × ${p.name}`, qty * cost);
    res.json({ ok: true });
  });
  // Correction d'inventaire (casse, perte, recomptage) : quantité réelle constatée
  admin.post('/parts/:id/adjust', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Correction de stock réservée à la patronne.' });
    const p = db.prepare('SELECT * FROM parts WHERE id = ?').get(toInt(req.params.id));
    if (!p) return res.status(404).json({ error: 'Pièce introuvable.' });
    const real = toInt(req.body.real_qty, -1);
    if (real < 0 || real > 100000) return res.status(400).json({ error: 'Quantité réelle invalide.' });
    const delta = real - p.qty;
    if (!delta) return res.json({ ok: true, delta: 0 });
    const reason = str(req.body.reason, 200).trim();
    if (!reason) return res.status(400).json({ error: 'Indiquez la raison (casse, perte, recomptage…).' });
    db.transaction(() => {
      db.prepare("UPDATE parts SET qty = ?, updated_at = datetime('now') WHERE id = ?").run(real, p.id);
      addMove.run(p.id, 'adjust', p.name, delta, p.cost, delta * p.cost, null, null, reason, ...who(req));
    })();
    log(req, 'part_adjust', null, `Correction de stock : ${p.name} ${delta > 0 ? '+' : ''}${delta} (${reason})`);
    res.json({ ok: true, delta });
  });
  // Sortie pour une réparation (le stock baisse, le coût est rattaché à la réparation et au réparateur)
  admin.post('/parts/out', (req, res) => {
    const r = repairOf(req.body.repair_ref);
    if (!r) return res.status(400).json({ error: 'Réparation introuvable.' });
    const items = (Array.isArray(req.body.items) ? req.body.items : []).slice(0, 10);
    if (!items.length) return res.status(400).json({ error: 'Choisissez au moins une pièce.' });
    try {
      const total = db.transaction(() => items.reduce((acc, it) => {
        const p = db.prepare('SELECT * FROM parts WHERE id = ?').get(toInt(it.part_id));
        const qty = pos(it.qty || 1, 100);
        if (!p || !qty) throw new Error('Pièce ou quantité invalide.');
        if (p.qty < qty) throw new Error(`Stock insuffisant pour « ${p.name} » (${p.qty} disponible). Si la pièce vient d'un autre magasin, utilisez « Pièce achetée ailleurs ».`);
        db.prepare("UPDATE parts SET qty = qty - ?, updated_at = datetime('now') WHERE id = ?").run(qty, p.id);
        addMove.run(p.id, 'out', p.name, qty, p.cost, qty * p.cost, r.ref, null, str(it.note, 200) || null, ...who(req));
        return acc + qty * p.cost;
      }, 0))();
      log(req, 'part_out', r.ref, `Pièce(s) sortie(s) pour ${r.brand} ${r.model} — ${r.customer_name}`, total);
      res.json({ ok: true, cost: total });
    } catch (e) { res.status(400).json({ error: e.message }); }
  });
  // Pièce manquante achetée dans un autre magasin pour une réparation (n'entre pas dans le stock)
  admin.post('/parts/external', (req, res) => {
    const b = req.body || {};
    const r = repairOf(b.repair_ref);
    const label = str(b.label, 120).trim();
    const qty = pos(b.qty || 1, 100) || 1;
    const cost = pos(b.unit_cost);
    if (!label) return res.status(400).json({ error: 'Nom de la pièce obligatoire.' });
    if (!cost) return res.status(400).json({ error: 'Indiquez le prix payé.' });
    const supplier = str(b.supplier, 80).trim();
    const partId = b.part_id ? toInt(b.part_id) : null;
    addMove.run(partId && db.prepare('SELECT 1 FROM parts WHERE id = ?').get(partId) ? partId : null, 'external', label, qty, cost, qty * cost, r ? r.ref : null, supplier || null, str(b.note, 300) || null, ...who(req));
    log(req, 'part_external', r ? r.ref : null, `Pièce achetée ailleurs${supplier ? ` (${supplier})` : ''} : ${qty} × ${label}${r ? ` pour ${r.brand} ${r.model}` : ''}`, qty * cost);
    res.json({ ok: true });
  });
  // Pièce sortie mais non utilisée : retour en stock
  admin.post('/parts/moves/:id/return', (req, res) => {
    const m = db.prepare("SELECT * FROM part_moves WHERE id = ? AND kind = 'out'").get(toInt(req.params.id));
    if (!m || !m.part_id) return res.status(404).json({ error: 'Sortie introuvable.' });
    const back = db.prepare("SELECT COALESCE(SUM(qty),0) AS n FROM part_moves WHERE kind = 'return' AND note = ?").get(`#${m.id}`).n;
    const qty = Math.min(pos(req.body.qty || m.qty - back, 100), m.qty - back);
    if (qty <= 0) return res.status(400).json({ error: 'Déjà remise en stock.' });
    db.transaction(() => {
      db.prepare("UPDATE parts SET qty = qty + ?, updated_at = datetime('now') WHERE id = ?").run(qty, m.part_id);
      addMove.run(m.part_id, 'return', m.label, qty, m.unit_cost, -qty * m.unit_cost, m.repair_ref, null, `#${m.id}`, ...who(req));
    })();
    log(req, 'part_return', m.repair_ref, `Retour en stock : ${qty} × ${m.label}`);
    res.json({ ok: true });
  });
  // Erreur de saisie : pièce enregistrée « du stock » alors qu'elle a été achetée ailleurs.
  // La pièce revient en stock et la ligne devient un achat extérieur (sortie d'espèces dans le point de caisse).
  admin.post('/parts/moves/:id/external', (req, res) => {
    const m = db.prepare("SELECT * FROM part_moves WHERE id = ? AND kind = 'out'").get(toInt(req.params.id));
    if (!m) return res.status(404).json({ error: 'Sortie de stock introuvable.' });
    const b = req.body || {};
    const cost = pos(b.unit_cost);
    if (!cost) return res.status(400).json({ error: 'Indiquez le prix payé pour la pièce.' });
    if (!isManager(req) && req.admin.role !== 'vendeur' && m.user_id !== req.admin.id) return res.status(403).json({ error: 'Seule la personne qui a enregistré la pièce, la boutique ou la patronne peut corriger.' });
    const returns = db.prepare("SELECT * FROM part_moves WHERE kind = 'return' AND note = ?").all(`#${m.id}`);
    const left = m.qty - returns.reduce((a, x) => a + x.qty, 0);
    if (left <= 0) return res.status(400).json({ error: 'Cette pièce a déjà été remise en stock.' });
    // la sortie d'argent est comptée dans la caisse de la vendeuse qui corrige (sinon celle de l'auteur)
    const payer = req.admin.role === 'vendeur' ? { id: req.admin.id, name: req.admin.name } : { id: m.user_id, name: m.user_name };
    // si le point de ce jour-là est déjà validé (ou trop ancien), la sortie d'argent va dans le point en cours
    const err = d.cashFixCheck ? d.cashFixCheck({ admin: { ...req.admin, role: 'vendeur', id: payer.id } }, payer.id, m.at) : null;
    const at = err ? new Date().toISOString().replace('T', ' ').slice(0, 19) : m.at;
    const supplier = str(b.supplier, 80).trim() || null;
    db.transaction(() => {
      if (m.part_id) db.prepare("UPDATE parts SET qty = qty + ?, updated_at = datetime('now') WHERE id = ?").run(left, m.part_id);
      for (const x of returns) db.prepare('DELETE FROM part_moves WHERE id = ?').run(x.id);
      db.prepare("UPDATE part_moves SET kind = 'external', qty = ?, unit_cost = ?, total_cost = ?, supplier = ?, note = ?, user_id = ?, user_name = ?, at = ? WHERE id = ?")
        .run(left, cost, left * cost, supplier, `Corrigé : enregistrée du stock par erreur le ${m.at.slice(0, 16)}`, payer.id, payer.name, at, m.id);
    })();
    const text = `Pièce ${left} × ${m.label} : « du stock » → « achetée ailleurs »${supplier ? ` (${supplier})` : ''} ${(left * cost).toLocaleString('fr-FR')} F, remise en stock`;
    const points = d.refreshCashPoints ? d.refreshCashPoints(payer.id, at, text, req) : [];
    log(req, 'part_fix', m.repair_ref, `Correction : ${text}${points.length ? ` (point ${points.join(', ')} mis à jour)` : ''}`.slice(0, 300), left * cost);
    res.json({ ok: true, points, today: at !== m.at });
  });
  // Annulation d'un mouvement saisi par erreur (administration)
  admin.delete('/parts/moves/:id', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    const m = db.prepare('SELECT * FROM part_moves WHERE id = ?').get(toInt(req.params.id));
    if (!m) return res.status(404).json({ error: 'Mouvement introuvable.' });
    const effect = { in: m.qty, out: -m.qty, adjust: m.qty, return: m.qty, external: 0 }[m.kind] || 0;
    db.transaction(() => {
      if (m.part_id && effect) db.prepare("UPDATE parts SET qty = MAX(qty - ?, 0), updated_at = datetime('now') WHERE id = ?").run(effect, m.part_id);
      db.prepare('DELETE FROM part_moves WHERE id = ?').run(m.id);
    })();
    log(req, 'part_move_del', m.repair_ref, `Mouvement annulé : ${MOVE[m.kind]} ${m.qty} × ${m.label}`);
    res.json({ ok: true });
  });
  admin.get('/parts/moves', (req, res) => {
    const where = []; const p = {};
    if (isDay(req.query.from)) { where.push('date(at) >= @from'); p.from = req.query.from; }
    if (isDay(req.query.to)) { where.push('date(at) <= @to'); p.to = req.query.to; }
    if (req.query.part) { where.push('part_id = @part'); p.part = toInt(req.query.part); }
    if (req.query.user) { where.push('user_id = @user'); p.user = toInt(req.query.user); }
    if (MOVE[req.query.kind]) { where.push('kind = @kind'); p.kind = req.query.kind; }
    const rows = db.prepare(`SELECT m.*, r.brand, r.model, r.customer_name FROM part_moves m LEFT JOIN repairs r ON r.ref = m.repair_ref
      ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY m.id DESC LIMIT 500`).all(p);
    res.json({ moves: rows, kinds: MOVE, users: db.prepare('SELECT DISTINCT user_id AS id, user_name AS name FROM part_moves WHERE user_id IS NOT NULL ORDER BY user_name').all() });
  });
  admin.get('/parts/repair/:ref', (req, res) => {
    const rows = db.prepare('SELECT * FROM part_moves WHERE repair_ref = ? ORDER BY id').all(str(req.params.ref, 20));
    const cost = rows.reduce((a, m) => a + (m.kind === 'out' || m.kind === 'external' ? m.total_cost : m.kind === 'return' ? m.total_cost : 0), 0);
    res.json({ moves: rows, cost });
  });

  // ---------- Caisse : ventes en boutique ----------
  const saleRef = () => { let r; do { r = 'V-' + crypto.randomBytes(3).toString('hex').toUpperCase(); } while (db.prepare('SELECT 1 FROM sales WHERE ref = ?').get(r)); return r; };
  admin.get('/pos/products', (req, res) => {
    const q = `%${str(req.query.q, 60).trim()}%`;
    const mgr = isManager(req);
    // Prix d'achat : visible par la patronne uniquement
    res.json(db.prepare(`SELECT id, name, sku, price, cost_price, stock, variants FROM products WHERE name LIKE ? OR sku LIKE ? ORDER BY (stock > 0) DESC, name LIMIT 15`).all(q, q)
      .map((p) => { let v = []; try { v = JSON.parse(p.variants || '[]'); } catch { /* */ } const o = { ...p, variants: v }; if (!mgr) delete o.cost_price; return o; }));
  });
  admin.get('/pos/sales', (req, res) => {
    const from = isDay(req.query.from) ? req.query.from : todayAbj();
    const to = isDay(req.query.to) ? req.query.to : from;
    const rows = db.prepare('SELECT * FROM sales WHERE day BETWEEN ? AND ? ORDER BY day DESC, id DESC').all(from, to);
    const sum = rows.reduce((a, s) => ({ total: a.total + s.total, cost: a.cost + s.cost_total, qty: a.qty + s.qty, due: a.due + (s.status === 'paye' ? 0 : s.total - s.paid_amount) }), { total: 0, cost: 0, qty: 0, due: 0 });
    // Prix d'achat et bénéfice : patronne uniquement
    if (d.saleReceiptPath) rows.forEach((r) => { r.receipt_url = d.saleReceiptPath(r.ref); });
    if (!isManager(req)) {
      rows.forEach((r) => { delete r.unit_cost; delete r.cost_total; });
      delete sum.cost;
      return res.json({ from, to, sales: rows, sum, payments: PAYMENTS });
    }
    res.json({ from, to, sales: rows, sum: { ...sum, profit: sum.total - sum.cost }, payments: PAYMENTS });
  });
  admin.post('/pos/sales', (req, res) => {
    const b = req.body || {};
    const day = isDay(b.day) ? b.day : todayAbj();
    if (day > todayAbj()) return res.status(400).json({ error: 'La date de vente ne peut pas être dans le futur.' });
    if (day < '2024-01-01') return res.status(400).json({ error: 'Date de vente invalide.' });
    const product = b.product_id ? db.prepare('SELECT * FROM products WHERE id = ?').get(toInt(b.product_id)) : null;
    const label = (str(b.label, 160).trim() || (product ? product.name : '')).trim();
    if (!label) return res.status(400).json({ error: 'Indiquez le produit vendu.' });
    const qty = pos(b.qty, 1000);
    if (!qty) return res.status(400).json({ error: 'Quantité invalide.' });
    const unit = pos(b.unit_price);
    if (!unit) return res.status(400).json({ error: 'Prix de vente invalide.' });
    const cost = b.unit_cost === '' || b.unit_cost === undefined ? (product ? product.cost_price || 0 : 0) : pos(b.unit_cost);
    const status = ['paye', 'acompte', 'credit'].includes(b.status) ? b.status : 'paye';
    if (status !== 'paye' && !str(b.customer_name, 80).trim()) return res.status(400).json({ error: 'Acompte ou crédit : indiquez le nom du client.' });
    const total = qty * unit;
    const paid = status === 'paye' ? total : Math.min(pos(b.paid_amount), total);
    const provenance = b.provenance === 'commande' ? 'commande' : 'stock';
    const moveStock = !!(product && provenance === 'stock');
    if (moveStock && product.stock < qty && !b.force) return res.status(409).json({ error: `Stock du site insuffisant pour « ${product.name} » (${product.stock}). Enregistrer quand même ?`, need_force: true });
    let at = null;
    try { at = d.pastTs ? d.pastTs(req, day) : null; } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
    const ref = saleRef();
    db.transaction(() => {
      db.prepare(`INSERT INTO sales (ref, day, product_id, label, qty, unit_price, total, unit_cost, cost_total, provenance, payment_method, status, paid_amount, customer_name, customer_phone, note, stock_moved, user_id, user_name, created_at)
        VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,COALESCE(?, datetime('now')))`).run(ref, day, product ? product.id : null, label, qty, unit, total, cost, qty * cost, provenance,
        PAYMENTS[b.payment_method] ? b.payment_method : 'especes', status, paid, str(b.customer_name, 80).trim() || null, str(b.customer_phone, 30).trim() || null, str(b.note, 300).trim() || null, moveStock ? 1 : 0, ...who(req), at);
      if (moveStock) db.prepare("UPDATE products SET stock = MAX(stock - ?, 0), updated_at = datetime('now') WHERE id = ?").run(qty, product.id);
      if (product && cost && !product.cost_price) db.prepare('UPDATE products SET cost_price = ? WHERE id = ?').run(cost, product.id);
      if (d.recordPayment) d.recordPayment(req, 'sale', ref, `${qty} × ${label}`, paid, PAYMENTS[b.payment_method] ? b.payment_method : 'especes', at);
    })();
    log(req, 'sale', ref, `Vente boutique : ${qty} × ${label}${status !== 'paye' ? ` (${status === 'acompte' ? 'acompte' : 'à crédit'})` : ''}`, total);
    res.status(201).json({ ref, total, receipt_url: d.saleReceiptPath ? d.saleReceiptPath(ref) : null });
  });
  // Encaissement du reste (acompte / crédit)
  admin.post('/pos/sales/:id/pay', (req, res) => {
    const s = db.prepare('SELECT * FROM sales WHERE id = ?').get(toInt(req.params.id));
    if (!s) return res.status(404).json({ error: 'Vente introuvable.' });
    const amount = pos(req.body.amount) || s.total - s.paid_amount;
    const paid = Math.min(s.paid_amount + amount, s.total);
    db.prepare('UPDATE sales SET paid_amount = ?, status = ? WHERE id = ?').run(paid, paid >= s.total ? 'paye' : s.status, s.id);
    if (d.recordPayment) d.recordPayment(req, 'sale_pay', s.ref, `Encaissement : ${s.qty} × ${s.label}`, paid - s.paid_amount, PAYMENTS[req.body.method] ? req.body.method : s.payment_method || 'especes');
    log(req, 'sale_pay', s.ref, `Encaissement : ${s.label}${paid >= s.total ? ' (soldé)' : ''}`, paid - s.paid_amount);
    res.json({ ok: true });
  });
  admin.delete('/pos/sales/:id', (req, res) => {
    const s = db.prepare('SELECT * FROM sales WHERE id = ?').get(toInt(req.params.id));
    if (!s) return res.status(404).json({ error: 'Vente introuvable.' });
    if (!isManager(req)) return res.status(403).json({ error: 'Seule la patronne peut supprimer une vente. Signalez-lui l’erreur.' });
    db.transaction(() => {
      if (s.stock_moved && s.product_id) db.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(s.qty, s.product_id);
      db.prepare('DELETE FROM sales WHERE id = ?').run(s.id);
      if (d.removePayments) d.removePayments(['sale', 'sale_pay'], s.ref);
    })();
    log(req, 'sale_del', s.ref, `Vente supprimée : ${s.qty} × ${s.label}`, -s.total);
    res.json({ ok: true });
  });

  // ---------- Dépenses ----------
  admin.get('/expenses', (req, res) => {
    const from = isDay(req.query.from) ? req.query.from : todayAbj();
    const to = isDay(req.query.to) ? req.query.to : from;
    // Vendeuse / réparateur : seulement leurs propres dépenses (celles de la patronne restent privées)
    const rows = isManager(req) ? db.prepare('SELECT * FROM expenses WHERE day BETWEEN ? AND ? ORDER BY day DESC, id DESC').all(from, to)
      : db.prepare('SELECT * FROM expenses WHERE day BETWEEN ? AND ? AND user_id IS ? ORDER BY day DESC, id DESC').all(from, to, req.admin.id || null);
    res.json({ from, to, expenses: rows, total: rows.reduce((a, e) => a + e.amount, 0), categories: EXP_CATS, payments: PAYMENTS });
  });
  admin.post('/expenses', (req, res) => {
    const b = req.body || {};
    const day = isDay(b.day) ? b.day : todayAbj();
    if (day > todayAbj()) return res.status(400).json({ error: 'La date ne peut pas être dans le futur.' });
    const amount = pos(b.amount);
    const label = str(b.label, 160).trim();
    if (!amount) return res.status(400).json({ error: 'Montant invalide.' });
    if (!label) return res.status(400).json({ error: 'Indiquez l’objet de la dépense.' });
    const cat = EXP_CATS[b.category] ? b.category : 'divers';
    let at = null;
    try { at = d.pastTs ? d.pastTs(req, day) : null; } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
    const r = db.prepare("INSERT INTO expenses (day, category, label, amount, payment_method, user_id, user_name, created_at) VALUES (?,?,?,?,?,?,?,COALESCE(?, datetime('now')))").run(day, cat, label, amount, PAYMENTS[b.payment_method] ? b.payment_method : 'especes', ...who(req), at);
    log(req, 'expense', null, `Dépense (${EXP_CATS[cat]}) : ${label}`, amount);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });
  admin.delete('/expenses/:id', (req, res) => {
    const e = db.prepare('SELECT * FROM expenses WHERE id = ?').get(toInt(req.params.id));
    if (!e) return res.status(404).json({ error: 'Dépense introuvable.' });
    if (!isManager(req) && !(e.user_id === req.admin.id && e.day === todayAbj())) return res.status(403).json({ error: 'Seule l’administration peut supprimer une dépense (ou vous-même, le jour même).' });
    db.prepare('DELETE FROM expenses WHERE id = ?').run(e.id);
    log(req, 'expense_del', null, `Dépense supprimée : ${e.label}`, -e.amount);
    res.json({ ok: true });
  });
}

module.exports = { mount, PART_CATS, EXP_CATS, PAYMENTS, MOVE };
