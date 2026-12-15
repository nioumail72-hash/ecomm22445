/* CRM FAB : SAV boutique (client sur place), partenaires (dépôts, sorties signées, points de période)
   et journal d'activité. Monté sur le routeur /api/admin (authentification déjà faite). */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PAYMENTS = { especes: 'Espèces', wave: 'Wave', orange: 'Orange Money', mtn: 'MTN MoMo', moov: 'Moov Money', compte: 'Sur le compte du partenaire' };
const SOURCES = { site: 'RDV en ligne', boutique: 'Client en boutique', partenaire: 'Partenaire' };

// Lundi de la semaine d'une date AAAA-MM-JJ
function weekStart(d) {
  const x = new Date(`${d}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  return x.toISOString().slice(0, 10);
}
const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
const isDay = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || ''));

function mount(admin, d) {
  const { db, str, toInt, todayAbj, loadRepair, getSettings, REPAIR_ISSUES, repairSettings, pdf, DATA_DIR } = d;
  const SIG_DIR = path.join(DATA_DIR, 'signatures');
  fs.mkdirSync(SIG_DIR, { recursive: true });

  const isManager = (req) => ['superadmin', 'admin'].includes(req.admin.role);
  const nowHHMM = () => new Date().toISOString().slice(11, 16);
  const money = (v) => (v === '' || v === null || v === undefined ? null : Math.max(0, toInt(v, 0)));
  const ref = (prefix) => {
    const abc = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let r;
    do { r = prefix + '-' + Array.from({ length: 6 }, () => abc[crypto.randomInt(abc.length)]).join(''); }
    while (db.prepare('SELECT 1 FROM repairs WHERE ref = ? OR deposit_ref = ? UNION SELECT 1 FROM partner_statements WHERE ref = ?').get(r, r, r));
    return r;
  };
  const log = (req, kind, refv, text, amount = null) => {
    try { db.prepare('INSERT INTO activity (user_id, user_name, kind, ref, text, amount) VALUES (?,?,?,?,?,?)').run(req.admin.id || null, req.admin.name || 'Super admin', kind, refv || null, text, amount); } catch (e) { console.error('✗ journal :', e.message); }
  };
  d.logActivity = log;
  // Journal des encaissements (sert aux points de caisse)
  d.recordPayment = (req, kind, refv, label, amount, method, at = null) => {
    if (!(amount > 0) || !method || method === 'compte') return;
    db.prepare("INSERT INTO payments (at, kind, ref, label, amount, method, user_id, user_name) VALUES (COALESCE(?, datetime('now')),?,?,?,?,?,?,?)").run(at, kind, refv || null, label, amount, method, req.admin.id || null, req.admin.name || 'Super admin');
  };
  // Saisie d'un jour passé (recopie du cahier) : horodatage à midi ce jour-là, pour qu'elle tombe dans le point de ce jour.
  // Renvoie null pour aujourd'hui ; la vendeuse peut remonter 7 jours, la patronne sans limite.
  const BACK_DAYS = 7;
  d.pastTs = (req, day) => {
    if (!isDay(day)) return null;
    const today = todayAbj();
    if (day > today) throw Object.assign(new Error('La date ne peut pas être dans le futur.'), { status: 400 });
    if (day === today) return null;
    const min = new Date(Date.parse(today + 'T00:00:00Z') - BACK_DAYS * 86400000).toISOString().slice(0, 10);
    const mgr = ['superadmin', 'admin'].includes(req.admin.role);
    if (!mgr && day < min) throw Object.assign(new Error(`Vous pouvez saisir jusqu’à ${BACK_DAYS} jours en arrière. Pour une date plus ancienne, voyez la patronne.`), { status: 400 });
    if (day < '2024-01-01') throw Object.assign(new Error('Date invalide.'), { status: 400 });
    return `${day} 12:00:00`;
  };
  d.removePayments = (kinds, refv) => { db.prepare(`DELETE FROM payments WHERE ref = ? AND kind IN (${kinds.map(() => '?').join(',')})`).run(refv, ...kinds); };
  const splitDevice = (txt) => {
    const t = str(txt, 80).trim().replace(/\s+/g, ' ');
    const brands = db.prepare('SELECT name FROM repair_brands').all().map((b) => b.name);
    const hit = brands.find((b) => t.toLowerCase().startsWith(b.toLowerCase() + ' '));
    if (hit) return [hit, t.slice(hit.length).trim()];
    const i = t.indexOf(' ');
    return i > 0 ? [t.slice(0, i), t.slice(i + 1)] : [t, ''];
  };
  const hints = () => {
    const s = getSettings();
    return {
      boutique_min: toInt(s.sav_min_boutique, 10000),
      boutique_hint: s.sav_hint_boutique || '',
      mb_min: toInt(s.sav_partner_mb_min, 7000),
      other_min: toInt(s.sav_partner_other_min, 3500),
      other_max: toInt(s.sav_partner_other_max, 5000),
    };
  };

  // ---------- Configuration pour les formulaires ----------
  admin.get('/sav/config', (req, res) => {
    const brands = db.prepare('SELECT b.name, GROUP_CONCAT(m.model, \'|\') AS models FROM repair_brands b LEFT JOIN repair_devices m ON m.brand_id = b.id AND m.active = 1 WHERE b.active = 1 GROUP BY b.id ORDER BY b.sort').all();
    res.json({
      issues: REPAIR_ISSUES,
      agencies: repairSettings().agencies,
      hints: hints(),
      payments: PAYMENTS,
      sources: SOURCES,
      partners: req.admin.role === 'reparateur' ? [] : db.prepare('SELECT id, name, contact_name, phone FROM partners WHERE active = 1 ORDER BY name').all(),
      devices: brands.flatMap((b) => (b.models ? b.models.split('|').map((m) => `${b.name} ${m}`) : [b.name])),
      brands: brands.map((b) => ({ name: b.name, models: b.models ? b.models.split('|') : [] })),
      team: db.prepare("SELECT id, name, agency FROM admin_users WHERE role = 'reparateur' AND active = 1 ORDER BY name").all(),
      today: todayAbj(),
    });
  });

  // ---------- Dépôt : client en boutique (1 téléphone) ou partenaire (plusieurs) ----------
  admin.post('/sav/repairs', (req, res) => {
    const b = req.body || {};
    const source = b.source === 'partenaire' ? 'partenaire' : 'boutique';
    const ag = repairSettings().agencies;
    const agency = ag.some((a) => a.name === b.agency) ? b.agency : (req.admin.agency && ag.some((a) => a.name === req.admin.agency) ? req.admin.agency : (ag[0] ? ag[0].name : 'Boutique'));
    let partner = null, name, phone;
    if (source === 'partenaire') {
      partner = db.prepare('SELECT * FROM partners WHERE id = ? AND active = 1').get(toInt(b.partner_id));
      if (!partner) return res.status(400).json({ error: 'Choisissez le partenaire.' });
      name = partner.name; phone = partner.phone || '';
    } else {
      name = str(b.customer_name, 80).trim();
      phone = str(b.phone, 30).trim();
      if (!name) return res.status(400).json({ error: 'Nom du client obligatoire.' });
      if (phone && phone.replace(/\D/g, '').length < 8) return res.status(400).json({ error: 'Numéro du client invalide.' });
    }
    const items = (Array.isArray(b.items) ? b.items : []).slice(0, source === 'partenaire' ? 40 : 20);
    if (!items.length) return res.status(400).json({ error: 'Ajoutez au moins un téléphone.' });
    const clean = [];
    for (const [i, it] of items.entries()) {
      // Marque choisie dans la liste OU saisie librement (marque absente de la liste)
      const [brand, model] = str(it.brand, 40).trim()
        ? [str(it.brand, 40).trim().replace(/\s+/g, ' '), str(it.model, 60).trim().replace(/\s+/g, ' ')]
        : splitDevice(it.device);
      if (!brand) return res.status(400).json({ error: `Ligne ${i + 1} : indiquez la marque du téléphone.` });
      const imei = str(it.imei, 20).replace(/\D/g, '');
      if (imei && imei.length !== 15) return res.status(400).json({ error: `Ligne ${i + 1} : l'IMEI doit avoir 15 chiffres.` });
      const issues = (Array.isArray(it.issues) ? it.issues : []).filter((k) => REPAIR_ISSUES[k]).slice(0, 8);
      const desc = str(it.description, 1000).trim();
      if (!issues.length && !desc) return res.status(400).json({ error: `Ligne ${i + 1} : décrivez la panne.` });
      clean.push({ brand, model: model || '—', imei: imei || null, issues, desc, mb: it.motherboard ? 1 : 0, quote: money(it.estimate) });
    }
    let at;
    try { at = d.pastTs(req, b.day); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
    const assigned = b.assigned_to ? toInt(b.assigned_to) : null;
    if (assigned && !db.prepare("SELECT 1 FROM admin_users WHERE id = ? AND role = 'reparateur' AND active = 1").get(assigned)) return res.status(400).json({ error: 'Réparateur inconnu.' });
    const ins = db.prepare(`INSERT INTO repairs (ref, brand, model, issues, description, customer_name, phone, agency, appointment_date, appointment_time, status, quote_amount,
      notified, assigned_to, imei, source, partner_id, depositor, motherboard, created_by, deposit_ref, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,'en_diagnostic',?,1,?,?,?,?,?,?,?,?,COALESCE(?, datetime('now')),COALESCE(?, datetime('now')))`);
    // Un même dépôt (un ou plusieurs téléphones, mêmes marques ou non) = une référence de dépôt commune
    const depRef = ref('DEP');
    const refs = db.transaction(() => clean.map((c) => {
      const r = ref(source === 'partenaire' ? 'PAR' : 'SAV');
      ins.run(r, c.brand, c.model, JSON.stringify(c.issues), c.desc || null, name, phone, agency, at ? at.slice(0, 10) : todayAbj(), at ? '12:00' : nowHHMM(), c.quote, assigned, c.imei, source,
        partner ? partner.id : null, source === 'partenaire' ? str(b.depositor, 80).trim() || null : null, c.mb, req.admin.id || null, depRef, at, at);
      return r;
    }))();
    const devices = clean.map((c) => `${c.brand} ${c.model}`).join(', ');
    if (source === 'partenaire') log(req, 'partner_in', refs.length > 1 ? depRef : refs[0], `${refs.length} téléphone(s) déposé(s) par ${partner.name}${b.depositor ? ` (${str(b.depositor, 80)})` : ''} : ${devices}`.slice(0, 300));
    else log(req, 'sav_in', refs.length > 1 ? depRef : refs[0], `Dépôt en boutique${refs.length > 1 ? ` (${refs.length} téléphones)` : ''} : ${devices} — ${name}`.slice(0, 300), clean.reduce((a, c) => a + (c.quote || 0), 0) || null);
    res.status(201).json({ refs, deposit_ref: depRef });
  });

  // ---------- Retrouver un client : réservation (RDV en ligne), dépôt, commande du site ----------
  // Recherche par n° de réservation/commande (REP-, SAV-, PAR-, DEP-, FAB-…), nom, téléphone ou IMEI, sans filtre d'onglet
  admin.get('/sav/lookup', (req, res) => {
    const q = str(req.query.q, 80).trim();
    if (q.length < 2) return res.json({ repairs: [], orders: [] });
    const like = `%${q}%`;
    const dg = q.replace(/\D/g, '');
    const phoneLike = dg.length >= 4 ? `%${dg.slice(-8)}%` : null;
    const P = phoneLike ? { l: like, q, p: phoneLike } : { l: like, q };
    const PH = "replace(replace(replace(replace(phone,' ',''),'.',''),'-',''),'+','')";
    const repairs = db.prepare(`SELECT ref, brand, model, customer_name, phone, source, status, appointment_date, appointment_time, deposit_ref, depositor, imei, created_at, total_amount, quote_amount
      FROM repairs WHERE ref LIKE @l OR deposit_ref LIKE @l OR customer_name LIKE @l OR imei LIKE @l OR depositor LIKE @l OR (brand || ' ' || model) LIKE @l ${phoneLike ? `OR ${PH} LIKE @p` : ''}
      ORDER BY CASE WHEN upper(ref) = upper(@q) OR upper(deposit_ref) = upper(@q) THEN 0 ELSE 1 END, CASE WHEN status IN ('recuperee','annulee') THEN 1 ELSE 0 END, id DESC LIMIT 30`)
      .all(P);
    let orders = [];
    if (req.admin.role !== 'reparateur') {
      orders = db.prepare(`SELECT id, ref, customer_name, phone, city, delivery_mode, total, deposit_amount, deposit_status, status, created_at, updated_at, items_count
        FROM orders WHERE ref LIKE @l OR customer_name LIKE @l ${phoneLike ? `OR ${PH} LIKE @p` : ''}
        ORDER BY CASE WHEN upper(ref) = upper(@q) THEN 0 ELSE 1 END, id DESC LIMIT 15`).all(P);
      const it = db.prepare('SELECT name, qty, price FROM order_items WHERE order_id = ?');
      orders.forEach((o) => { o.items = it.all(o.id); delete o.id; });
    }
    res.json({ repairs, orders });
  });
  // Client arrivé en boutique après sa réservation en ligne : le RDV passe en diagnostic
  admin.post('/sav/repairs/:ref/arrived', (req, res) => {
    const r = loadRepair(str(req.params.ref, 20));
    if (!r) return res.status(404).json({ error: 'Réservation introuvable.' });
    if (!['nouvelle', 'confirmee'].includes(r.status)) return res.status(400).json({ error: 'Ce téléphone est déjà pris en charge.' });
    db.prepare("UPDATE repairs SET status = 'en_diagnostic', updated_at = datetime('now') WHERE id = ?").run(r.id);
    log(req, 'sav_in', r.ref, `Client arrivé (réservation en ligne) : ${r.brand} ${r.model} — ${r.customer_name}`);
    res.json({ ok: true });
  });
  // Client venu chercher sa commande du site en boutique : remise + encaissement du reste
  admin.post('/sav/orders/:ref/handover', (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    const o = db.prepare('SELECT * FROM orders WHERE ref = ?').get(str(req.params.ref, 20));
    if (!o) return res.status(404).json({ error: 'Commande introuvable.' });
    if (o.status === 'annulee') return res.status(400).json({ error: 'Cette commande est annulée.' });
    if (o.status === 'livree') return res.status(400).json({ error: 'Cette commande a déjà été remise au client.' });
    const b = req.body || {};
    const amount = money(b.amount) || 0;
    const method = PAYMENTS[b.method] && b.method !== 'compte' ? b.method : 'especes';
    if (amount > o.total) return res.status(400).json({ error: 'Le montant encaissé dépasse le total de la commande.' });
    db.transaction(() => {
      db.prepare("UPDATE orders SET status = 'livree', updated_at = datetime('now'), admin_note = trim(COALESCE(admin_note,'') || char(10) || ?, char(10) || ' ') WHERE id = ?")
        .run(`Remise en boutique par ${req.admin.name || 'Super admin'}${amount ? ` — encaissé ${amount} CFA (${PAYMENTS[method]})` : ''}`, o.id);
      d.recordPayment(req, 'order', o.ref, `Commande site ${o.ref} — ${o.customer_name}`, amount, method);
    })();
    log(req, 'order_handover', o.ref, `Commande ${o.ref} remise en boutique à ${o.customer_name}`, amount || null);
    res.json({ ok: true });
  });

  // ---------- Sortie : téléphone rendu (résultat, montants, signature) ----------
  const saveSignature = (dataUrl, name) => {
    if (!dataUrl) return null;
    const m = /^data:image\/png;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl));
    const buf = m ? Buffer.from(m[1], 'base64') : null;
    if (!buf || buf.length > 300000 || buf.slice(0, 8).toString('hex') !== '89504e470d0a1a0a') throw Object.assign(new Error('Signature illisible : recommencez.'), { status: 400 });
    const file = `${name}-${crypto.randomBytes(4).toString('hex')}.png`;
    fs.writeFileSync(path.join(SIG_DIR, file), buf);
    return file;
  };
  // Remise d'un téléphone (seul ou dans un dépôt groupé)
  const outOne = (req, r, o) => {
    const part = money(o.part_amount) || 0, labor = money(o.labor_amount) || 0;
    const total = o.total_amount !== undefined && o.total_amount !== '' && !part && !labor ? money(o.total_amount) || 0 : part + labor;
    const outcome = o.outcome === 'non_repare' ? 'non_repare' : 'repare';
    const method = PAYMENTS[o.payment_method] ? o.payment_method : (r.source === 'partenaire' ? 'compte' : (total ? 'especes' : null));
    db.prepare(`UPDATE repairs SET status = 'recuperee', outcome = ?, part_amount = ?, labor_amount = ?, total_amount = ?, picked_by = ?, signature = COALESCE(?, signature),
      payment_method = ?, out_at = COALESCE(?, datetime('now')), out_by = ?, updated_at = datetime('now'), motherboard = COALESCE(?, motherboard) WHERE id = ?`)
      .run(outcome, part || null, labor || null, total, o.picked || r.customer_name, o.sig || null, method, o.at || null, req.admin.id || null, o.motherboard === undefined ? null : (o.motherboard ? 1 : 0), r.id);
    d.removePayments(['sav'], r.ref);
    if (r.source !== 'partenaire') d.recordPayment(req, 'sav', r.ref, `SAV : ${r.brand} ${r.model} — ${r.customer_name}`, total, method, o.at || null);
    return { total, outcome };
  };
  admin.post('/sav/repairs/:ref/out', (req, res) => {
    const r = loadRepair(str(req.params.ref, 20));
    if (!r) return res.status(404).json({ error: 'Réparation introuvable.' });
    if (r.status === 'recuperee') return res.status(400).json({ error: 'Ce téléphone a déjà été rendu.' });
    const b = req.body || {};
    const picked = str(b.picked_by, 80).trim();
    if (r.source === 'partenaire' && !picked) return res.status(400).json({ error: 'Indiquez le nom de la personne qui récupère.' });
    let sig;
    try { sig = saveSignature(b.signature, r.ref); } catch (e) { return res.status(400).json({ error: e.message }); }
    let at;
    try { at = d.pastTs(req, b.day); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
    if (at && at.slice(0, 10) < r.created_at.slice(0, 10)) return res.status(400).json({ error: 'La date de remise ne peut pas être avant la date de dépôt.' });
    const { total, outcome } = outOne(req, r, { ...b, picked, sig, at });
    log(req, r.source === 'partenaire' ? 'partner_out' : 'sav_out', r.ref, `${outcome === 'repare' ? 'Réparé et rendu' : 'Rendu sans réparation'} : ${r.brand} ${r.model} — ${r.customer_name}${picked ? ` (récupéré par ${picked})` : ''}`, total);
    res.json({ ok: true, total });
  });

  // ---------- Dépôt groupé : plusieurs téléphones enregistrés ensemble ----------
  const loadDeposit = (dep) => {
    const items = db.prepare('SELECT * FROM repairs WHERE deposit_ref = ? ORDER BY id').all(dep).map(repairRow);
    if (!items.length) return null;
    const f = items[0];
    const partner = f.partner_id ? db.prepare('SELECT id, name, phone FROM partners WHERE id = ?').get(f.partner_id) : null;
    const back = items.filter((r) => r.status === 'recuperee');
    const lastOut = back.slice().sort((a, b) => String(b.out_at).localeCompare(String(a.out_at)))[0];
    return {
      deposit_ref: dep, source: f.source, customer_name: f.customer_name, phone: f.phone, partner, depositor: f.depositor, created_at: f.created_at, agency: f.agency,
      items: items.map(({ signature, imei_check, ...x }) => ({ ...x, has_signature: !!signature })),
      count: items.length, at_shop: items.length - back.length, returned: back.length,
      quote_total: items.reduce((a, r) => a + (r.quote_amount || 0), 0), total: back.reduce((a, r) => a + (r.total_amount || 0), 0),
      payment_method: lastOut ? lastOut.payment_method : null, picked_by: lastOut ? lastOut.picked_by : null,
      signature_file: lastOut ? items.find((r) => r.id === lastOut.id).signature : null,
    };
  };
  d.loadDeposit = loadDeposit;
  d.depositPdf = (dep, type) => {
    const g = loadDeposit(dep);
    if (!g) return null;
    return pdf.buildDepositPdf({ ...g, signature_path: g.signature_file ? path.join(SIG_DIR, g.signature_file) : null }, getSettings(), type);
  };
  const depLinks = (dep) => (d.pdfToken ? { depot_url: `/r/${dep}.pdf?k=${d.pdfToken(dep)}&type=depot`, prestation_url: `/r/${dep}.pdf?k=${d.pdfToken(dep)}&type=prestation` } : {});
  admin.get('/sav/deposits/:dep', (req, res) => {
    const g = loadDeposit(str(req.params.dep, 20).toUpperCase());
    if (!g) return res.status(404).json({ error: 'Dépôt introuvable.' });
    const { signature_file, ...out } = g;
    res.json({ ...out, ...depLinks(g.deposit_ref) });
  });
  admin.get('/sav/deposits/:dep/pdf', async (req, res) => {
    const dep = str(req.params.dep, 20).toUpperCase();
    const buf = await d.depositPdf(dep, req.query.type === 'prestation' ? 'prestation' : 'depot');
    if (!buf) return res.status(404).json({ error: 'Dépôt introuvable.' });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${req.query.type === 'prestation' ? 'Recu-prestation' : 'Bon-de-depot'}-${dep}.pdf"`);
    res.send(buf);
  });
  // Rendre plusieurs téléphones d'un coup : une seule signature, un seul règlement
  admin.post('/sav/deposits/:dep/out', (req, res) => {
    const g = loadDeposit(str(req.params.dep, 20).toUpperCase());
    if (!g) return res.status(404).json({ error: 'Dépôt introuvable.' });
    const b = req.body || {};
    const wanted = (Array.isArray(b.items) ? b.items : []).slice(0, 40);
    const todo = wanted.map((w) => ({ w, r: g.items.find((x) => x.ref === w.ref && x.status !== 'recuperee') })).filter((x) => x.r);
    if (!todo.length) return res.status(400).json({ error: 'Cochez au moins un téléphone encore à l’atelier.' });
    const picked = str(b.picked_by, 80).trim();
    if (g.source === 'partenaire' && !picked) return res.status(400).json({ error: 'Indiquez le nom de la personne qui récupère.' });
    let sig;
    try { sig = saveSignature(b.signature, g.deposit_ref); } catch (e) { return res.status(400).json({ error: e.message }); }
    let at;
    try { at = d.pastTs(req, b.day); } catch (e) { return res.status(e.status || 400).json({ error: e.message }); }
    if (at && at.slice(0, 10) < String(g.created_at).slice(0, 10)) return res.status(400).json({ error: 'La date de remise ne peut pas être avant la date de dépôt.' });
    let total = 0;
    db.transaction(() => { for (const { w, r } of todo) total += outOne(req, r, { ...w, payment_method: b.payment_method, picked, sig, at }).total; })();
    const label = g.partner ? g.partner.name : g.customer_name;
    log(req, g.source === 'partenaire' ? 'partner_out' : 'sav_out', g.deposit_ref, `${todo.length} téléphone(s) rendu(s) : ${todo.map((x) => `${x.r.brand} ${x.r.model}`).join(', ')} — ${label}${picked ? ` (récupéré par ${picked})` : ''}`.slice(0, 300), total);
    res.json({ ok: true, total, count: todo.length });
  });
  // Annuler une sortie enregistrée par erreur (administration)
  admin.post('/sav/repairs/:ref/reopen', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    const r = loadRepair(str(req.params.ref, 20));
    if (!r || r.status !== 'recuperee') return res.status(400).json({ error: 'Rien à annuler.' });
    if (r.statement_id) return res.status(400).json({ error: 'Cette réparation est déjà dans un point partenaire : supprimez d’abord ce point.' });
    db.prepare("UPDATE repairs SET status = 'prete', out_at = NULL, out_by = NULL, updated_at = datetime('now') WHERE id = ?").run(r.id);
    d.removePayments(['sav'], r.ref);
    log(req, 'sav_reopen', r.ref, `Sortie annulée : ${r.brand} ${r.model} — ${r.customer_name}`);
    res.json({ ok: true });
  });
  admin.get('/sav/repairs/:ref/signature', (req, res) => {
    const r = db.prepare('SELECT signature FROM repairs WHERE ref = ?').get(str(req.params.ref, 20));
    if (!r || !r.signature) return res.status(404).end();
    res.set('Cache-Control', 'private, max-age=86400').sendFile(path.join(SIG_DIR, r.signature));
  });
  d.signaturePath = (name) => (name ? path.join(SIG_DIR, path.basename(name)) : null);

  // ---------- Partenaires ----------
  const partnerStats = db.prepare(`SELECT
      SUM(CASE WHEN status NOT IN ('recuperee','annulee') THEN 1 ELSE 0 END) AS at_shop,
      SUM(CASE WHEN status = 'recuperee' AND statement_id IS NULL THEN 1 ELSE 0 END) AS unbilled,
      SUM(CASE WHEN status = 'recuperee' AND statement_id IS NULL THEN COALESCE(total_amount,0) ELSE 0 END) AS unbilled_amount,
      COUNT(*) AS total, MAX(created_at) AS last_in
    FROM repairs WHERE partner_id = ?`);
  const unpaid = db.prepare('SELECT COALESCE(SUM(total),0) AS n, COUNT(*) AS c FROM partner_statements WHERE partner_id = ? AND paid_at IS NULL');
  admin.get('/sav/partners', (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    res.json(db.prepare('SELECT * FROM partners ORDER BY active DESC, name').all().map((p) => ({ ...p, ...partnerStats.get(p.id), unpaid: unpaid.get(p.id) })));
  });
  const partnerBody = (b, p = {}) => ({
    name: b.name !== undefined ? str(b.name, 80).trim() : p.name,
    contact_name: b.contact_name !== undefined ? str(b.contact_name, 80).trim() || null : p.contact_name ?? null,
    phone: b.phone !== undefined ? str(b.phone, 30).trim() || null : p.phone ?? null,
    note: b.note !== undefined ? str(b.note, 500).trim() || null : p.note ?? null,
    active: b.active !== undefined ? (b.active ? 1 : 0) : (p.active ?? 1),
  });
  admin.post('/sav/partners', (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    const v = partnerBody(req.body || {});
    if (!v.name) return res.status(400).json({ error: 'Nom du partenaire obligatoire.' });
    if (db.prepare('SELECT 1 FROM partners WHERE name = ?').get(v.name)) return res.status(400).json({ error: 'Ce partenaire existe déjà.' });
    const r = db.prepare('INSERT INTO partners (name, contact_name, phone, note, active) VALUES (?,?,?,?,?)').run(v.name, v.contact_name, v.phone, v.note, v.active);
    log(req, 'partner_new', null, `Nouveau partenaire : ${v.name}`);
    res.status(201).json({ id: Number(r.lastInsertRowid) });
  });
  admin.put('/sav/partners/:id', (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    const p = db.prepare('SELECT * FROM partners WHERE id = ?').get(toInt(req.params.id));
    if (!p) return res.status(404).json({ error: 'Partenaire introuvable.' });
    const v = partnerBody(req.body || {}, p);
    if (!v.name) return res.status(400).json({ error: 'Nom du partenaire obligatoire.' });
    if (db.prepare('SELECT 1 FROM partners WHERE name = ? AND id != ?').get(v.name, p.id)) return res.status(400).json({ error: 'Ce nom est déjà utilisé.' });
    db.prepare('UPDATE partners SET name = ?, contact_name = ?, phone = ?, note = ?, active = ? WHERE id = ?').run(v.name, v.contact_name, v.phone, v.note, v.active, p.id);
    if (v.name !== p.name) db.prepare('UPDATE repairs SET customer_name = ? WHERE partner_id = ?').run(v.name, p.id);
    res.json({ ok: true });
  });
  const repairRow = (r) => { let issues = []; try { issues = JSON.parse(r.issues || '[]'); } catch { /* */ } return { ...r, issues, issue_labels: issues.map((k) => REPAIR_ISSUES[k] || k) }; };
  // Fiche partenaire : téléphones à l'atelier, sortis sur la période, points
  admin.get('/sav/partners/:id', (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    const p = db.prepare('SELECT * FROM partners WHERE id = ?').get(toInt(req.params.id));
    if (!p) return res.status(404).json({ error: 'Partenaire introuvable.' });
    const ws = weekStart(todayAbj());
    const from = isDay(req.query.from) ? req.query.from : ws;
    const to = isDay(req.query.to) ? req.query.to : addDays(ws, 6);
    const names = Object.fromEntries(db.prepare('SELECT id, name FROM admin_users').all().map((u) => [u.id, u.name]));
    const withNames = (r) => ({ ...repairRow(r), assigned_name: names[r.assigned_to] || null });
    res.json({
      partner: { ...p, ...partnerStats.get(p.id), unpaid: unpaid.get(p.id) },
      from, to,
      at_shop: db.prepare("SELECT * FROM repairs WHERE partner_id = ? AND status NOT IN ('recuperee','annulee') ORDER BY id").all(p.id).map(withNames),
      period: db.prepare("SELECT * FROM repairs WHERE partner_id = ? AND (date(created_at) BETWEEN ? AND ? OR date(out_at) BETWEEN ? AND ?) ORDER BY created_at").all(p.id, from, to, from, to).map(withNames),
      unbilled: db.prepare("SELECT * FROM repairs WHERE partner_id = ? AND status = 'recuperee' AND statement_id IS NULL AND date(out_at) <= ? ORDER BY out_at").all(p.id, to).map(withNames),
      statements: db.prepare('SELECT * FROM partner_statements WHERE partner_id = ? ORDER BY period_end DESC, id DESC LIMIT 60').all(p.id),
    });
  });

  // ---------- Points partenaires (relevés de période) ----------
  admin.post('/sav/statements', (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    const b = req.body || {};
    const p = db.prepare('SELECT * FROM partners WHERE id = ?').get(toInt(b.partner_id));
    if (!p) return res.status(404).json({ error: 'Partenaire introuvable.' });
    if (!isDay(b.from) || !isDay(b.to) || b.to < b.from) return res.status(400).json({ error: 'Période invalide.' });
    const rows = db.prepare("SELECT id, total_amount FROM repairs WHERE partner_id = ? AND status = 'recuperee' AND statement_id IS NULL AND date(out_at) <= ?").all(p.id, b.to);
    if (!rows.length) return res.status(400).json({ error: 'Aucun téléphone rendu à facturer sur cette période.' });
    const total = rows.reduce((a, r) => a + (r.total_amount || 0), 0);
    const sref = ref('PT');
    const id = db.transaction(() => {
      const st = db.prepare('INSERT INTO partner_statements (ref, partner_id, period_start, period_end, count, total, created_by) VALUES (?,?,?,?,?,?,?)').run(sref, p.id, b.from, b.to, rows.length, total, req.admin.id || null);
      const sid = Number(st.lastInsertRowid);
      const up = db.prepare('UPDATE repairs SET statement_id = ? WHERE id = ?');
      rows.forEach((r) => up.run(sid, r.id));
      return sid;
    })();
    log(req, 'statement', sref, `Point ${p.name} du ${b.from} au ${b.to} : ${rows.length} téléphone(s)`, total);
    res.status(201).json({ id, ref: sref, total, count: rows.length });
  });
  admin.post('/sav/statements/:id/pay', (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    const st = db.prepare('SELECT s.*, p.name FROM partner_statements s JOIN partners p ON p.id = s.partner_id WHERE s.id = ?').get(toInt(req.params.id));
    if (!st) return res.status(404).json({ error: 'Point introuvable.' });
    const paid = req.body && req.body.paid === false ? null : new Date().toISOString().replace('T', ' ').slice(0, 19);
    const method = PAYMENTS[req.body && req.body.method] ? req.body.method : 'especes';
    db.prepare('UPDATE partner_statements SET paid_at = ?, paid_method = ? WHERE id = ?').run(paid, paid ? method : null, st.id);
    d.removePayments(['partner'], st.ref);
    if (paid) d.recordPayment(req, 'partner', st.ref, `Point partenaire ${st.name}`, st.total, method);
    log(req, paid ? 'statement_paid' : 'statement_unpaid', st.ref, `${paid ? 'Paiement reçu' : 'Paiement annulé'} : point ${st.name} (${st.period_start} → ${st.period_end})`, paid ? st.total : null);
    res.json({ ok: true });
  });
  admin.delete('/sav/statements/:id', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    const st = db.prepare('SELECT * FROM partner_statements WHERE id = ?').get(toInt(req.params.id));
    if (!st) return res.status(404).json({ error: 'Point introuvable.' });
    if (st.paid_at) return res.status(400).json({ error: 'Ce point est marqué payé : annulez d’abord le paiement.' });
    db.transaction(() => {
      db.prepare('UPDATE repairs SET statement_id = NULL WHERE statement_id = ?').run(st.id);
      db.prepare('DELETE FROM partner_statements WHERE id = ?').run(st.id);
    })();
    log(req, 'statement_del', st.ref, `Point supprimé (${st.period_start} → ${st.period_end})`);
    res.json({ ok: true });
  });
  admin.get('/sav/statements/:id/pdf', async (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    const st = db.prepare('SELECT * FROM partner_statements WHERE id = ?').get(toInt(req.params.id));
    if (!st) return res.status(404).json({ error: 'Point introuvable.' });
    const p = db.prepare('SELECT * FROM partners WHERE id = ?').get(st.partner_id);
    const rows = db.prepare('SELECT * FROM repairs WHERE statement_id = ? ORDER BY created_at').all(st.id).map(repairRow);
    const buf = await pdf.buildStatementPdf(st, p, rows, getSettings());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `${req.query.download ? 'attachment' : 'inline'}; filename="Point-${p.name.replace(/[^\w-]+/g, '_')}-${st.period_end}.pdf"`);
    res.send(buf);
  });
  // Aperçu PDF d'une période avant de la clôturer (ce que voit le partenaire)
  admin.get('/sav/partners/:id/preview.pdf', async (req, res) => {
    if (req.admin.role === 'reparateur') return res.status(403).json({ error: 'Réservé à la boutique.' });
    const p = db.prepare('SELECT * FROM partners WHERE id = ?').get(toInt(req.params.id));
    if (!p || !isDay(req.query.from) || !isDay(req.query.to)) return res.status(400).json({ error: 'Période invalide.' });
    const rows = db.prepare("SELECT * FROM repairs WHERE partner_id = ? AND (date(created_at) BETWEEN ? AND ? OR date(out_at) BETWEEN ? AND ? OR status NOT IN ('recuperee','annulee')) ORDER BY created_at")
      .all(p.id, req.query.from, req.query.to, req.query.from, req.query.to).map(repairRow);
    const st = { ref: 'APERÇU', period_start: req.query.from, period_end: req.query.to, count: rows.length, total: rows.filter((r) => r.status === 'recuperee').reduce((a, r) => a + (r.total_amount || 0), 0), preview: true };
    const buf = await pdf.buildStatementPdf(st, p, rows, getSettings());
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="Fiche-${p.name.replace(/[^\w-]+/g, '_')}.pdf"`);
    res.send(buf);
  });

  // ---------- Journal d'activité ----------
  admin.get('/sav/activity', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à l’administration.' });
    const limit = Math.min(Math.max(toInt(req.query.limit, 50), 1), 300);
    res.json(db.prepare('SELECT * FROM activity ORDER BY id DESC LIMIT ?').all(limit));
  });
}

module.exports = { mount, weekStart, addDays, PAYMENTS, SOURCES };
