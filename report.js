/* CRM FAB : tableau de bord de la patronne — chiffre d'affaires par activité, bénéfice, dépenses,
   comparaison avec la période précédente, évolution par semaine, classements, équipe, points à surveiller. */
const { weekStart, addDays } = require('./crm');

function mount(admin, d) {
  const { db, toInt, todayAbj, REPAIR_ISSUES } = d;
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const all = (sql, ...p) => db.prepare(sql).all(...p);

  const nx = (dd) => addDays(dd, 1); // borne de fin exclue pour les colonnes date + heure (utilise les index)
  // Chiffres par jour sur [from, to] : une seule lecture par table, regroupée par jour
  function buckets(from, to) {
    const end = nx(to), B = {};
    const b = (dd) => (B[dd] = B[dd] || { savP: { n: 0, ca: 0, ok: 0, labor: 0, ext: 0 }, savB: { n: 0, ca: 0, ok: 0, labor: 0, ext: 0 }, shop: { n: 0, qty: 0, ca: 0, cost: 0, paid: 0, nocost: 0 }, site: { n: 0, ca: 0 }, siteCost: { c: 0, missing: 0 }, parts: { used: 0, external: 0, bought: 0 }, exp: { n: 0, total: 0 }, partnerPaid: 0 });
    all(`SELECT substr(out_at, 1, 10) AS d, source = 'partenaire' AS p, COUNT(*) AS n, COALESCE(SUM(total_amount), 0) AS ca, SUM(CASE WHEN outcome = 'repare' THEN 1 ELSE 0 END) AS ok,
      COALESCE(SUM(labor_amount), 0) AS labor
      FROM repairs WHERE status = 'recuperee' AND out_at >= ? AND out_at < ? GROUP BY d, p`, from, end)
      .forEach((r) => { const x = b(r.d)[r.p ? 'savB' : 'savP']; x.n += r.n; x.ca += r.ca; x.ok += r.ok || 0; x.labor += r.labor; });
    // Pièces achetées ailleurs pour ces mêmes téléphones rendus (quel que soit le jour de l'achat)
    all(`SELECT substr(r.out_at, 1, 10) AS d, r.source = 'partenaire' AS p, COALESCE(SUM(m.total_cost), 0) AS ext
      FROM repairs r JOIN part_moves m ON m.repair_ref = r.ref AND m.kind = 'external'
      WHERE r.status = 'recuperee' AND r.out_at >= ? AND r.out_at < ? GROUP BY d, p`, from, end)
      .forEach((r) => { b(r.d)[r.p ? 'savB' : 'savP'].ext += r.ext; });
    all(`SELECT day AS d, COUNT(*) AS n, COALESCE(SUM(qty), 0) AS qty, COALESCE(SUM(total), 0) AS ca, COALESCE(SUM(cost_total), 0) AS cost, COALESCE(SUM(paid_amount), 0) AS paid,
      SUM(CASE WHEN cost_total = 0 THEN 1 ELSE 0 END) AS nocost FROM sales WHERE day BETWEEN ? AND ? GROUP BY day`, from, to)
      .forEach((r) => { b(r.d).shop = { n: r.n, qty: r.qty, ca: r.ca, cost: r.cost, paid: r.paid, nocost: r.nocost || 0 }; });
    all(`SELECT substr(updated_at, 1, 10) AS d, COUNT(*) AS n, COALESCE(SUM(total), 0) AS ca FROM orders WHERE status = 'livree' AND updated_at >= ? AND updated_at < ? GROUP BY d`, from, end)
      .forEach((r) => { b(r.d).site = { n: r.n, ca: r.ca }; });
    all(`SELECT substr(o.updated_at, 1, 10) AS d, COALESCE(SUM(i.qty * COALESCE(p.cost_price, 0)), 0) AS c, SUM(CASE WHEN p.cost_price IS NULL THEN 1 ELSE 0 END) AS missing
      FROM orders o JOIN order_items i ON i.order_id = o.id LEFT JOIN products p ON p.id = i.product_id WHERE o.status = 'livree' AND o.updated_at >= ? AND o.updated_at < ? GROUP BY d`, from, end)
      .forEach((r) => { b(r.d).siteCost = { c: r.c, missing: r.missing || 0 }; });
    all(`SELECT substr(at, 1, 10) AS d, COALESCE(SUM(CASE WHEN kind IN ('out','return') THEN total_cost ELSE 0 END), 0) AS used,
      COALESCE(SUM(CASE WHEN kind = 'external' THEN total_cost ELSE 0 END), 0) AS external, COALESCE(SUM(CASE WHEN kind = 'in' THEN total_cost ELSE 0 END), 0) AS bought
      FROM part_moves WHERE at >= ? AND at < ? GROUP BY d`, from, end)
      .forEach((r) => { b(r.d).parts = { used: r.used, external: r.external, bought: r.bought }; });
    all('SELECT day AS d, COUNT(*) AS n, COALESCE(SUM(amount), 0) AS total FROM expenses WHERE day BETWEEN ? AND ? GROUP BY day', from, to)
      .forEach((r) => { b(r.d).exp = { n: r.n, total: r.total }; });
    all('SELECT substr(paid_at, 1, 10) AS d, COALESCE(SUM(total), 0) AS t FROM partner_statements WHERE paid_at >= ? AND paid_at < ? GROUP BY d', from, end)
      .forEach((r) => { b(r.d).partnerPaid = r.t; });
    return B;
  }
  // Somme des jours [from, to] → mêmes chiffres qu'avant (CA, bénéfice, dépenses…)
  function sum(B, from, to) {
    const t = { savP: { n: 0, ca: 0, ok: 0, labor: 0, ext: 0 }, savB: { n: 0, ca: 0, ok: 0, labor: 0, ext: 0 }, shop: { n: 0, qty: 0, ca: 0, cost: 0, paid: 0, nocost: 0 }, site: { n: 0, ca: 0 }, siteCost: { c: 0, missing: 0 }, parts: { used: 0, external: 0, bought: 0 }, exp: { n: 0, total: 0 }, partnerPaid: 0 };
    for (let dd = from; dd <= to; dd = nx(dd)) {
      const x = B[dd]; if (!x) continue;
      for (const k of Object.keys(t)) { if (typeof t[k] === 'number') t[k] += x[k]; else for (const f of Object.keys(t[k])) t[k][f] += x[k][f]; }
    }
    const { savP, savB, shop, site, siteCost, parts, exp, partnerPaid } = t;
    const ca = savP.ca + savB.ca + shop.ca + site.ca;
    const savCost = parts.used + parts.external;
    const gross = (savP.ca + savB.ca - savCost) + (shop.ca - shop.cost) + (site.ca - siteCost.c);
    return {
      ca, gross, net: gross - exp.total, rest: ca - exp.total,
      streams: { sav: savP.ca, partner: savB.ca, shop: shop.ca, site: site.ca },
      sav: { count: savP.n, repaired: savP.ok, ca: savP.ca, labor: savP.labor, external: savP.ext },
      partner: { count: savB.n, repaired: savB.ok, ca: savB.ca, paid: partnerPaid },
      shop: { count: shop.n, qty: shop.qty, ca: shop.ca, cost: shop.cost, profit: shop.ca - shop.cost, due: shop.ca - shop.paid, no_cost: shop.nocost },
      site: { count: site.n, ca: site.ca, cost: siteCost.c, profit: site.ca - siteCost.c, missing_cost: siteCost.missing },
      parts: { used: parts.used, external: parts.external, bought: parts.bought, sav_cost: savCost },
      expenses: exp.total, expenses_count: exp.n,
    };
  }
  const totals = (from, to) => sum(buckets(from, to), from, to);

  // Petit cache : le même tableau de bord demandé plusieurs fois n'est recalculé que si une donnée a changé
  const cache = new Map();
  const cached = (key, fn) => {
    const k = `${d.dataVersion ? d.dataVersion() : 0}|${key}`;
    const hit = cache.get(k);
    if (hit && Date.now() - hit.at < 60000) return hit.v;
    const v = fn();
    cache.set(k, { v, at: Date.now() });
    if (cache.size > 40) cache.delete(cache.keys().next().value);
    return v;
  };

  admin.get('/report', (req, res) => {
    if (!['superadmin', 'admin'].includes(req.admin.role)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    const today = todayAbj();
    const ws = weekStart(today);
    const from = isDay(req.query.from) ? req.query.from : ws;
    const to = isDay(req.query.to) && req.query.to >= from ? req.query.to : addDays(from, 6);
    const days = Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000) + 1;
    res.json(cached(`${from}|${to}|${req.query.activity || ''}`, () => build(from, to, days, today, req)));
  });

  function build(from, to, days, today, req) {
    // Une seule lecture couvre la période, la période précédente et les 12 semaines du graphique
    const lastWs = weekStart(to);
    const span0 = [addDays(from, -days), addDays(lastWs, -77)].sort()[0];
    const span1 = [to, addDays(lastWs, 6)].sort()[1];
    const B = buckets(span0, span1);
    const prev = sum(B, addDays(from, -days), addDays(from, -1));
    const cur = sum(B, from, to);
    // Évolution : 12 semaines (lundi → dimanche) jusqu'à la semaine de « to »
    const weeks = Array.from({ length: 12 }, (_, i) => addDays(lastWs, -7 * (11 - i))).map((w) => {
      const t = sum(B, w, addDays(w, 6));
      return { start: w, end: addDays(w, 6), streams: t.streams, ca: t.ca, gross: t.gross, expenses: t.expenses, net: t.net };
    });
    // Jour par jour sur la période (si ≤ 62 jours)
    const daily = days <= 62 ? Array.from({ length: days }, (_, i) => { const dd = addDays(from, i); const t = sum(B, dd, dd); return { day: dd, ca: t.ca, streams: t.streams }; }) : [];
    const end = nx(to);

    // Classements
    const topSold = all(`SELECT label, SUM(qty) AS qty, SUM(total) AS ca FROM (
        SELECT label, qty, total FROM sales WHERE day BETWEEN @f AND @t
        UNION ALL SELECT i.name AS label, i.qty, i.qty * i.price AS total FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.status = 'livree' AND o.updated_at >= @f AND o.updated_at < @e
      ) GROUP BY lower(label) ORDER BY qty DESC, ca DESC LIMIT 8`, { f: from, t: to, e: end });
    const topModels = all(`SELECT brand || ' ' || model AS label, COUNT(*) AS n, COALESCE(SUM(total_amount),0) AS ca FROM repairs
      WHERE status != 'annulee' AND created_at >= ? AND created_at < ? GROUP BY lower(brand || ' ' || model) ORDER BY n DESC, ca DESC LIMIT 8`, from, end);
    const issueCount = {};
    all("SELECT issues FROM repairs WHERE status != 'annulee' AND created_at >= ? AND created_at < ?", from, end).forEach((r) => {
      let a = []; try { a = JSON.parse(r.issues || '[]'); } catch { /* */ }
      a.forEach((k) => { issueCount[k] = (issueCount[k] || 0) + 1; });
    });
    const topIssues = Object.entries(issueCount).map(([k, n]) => ({ label: (REPAIR_ISSUES[k] || k).split(' (')[0], n })).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)).slice(0, 8);
    const topRepairs = all(`SELECT ref, brand || ' ' || model AS label, customer_name, source, total_amount AS ca FROM repairs
      WHERE status = 'recuperee' AND out_at >= ? AND out_at < ? AND total_amount > 0 ORDER BY total_amount DESC, out_at DESC, id DESC LIMIT 5`, from, end);
    const topParts = all(`SELECT label, SUM(CASE WHEN kind = 'return' THEN -qty ELSE qty END) AS qty, SUM(total_cost) AS cost,
      SUM(CASE WHEN kind = 'external' THEN qty ELSE 0 END) AS external FROM part_moves
      WHERE kind IN ('out','external','return') AND at >= ? AND at < ? GROUP BY lower(label) HAVING qty > 0 ORDER BY qty DESC, cost DESC LIMIT 8`, from, end);
    const expByCat = all('SELECT category, SUM(amount) AS total FROM expenses WHERE day BETWEEN ? AND ? GROUP BY category ORDER BY total DESC', from, to);

    // Équipe : réparateurs (réparations rendues, pièces sorties) et ventes par personne
    const users = all('SELECT id, name, role FROM admin_users');
    const team = users.map((u) => {
      const rep = one(`SELECT COUNT(*) AS n, SUM(CASE WHEN outcome = 'repare' THEN 1 ELSE 0 END) AS ok, COALESCE(SUM(total_amount),0) AS ca
        FROM repairs WHERE assigned_to = ? AND status = 'recuperee' AND out_at >= ? AND out_at < ?`, u.id, from, end);
      const open = one("SELECT COUNT(*) AS n FROM repairs WHERE assigned_to = ? AND status NOT IN ('recuperee','annulee')", u.id).n;
      const parts = one(`SELECT COALESCE(SUM(CASE WHEN kind = 'return' THEN -qty ELSE qty END),0) AS qty, COALESCE(SUM(total_cost),0) AS cost
        FROM part_moves WHERE user_id = ? AND kind IN ('out','external','return') AND at >= ? AND at < ?`, u.id, from, end);
      const sales = one('SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS ca FROM sales WHERE user_id = ? AND day BETWEEN ? AND ?', u.id, from, to);
      const deposits = one("SELECT COUNT(*) AS n FROM repairs WHERE created_by = ? AND created_at >= ? AND created_at < ?", u.id, from, end).n;
      return { id: u.id, name: u.name, role: u.role, repairs: rep.n, repaired: rep.ok || 0, repair_ca: rep.ca, open, parts_qty: parts.qty, parts_cost: parts.cost, sales: sales.n, sales_ca: sales.ca, deposits };
    }).filter((t) => t.repairs || t.open || t.parts_qty || t.sales || t.deposits);

    // À surveiller (maintenant, indépendamment de la période)
    const watch = {
      low_parts: all('SELECT id, name, qty, min_qty FROM parts WHERE active = 1 AND qty <= min_qty ORDER BY qty, name LIMIT 12'),
      stuck: all(`SELECT ref, brand || ' ' || model AS label, customer_name, source, status, created_at, CAST(julianday('now') - julianday(created_at) AS INTEGER) AS days
        FROM repairs WHERE status NOT IN ('recuperee','annulee') AND source != 'site' AND created_at < datetime('now', '-7 days') ORDER BY created_at LIMIT 10`),
      at_shop: one("SELECT COUNT(*) AS n FROM repairs WHERE status NOT IN ('recuperee','annulee') AND (source != 'site' OR appointment_date <= ?)", today).n,
      ready: one("SELECT COUNT(*) AS n FROM repairs WHERE status = 'prete'").n,
      partner_unpaid: all('SELECT s.id, s.ref, s.total, s.period_start, s.period_end, p.id AS partner_id, p.name FROM partner_statements s JOIN partners p ON p.id = s.partner_id WHERE s.paid_at IS NULL ORDER BY s.period_end LIMIT 10'),
      partner_unbilled: one("SELECT COUNT(*) AS n, COALESCE(SUM(total_amount),0) AS amount FROM repairs WHERE source = 'partenaire' AND status = 'recuperee' AND statement_id IS NULL"),
      sales_due: one("SELECT COUNT(*) AS n, COALESCE(SUM(total - paid_amount),0) AS amount FROM sales WHERE status != 'paye'"),
      orders_pending: one("SELECT COUNT(*) AS n FROM orders WHERE status IN ('nouvelle','en_attente_acompte','confirmee','en_livraison')").n,
      deposits_to_check: one("SELECT COUNT(*) AS n FROM orders WHERE deposit_status = 'a_verifier'").n,
      low_products: one('SELECT COUNT(*) AS n FROM products WHERE stock <= 3 AND active = 1').n,
      cash_pending: one("SELECT COUNT(*) AS n, COALESCE(SUM(COALESCE(declared_cash, expected_cash)), 0) AS amount FROM cash_points WHERE status = 'envoye'"),
      // point envoyé et pas validé : rappel à partir du 6e jour (jour d'envoi = 1er jour)
      cash_overdue: one("SELECT COUNT(*) AS n, COALESCE(SUM(COALESCE(declared_cash, expected_cash)), 0) AS amount, MIN(date(created_at)) AS oldest FROM cash_points WHERE status = 'envoye' AND date(created_at) <= date('now', '-5 days')"),
    };
    const activity = all("SELECT * FROM activity WHERE kind != 'login' ORDER BY id DESC LIMIT ?", Math.min(Math.max(toInt(req.query.activity, 25), 5), 100));
    return { from, to, days, today, cur, prev, weeks, daily, top: { sold: topSold, models: topModels, issues: topIssues, repairs: topRepairs, parts: topParts }, expenses_by_cat: expByCat, team, watch, activity };
  }

  // Export Excel (CSV, séparateur « ; ») : toutes les lignes de la période, comme son fichier hebdomadaire
  admin.get('/report/export.csv', (req, res) => {
    if (!['superadmin', 'admin'].includes(req.admin.role)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    const from = isDay(req.query.from) ? req.query.from : weekStart(todayAbj());
    const to = isDay(req.query.to) && req.query.to >= from ? req.query.to : addDays(from, 6);
    const rows = [['Date', 'Activité', 'Libellé', 'Client / partenaire', 'Quantité', 'Montant', 'Coût', 'Bénéfice', 'État', 'Par']];
    const SRC = { site: 'SAV (RDV site)', boutique: 'SAV boutique', partenaire: 'SAV partenaire' };
    all(`SELECT r.*, (SELECT COALESCE(SUM(total_cost),0) FROM part_moves m WHERE m.repair_ref = r.ref AND m.kind IN ('out','external','return')) AS cost,
      u.name AS by_name FROM repairs r LEFT JOIN admin_users u ON u.id = r.out_by WHERE r.status = 'recuperee' AND r.out_at >= ? AND r.out_at < ? ORDER BY r.out_at`, from, nx(to))
      .forEach((r) => rows.push([r.out_at.slice(0, 10), SRC[r.source] || 'SAV', `${r.brand} ${r.model}`, r.customer_name, 1, r.total_amount || 0, r.cost, (r.total_amount || 0) - r.cost, r.outcome === 'non_repare' ? 'Non réparé' : 'Réparé', r.by_name || '']));
    all('SELECT * FROM sales WHERE day BETWEEN ? AND ? ORDER BY day, id', from, to)
      .forEach((s) => rows.push([s.day, 'Vente boutique', s.label, s.customer_name || '', s.qty, s.total, s.cost_total, s.total - s.cost_total, s.status === 'paye' ? 'Payé' : `${s.status} (reste ${s.total - s.paid_amount})`, s.user_name || '']));
    all(`SELECT * FROM orders WHERE status = 'livree' AND updated_at >= ? AND updated_at < ? ORDER BY updated_at`, from, nx(to))
      .forEach((o) => rows.push([o.updated_at.slice(0, 10), 'Vente site', `Commande ${o.ref} (${o.items_count} article(s))`, o.customer_name, o.items_count, o.total, '', '', 'Livrée', '']));
    all("SELECT * FROM part_moves WHERE kind IN ('in','external') AND at >= ? AND at < ? ORDER BY at", from, nx(to))
      .forEach((m) => rows.push([m.at.slice(0, 10), m.kind === 'in' ? 'Achat pièces (stock)' : 'Pièce achetée ailleurs', m.label, m.supplier || '', m.qty, '', m.total_cost, -m.total_cost, '', m.user_name || '']));
    all('SELECT * FROM expenses WHERE day BETWEEN ? AND ? ORDER BY day, id', from, to)
      .forEach((e) => rows.push([e.day, 'Dépense', e.label, e.category, '', '', e.amount, -e.amount, '', e.user_name || '']));
    const t = totals(from, to);
    rows.push([], ['TOTAL', '', `Chiffre d'affaires`, '', '', t.ca], ['', '', 'Dépenses', '', '', t.expenses], ['', '', 'Bénéfice (ventes − prix d’achat)', '', '', t.gross], ['', '', 'Bénéfice net (bénéfice − dépenses)', '', '', t.net]);
    const csv = '\ufeff' + rows.map((r) => r.map((v) => { const x = String(v ?? ''); return /[;"\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; }).join(';')).join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="Point-FAB-${from}-au-${to}.csv"`);
    res.send(csv);
  });
}

module.exports = { mount };
