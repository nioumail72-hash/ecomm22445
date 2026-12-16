// Points de caisse : la vendeuse fait le point de ce qu'elle a encaissé et dépensé,
// la patronne le reçoit dans son Super CRM et le valide (montant remis, écart éventuel).
const crypto = require('crypto');
const { writeXlsx } = require('./xlsx-write');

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

  // Point du service après-vente (toute la boutique) : même disposition que la feuille « POINT HEBDOMADAIRE SAV »
  // (jour par jour : pièces, main d'œuvre, total, personnes reçues) + le détail de chaque téléphone.
  const STATUS = { nouvelle: 'RDV pris', confirmee: 'RDV confirmé', en_diagnostic: 'En diagnostic', en_reparation: 'En réparation', prete: 'Prêt à récupérer', recuperee: 'Récupéré', annulee: 'Annulé' };
  const JOURS = ['DIMANCHE', 'LUNDI', 'MARDI', 'MERCREDI', 'JEUDI', 'VENDREDI', 'SAMEDI'];
  const addDay = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  function savReport(since, until) {
    const d0 = since.slice(0, 10), d1 = until.slice(11) === '00:00:00' && until > since ? addDay(until.slice(0, 10), -1) : until.slice(0, 10);
    const ISS = d.REPAIR_ISSUES || {};
    const rows = db.prepare(`SELECT r.*, p.name AS partner_name, u.name AS tech_name FROM repairs r
      LEFT JOIN partners p ON p.id = r.partner_id LEFT JOIN admin_users u ON u.id = r.assigned_to
      WHERE ((r.source != 'site' AND r.created_at >= @s AND r.created_at < @u)
          OR (r.source = 'site' AND r.status NOT IN ('nouvelle','confirmee','annulee') AND r.appointment_date BETWEEN @d0 AND @d1)
          OR (r.out_at >= @s AND r.out_at < @u))
      ORDER BY COALESCE(CASE WHEN r.source = 'site' THEN r.appointment_date END, substr(r.created_at, 1, 10)), r.id LIMIT 500`).all({ s: since, u: until, d0, d1 });
    const refs = rows.map((r) => r.ref);
    const moves = refs.length ? db.prepare(`SELECT id, repair_ref, kind, label, qty, total_cost, supplier FROM part_moves WHERE kind IN ('out','external','return') AND repair_ref IN (${refs.map(() => '?').join(',')}) ORDER BY id`).all(...refs) : [];
    const items = rows.map((r) => {
      let iss = []; try { iss = JSON.parse(r.issues || '[]'); } catch { /* */ }
      const parts = moves.filter((m) => m.repair_ref === r.ref).map((m) => ({ label: m.label, qty: m.kind === 'return' ? -m.qty : m.qty, origin: m.kind === 'external' ? 'ailleurs' : 'stock', supplier: m.supplier || '', cost: m.kind === 'external' ? m.total_cost : null, move_id: m.kind === 'out' ? m.id : undefined }));
      const received = r.source === 'site' ? r.appointment_date : r.created_at.slice(0, 10);
      return {
        ref: r.ref, deposit_ref: r.deposit_ref || '', source: r.source, received, received_in: received >= d0 && received <= d1,
        out_day: r.out_at ? r.out_at.slice(0, 10) : '', out_in: !!(r.out_at && r.out_at >= since && r.out_at < until),
        client: r.partner_name ? `${r.partner_name}${r.depositor ? ` (${r.depositor})` : ''}` : r.customer_name || '', phone: r.phone || '', partner: !!r.partner_name,
        device: `${r.brand} ${r.model}`.trim(), imei: r.imei || '', issue: [...iss.map((k) => ISS[k] || k), r.description].filter(Boolean).join(' · ').slice(0, 200),
        tech: r.tech_name || '', status: r.status, status_label: STATUS[r.status] || r.status, outcome: r.outcome || '',
        parts, part_amount: r.part_amount || 0, labor_amount: r.labor_amount || 0, total: r.total_amount || 0, quote: r.quote_amount || 0, method: r.payment_method || '',
      };
    });
    const days = [];
    const span = Math.min(62, Math.round((new Date(`${d1}T00:00:00Z`) - new Date(`${d0}T00:00:00Z`)) / 86400000) + 1);
    for (let i = 0; i < span; i++) {
      const day = addDay(d0, i), wd = new Date(`${day}T00:00:00Z`).getUTCDay();
      const inn = items.filter((x) => x.received_in && x.received === day), out = items.filter((x) => x.out_in && x.out_day === day);
      const row = { day, jour: JOURS[wd], recus: inn.length, clients: new Set(inn.map((x) => (x.phone || x.client).replace(/\s/g, '').toLowerCase())).size,
        rendus: out.length, part: out.reduce((a, x) => a + x.part_amount, 0), labor: out.reduce((a, x) => a + x.labor_amount, 0), total: out.reduce((a, x) => a + x.total, 0) };
      if (wd === 0 && !row.recus && !row.rendus) continue; // dimanche sans activité
      days.push(row);
    }
    const sum = (k) => days.reduce((a, x) => a + x[k], 0);
    return { days, totals: { recus: sum('recus'), clients: sum('clients'), rendus: sum('rendus'), part: sum('part'), labor: sum('labor'), total: sum('total') }, items };
  }

  // Calcul du point d'une personne entre deux instants [since ; until[
  function compute(userId, since, until) {
    const pay = db.prepare('SELECT * FROM payments WHERE at >= ? AND at < ? AND user_id IS ? ORDER BY at').all(since, until, userId);
    const exp = db.prepare('SELECT * FROM expenses WHERE created_at >= ? AND created_at < ? AND user_id IS ? ORDER BY created_at').all(since, until, userId);
    const ext = db.prepare("SELECT * FROM part_moves WHERE kind = 'external' AND at >= ? AND at < ? AND user_id IS ? ORDER BY at").all(since, until, userId);
    const sales = db.prepare('SELECT COUNT(*) AS n, COALESCE(SUM(total), 0) AS total, COALESCE(SUM(total - paid_amount), 0) AS due FROM sales WHERE created_at >= ? AND created_at < ? AND user_id IS ?').get(since, until, userId);
    // Détail automatique : ventes saisies en caisse et téléphones SAV déposés / rendus par la personne
    const salesList = db.prepare(`SELECT ref, created_at AS at, label, qty, total, paid_amount, status, customer_name, customer_phone, payment_method FROM sales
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
      payments: pay.map((p) => {
        const o = { id: p.id, at: p.at, kind: p.kind, ref: p.ref, label: p.label, amount: p.amount, method: p.method };
        if (p.kind === 'sav' && p.ref) { const r = db.prepare('SELECT part_amount, labor_amount FROM repairs WHERE ref = ?').get(p.ref); if (r) { o.part = r.part_amount || 0; o.labor = r.labor_amount || 0; } }
        return o;
      }),
      expenses: exp.map((e) => ({ id: e.id, at: e.created_at, label: e.label, category: e.category, amount: e.amount, method: e.payment_method || 'especes' })),
      external: ext.map((x) => ({ at: x.at, label: `${x.qty} × ${x.label}`, supplier: x.supplier, amount: x.total_cost, ref: x.repair_ref })),
      sales_entered: sales,
      sales_list: salesList,
      sav_in: savIn,
      sav_out: savOut,
      sav_report: savReport(since, until),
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

  // Classeur Excel du point : même disposition que la feuille de la vendeuse, en plus détaillé
  const dfr = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}` : '');
  const hm = (t) => (t ? t.slice(11, 16).replace(':', 'h') : '');
  function workbook(data, meta) {
    const H = (v) => ({ v, s: 'head' }), T = (v) => ({ v, s: 'total' }), TN = (v) => ({ v, s: 'numTotal' }), C = (v) => ({ v: v ?? '', s: 'cell' }), W = (v) => ({ v: v ?? '', s: 'wrap' }), N = (v) => ({ v: Number(v) || 0, s: 'num' });
    const sav = data.sav_report || { days: [], totals: { recus: 0, clients: 0, rendus: 0, part: 0, labor: 0, total: 0 }, items: [] };
    const oneDay = sav.days.length <= 1;
    const period = `Du ${dfr(data.since.slice(0, 10))} ${hm(data.since)} au ${dfr(data.until.slice(0, 10))} ${hm(data.until)}${meta.user_name ? ` · ${meta.user_name}` : ''}${meta.ref ? ` · ${meta.ref}` : ''}`;
    const r1 = [
      [null, null, { v: oneDay ? 'POINT DU JOUR DU SERVICE APRÈS-VENTE' : 'POINT HEBDOMADAIRE DU SERVICE APRÈS-VENTE', s: 'title' }],
      [null, null, period], [],
      [H('DATE'), H('JOUR'), H('PIÈCES (prix facturé)'), H("MAIN D'ŒUVRE"), H('TOTAL'), H('TÉLÉPHONES RENDUS'), H('NOMBRE DE PERSONNES REÇUES'), H('TÉLÉPHONES REÇUS')],
      ...sav.days.map((x) => [C(dfr(x.day)), C(x.jour), N(x.part), N(x.labor), N(x.total), N(x.rendus), N(x.clients), N(x.recus)]),
      [T(''), T('TOTAL'), TN(sav.totals.part), TN(sav.totals.labor), TN(sav.totals.total), TN(sav.totals.rendus), TN(sav.totals.clients), TN(sav.totals.recus)],
      [], [], [{ v: 'DÉTAIL DES TÉLÉPHONES', s: 'bold' }],
      [H('REÇU LE'), H('RÉF.'), H('CLIENT'), H('TÉLÉPHONE'), H('APPAREIL'), H('PANNE'), H('TECHNICIEN'), H('STATUT'), H('PIÈCES UTILISÉES'), H('PRIX PIÈCE'), H("MAIN D'ŒUVRE"), H('TOTAL'), H('RENDU LE'), H('RÈGLEMENT')],
      ...sav.items.map((x) => [C(dfr(x.received)), C(x.ref), W(`${x.client}${x.partner ? ' (partenaire)' : ''}`), C(x.phone), W(`${x.device}${x.imei ? `\nIMEI ${x.imei}` : ''}`), W(x.issue), C(x.tech || 'non assigné'),
        C(x.status_label + (x.outcome === 'non_repare' ? ' (non réparé)' : '')), W(x.parts.map((m) => `${m.qty} × ${m.label} (${m.origin === 'stock' ? 'stock' : `acheté ailleurs${m.supplier ? ' – ' + m.supplier : ''}${m.cost ? ` – ${m.cost.toLocaleString('fr-FR')} F` : ''}`})`).join('\n')),
        N(x.part_amount), N(x.labor_amount), N(x.total || (x.out_day ? 0 : x.quote)), C(dfr(x.out_day)), C(PAYMENTS[x.method] || (x.method === 'compte' ? 'Compte partenaire' : x.method))]),
    ];
    const sl = data.sales_list || [];
    const r2 = [
      [{ v: 'VENTES EN CAISSE', s: 'title' }], [period], [],
      [H('DATE'), H('HEURE'), H('ARTICLE'), H('QTÉ'), H('TOTAL'), H('PAYÉ'), H('RESTE'), H('CLIENT'), H('TÉLÉPHONE'), H('RÈGLEMENT')],
      ...sl.map((x) => [C(dfr((x.at || '').slice(0, 10))), C(hm(x.at)), W(x.label), N(x.qty), N(x.total), N(x.paid_amount), N(x.total - x.paid_amount), C(x.customer_name), C(x.customer_phone), C(PAYMENTS[x.payment_method] || x.payment_method)]),
      [T(''), T('TOTAL'), T(`${sl.length} vente(s)`), TN(sl.reduce((a, x) => a + x.qty, 0)), TN(sl.reduce((a, x) => a + x.total, 0)), TN(sl.reduce((a, x) => a + x.paid_amount, 0)), TN(sl.reduce((a, x) => a + x.total - x.paid_amount, 0)), T(''), T(''), T('')],
    ];
    const gap = meta.declared_cash === null || meta.declared_cash === undefined ? null : meta.declared_cash - data.expected_cash;
    const r3 = [
      [{ v: 'POINT DE CAISSE', s: 'title' }], [period], [],
      [H('MODE'), H('ENTRÉES'), H('SORTIES'), H('À REMETTRE')],
      ...data.methods.filter((m) => m.in || m.out || m.method === 'especes').map((m) => [C(m.label), N(m.in), N(m.out), N(m.net)]),
      [T('TOTAL'), TN(data.total_in), TN(data.total_out), TN(data.total_in - data.total_out)], [],
      [{ v: 'Espèces à remettre', s: 'bold' }, N(data.expected_cash)],
      ...(gap === null ? [] : [[C('Espèces comptées'), N(meta.declared_cash)], [C(gap ? (gap < 0 ? 'Il manque' : 'En trop') : 'Caisse juste'), N(Math.abs(gap))]]),
      ...(meta.note ? [[C('Note'), W(meta.note)]] : []), ...(data.corrections || []).map((c) => [C('Correction'), W(`${c.text} (${c.by}, ${dfr(c.at.slice(0, 10))} ${hm(c.at)})`)]), [],
      [H('ENCAISSEMENTS'), H('NOMBRE'), H('MONTANT')], ...data.kinds.map((k) => [C(k.label), N(k.n), N(k.amount)]), [],
      [H('DÉPENSES / SORTIES'), H('DATE'), H('MONTANT'), H('RÈGLEMENT')],
      ...data.expenses.map((e) => [W(e.label), C(`${dfr(e.at.slice(0, 10))} ${hm(e.at)}`), N(e.amount), C(PAYMENTS[e.method] || e.method)]),
      ...data.external.map((x) => [W(`Pièce achetée ailleurs : ${x.label}${x.supplier ? ` (${x.supplier})` : ''}${x.ref ? ` – ${x.ref}` : ''}`), C(`${dfr(x.at.slice(0, 10))} ${hm(x.at)}`), N(x.amount), C('Espèces')]),
    ];
    return writeXlsx([
      { name: 'Point SAV', cols: [12, 12, 24, 14, 24, 28, 16, 16, 40, 12, 14, 12, 12, 16], rows: r1 },
      { name: 'Ventes caisse', cols: [12, 8, 36, 6, 12, 12, 12, 20, 14, 14], rows: r2 },
      { name: 'Caisse', cols: [44, 16, 14, 14], rows: r3 },
    ]);
  }
  const sendXlsx = (res, buf, name) => {
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${name}.xlsx"`);
    res.setHeader('Cache-Control', 'private, no-store');
    res.send(buf);
  };
  const fileName = (data) => `POINT_${data.since.slice(0, 10) === data.until.slice(0, 10) || (data.sav_report && data.sav_report.days.length <= 1) ? 'DU_JOUR' : 'HEBDOMADAIRE'}_${dfr(data.since.slice(0, 10)).replace(/\//g, '-')}_AU_${dfr((data.sav_report && data.sav_report.days.length ? data.sav_report.days[data.sav_report.days.length - 1].day : data.until.slice(0, 10))).replace(/\//g, '-')}`;
  admin.get('/cash/report.xlsx', (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    const userId = targetUser(req);
    const { since, until: u0 } = period(req.query, userId);
    const until = u0 < since ? since : u0;
    const data = compute(userId, since, until);
    const who = userId ? (db.prepare('SELECT name FROM admin_users WHERE id = ?').get(userId) || {}).name : req.admin.name;
    sendXlsx(res, workbook(data, { user_name: who || '' }), fileName(data));
  });
  admin.get('/cash/points/:id/report.xlsx', (req, res) => {
    const p = db.prepare('SELECT * FROM cash_points WHERE id = ?').get(toInt(req.params.id));
    if (!p || (!isManager(req) && p.user_id !== uid(req))) return res.status(404).json({ error: 'Point introuvable.' });
    const data = JSON.parse(p.data);
    if (p.status !== 'recu') data.sav_report = savReport(p.since, p.until); // détail SAV à jour (pièces corrigées…)
    sendXlsx(res, workbook(data, p), `${fileName(data)}_${p.ref}`);
  });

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

  // ---------- Correction d'une opération erronée depuis le point de caisse ----------
  // La vendeuse corrige ses propres opérations (7 derniers jours) tant que le point qui les contient n'est pas validé ;
  // l'opération est corrigée à la source (vente, SAV, dépense) et les points encore en attente sont recalculés.
  const FIX_DAYS = 7;
  const fixCheck = (req, ownerId, at) => {
    if (req.admin.role === 'reparateur') return 'Réservé à la boutique.';
    if (!isManager(req)) {
      if (ownerId !== uid(req)) return 'Vous ne pouvez corriger que vos propres opérations.';
      const min = new Date(Date.now() - FIX_DAYS * 86400000).toISOString().replace('T', ' ').slice(0, 19);
      if (at < min) return `Opération de plus de ${FIX_DAYS} jours : demandez à la patronne de la corriger.`;
    }
    const done = db.prepare("SELECT ref FROM cash_points WHERE user_id IS ? AND status = 'recu' AND since <= ? AND until > ?").get(ownerId, at, at);
    if (done) return `Cette opération est dans le point ${done.ref}, déjà validé par la patronne : demandez-lui de corriger.`;
    return null;
  };
  const refreshPoints = (ownerId, at, text, req) => {
    const pts = db.prepare("SELECT * FROM cash_points WHERE user_id IS ? AND status = 'envoye' AND since <= ? AND until > ?").all(ownerId, at, at);
    for (const p of pts) {
      const old = JSON.parse(p.data);
      const data = compute(p.user_id, p.since, p.until);
      data.corrections = [...(old.corrections || []), { at: now(), by: req.admin.name || 'Super admin', text }];
      db.prepare('UPDATE cash_points SET data = ?, total_in = ?, total_out = ?, expected_cash = ? WHERE id = ?').run(JSON.stringify(data), data.total_in, data.total_out, data.expected_cash, p.id);
    }
    return pts.map((p) => p.ref);
  };
  d.cashFixCheck = fixCheck; // utilisés aussi par le stock (pièce mal enregistrée)
  d.refreshCashPoints = refreshPoints;
  const F = (n) => `${Number(n || 0).toLocaleString('fr-FR')} F`;
  admin.post('/cash/fix', (req, res) => {
    const b = req.body || {};
    const reason = str(b.reason, 200).trim();
    if (reason.length < 3) return res.status(400).json({ error: 'Indiquez le motif de la correction.' });
    const method = PAYMENTS[b.method] ? b.method : null;
    const money = (v) => (v === '' || v === undefined || v === null ? null : Math.max(0, Math.round(Number(v) || 0)));
    let owner, at, text;
    try {
      if (b.type === 'expense') {
        const e = db.prepare('SELECT * FROM expenses WHERE id = ?').get(toInt(b.id));
        if (!e) return res.status(404).json({ error: 'Dépense introuvable.' });
        owner = e.user_id; at = e.created_at;
        const err = fixCheck(req, owner, at); if (err) return res.status(403).json({ error: err });
        if (b.remove) {
          db.prepare('DELETE FROM expenses WHERE id = ?').run(e.id);
          text = `Dépense annulée : ${e.label} (${F(e.amount)}) — ${reason}`;
        } else {
          const amount = money(b.amount), label = str(b.label, 160).trim() || e.label, pm = method || e.payment_method || 'especes';
          if (!amount) return res.status(400).json({ error: 'Montant invalide.' });
          db.prepare('UPDATE expenses SET amount = ?, label = ?, payment_method = ? WHERE id = ?').run(amount, label, pm, e.id);
          text = `Dépense corrigée : ${e.label} ${F(e.amount)} (${PAYMENTS[e.payment_method] || e.payment_method}) → ${label} ${F(amount)} (${PAYMENTS[pm]}) — ${reason}`;
        }
      } else {
        const p = db.prepare('SELECT * FROM payments WHERE id = ?').get(toInt(b.id));
        if (!p) return res.status(404).json({ error: 'Encaissement introuvable.' });
        if (!['sale', 'sale_pay', 'sav'].includes(p.kind)) return res.status(400).json({ error: 'Cet encaissement se corrige depuis sa fiche (partenaire ou commande).' });
        owner = p.user_id; at = p.at;
        const err = fixCheck(req, owner, at); if (err) return res.status(403).json({ error: err });
        const pm = method || p.method;
        if (p.kind === 'sav') {
          const r = db.prepare('SELECT * FROM repairs WHERE ref = ?').get(p.ref);
          if (!r) return res.status(404).json({ error: 'Réparation introuvable.' });
          if (r.statement_id) return res.status(400).json({ error: 'Montant verrouillé : réparation déjà dans un point partenaire.' });
          const part = money(b.part_amount), labor = money(b.labor_amount);
          const total = part !== null || labor !== null ? (part || 0) + (labor || 0) : money(b.amount);
          if (total === null) return res.status(400).json({ error: 'Montant invalide.' });
          db.transaction(() => {
            db.prepare("UPDATE repairs SET part_amount = ?, labor_amount = ?, total_amount = ?, payment_method = ?, updated_at = datetime('now') WHERE id = ?")
              .run(part !== null || labor !== null ? part || null : r.part_amount, part !== null || labor !== null ? labor || null : r.labor_amount, total, pm, r.id);
            if (total > 0) db.prepare('UPDATE payments SET amount = ?, method = ? WHERE id = ?').run(total, pm, p.id);
            else db.prepare('DELETE FROM payments WHERE id = ?').run(p.id);
          })();
          text = `SAV ${r.brand} ${r.model} (${r.customer_name}) : ${F(p.amount)} ${PAYMENTS[p.method] || p.method} → ${F(total)} ${PAYMENTS[pm]}${part !== null || labor !== null ? ` (pièce ${F(part)} + M.O. ${F(labor)})` : ''} — ${reason}`;
        } else {
          const sale = db.prepare('SELECT * FROM sales WHERE ref = ?').get(p.ref);
          if (!sale) return res.status(404).json({ error: 'Vente introuvable.' });
          const amount = money(b.amount);
          if (!amount) return res.status(400).json({ error: 'Montant invalide (pour annuler une vente, voyez la patronne).' });
          const others = db.prepare("SELECT COUNT(*) AS n FROM payments WHERE ref = ? AND kind IN ('sale','sale_pay') AND id != ?").get(p.ref, p.id).n;
          db.transaction(() => {
            if (p.kind === 'sale' && sale.status === 'paye' && !others) {
              // vente payée en une fois : le prix de vente est corrigé (le bénéfice suit)
              db.prepare('UPDATE sales SET total = ?, unit_price = ?, paid_amount = ?, payment_method = ? WHERE id = ?').run(amount, Math.round(amount / sale.qty), amount, pm, sale.id);
            } else {
              const paid = sale.paid_amount - p.amount + amount;
              if (paid > sale.total) throw Object.assign(new Error(`Le total encaissé (${F(paid)}) dépasserait le prix de la vente (${F(sale.total)}).`), { status: 400 });
              db.prepare('UPDATE sales SET paid_amount = ?, status = ?, payment_method = CASE WHEN ? THEN ? ELSE payment_method END WHERE id = ?')
                .run(paid, paid >= sale.total ? 'paye' : sale.status === 'paye' ? 'acompte' : sale.status, p.kind === 'sale' ? 1 : 0, pm, sale.id);
            }
            db.prepare('UPDATE payments SET amount = ?, method = ? WHERE id = ?').run(amount, pm, p.id);
          })();
          text = `${p.label} : ${F(p.amount)} ${PAYMENTS[p.method] || p.method} → ${F(amount)} ${PAYMENTS[pm]} — ${reason}`;
        }
      }
    } catch (e) { return res.status(e.status || 500).json({ error: e.message }); }
    const points = refreshPoints(owner, at, text, req);
    log(req, 'cash_fix', points[0] || null, `Correction de caisse : ${text}${points.length ? ` (point ${points.join(', ')} mis à jour)` : ''}`.slice(0, 300));
    res.json({ ok: true, points, text });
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
    const data = JSON.parse(p.data);
    // Points enregistrés avant la correction des opérations : on retrouve l'identifiant de chaque ligne
    if (p.status !== 'recu') {
      const findPay = db.prepare('SELECT id FROM payments WHERE at = ? AND kind = ? AND ref IS ? AND user_id IS ? ORDER BY id');
      const findExp = db.prepare('SELECT id FROM expenses WHERE created_at = ? AND label = ? AND user_id IS ? ORDER BY id');
      const used = new Set();
      const pick = (rows) => { const r = rows.find((x) => !used.has(x.id)); if (r) used.add(r.id); return r ? r.id : undefined; };
      for (const x of data.payments || []) if (!x.id) x.id = pick(findPay.all(x.at, x.kind, x.ref ?? null, p.user_id));
      for (const x of data.expenses || []) if (!x.id) x.id = pick(findExp.all(x.at, x.label, p.user_id));
    }
    res.json({ ...p, data, owner_whatsapp: ownerWa() });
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
