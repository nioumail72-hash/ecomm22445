// Points de caisse : la vendeuse fait le point de ce qu'elle a encaissé et dépensé,
// la patronne le reçoit dans son Super CRM et le valide (montant remis, écart éventuel).
const crypto = require('crypto');

const PAYMENTS = { especes: 'Espèces', wave: 'Wave', orange: 'Orange Money', mtn: 'MTN MoMo', moov: 'Moov Money' };
const KINDS = { sale: 'Ventes boutique', sale_pay: 'Restes encaissés (acomptes, crédits)', sav: 'Réparations (SAV boutique)', partner: 'Paiements des partenaires', order: 'Commandes du site retirées en boutique' };
const TS = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const now = () => new Date().toISOString().replace('T', ' ').slice(0, 19);

function mount(admin, d) {
  const { db, str, toInt } = d;
  const isManager = (req) => ['superadmin', 'admin'].includes(req.admin.role);
  const log = (...a) => (d.logActivity ? d.logActivity(...a) : null);
  const uid = (req) => req.admin.id || null;
  const ref = () => {
    let r;
    do { r = 'PC-' + Array.from({ length: 6 }, () => 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'[crypto.randomInt(31)]).join(''); }
    while (db.prepare('SELECT 1 FROM cash_points WHERE ref = ?').get(r));
    return r;
  };
  const lastPoint = (userId) => db.prepare('SELECT * FROM cash_points WHERE user_id IS ? ORDER BY until DESC LIMIT 1').get(userId);
  const toTs = (v, end) => {
    v = str(v, 19).trim();
    if (TS.test(v)) return v;
    if (DAY.test(v)) { if (!end) return `${v} 00:00:00`; const x = new Date(`${v}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + 1); return x.toISOString().slice(0, 10) + ' 00:00:00'; }
    return null;
  };

  // Calcul du point d'une personne entre deux instants [since ; until[
  function compute(userId, since, until) {
    const pay = db.prepare('SELECT * FROM payments WHERE at >= ? AND at < ? AND user_id IS ? ORDER BY at').all(since, until, userId);
    const exp = db.prepare('SELECT * FROM expenses WHERE created_at >= ? AND created_at < ? AND user_id IS ? ORDER BY created_at').all(since, until, userId);
    const ext = db.prepare("SELECT * FROM part_moves WHERE kind = 'external' AND at >= ? AND at < ? AND user_id IS ? ORDER BY at").all(since, until, userId);
    const sales = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(total - paid_amount), 0) AS due FROM sales WHERE created_at >= ? AND created_at < ? AND user_id IS ?').get(since, until, userId);
    // Détail automatique : ventes saisies en caisse et téléphones SAV déposés / rendus par la personne
    const salesList = db.prepare(`SELECT ref, label, qty, total, paid_amount, status, customer_name, payment_method FROM sales
      WHERE created_at >= ? AND created_at < ? AND user_id IS ? ORDER BY id LIMIT 300`).all(since, until, userId);
    const ISS = d.REPAIR_ISSUES || {};
    const issues = (j) => { try { return JSON.parse(j || '[]').map((k) => ISS[k] || k).join(', '); } catch { return ''; } };
    const savIn = db.prepare(`SELECT r.ref, r.brand, r.model, r.customer_name, r.source, r.quote_amount, r.issues, r.deposit_ref, p.name AS partner FROM repairs r
      LEFT JOIN partners p ON p.id = r.partner_id WHERE r.created_by IS ? AND r.created_at >= ? AND r.created_at < ? ORDER BY r.id LIMIT 300`).all(userId, since, until)
      .map((r) => ({ ref: r.ref, device: `${r.brand} ${r.model}`.trim(), client: r.partner || r.customer_name || '', partner: !!r.partner, issue: issues(r.issues), quote: r.quote_amount || 0, deposit_ref: r.deposit_ref }));
    const savOut = db.prepare(`SELECT r.ref, r.brand, r.model, r.customer_name, r.total_amount, r.outcome, r.payment_method, p.name AS partner FROM repairs r
      LEFT JOIN partners p ON p.id = r.partner_id WHERE r.out_by IS ? AND r.out_at >= ? AND r.out_at < ? ORDER BY r.out_at LIMIT 300`).all(userId, since, until)
      .map((r) => ({ ref: r.ref, device: `${r.brand} ${r.model}`.trim(), client: r.partner || r.customer_name || '', partner: !!r.partner, amount: r.total_amount || 0, repaired: r.outcome !== 'non_repare', method: r.payment_method || '' }));
    const methods = {};
    const m = (k) => (methods[k] = methods[k] || { method: k, label: PAYMENTS[k] || k, in: 0, out: 0 });
    const kinds = Object.keys(KINDS).map((k) => ({ kind: k, label: KINDS[k], n: 0, amount: 0 }));
    for (const p of pay) { m(p.method).in += p.amount; const k = kinds.find((x) => x.kind === p.kind); if (k) { k.n++; k.amount += p.amount; } }
    for (const e of exp) m(e.payment_method || 'especes').out += e.amount;
    const extTotal = ext.reduce((a, x) => a + (x.total_cost || 0), 0);
    if (extTotal) m('especes').out += extTotal; // pièces achetées dans un autre magasin : payées avec l'argent de la caisse
    m('especes');
    const list = Object.values(methods).map((x) => ({ ...x, net: x.in - x.out })).sort((a, b) => (a.method === 'especes' ? -1 : b.method === 'especes' ? 1 : b.in - a.in));
    const totalIn = pay.reduce((a, p) => a + p.amount, 0);
    const totalOut = exp.reduce((a, e) => a + e.amount, 0) + extTotal;
    return {
      since, until, total_in: totalIn, total_out: totalOut,
      expected_cash: methods.especes.in - methods.especes.out,
      mobile: list.filter((x) => x.method !== 'especes').reduce((a, x) => a + x.net, 0),
      methods: list, kinds,
      payments: pay.map((p) => ({ at: p.at, kind: p.kind, ref: p.ref, label: p.label, amount: p.amount, method: p.method })),
      expenses: exp.map((e) => ({ at: e.created_at, label: e.label, category: e.category, amount: e.amount, method: e.payment_method || 'especes' })),
      external: ext.map((x) => ({ at: x.at, label: `${x.qty} × ${x.label}`, supplier: x.supplier, amount: x.total_cost, ref: x.repair_ref })),
      sales_entered: sales,
      sales_list: salesList,
      sav_in: savIn,
      sav_out: savOut,
    };
  }
  // Période demandée (par défaut : depuis le dernier point de la personne, sinon depuis le début de la journée)
  function period(q, userId) {
    const last = lastPoint(userId);
    const since = toTs(q.since) || (last ? last.until : now().slice(0, 10) + ' 00:00:00');
    let until = toTs(q.until, true) || now();
    if (until > now()) until = now();
    return { since, until, last };
  }
  const targetUser = (req) => {
    if (!isManager(req) || req.query.user === undefined || req.query.user === '') return uid(req);
    const n = toInt(req.query.user);
    return n > 0 ? n : null;
  };

  admin.get('/cash/summary', (req, res) => {
    const userId = targetUser(req);
    const { since, until: u0, last } = period(req.query, userId);
    if (u0 <= since && req.query.since) return res.status(400).json({ error: 'La fin de la période doit être après le début.' });
    const until = u0 < since ? since : u0; // point tout juste envoyé : période vide
    const overlap = db.prepare('SELECT ref, since, until FROM cash_points WHERE user_id IS ? AND since < ? AND until > ?').all(userId, until, since);
    res.json({ ...compute(userId, since, until), last: last ? { ref: last.ref, until: last.until, status: last.status } : null, overlap, owner_whatsapp: ownerWa() });
  });
  // Numéro WhatsApp de la patronne qui reçoit les points (par défaut : le WhatsApp de la boutique)
  const ownerWa = () => { const st = d.getSettings ? d.getSettings() : {}; return String(st.cash_point_whatsapp || st.whatsapp || '').replace(/[^\d]/g, ''); };
  admin.post('/cash/whatsapp', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à la patronne.' });
    let n = String((req.body || {}).number || '').replace(/[^\d]/g, '');
    if (n.length === 10) n = '225' + n;
    if (n && (n.length < 8 || n.length > 15)) return res.status(400).json({ error: 'Numéro WhatsApp invalide.' });
    db.prepare("INSERT INTO settings (key, value) VALUES ('cash_point_whatsapp', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(n);
    res.json({ ok: true, number: ownerWa() });
  });

  admin.get('/cash/points', (req, res) => {
    const where = isManager(req) ? '' : 'WHERE user_id IS ?';
    const rows = db.prepare(`SELECT id, ref, user_id, user_name, since, until, total_in, total_out, expected_cash, declared_cash, note, status, created_at, received_at, received_by, received_amount, received_note
      FROM cash_points ${where} ORDER BY (status = 'envoye') DESC, created_at DESC LIMIT 200`).all(...(isManager(req) ? [] : [uid(req)]));
    const team = isManager(req) ? db.prepare("SELECT id, name, role FROM admin_users WHERE active = 1 AND role IN ('vendeur', 'admin', 'superadmin') ORDER BY name").all() : [];
    res.json({ points: rows, team, pending: rows.filter((r) => r.status === 'envoye').length });
  });
  admin.get('/cash/points/:id', (req, res) => {
    const p = db.prepare('SELECT * FROM cash_points WHERE id = ?').get(toInt(req.params.id));
    if (!p || (!isManager(req) && p.user_id !== uid(req))) return res.status(404).json({ error: 'Point introuvable.' });
    res.json({ ...p, data: JSON.parse(p.data), owner_whatsapp: ownerWa() });
  });

  admin.post('/cash/points', (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    const b = req.body || {};
    const userId = uid(req);
    const { since, until } = period(b, userId);
    if (until <= since) return res.status(400).json({ error: 'La fin de la période doit être après le début.' });
    const overlap = db.prepare('SELECT ref FROM cash_points WHERE user_id IS ? AND since < ? AND until > ?').all(userId, until, since);
    if (overlap.length && !b.force) return res.status(409).json({ error: `Cette période recoupe un point déjà fait (${overlap.map((o) => o.ref).join(', ')}). Faire le point quand même ?`, need_force: true });
    const data = compute(userId, since, until);
    const declared = b.declared_cash === '' || b.declared_cash === undefined || b.declared_cash === null ? null : Math.max(0, Math.round(Number(b.declared_cash) || 0));
    const r = ref();
    const info = db.prepare(`INSERT INTO cash_points (ref, user_id, user_name, since, until, data, total_in, total_out, expected_cash, declared_cash, note)
      VALUES (?,?,?,?,?,?,?,?,?,?,?)`).run(r, userId, req.admin.name || 'Super admin', since, until, JSON.stringify(data), data.total_in, data.total_out, data.expected_cash, declared, str(b.note, 500).trim() || null);
    const gap = declared === null ? '' : declared - data.expected_cash ? ` — écart ${declared - data.expected_cash > 0 ? '+' : ''}${(declared - data.expected_cash).toLocaleString('fr-FR')} F` : ' — caisse juste';
    log(req, 'cash_point', r, `Point de caisse envoyé : ${data.expected_cash.toLocaleString('fr-FR')} F d'espèces à remettre${gap}`, data.total_in);
    res.json({ ok: true, id: info.lastInsertRowid, ref: r });
  });

  admin.post('/cash/points/:id/receive', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Seule la patronne (administration) valide les points.' });
    const p = db.prepare('SELECT * FROM cash_points WHERE id = ?').get(toInt(req.params.id));
    if (!p) return res.status(404).json({ error: 'Point introuvable.' });
    const b = req.body || {};
    if (b.undo) {
      db.prepare("UPDATE cash_points SET status = 'envoye', received_at = NULL, received_by = NULL, received_amount = NULL, received_note = NULL WHERE id = ?").run(p.id);
      log(req, 'cash_point_undo', p.ref, `Validation annulée : point de caisse de ${p.user_name}`);
      return res.json({ ok: true });
    }
    const amount = b.amount === '' || b.amount === undefined ? (p.declared_cash ?? p.expected_cash) : Math.max(0, Math.round(Number(b.amount) || 0));
    db.prepare("UPDATE cash_points SET status = 'recu', received_at = datetime('now'), received_by = ?, received_amount = ?, received_note = ? WHERE id = ?").run(req.admin.name || 'Super admin', amount, str(b.note, 500).trim() || null, p.id);
    const gap = amount - p.expected_cash;
    log(req, 'cash_point_ok', p.ref, `Point de caisse reçu de ${p.user_name} : ${amount.toLocaleString('fr-FR')} F${gap ? ` (écart ${gap > 0 ? '+' : ''}${gap.toLocaleString('fr-FR')} F)` : ''}`, amount);
    res.json({ ok: true });
  });

  admin.delete('/cash/points/:id', (req, res) => {
    const p = db.prepare('SELECT * FROM cash_points WHERE id = ?').get(toInt(req.params.id));
    if (!p) return res.status(404).json({ error: 'Point introuvable.' });
    const mine = p.user_id === uid(req) && p.status === 'envoye';
    if (!isManager(req) && !mine) return res.status(403).json({ error: 'Un point déjà validé ne peut être supprimé que par l’administration.' });
    db.prepare('DELETE FROM cash_points WHERE id = ?').run(p.id);
    log(req, 'cash_point_del', p.ref, `Point de caisse supprimé (${p.user_name})`);
    res.json({ ok: true });
  });
}

module.exports = { mount, PAYMENTS, KINDS };
