/* CRM FAB : tableau de bord de la patronne — chiffre d'affaires par activité, bénéfice, dépenses,
   comparaison avec la période précédente, évolution par semaine, classements, équipe, points à surveiller. */
const { weekStart, addDays } = require('./crm');

function mount(admin, d) {
  const { db, toInt, todayAbj, REPAIR_ISSUES } = d;
  const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));
  const one = (sql, ...p) => db.prepare(sql).get(...p);
  const all = (sql, ...p) => db.prepare(sql).all(...p);

  // Chiffres d'une période [from, to] (dates incluses)
  function totals(from, to) {
    const savP = one(`SELECT COUNT(*) AS n, COALESCE(SUM(total_amount),0) AS ca, SUM(CASE WHEN outcome = 'repare' THEN 1 ELSE 0 END) AS ok
      FROM repairs WHERE status = 'recuperee' AND source != 'partenaire' AND date(out_at) BETWEEN ? AND ?`, from, to);
    const savB = one(`SELECT COUNT(*) AS n, COALESCE(SUM(total_amount),0) AS ca, SUM(CASE WHEN outcome = 'repare' THEN 1 ELSE 0 END) AS ok
      FROM repairs WHERE status = 'recuperee' AND source = 'partenaire' AND date(out_at) BETWEEN ? AND ?`, from, to);
    const shop = one('SELECT COUNT(*) AS n, COALESCE(SUM(qty),0) AS qty, COALESCE(SUM(total),0) AS ca, COALESCE(SUM(cost_total),0) AS cost, COALESCE(SUM(paid_amount),0) AS paid FROM sales WHERE day BETWEEN ? AND ?', from, to);
    const shopNoCost = one('SELECT COUNT(*) AS n FROM sales WHERE cost_total = 0 AND day BETWEEN ? AND ?', from, to).n;
    const site = one(`SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS ca FROM orders WHERE status = 'livree' AND date(updated_at) BETWEEN ? AND ?`, from, to);
    const siteCost = one(`SELECT COALESCE(SUM(i.qty * COALESCE(p.cost_price, 0)),0) AS c, SUM(CASE WHEN p.cost_price IS NULL THEN 1 ELSE 0 END) AS missing
      FROM order_items i JOIN orders o ON o.id = i.order_id LEFT JOIN products p ON p.id = i.product_id WHERE o.status = 'livree' AND date(o.updated_at) BETWEEN ? AND ?`, from, to);
    const parts = one(`SELECT COALESCE(SUM(CASE WHEN kind IN ('out','return') THEN total_cost ELSE 0 END),0) AS used,
      COALESCE(SUM(CASE WHEN kind = 'external' THEN total_cost ELSE 0 END),0) AS external,
      COALESCE(SUM(CASE WHEN kind = 'in' THEN total_cost ELSE 0 END),0) AS bought FROM part_moves WHERE date(at) BETWEEN ? AND ?`, from, to);
    const exp = one('SELECT COUNT(*) AS n, COALESCE(SUM(amount),0) AS total FROM expenses WHERE day BETWEEN ? AND ?', from, to);
    const partnerPaid = one('SELECT COALESCE(SUM(total),0) AS n FROM partner_statements WHERE date(paid_at) BETWEEN ? AND ?', from, to).n;
    const ca = savP.ca + savB.ca + shop.ca + site.ca;
    const savCost = parts.used + parts.external;
    const gross = (savP.ca + savB.ca - savCost) + (shop.ca - shop.cost) + (site.ca - siteCost.c);
    return {
      ca, gross, net: gross - exp.total, rest: ca - exp.total,
      streams: { sav: savP.ca, partner: savB.ca, shop: shop.ca, site: site.ca },
      sav: { count: savP.n, repaired: savP.ok || 0, ca: savP.ca },
      partner: { count: savB.n, repaired: savB.ok || 0, ca: savB.ca, paid: partnerPaid },
      shop: { count: shop.n, qty: shop.qty, ca: shop.ca, cost: shop.cost, profit: shop.ca - shop.cost, due: shop.ca - shop.paid, no_cost: shopNoCost },
      site: { count: site.n, ca: site.ca, cost: siteCost.c, profit: site.ca - siteCost.c, missing_cost: siteCost.missing || 0 },
      parts: { used: parts.used, external: parts.external, bought: parts.bought, sav_cost: savCost },
      expenses: exp.total, expenses_count: exp.n,
    };
  }

  admin.get('/report', (req, res) => {
    if (!['superadmin', 'admin'].includes(req.admin.role)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    const today = todayAbj();
    const ws = weekStart(today);
    const from = isDay(req.query.from) ? req.query.from : ws;
    const to = isDay(req.query.to) && req.query.to >= from ? req.query.to : addDays(from, 6);
    const days = Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000) + 1;
    const prev = totals(addDays(from, -days), addDays(from, -1));
    const cur = totals(from, to);

    // Évolution : 12 semaines (lundi → dimanche) jusqu'à la semaine de « to »
    const lastWs = weekStart(to);
    const weeks = Array.from({ length: 12 }, (_, i) => addDays(lastWs, -7 * (11 - i))).map((w) => {
      const t = totals(w, addDays(w, 6));
      return { start: w, end: addDays(w, 6), streams: t.streams, ca: t.ca, expenses: t.expenses, net: t.net };
    });
    // Jour par jour sur la période (si ≤ 62 jours)
    const daily = days <= 62 ? Array.from({ length: days }, (_, i) => { const dd = addDays(from, i); const t = totals(dd, dd); return { day: dd, ca: t.ca, streams: t.streams }; }) : [];

    // Classements
    const topSold = all(`SELECT label, SUM(qty) AS qty, SUM(total) AS ca FROM (
        SELECT label, qty, total FROM sales WHERE day BETWEEN @f AND @t
        UNION ALL SELECT i.name AS label, i.qty, i.qty * i.price AS total FROM order_items i JOIN orders o ON o.id = i.order_id WHERE o.status = 'livree' AND date(o.updated_at) BETWEEN @f AND @t
      ) GROUP BY lower(label) ORDER BY qty DESC, ca DESC LIMIT 8`, { f: from, t: to });
    const topModels = all(`SELECT brand || ' ' || model AS label, COUNT(*) AS n, COALESCE(SUM(total_amount),0) AS ca FROM repairs
      WHERE status != 'annulee' AND date(created_at) BETWEEN ? AND ? GROUP BY lower(brand || ' ' || model) ORDER BY n DESC, ca DESC LIMIT 8`, from, to);
    const issueCount = {};
    all("SELECT issues FROM repairs WHERE status != 'annulee' AND date(created_at) BETWEEN ? AND ?", from, to).forEach((r) => {
      let a = []; try { a = JSON.parse(r.issues || '[]'); } catch { /* */ }
      a.forEach((k) => { issueCount[k] = (issueCount[k] || 0) + 1; });
    });
    const topIssues = Object.entries(issueCount).map(([k, n]) => ({ label: (REPAIR_ISSUES[k] || k).split(' (')[0], n })).sort((a, b) => b.n - a.n).slice(0, 8);
    const topRepairs = all(`SELECT ref, brand || ' ' || model AS label, customer_name, source, total_amount AS ca FROM repairs
      WHERE status = 'recuperee' AND date(out_at) BETWEEN ? AND ? AND total_amount > 0 ORDER BY total_amount DESC LIMIT 5`, from, to);
    const topParts = all(`SELECT label, SUM(CASE WHEN kind = 'return' THEN -qty ELSE qty END) AS qty, SUM(total_cost) AS cost,
      SUM(CASE WHEN kind = 'external' THEN qty ELSE 0 END) AS external FROM part_moves
      WHERE kind IN ('out','external','return') AND date(at) BETWEEN ? AND ? GROUP BY lower(label) HAVING qty > 0 ORDER BY qty DESC, cost DESC LIMIT 8`, from, to);
    const expByCat = all('SELECT category, SUM(amount) AS total FROM expenses WHERE day BETWEEN ? AND ? GROUP BY category ORDER BY total DESC', from, to);

    // Équipe : réparateurs (réparations rendues, pièces sorties) et ventes par personne
    const users = all('SELECT id, name, role FROM admin_users');
    const team = users.map((u) => {
      const rep = one(`SELECT COUNT(*) AS n, SUM(CASE WHEN outcome = 'repare' THEN 1 ELSE 0 END) AS ok, COALESCE(SUM(total_amount),0) AS ca
        FROM repairs WHERE assigned_to = ? AND status = 'recuperee' AND date(out_at) BETWEEN ? AND ?`, u.id, from, to);
      const open = one("SELECT COUNT(*) AS n FROM repairs WHERE assigned_to = ? AND status NOT IN ('recuperee','annulee')", u.id).n;
      const parts = one(`SELECT COALESCE(SUM(CASE WHEN kind = 'return' THEN -qty ELSE qty END),0) AS qty, COALESCE(SUM(total_cost),0) AS cost
        FROM part_moves WHERE user_id = ? AND kind IN ('out','external','return') AND date(at) BETWEEN ? AND ?`, u.id, from, to);
      const sales = one('SELECT COUNT(*) AS n, COALESCE(SUM(total),0) AS ca FROM sales WHERE user_id = ? AND day BETWEEN ? AND ?', u.id, from, to);
      const deposits = one("SELECT COUNT(*) AS n FROM repairs WHERE created_by = ? AND date(created_at) BETWEEN ? AND ?", u.id, from, to).n;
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
    };
    const activity = all("SELECT * FROM activity WHERE kind != 'login' ORDER BY id DESC LIMIT ?", Math.min(Math.max(toInt(req.query.activity, 25), 5), 100));
    res.json({ from, to, days, today, cur, prev, weeks, daily, top: { sold: topSold, models: topModels, issues: topIssues, repairs: topRepairs, parts: topParts }, expenses_by_cat: expByCat, team, watch, activity });
  });

  // Export Excel (CSV, séparateur « ; ») : toutes les lignes de la période, comme son fichier hebdomadaire
  admin.get('/report/export.csv', (req, res) => {
    if (!['superadmin', 'admin'].includes(req.admin.role)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    const from = isDay(req.query.from) ? req.query.from : weekStart(todayAbj());
    const to = isDay(req.query.to) && req.query.to >= from ? req.query.to : addDays(from, 6);
    const rows = [['Date', 'Activité', 'Libellé', 'Client / partenaire', 'Quantité', 'Montant', 'Coût', 'Bénéfice', 'État', 'Par']];
    const SRC = { site: 'SAV (RDV site)', boutique: 'SAV boutique', partenaire: 'SAV partenaire' };
    all(`SELECT r.*, (SELECT COALESCE(SUM(total_cost),0) FROM part_moves m WHERE m.repair_ref = r.ref AND m.kind IN ('out','external','return')) AS cost,
      u.name AS by_name FROM repairs r LEFT JOIN admin_users u ON u.id = r.out_by WHERE r.status = 'recuperee' AND date(r.out_at) BETWEEN ? AND ? ORDER BY r.out_at`, from, to)
      .forEach((r) => rows.push([r.out_at.slice(0, 10), SRC[r.source] || 'SAV', `${r.brand} ${r.model}`, r.customer_name, 1, r.total_amount || 0, r.cost, (r.total_amount || 0) - r.cost, r.outcome === 'non_repare' ? 'Non réparé' : 'Réparé', r.by_name || '']));
    all('SELECT * FROM sales WHERE day BETWEEN ? AND ? ORDER BY day, id', from, to)
      .forEach((s) => rows.push([s.day, 'Vente boutique', s.label, s.customer_name || '', s.qty, s.total, s.cost_total, s.total - s.cost_total, s.status === 'paye' ? 'Payé' : `${s.status} (reste ${s.total - s.paid_amount})`, s.user_name || '']));
    all(`SELECT * FROM orders WHERE status = 'livree' AND date(updated_at) BETWEEN ? AND ? ORDER BY updated_at`, from, to)
      .forEach((o) => rows.push([o.updated_at.slice(0, 10), 'Vente site', `Commande ${o.ref} (${o.items_count} article(s))`, o.customer_name, o.items_count, o.total, '', '', 'Livrée', '']));
    all("SELECT * FROM part_moves WHERE kind IN ('in','external') AND date(at) BETWEEN ? AND ? ORDER BY at", from, to)
      .forEach((m) => rows.push([m.at.slice(0, 10), m.kind === 'in' ? 'Achat pièces (stock)' : 'Pièce achetée ailleurs', m.label, m.supplier || '', m.qty, '', m.total_cost, -m.total_cost, '', m.user_name || '']));
    all('SELECT * FROM expenses WHERE day BETWEEN ? AND ? ORDER BY day, id', from, to)
      .forEach((e) => rows.push([e.day, 'Dépense', e.label, e.category, '', '', e.amount, -e.amount, '', e.user_name || '']));
    const t = totals(from, to);
    rows.push([], ['TOTAL', '', `Chiffre d'affaires`, '', '', t.ca], ['', '', 'Dépenses', '', '', t.expenses], ['', '', 'Reste (CA − dépenses)', '', '', t.rest], ['', '', 'Bénéfice net', '', '', t.net]);
    const csv = '\ufeff' + rows.map((r) => r.map((v) => { const x = String(v ?? ''); return /[;"\n]/.test(x) ? `"${x.replace(/"/g, '""')}"` : x; }).join(';')).join('\r\n');
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="Point-FAB-${from}-au-${to}.csv"`);
    res.send(csv);
  });
}

module.exports = { mount };
