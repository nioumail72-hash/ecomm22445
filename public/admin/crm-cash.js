/* Points de caisse : la vendeuse fait son point (encaissé, dépensé, espèces à remettre) et l'envoie ;
   la patronne le voit dans le Super CRM, peut regarder la caisse en direct et valide le montant reçu. */
(function () {
  const A = window.FABA;
  if (!A) return;
  const { call, card, esc, fmt, toast, $, page, routes } = A;
  const modal = (...a) => window.FABCRM.modal(...a);
  const today = () => new Date().toISOString().slice(0, 10);
  const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const monday = (d) => addDays(d, -((new Date(`${d}T00:00:00Z`).getUTCDay() + 6) % 7));
  // Période choisie → [début, fin] en jours (null = depuis le dernier point)
  const range = () => (state.mode === 'today' ? [today(), today()]
    : state.mode === 'yesterday' ? [addDays(today(), -1), addDays(today(), -1)]
    : state.mode === 'week' ? [monday(today()), today()]
      : state.mode === 'lastweek' ? [addDays(monday(today()), -7), addDays(monday(today()), -1)]
        : state.mode === 'custom' ? [state.from, state.to] : null);
  const role = () => (A.me() || {}).role;
  const manager = () => ['superadmin', 'admin'].includes(role());
  const ts = (t, o = { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) => (t ? new Date(t.replace(' ', 'T') + 'Z').toLocaleString('fr-FR', { timeZone: 'UTC', ...o }) : '');
  const PAY = { especes: 'Espèces', wave: 'Wave', orange: 'Orange Money', mtn: 'MTN MoMo', moov: 'Moov Money' };
  const KIND_ICON = { sale: 'point_of_sale', sale_pay: 'paid', sav: 'build', partner: 'handshake', order: 'shopping_bag' };
  let state = { mode: 'last', from: today(), to: today(), user: '' };
  let picked = false; // la patronne voit d'abord la caisse de la vendeuse

  const gapBadge = (gap) => (gap === null || gap === undefined ? ''
    : !gap ? '<span class="inline-flex items-center gap-1 text-emerald-700 font-extrabold"><span class="material-symbols-outlined text-base">check_circle</span>Caisse juste</span>'
      : gap < 0 ? `<span class="inline-flex items-center gap-1 text-red-600 font-extrabold"><span class="material-symbols-outlined text-base">error</span>Il manque ${fmt(-gap)}</span>`
        : `<span class="inline-flex items-center gap-1 text-bolt-700 font-extrabold"><span class="material-symbols-outlined text-base">info</span>${fmt(gap)} en trop</span>`);
  const statusPill = (p) => (p.status === 'recu'
    ? `<span class="inline-flex items-center gap-1 rounded-full bg-emerald-100 text-emerald-700 text-xs font-extrabold px-2.5 py-1"><span class="material-symbols-outlined text-sm">verified</span>Reçu</span>`
    : '<span class="inline-flex items-center gap-1 rounded-full bg-bolt-100 text-bolt-700 text-xs font-extrabold px-2.5 py-1"><span class="material-symbols-outlined text-sm">schedule</span>À valider</span>');

  const ST_SALE = { paye: 'payé', acompte: 'acompte', credit: 'crédit' };
  // Détail automatique : ventes en caisse + téléphones SAV déposés et rendus
  function detailLists(s) {
    const sl = s.sales_list, si = s.sav_in, so = s.sav_out;
    if (!sl && !si && !so) return ''; // ancien point : pas de détail enregistré
    const box = (icon, title, n, total, rows, empty) => `<div class="rounded-xl border border-ink-200 overflow-hidden">
      <div class="px-3 py-2 bg-ink-50 flex items-center gap-2 text-xs font-extrabold tracking-wider text-ink-600"><span class="material-symbols-outlined text-base">${icon}</span><span class="flex-1">${title} (${n})</span>${total !== null ? `<span class="text-ink">${fmt(total)}</span>` : ''}</div>
      <div class="divide-y divide-ink-100 text-sm max-h-72 overflow-y-auto">${rows || `<div class="px-3 py-4 text-center text-ink-400 text-xs">${empty}</div>`}</div></div>`;
    const line = (main, sub, amount, cls = '') => `<div class="px-3 py-2 flex items-start gap-3"><span class="flex-1 min-w-0"><span class="block font-semibold">${main}</span>${sub ? `<span class="text-[11px] text-ink-500">${sub}</span>` : ''}</span>${amount !== null ? `<b class="whitespace-nowrap ${cls}">${amount}</b>` : ''}</div>`;
    const full = !!s.sav_report;
    return `<div class="mt-4 grid ${full ? '' : 'lg:grid-cols-3'} gap-4">
      ${box('point_of_sale', 'VENTES EN CAISSE', (sl || []).length, (sl || []).reduce((a, x) => a + x.total, 0), (sl || []).map((x) => line(`${x.qty} × ${esc(x.label)}`, [x.customer_name ? esc(x.customer_name) : '', esc(PAY[x.payment_method] || ''), x.status !== 'paye' ? `<span class="text-bolt-700 font-bold">${ST_SALE[x.status]} · reste ${fmt(x.total - x.paid_amount)}</span>` : ''].filter(Boolean).join(' · '), fmt(x.total))).join(''), 'Aucune vente saisie.')}
      ${full ? '' : box('move_to_inbox', 'SAV DÉPOSÉS', (si || []).length, null, (si || []).map((x) => line(esc(x.device), [esc(x.client), x.partner ? 'partenaire' : '', esc(x.issue), esc(x.ref)].filter(Boolean).join(' · '), x.quote ? fmt(x.quote) : '', 'text-ink-500 font-semibold')).join(''), 'Aucun téléphone déposé.')}
      ${full ? '' : box('outbox', 'SAV RENDUS', (so || []).length, (so || []).reduce((a, x) => a + x.amount, 0), (so || []).map((x) => line(esc(x.device), [esc(x.client), x.repaired ? 'réparé' : '<span class="text-red-600 font-bold">non réparé</span>', x.method ? esc(PAY[x.method] || (x.method === 'compte' ? 'sur compte partenaire' : x.method)) : '', esc(x.ref)].filter(Boolean).join(' · '), fmt(x.amount))).join(''), 'Aucun téléphone rendu.')}
    </div>`;
  }

  // Point du service après-vente : même disposition que la feuille hebdomadaire de la vendeuse + détail de chaque téléphone
  const dmy = (d) => (d ? `${d.slice(8, 10)}/${d.slice(5, 7)}` : '');
  const ST_TONE = { recuperee: 'bg-ink-100 text-ink-600', prete: 'bg-emerald-100 text-emerald-700', en_reparation: 'bg-cobalt text-white', en_diagnostic: 'bg-indigo-50 text-indigo-700', annulee: 'bg-red-100 text-red-700' };
  function savHtml(s, fix = false) {
    const r = s.sav_report;
    if (!r) return '';
    const t = r.totals;
    const th = (x, cls = 'text-right') => `<th class="px-3 py-2 ${cls}">${x}</th>`;
    const parts = (x) => (x.parts.length ? x.parts.map((m) => `<div class="whitespace-nowrap">${m.qty} × ${esc(m.label)} <span class="text-[10px] font-bold rounded px-1 ${m.origin === 'stock' ? 'bg-cobalt-50 text-cobalt' : 'bg-bolt-100 text-bolt-700'}">${m.origin === 'stock' ? 'stock' : 'acheté ailleurs'}</span>${m.cost ? ` <span class="text-[11px] text-ink-500">${fmt(m.cost)}</span>` : ''}${fix && m.move_id && m.qty > 0 ? `<button type="button" data-toext-cash="${m.move_id}" data-label="${esc(m.label)}" data-qty="${m.qty}" class="ml-1 text-[11px] font-bold text-bolt-700 hover:underline" title="La pièce a été achetée dans un autre magasin">✏️ achetée ailleurs ?</button>` : ''}</div>`).join('') : '<span class="text-ink-400">—</span>');
    return `<div class="mt-4 rounded-xl border border-ink-200 overflow-hidden">
      <div class="px-3 py-2 bg-bolt text-ink text-xs font-extrabold tracking-wider flex flex-wrap items-center gap-2"><span class="material-symbols-outlined text-base">build</span><span class="flex-1">POINT ${r.days.length > 1 ? 'HEBDOMADAIRE ' : 'DU JOUR '}DU SERVICE APRÈS-VENTE</span><span>${t.clients} client(s) reçu(s) · ${t.rendus} téléphone(s) rendu(s)</span></div>
      <div class="overflow-x-auto"><table class="w-full text-sm min-w-[640px]"><thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider"><tr>${th('DATE', 'text-left')}${th('JOUR', 'text-left')}${th('PIÈCES')}${th('MAIN D’ŒUVRE')}${th('TOTAL')}${th('RENDUS')}${th('PERSONNES REÇUES')}</tr></thead>
      <tbody class="divide-y divide-ink-100">${r.days.map((x) => `<tr class="${x.recus || x.rendus ? '' : 'text-ink-400'}"><td class="px-3 py-1.5">${dmy(x.day)}</td><td class="px-3 py-1.5 font-semibold">${x.jour}</td><td class="px-3 py-1.5 text-right whitespace-nowrap">${fmt(x.part)}</td><td class="px-3 py-1.5 text-right whitespace-nowrap">${fmt(x.labor)}</td><td class="px-3 py-1.5 text-right font-bold whitespace-nowrap">${fmt(x.total)}</td><td class="px-3 py-1.5 text-right">${x.rendus}</td><td class="px-3 py-1.5 text-right">${x.clients}</td></tr>`).join('')}
      <tr class="bg-ink-50 font-extrabold"><td class="px-3 py-2"></td><td class="px-3 py-2">TOTAL</td><td class="px-3 py-2 text-right whitespace-nowrap">${fmt(t.part)}</td><td class="px-3 py-2 text-right whitespace-nowrap">${fmt(t.labor)}</td><td class="px-3 py-2 text-right whitespace-nowrap">${fmt(t.total)}</td><td class="px-3 py-2 text-right">${t.rendus}</td><td class="px-3 py-2 text-right">${t.clients}</td></tr></tbody></table></div>
      <details class="border-t border-ink-200" ${r.items.length && r.items.length <= 12 ? 'open' : ''}><summary class="cursor-pointer px-3 py-2 text-sm font-bold text-cobalt">Détail des téléphones (${r.items.length})</summary>
      <div class="overflow-x-auto"><table class="w-full text-xs min-w-[1100px]"><thead class="bg-ink-50 text-[10px] font-bold text-ink-500 tracking-wider"><tr>${th('REÇU', 'text-left')}${th('CLIENT', 'text-left')}${th('APPAREIL / PANNE', 'text-left')}${th('TECHNICIEN', 'text-left')}${th('STATUT', 'text-left')}${th('PIÈCES UTILISÉES', 'text-left')}${th('PIÈCE')}${th('M. D’ŒUVRE')}${th('TOTAL')}${th('RENDU', 'text-left')}</tr></thead>
      <tbody class="divide-y divide-ink-100 align-top">${r.items.map((x) => `<tr>
        <td class="px-3 py-2 whitespace-nowrap">${dmy(x.received)}<div class="text-[10px] text-ink-400">${esc(x.ref)}</div></td>
        <td class="px-3 py-2"><b>${esc(x.client)}</b>${x.partner ? ' <span class="text-[10px] text-violet-700 font-bold">partenaire</span>' : ''}<div class="text-ink-500">${esc(x.phone)}</div></td>
        <td class="px-3 py-2"><b>${esc(x.device)}</b><div class="text-ink-500">${esc(x.issue)}</div></td>
        <td class="px-3 py-2">${x.tech ? esc(x.tech) : '<span class="text-ink-400">non assigné</span>'}</td>
        <td class="px-3 py-2"><span class="inline-block rounded-full px-2 py-0.5 text-[10px] font-extrabold ${ST_TONE[x.status] || 'bg-bolt-100 text-bolt-700'}">${esc(x.status_label)}</span>${x.outcome === 'non_repare' ? '<div class="text-[10px] text-red-600 font-bold mt-0.5">non réparé</div>' : ''}</td>
        <td class="px-3 py-2">${parts(x)}</td>
        <td class="px-3 py-2 text-right whitespace-nowrap">${x.part_amount ? fmt(x.part_amount) : '—'}</td><td class="px-3 py-2 text-right whitespace-nowrap">${x.labor_amount ? fmt(x.labor_amount) : '—'}</td>
        <td class="px-3 py-2 text-right whitespace-nowrap font-bold">${x.total ? fmt(x.total) : x.quote && !x.out_day ? `<span class="text-ink-400 font-normal">prévu ${fmt(x.quote)}</span>` : '—'}</td>
        <td class="px-3 py-2 whitespace-nowrap">${x.out_day ? dmy(x.out_day) : '<span class="text-ink-400">—</span>'}${x.method ? `<div class="text-ink-500">${esc(PAY[x.method] || (x.method === 'compte' ? 'compte partenaire' : x.method))}</div>` : ''}</td></tr>`).join('') || '<tr><td colspan="10" class="px-3 py-4 text-center text-ink-400">Aucun téléphone sur la période.</td></tr>'}</tbody></table></div></details>
    </div>`;
  }

  // Récapitulatif jour par jour (point de la semaine)
  const dayKey = (t) => String(t || '').slice(0, 10);
  const dayLabel = (d) => new Date(`${d}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'long', day: 'numeric', month: 'short' });
  function perDay(s) {
    const D = {};
    const g = (k) => (D[k] = D[k] || { day: k, in: 0, cash: 0, out: 0 });
    s.payments.forEach((p) => { const x = g(dayKey(p.at)); x.in += p.amount; if (p.method === 'especes') x.cash += p.amount; });
    s.expenses.forEach((e) => { g(dayKey(e.at)).out += e.amount; });
    (s.external || []).forEach((e) => { g(dayKey(e.at)).out += e.amount || 0; });
    return Object.values(D).sort((a, b) => a.day.localeCompare(b.day));
  }
  function perDayHtml(s) {
    const rows = perDay(s);
    if (rows.length < 2) return '';
    return `<div class="mt-4 rounded-xl border border-ink-200 overflow-hidden"><div class="px-3 py-2 bg-ink-50 text-xs font-extrabold tracking-wider text-ink-600 flex items-center gap-2"><span class="material-symbols-outlined text-base">calendar_view_week</span>JOUR PAR JOUR</div>
      <div class="overflow-x-auto"><table class="w-full text-sm"><thead class="text-[11px] font-bold text-ink-500 tracking-wider"><tr><th class="text-left px-3 py-2">JOUR</th><th class="text-right px-3 py-2">ENCAISSÉ</th><th class="text-right px-3 py-2">DONT ESPÈCES</th><th class="text-right px-3 py-2">SORTIES</th></tr></thead>
      <tbody class="divide-y divide-ink-100">${rows.map((r) => `<tr><td class="px-3 py-2 capitalize">${dayLabel(r.day)}</td><td class="px-3 py-2 text-right font-bold whitespace-nowrap">${fmt(r.in)}</td><td class="px-3 py-2 text-right whitespace-nowrap">${fmt(r.cash)}</td><td class="px-3 py-2 text-right whitespace-nowrap ${r.out ? 'text-red-600' : 'text-ink-400'}">${r.out ? '− ' + fmt(r.out) : '—'}</td></tr>`).join('')}</tbody></table></div></div>`;
  }

  // Message WhatsApp du point (texte prêt à envoyer à la patronne)
  const F = (n) => `${Math.round(n || 0).toLocaleString('fr-FR').replace(/ | /g, ' ')} F`;
  const tsTxt = (t) => ts(t, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  function waText(p, s) {
    const L = [];
    const cap = (arr, n, fn) => { const out = arr.slice(0, n).map(fn); if (arr.length > n) out.push(`… et ${arr.length - n} autre(s)`); return out; };
    const days = perDay(s);
    const span = (new Date(s.until.replace(' ', 'T') + 'Z') - new Date(s.since.replace(' ', 'T') + 'Z')) / 86400000;
    const weekly = span > 5 || (span >= 2 && s.since.slice(11) === '00:00:00' && new Date(s.since.slice(0, 10) + 'T00:00:00Z').getUTCDay() === 1);
    L.push(`*POINT DE CAISSE${weekly ? ' DE LA SEMAINE' : ''} – FAB*${p.ref ? ` (${p.ref})` : ''}`);
    L.push(`${p.user_name || ''} · du ${tsTxt(s.since)} au ${tsTxt(s.until)}`);
    L.push('');
    L.push(`💵 *Espèces à remettre : ${F(s.expected_cash)}*`);
    if (p.declared_cash !== null && p.declared_cash !== undefined && p.declared_cash !== '') {
      const g = p.declared_cash - s.expected_cash;
      L.push(`Espèces comptées : ${F(p.declared_cash)}${g ? (g < 0 ? ` (il manque ${F(-g)})` : ` (${F(g)} en trop)`) : ' (caisse juste)'}`);
    }
    const mob = s.methods.filter((m) => m.method !== 'especes' && (m.in || m.out));
    if (mob.length) L.push(`📱 Mobile money : ${mob.map((m) => `${m.label} ${F(m.net)}`).join(' · ')}`);
    L.push(`Total encaissé : ${F(s.total_in)} · Sorties : ${F(s.total_out)}`);
    if (days.length > 1) { L.push('', '📅 *Jour par jour*'); days.forEach((r) => L.push(`• ${dayLabel(r.day)} : ${F(r.in)}${r.out ? ` (sorties ${F(r.out)})` : ''}`)); }
    const sl = s.sales_list || [];
    if (sl.length) {
      L.push('', `🛒 *Ventes en caisse (${sl.length}) : ${F(sl.reduce((a, x) => a + x.total, 0))}*`);
      L.push(...cap(sl, 25, (x) => `• ${x.qty} × ${x.label} – ${F(x.total)}${x.customer_name ? ` (${x.customer_name})` : ''}${x.status !== 'paye' ? ` – ${ST_SALE[x.status]}, reste ${F(x.total - x.paid_amount)}` : ''}`));
    }
    const r = s.sav_report;
    if (r && (r.items.length || r.totals.clients)) {
      const t = r.totals;
      L.push('', `🔧 *SERVICE APRÈS-VENTE* – ${t.clients} client(s) reçu(s), ${t.rendus} téléphone(s) rendu(s)`);
      r.days.filter((d) => d.recus || d.rendus).forEach((d) => L.push(`• ${d.jour} ${dmy(d.day)} : pièces ${F(d.part)} + M.O. ${F(d.labor)} = *${F(d.total)}* · ${d.clients} pers. reçue(s)`));
      L.push(`*TOTAL : pièces ${F(t.part)} + main d’œuvre ${F(t.labor)} = ${F(t.total)}*`);
      L.push('', '📋 *Détail des téléphones*');
      L.push(...cap(r.items, 30, (x) => {
        const pc = x.parts.map((m) => `${m.qty > 1 ? m.qty + ' × ' : ''}${m.label} (${m.origin === 'stock' ? 'stock' : 'acheté ailleurs' + (m.cost ? ' ' + F(m.cost) : '')})`).join(', ');
        const money = x.total ? ` · ${F(x.part_amount)} + ${F(x.labor_amount)} = ${F(x.total)}` : '';
        return `• ${dmy(x.received)} ${x.client}${x.phone ? ' (' + x.phone + ')' : ''} – ${x.device}${x.issue ? ' – ' + x.issue : ''} · ${x.tech || 'non assigné'} · ${x.status_label}${pc ? ' · pièces : ' + pc : ''}${money}${x.out_day ? ' · rendu le ' + dmy(x.out_day) : ''}`;
      }));
    }
    const si = r ? [] : s.sav_in || [], so = r ? [] : s.sav_out || [];
    if (si.length) { L.push('', `📥 *SAV déposés (${si.length})*`); L.push(...cap(si, 20, (x) => `• ${x.device} – ${x.client}${x.issue ? ` – ${x.issue}` : ''}${x.quote ? ` (prix ${F(x.quote)})` : ''}`)); }
    if (so.length) { L.push('', `📤 *SAV rendus (${so.length}) : ${F(so.reduce((a, x) => a + x.amount, 0))}*`); L.push(...cap(so, 20, (x) => `• ${x.device} – ${x.client} – ${x.repaired ? F(x.amount) : 'non réparé'}${x.method ? ` (${PAY[x.method] || (x.method === 'compte' ? 'compte partenaire' : x.method)})` : ''}`)); }
    const other = s.kinds.filter((k) => ['sale_pay', 'partner', 'order'].includes(k.kind) && k.amount);
    if (other.length) { L.push(''); other.forEach((k) => L.push(`${k.label} (${k.n}) : ${F(k.amount)}`)); }
    if (s.expenses.length || s.external.length) {
      L.push('', `🧾 *Dépenses : ${F(s.total_out)}*`);
      L.push(...cap(s.expenses, 15, (e) => `• ${e.label} – ${F(e.amount)}`));
      L.push(...s.external.map((x) => `• Pièce achetée : ${x.label} – ${F(x.amount)}`));
    }
    if ((s.corrections || []).length) { L.push('', '✏️ *Corrections apportées*'); s.corrections.forEach((c) => L.push(`• ${c.text}`)); }
    if (p.note) L.push('', `📝 ${p.note}`);
    return L.join('\n');
  }
  const waUrl = (num, text) => (num ? A.waLink(num, text) : '');
  const waBtn = (num, text, label = 'Envoyer sur WhatsApp') => (num
    ? `<a href="${waUrl(num, text)}" target="_blank" rel="noopener" class="h-10 px-4 rounded-md bg-[#22C55E] hover:bg-[#16A34A] text-white font-bold text-sm inline-flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">chat</span>${label}</a>`
    : '<span class="text-xs text-ink-500">Numéro WhatsApp de la patronne non renseigné.</span>');
  const xlsBtn = (href) => `<a href="${href}" download class="h-10 px-4 rounded-md border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 font-bold text-sm inline-flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">table_view</span>Télécharger en Excel</a>`;
  // Âge d'un point envoyé (jour d'envoi = 1er jour) ; rappel à partir du 6e jour
  const ageDays = (p) => Math.round((Date.parse(today() + 'T00:00:00Z') - Date.parse(String(p.created_at).slice(0, 10) + 'T00:00:00Z')) / 86400000);
  const overdue = (p) => p.status === 'envoye' && ageDays(p) >= 5;
  const ageTxt = (p) => { const n = ageDays(p); return n <= 0 ? 'envoyé aujourd’hui' : n === 1 ? 'envoyé hier' : `envoyé il y a ${n} jours`; };
  let JUST_SENT = null; // dernier point envoyé : bouton WhatsApp proposé

  // Détail d'un point (aperçu en direct ou point enregistré)
  // Opérations corrigeables affichées (id → ligne) ; fix = boutons « Corriger » visibles
  const FIX = { pay: {}, exp: {} };
  const fixBtn = (k, id) => `<button type="button" data-fix-${k}="${id}" class="shrink-0 h-8 px-2 rounded-md border border-ink-200 hover:border-cobalt hover:text-cobalt text-xs font-bold flex items-center gap-1" title="Corriger cette opération"><span class="material-symbols-outlined text-base">edit</span>Corriger</button>`;
  function summaryHtml(s, fix = false) {
    if (fix) { (s.payments || []).forEach((p) => { if (p.id) FIX.pay[p.id] = p; }); (s.expenses || []).forEach((e) => { if (e.id) FIX.exp[e.id] = e; }); }
    const canPay = (p) => fix && p.id && ['sale', 'sale_pay', 'sav'].includes(p.kind);
    const tile = (lbl, v, sub, cls = 'bg-white border border-ink-200') => `<div class="rounded-xl p-4 ${cls}"><div class="text-[11px] font-extrabold tracking-wider opacity-70">${lbl}</div><div class="text-2xl font-extrabold mt-1">${v}</div>${sub ? `<div class="text-xs mt-0.5 opacity-70">${sub}</div>` : ''}</div>`;
    const se = s.sales_entered || { n: 0, total: 0, due: 0 };
    return `
      ${fix ? `<div class="mb-3 rounded-xl border border-cobalt-100 bg-cobalt-50 px-3 py-2 flex flex-wrap items-center gap-2 text-sm"><span class="material-symbols-outlined text-cobalt">edit_note</span><span class="flex-1 min-w-[180px]">Une erreur (montant, mode de paiement, dépense, pièce « stock » achetée ailleurs) ? Corrigez-la ici : le point est recalculé.</span><button type="button" data-goto-fix class="h-9 px-3 rounded-md bg-cobalt text-white font-bold text-sm flex items-center gap-1"><span class="material-symbols-outlined text-base">edit</span>Corriger une opération</button></div>` : ''}
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        ${tile('ESPÈCES À REMETTRE', fmt(s.expected_cash), 'encaissé en espèces − sorties', 'bg-ink text-white')}
        ${tile('MOBILE MONEY REÇU', fmt(s.mobile), 'Wave, Orange, MTN, Moov')}
        ${tile('TOTAL ENCAISSÉ', fmt(s.total_in), `${s.payments.length} encaissement(s)`)}
        ${tile('SORTIES', fmt(s.total_out), 'dépenses + pièces achetées')}
      </div>
      <div class="mt-4 grid lg:grid-cols-2 gap-4">
        <div class="rounded-xl border border-ink-200 overflow-hidden">
          <div class="overflow-x-auto"><table class="w-full text-sm"><thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider"><tr><th class="text-left px-3 py-2">MODE</th><th class="text-right px-3 py-2">ENTRÉES</th><th class="text-right px-3 py-2">SORTIES</th><th class="text-right px-3 py-2">À REMETTRE</th></tr></thead>
          <tbody class="divide-y divide-ink-100">${s.methods.filter((m) => m.in || m.out || m.method === 'especes').map((m) => `<tr class="${m.method === 'especes' ? 'font-bold' : ''}"><td class="px-3 py-2">${esc(m.label)}</td><td class="px-3 py-2 text-right whitespace-nowrap">${fmt(m.in)}</td><td class="px-3 py-2 text-right whitespace-nowrap ${m.out ? 'text-red-600' : 'text-ink-400'}">${m.out ? '− ' + fmt(m.out) : '—'}</td><td class="px-3 py-2 text-right font-extrabold whitespace-nowrap">${fmt(m.net)}</td></tr>`).join('')}</tbody></table></div>
        </div>
        <div class="rounded-xl border border-ink-200 p-3 space-y-2">
          ${s.kinds.map((k) => `<div class="flex items-center gap-3 text-sm"><span class="w-8 h-8 rounded-lg bg-ink-50 grid place-items-center"><span class="material-symbols-outlined text-lg text-ink-600">${KIND_ICON[k.kind]}</span></span><span class="flex-1">${esc(k.label)} <span class="text-ink-400 text-xs">(${k.n})</span></span><b class="${k.amount ? '' : 'text-ink-400'}">${fmt(k.amount)}</b></div>`).join('')}
          <div class="pt-2 border-t border-ink-100 text-xs text-ink-500">Ventes saisies sur la période : <b class="text-ink">${se.n}</b> pour <b class="text-ink">${fmt(se.total)}</b>${se.due ? ` · dont <b class="text-bolt-700">${fmt(se.due)}</b> pas encore payés (acomptes / crédits)` : ''}</div>
        </div>
      </div>
      ${s.expenses.length || s.external.length ? `<div class="mt-4 rounded-xl border border-red-100 bg-red-50/40 p-3"><div class="text-xs font-extrabold text-red-700 tracking-wider mb-2">SORTIES D'ARGENT</div>
        <div class="divide-y divide-red-100 text-sm">${s.expenses.map((e) => `<div class="py-1.5 flex items-center gap-3"><span class="flex-1">${esc(e.label)} <span class="text-[11px] text-ink-500">· ${esc(PAY[e.method] || e.method)} · ${ts(e.at)}</span></span><b class="text-red-600">− ${fmt(e.amount)}</b>${fix && e.id ? fixBtn('exp', e.id) : ''}</div>`).join('')}
        ${s.external.map((x) => `<div class="py-1.5 flex gap-3"><span class="flex-1">Pièce achetée ailleurs : ${esc(x.label)} <span class="text-[11px] text-ink-500">· ${esc(x.supplier || '')}${x.ref ? ' · ' + esc(x.ref) : ''} · espèces</span></span><b class="text-red-600">− ${fmt(x.amount)}</b></div>`).join('')}</div></div>` : ''}
      ${savHtml(s, fix)}
      ${perDayHtml(s)}
      ${detailLists(s)}
      ${(s.corrections || []).length ? `<div class="mt-4 rounded-xl border border-cobalt-100 bg-cobalt-50 p-3 text-sm"><div class="text-xs font-extrabold text-cobalt tracking-wider mb-1 flex items-center gap-1"><span class="material-symbols-outlined text-base">edit_note</span>CORRECTIONS APPORTÉES APRÈS L'ENVOI</div>${s.corrections.map((c) => `<div class="py-1">• ${esc(c.text)} <span class="text-[11px] text-ink-500">(${esc(c.by)}, ${ts(c.at)})</span></div>`).join('')}</div>` : ''}
      <details class="mt-3" ${fix ? 'data-fix-list open' : ''}><summary class="cursor-pointer text-sm font-bold text-cobalt">${fix ? 'Voir et corriger' : 'Voir'} chaque encaissement (${s.payments.length})</summary>
        ${fix ? '<p class="mt-1 text-xs text-ink-500">Une erreur de montant ou de mode de paiement ? Cliquez sur « Corriger » à côté de l’opération : le point est recalculé.</p>' : ''}
        <div class="mt-2 rounded-xl border border-ink-200 divide-y divide-ink-100 text-sm max-h-80 overflow-y-auto">${s.payments.map((p) => `<div class="px-3 py-2 flex items-center gap-3"><span class="material-symbols-outlined text-lg text-ink-400">${KIND_ICON[p.kind] || 'paid'}</span><span class="flex-1 min-w-0"><span class="block truncate">${esc(p.label)}</span><span class="text-[11px] text-ink-500">${ts(p.at)} · ${esc(PAY[p.method] || p.method)}${p.ref ? ' · ' + esc(p.ref) : ''}</span></span><b>${fmt(p.amount)}</b>${canPay(p) ? fixBtn('pay', p.id) : ''}</div>`).join('') || '<div class="px-3 py-6 text-center text-ink-400">Aucun encaissement sur cette période.</div>'}</div></details>`;
  }

  // Fenêtre de correction d'une opération
  let AFTER_FIX = null; // rappel après correction (rafraîchir la page ou la fenêtre ouverte)
  function fixModal(type, item) {
    const isSav = type === 'pay' && item.kind === 'sav';
    const payOpts = (cur) => Object.entries(PAY).map(([k, v]) => `<label class="cursor-pointer"><input type="radio" name="method" value="${k}" class="peer sr-only" ${k === cur ? 'checked' : ''}><span class="inline-block rounded-full border border-ink-200 px-3 h-9 leading-9 text-sm font-bold peer-checked:bg-ink peer-checked:text-white">${v}</span></label>`).join('');
    const { box, close } = modal('Corriger une opération', 'edit', `<form id="fx-form" class="space-y-4">
      <div class="rounded-lg bg-ink-50 px-3 py-2 text-sm"><b>${esc(item.label)}</b><div class="text-xs text-ink-500">${ts(item.at)} · enregistré : ${fmt(item.amount)} · ${esc(PAY[item.method] || item.method)}</div></div>
      ${type === 'exp' ? `<div><label class="label">Objet</label><input name="label" class="field" value="${esc(item.label)}" maxlength="160"></div>` : ''}
      ${isSav ? `<div class="grid grid-cols-2 gap-3"><div><label class="label">Pièce</label><input name="part_amount" type="number" min="0" step="any" class="field" value="${item.part ?? ''}"></div><div><label class="label">Main d'œuvre</label><input name="labor_amount" type="number" min="0" step="any" class="field" value="${item.labor ?? ''}"></div></div>`
        : `<div><label class="label">Bon montant</label><input name="amount" type="number" min="1" step="any" required class="field text-lg font-extrabold" value="${item.amount}"></div>`}
      <div><div class="label">Bon mode de paiement</div><div class="flex flex-wrap gap-2">${payOpts(item.method)}</div></div>
      <div><label class="label">Motif de la correction *</label><input name="reason" required minlength="3" maxlength="200" class="field" placeholder="Ex. j'ai tapé 50 000 au lieu de 5 000"></div>
      <p class="text-xs text-ink-500">La correction est visible par la patronne (motif inclus) et le point en attente est recalculé.</p>
      <div class="flex gap-2"><button class="flex-1 h-11 rounded-md bg-cobalt hover:opacity-90 text-white font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">save</span>Enregistrer la correction</button>
        ${type === 'exp' ? '<button type="button" data-rm class="h-11 px-4 rounded-md border border-red-200 text-red-600 hover:bg-red-50 font-bold">Annuler la dépense</button>' : ''}</div>
    </form>`);
    const f = box.querySelector('#fx-form');
    const send = async (extra) => {
      if (f.reason.value.trim().length < 3) { f.reason.focus(); return toast('Indiquez le motif de la correction.', 'err'); }
      const body = { type: type === 'exp' ? 'expense' : 'payment', id: item.id, reason: f.reason.value, method: (f.querySelector('[name=method]:checked') || {}).value, ...extra };
      if (f.amount) body.amount = f.amount.value;
      if (f.label) body.label = f.label.value;
      if (f.part_amount) { body.part_amount = f.part_amount.value; body.labor_amount = f.labor_amount.value; }
      try {
        const r = await call('/api/admin/cash/fix', { method: 'POST', body });
        close(); toast(r.points.length ? `Corrigé ✓ — point ${r.points.join(', ')} mis à jour` : 'Corrigé ✓');
        if (AFTER_FIX) AFTER_FIX();
      } catch (e) { toast(e.message, 'err'); }
    };
    f.addEventListener('submit', (e) => { e.preventDefault(); send({}); });
    const rm = box.querySelector('[data-rm]');
    if (rm) rm.onclick = () => confirm('Annuler cette dépense ?') && send({ remove: true });
  }
  document.addEventListener('click', (e) => {
    const g = e.target.closest('[data-goto-fix]');
    if (g) {
      const scope = g.closest('.fixed') || page;
      const list = scope.querySelector('[data-fix-list]');
      const n = scope.querySelectorAll('[data-fix-pay],[data-fix-exp],[data-toext-cash]').length;
      if (!n) return toast(state.mode === 'last' && !g.closest('.fixed') ? 'Aucune opération depuis le dernier point : ouvrez le point concerné (« Détail ») ou choisissez « Hier » / « Cette semaine ».' : 'Aucune opération à corriger sur cette période.', 'err');
      if (list) { list.open = true; list.scrollIntoView({ behavior: 'smooth', block: 'start' }); }
      return;
    }
    const px = e.target.closest('[data-toext-cash]');
    if (px) {
      const { box, close } = modal('Pièce achetée ailleurs', 'storefront', `<form class="space-y-4">
        <div class="rounded-lg bg-ink-50 px-3 py-2 text-sm"><b>${esc(px.dataset.qty)} × ${esc(px.dataset.label)}</b><div class="text-xs text-ink-500">enregistrée « du stock » par erreur</div></div>
        <p class="text-sm text-ink-600">La pièce sera <b>remise dans le stock</b> et notée comme achetée dans un autre magasin. Le prix payé sort de la caisse et le point est recalculé.</p>
        <div class="grid grid-cols-2 gap-3"><div><label class="label">Prix payé (par pièce) *</label><input name="unit_cost" type="number" min="1" step="any" required class="field font-extrabold"></div>
          <div><label class="label">Magasin <span class="font-normal text-ink-400">(facultatif)</span></label><input name="supplier" class="field" placeholder="Ex. Boutique Ali, Adjamé"></div></div>
        <button class="w-full h-11 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">check</span>Corriger</button></form>`);
      box.querySelector('form').addEventListener('submit', async (ev) => {
        ev.preventDefault();
        const f = ev.target;
        try {
          const r = await call(`/api/admin/parts/moves/${px.dataset.toextCash}/external`, { method: 'POST', body: { unit_cost: f.unit_cost.value, supplier: f.supplier.value } });
          close(); toast(r.points.length ? `Corrigé ✓ — point ${r.points.join(', ')} mis à jour` : r.today ? 'Corrigé ✓ — le prix payé compte dans le point en cours' : 'Corrigé ✓ — pièce remise en stock');
          if (AFTER_FIX) AFTER_FIX();
        } catch (ex) { toast(ex.message, 'err'); }
      });
      return;
    }
    const b = e.target.closest('[data-fix-pay],[data-fix-exp]');
    if (!b) return;
    const type = b.dataset.fixPay ? 'pay' : 'exp';
    const item = FIX[type][b.dataset.fixPay || b.dataset.fixExp];
    if (item) fixModal(type, item);
  });

  function printPoint(p, s) {
    const w = window.open('', '_blank');
    if (!w) return toast('Autorisez les fenêtres pour imprimer.', 'err');
    w.document.write(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><title>Point de caisse ${esc(p.ref || '')}</title><link rel="stylesheet" href="/assets/css/tailwind.css"><style>details{display:block}details>div{max-height:none!important}@page{margin:12mm}</style></head>
      <body class="p-6 text-ink" style="font-family:system-ui,sans-serif"><div class="flex justify-between items-end border-b border-ink-200 pb-3 mb-4"><div><div class="text-xs font-bold tracking-widest text-ink-500">FAB – POINT DE CAISSE</div><h1 class="text-xl font-extrabold">${esc(p.user_name || '')} · ${esc(p.ref || 'aperçu')}</h1><div class="text-sm text-ink-600">Du ${ts(s.since)} au ${ts(s.until)}</div></div>
      <div class="text-right text-sm">${p.declared_cash !== null && p.declared_cash !== undefined ? `Espèces comptées : <b>${fmt(p.declared_cash)}</b><br>` : ''}${p.status === 'recu' ? `Reçu par ${esc(p.received_by)} : <b>${fmt(p.received_amount)}</b>` : ''}</div></div>
      ${summaryHtml(s).replace(/<details /g, '<details open ')}${p.note ? `<p class="mt-4 text-sm"><b>Note :</b> ${esc(p.note)}</p>` : ''}
      <div class="mt-10 grid grid-cols-2 gap-10 text-sm"><div class="border-t border-ink-400 pt-1">Signature vendeuse</div><div class="border-t border-ink-400 pt-1">Signature patronne</div></div>
      <script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
    w.document.close();
  }

  // Validation par la patronne
  function receiveModal(p, done) {
    const m = modal(`Valider le point de ${esc(p.user_name)}`, 'verified', `<form class="space-y-4">
      <div class="rounded-lg bg-ink-50 p-3 text-sm grid grid-cols-2 gap-2"><span>Espèces attendues</span><b class="text-right">${fmt(p.expected_cash)}</b>${p.declared_cash !== null ? `<span>Comptées par ${esc(p.user_name)}</span><b class="text-right">${fmt(p.declared_cash)}</b>` : ''}</div>
      <label class="block"><span class="text-sm font-bold">Montant que vous avez reçu (F CFA)</span><input name="amount" type="number" min="0" class="field mt-1 text-lg font-bold" value="${p.declared_cash ?? p.expected_cash}"></label>
      <div id="rc-gap" class="text-sm"></div>
      <label class="block"><span class="text-sm font-bold">Note (facultatif)</span><input name="note" class="field mt-1" maxlength="500" placeholder="Ex. : 2 000 F manquants, à retenir"></label>
      <button class="w-full h-11 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">verified</span>Point reçu</button></form>`);
    const f = m.box.querySelector('form');
    const upd = () => { $('#rc-gap').innerHTML = gapBadge((+f.amount.value || 0) - p.expected_cash); };
    f.amount.addEventListener('input', upd); upd();
    f.onsubmit = async (e) => {
      e.preventDefault();
      try { await call(`/api/admin/cash/points/${p.id}/receive`, { method: 'POST', body: { amount: f.amount.value, note: f.note.value } }); m.close(); toast('Point validé ✓'); done(); } catch (ex) { toast(ex.message, 'err'); }
    };
  }

  async function detailModal(id, done) {
    const p = await call(`/api/admin/cash/points/${id}`);
    const s = p.data;
    const gap = p.status === 'recu' ? p.received_amount - p.expected_cash : p.declared_cash !== null ? p.declared_cash - p.expected_cash : null;
    const m = modal(`Point de caisse ${esc(p.ref)}`, 'point_of_sale', `
      <div class="flex flex-wrap items-center gap-3 mb-4"><div class="flex-1 min-w-[200px]"><b>${esc(p.user_name)}</b><div class="text-xs text-ink-500">Du ${ts(s.since)} au ${ts(s.until)} · envoyé ${ts(p.created_at)}</div></div>${statusPill(p)}</div>
      ${summaryHtml(s, p.status !== 'recu')}
      <div class="mt-4 rounded-xl bg-ink-50 p-3 text-sm space-y-1">
        ${p.declared_cash !== null ? `<div class="flex justify-between"><span>Espèces comptées par ${esc(p.user_name)}</span><b>${fmt(p.declared_cash)}</b></div>` : ''}
        ${p.status === 'recu' ? `<div class="flex justify-between"><span>Reçu par ${esc(p.received_by)} · ${ts(p.received_at)}</span><b>${fmt(p.received_amount)}</b></div>` : ''}
        ${gap !== null ? `<div>${gapBadge(gap)}</div>` : ''}
        ${p.note ? `<div><b>Note :</b> ${esc(p.note)}</div>` : ''}${p.received_note ? `<div><b>Note de validation :</b> ${esc(p.received_note)}</div>` : ''}
      </div>
      <div class="mt-4 flex flex-wrap gap-2">
        <button data-print class="h-10 px-4 rounded-md border border-ink-200 hover:border-ink-400 font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">print</span>Imprimer</button>
        ${xlsBtn(`/api/admin/cash/points/${p.id}/report.xlsx`)}
        ${manager() ? '' : waBtn(p.owner_whatsapp, waText(p, s))}
        ${manager() && p.status !== 'recu' ? '<button data-ok class="h-10 px-4 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">verified</span>Point reçu</button>' : ''}
        ${manager() && p.status === 'recu' ? '<button data-undo class="h-10 px-4 rounded-md border border-ink-200 font-bold text-sm">Annuler la validation</button>' : ''}
        ${manager() || p.status !== 'recu' ? '<button data-del class="h-10 px-4 rounded-md text-red-600 hover:bg-red-50 font-bold text-sm ml-auto">Supprimer</button>' : ''}
      </div>`, true);
    const q = (s2) => m.box.querySelector(s2);
    AFTER_FIX = () => { done(); if (document.body.contains(m.box)) { m.close(); detailModal(id, done).catch(() => {}); } };
    q('[data-print]').onclick = () => printPoint(p, s);
    if (q('[data-ok]')) q('[data-ok]').onclick = () => { m.close(); receiveModal(p, done); };
    if (q('[data-undo]')) q('[data-undo]').onclick = async () => { try { await call(`/api/admin/cash/points/${p.id}/receive`, { method: 'POST', body: { undo: true } }); m.close(); done(); } catch (e) { toast(e.message, 'err'); } };
    if (q('[data-del]')) q('[data-del]').onclick = async () => { if (!confirm('Supprimer ce point de caisse ? Les ventes et dépenses ne sont pas touchées.')) return; try { await call(`/api/admin/cash/points/${p.id}`, { method: 'DELETE' }); m.close(); toast('Point supprimé'); done(); } catch (e) { toast(e.message, 'err'); } };
  }

  async function viewCash() {
    if (!A.me()) return;
    if (!['vendeur', 'admin', 'superadmin'].includes(role())) { location.hash = 'reparations'; return; }
    const me = A.me() || {};
    const list = await call('/api/admin/cash/points');
    if (manager() && !picked) { picked = true; const v = list.team.find((u) => u.role === 'vendeur'); if (v) state.user = String(v.id); }
    const qs = new URLSearchParams();
    if (range()) { qs.set('since', range()[0]); qs.set('until', range()[1]); }
    if (manager() && state.user !== '') qs.set('user', state.user);
    let sum = null, err = '';
    try { sum = await call(`/api/admin/cash/summary?${qs}`); } catch (e) { err = e.message; }
    const self = !manager() || state.user === '' || +state.user === (me.id || 0);
    const pending = list.points.filter((p) => p.status === 'envoye');
    const late = pending.filter(overdue);
    const who = (p) => (manager() ? `<b>${esc(p.user_name)}</b> · ` : '');
    const chip = (k, l) => `<button data-mode="${k}" class="rounded-full px-4 h-9 text-sm font-bold ${state.mode === k ? 'bg-ink text-white' : 'bg-white border border-ink-200 hover:border-ink-400'}">${l}</button>`;

    page.innerHTML = `
      <div class="flex flex-wrap items-end justify-between gap-3"><div><h2 class="text-2xl font-extrabold tracking-tight">Point de caisse</h2>
        <p class="text-sm text-ink-500">${manager() ? 'Les points envoyés par la boutique arrivent ici. Vous pouvez aussi regarder la caisse en direct.' : 'Faites le point de ce que vous avez encaissé et dépensé, puis envoyez-le à la patronne.'}</p></div></div>

      ${JUST_SENT ? `<div class="mt-4 rounded-2xl border-2 border-emerald-300 bg-emerald-50 p-4 flex flex-wrap items-center gap-3">
        <span class="material-symbols-outlined text-emerald-700 text-3xl">check_circle</span>
        <div class="flex-1 min-w-[200px]"><div class="font-extrabold">Point ${esc(JUST_SENT.p.ref)} envoyé à la patronne ✓</div><div class="text-xs text-ink-600">Il est dans son Super CRM. Vous pouvez aussi lui envoyer le détail sur WhatsApp.</div></div>
        ${waBtn(JUST_SENT.p.owner_whatsapp, waText(JUST_SENT.p, JUST_SENT.s))}
        ${xlsBtn(`/api/admin/cash/points/${JUST_SENT.p.id}/report.xlsx`)}
        <button type="button" id="js-close" class="material-symbols-outlined text-ink-400 hover:text-ink-700" title="Fermer">close</button></div>` : ''}
      ${manager() && sum ? `<form id="wa-num" class="mt-3 flex flex-wrap items-center gap-2 text-sm"><span class="material-symbols-outlined text-[#16A34A]">chat</span><span class="text-ink-600">Les points WhatsApp de la vendeuse arrivent sur :</span><input name="number" inputmode="tel" class="field !h-9 !w-44 text-sm" value="${esc(sum.owner_whatsapp || '')}" placeholder="07 00 00 00 00"><button class="h-9 px-3 rounded-md border border-ink-200 hover:border-ink-400 font-bold">Enregistrer</button></form>` : ''}
      ${late.length ? `<div class="mt-4 rounded-2xl border-2 border-red-300 bg-red-50 p-4 flex flex-wrap items-center gap-3">
        <span class="material-symbols-outlined text-red-600 text-3xl">notification_important</span>
        <div class="flex-1 min-w-[200px]"><div class="font-extrabold text-red-700">Rappel : ${late.length} point(s) envoyé(s) il y a plus de 5 jours ${manager() ? 'pas encore validé(s)' : 'que la patronne n’a pas encore validé(s)'}</div>
          <div class="text-xs text-ink-700">${manager() ? 'Chaque semaine un point doit être fait : validez-les avant le prochain point.' : 'Renvoyez-lui le point sur WhatsApp ou rappelez-le-lui avant de faire le point de la semaine.'}</div></div>
        ${late.map((p) => `<button data-see="${p.id}" class="h-9 px-3 rounded-md bg-white border border-red-300 text-red-700 text-sm font-bold">${esc(p.ref)}</button>`).join('')}</div>` : ''}
      ${!manager() && pending.length ? `<div class="mt-4 rounded-2xl border border-bolt-200 bg-bolt-50 p-4"><div class="font-extrabold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-bolt-700">hourglass_top</span>Mes points en attente de validation par la patronne</div>
        <div class="mt-2 divide-y divide-bolt-200">${pending.map((p) => `<div class="py-2 flex flex-wrap items-center gap-3 text-sm"><span class="flex-1 min-w-[180px]"><b>${esc(p.ref)}</b> · ${ts(p.since)} → ${ts(p.until)}<span class="block text-xs ${overdue(p) ? 'text-red-600 font-extrabold' : 'text-ink-500'}">${ageTxt(p)}${overdue(p) ? ' · rappel : toujours pas validé' : ''}</span></span><b>${fmt(p.declared_cash ?? p.expected_cash)}</b><button data-see="${p.id}" class="h-9 px-3 rounded-md bg-white border border-ink-200 font-bold flex items-center gap-1"><span class="material-symbols-outlined text-base text-cobalt">edit</span>Voir / corriger / renvoyer</button></div>`).join('')}</div></div>` : ''}
      ${manager() && pending.length ? `<div class="mt-4 grid md:grid-cols-2 xl:grid-cols-3 gap-3">${pending.slice().sort((a, b) => overdue(b) - overdue(a)).map((p) => { const g = p.declared_cash !== null ? p.declared_cash - p.expected_cash : null; const od = overdue(p); return `
        <div class="rounded-2xl border-2 ${od ? 'border-red-300 bg-red-50/60' : 'border-emerald-200 bg-emerald-50/50'} p-4"><div class="flex items-start gap-2"><span class="material-symbols-outlined ${od ? 'text-red-600' : 'text-emerald-700'}">${od ? 'notification_important' : 'point_of_sale'}</span><div class="flex-1 min-w-0"><b>${esc(p.user_name)}</b><div class="text-xs text-ink-500">${ts(p.since)} → ${ts(p.until)}</div><div class="text-xs font-bold ${od ? 'text-red-600' : 'text-ink-500'}">${ageTxt(p)}${od ? ' · rappel : à valider' : ''}</div></div>${statusPill(p)}</div>
          <div class="mt-3 grid grid-cols-2 gap-2 text-sm"><div><div class="text-[11px] font-bold text-ink-500">ESPÈCES À REMETTRE</div><div class="text-xl font-extrabold">${fmt(p.declared_cash ?? p.expected_cash)}</div></div><div><div class="text-[11px] font-bold text-ink-500">TOTAL ENCAISSÉ</div><div class="text-xl font-extrabold">${fmt(p.total_in)}</div></div></div>
          ${g !== null ? `<div class="mt-1 text-sm">${gapBadge(g)}</div>` : ''}${p.note ? `<div class="mt-1 text-xs text-ink-600">« ${esc(p.note)} »</div>` : ''}
          <div class="mt-3 flex gap-2"><button data-see="${p.id}" class="h-9 px-3 rounded-md border border-ink-200 bg-white text-sm font-bold">Détail</button><button data-ok="${p.id}" class="flex-1 h-9 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-extrabold flex items-center justify-center gap-1"><span class="material-symbols-outlined text-base">verified</span>Point reçu</button></div></div>`; }).join('')}</div>` : ''}

      ${card(`<div class="p-5">
        <div class="flex flex-wrap items-center gap-2">
          <h3 class="font-extrabold flex items-center gap-2 mr-2"><span class="material-symbols-outlined text-cobalt">calculate</span>${self ? 'Mon point' : 'Caisse en direct'}</h3>
          ${chip('last', sum && sum.last ? 'Depuis le dernier point' : 'Depuis ce matin')}${chip('yesterday', 'Hier')}${chip('today', 'Aujourd’hui')}${chip('week', 'Cette semaine')}${chip('lastweek', 'Semaine dernière')}${chip('custom', 'Autre période')}
          ${state.mode === 'custom' ? `<span class="flex items-center gap-1"><input type="date" id="cp-from" value="${state.from}" class="field !h-9 !w-auto text-sm"><span class="text-ink-400">→</span><input type="date" id="cp-to" value="${state.to}" class="field !h-9 !w-auto text-sm"></span>` : ''}
          ${manager() ? `<select id="cp-user" class="field !h-9 !w-auto text-sm sm:ml-auto"><option value="">Moi</option>${list.team.filter((u) => u.id !== me.id).map((u) => `<option value="${u.id}" ${String(u.id) === state.user ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select>` : ''}
        </div>
        ${err ? `<p class="mt-4 text-red-600 text-sm font-bold">${esc(err)}</p>` : `
        <p class="mt-2 text-sm text-ink-500">Du <b class="text-ink">${ts(sum.since)}</b> au <b class="text-ink">${ts(sum.until)}</b>${sum.last ? ` · dernier point ${esc(sum.last.ref)} ${sum.last.status === 'recu' ? '(reçu)' : '(à valider)'}` : ''}</p>
        ${sum.overlap.length ? `<p class="mt-2 text-xs font-bold text-bolt-700 flex items-center gap-1"><span class="material-symbols-outlined text-base">warning</span>Cette période recoupe un point déjà fait (${sum.overlap.map((o) => esc(o.ref)).join(', ')}).</p>` : ''}
        <div class="mt-3 flex flex-wrap gap-2">${xlsBtn(`/api/admin/cash/report.xlsx?${qs}`)}</div>
        <div class="mt-4">${summaryHtml(sum, true)}</div>
        ${self ? `<form id="cp-form" class="mt-5 rounded-2xl border-2 border-ink p-4 grid md:grid-cols-[1fr_1.4fr_auto] gap-3 items-end">
          <label class="block"><span class="text-sm font-bold">Espèces comptées dans la caisse</span><input name="declared" type="number" min="0" class="field mt-1 text-lg font-bold" placeholder="${sum.expected_cash}"><span id="cp-gap" class="block mt-1 text-sm min-h-[20px]"></span></label>
          <label class="block"><span class="text-sm font-bold">Note pour la patronne (facultatif)</span><input name="note" class="field mt-1" maxlength="500" placeholder="Ex. : un client paiera le reste samedi"><span class="block mt-1 text-sm min-h-[20px]"></span></label>
          <div><button class="h-11 px-5 rounded-md bg-bolt hover:bg-bolt-400 text-ink font-extrabold flex items-center gap-2 whitespace-nowrap"><span class="material-symbols-outlined">send</span>${manager() ? 'Enregistrer le point' : 'Envoyer le point'}</button><span class="block mt-1 min-h-[20px]"></span></div>
        </form>` : `<div class="mt-4 flex justify-end"><button id="cp-print" class="h-10 px-4 rounded-md border border-ink-200 hover:border-ink-400 font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">print</span>Imprimer</button></div>`}`}
      </div>`, 'mt-4')}

      ${card(`<div class="p-5"><h3 class="font-extrabold flex items-center gap-2 mb-3"><span class="material-symbols-outlined text-cobalt">history</span>${manager() ? 'Tous les points' : 'Mes points'}</h3>
        ${list.points.length ? `<div class="overflow-x-auto"><table class="w-full text-sm min-w-[680px]"><thead class="text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="py-2 pr-2">POINT</th><th class="py-2 px-2">PÉRIODE</th><th class="py-2 px-2 text-right">ENCAISSÉ</th><th class="py-2 px-2 text-right">ESPÈCES ATTENDUES</th><th class="py-2 px-2 text-right">REMIS / COMPTÉ</th><th class="py-2 px-2">ÉCART</th><th class="py-2 pl-2">STATUT</th></tr></thead>
          <tbody class="divide-y divide-ink-100">${list.points.map((p) => { const got = p.status === 'recu' ? p.received_amount : p.declared_cash; return `<tr data-see="${p.id}" class="cursor-pointer hover:bg-ink-50">
            <td class="py-2.5 pr-2">${who(p)}<span class="text-xs text-ink-500">${esc(p.ref)}</span></td><td class="py-2.5 px-2 text-xs">${ts(p.since)} →<br>${ts(p.until)}</td>
            <td class="py-2.5 px-2 text-right">${fmt(p.total_in)}</td><td class="py-2.5 px-2 text-right font-bold">${fmt(p.expected_cash)}</td><td class="py-2.5 px-2 text-right">${got === null ? '—' : fmt(got)}</td>
            <td class="py-2.5 px-2 text-xs">${got === null ? '' : gapBadge(got - p.expected_cash)}</td><td class="py-2.5 pl-2">${statusPill(p)}</td></tr>`; }).join('')}</tbody></table></div>`
          : '<p class="text-sm text-ink-400 py-6 text-center">Aucun point pour l’instant.</p>'}</div>`, 'mt-4')}`;

    const reload = () => { viewCash(); A.refreshBadge(); };
    AFTER_FIX = () => viewCash();
    page.querySelectorAll('[data-mode]').forEach((b) => b.addEventListener('click', () => { state.mode = b.dataset.mode; viewCash(); }));
    ['#cp-from', '#cp-to'].forEach((s) => { const el = $(s); if (el) el.addEventListener('change', () => { const f = $('#cp-from').value, t = $('#cp-to').value; if (f && t && t >= f) { state.from = f; state.to = t; viewCash(); } }); });
    if ($('#cp-user')) $('#cp-user').addEventListener('change', (e) => { state.user = e.target.value; viewCash(); });
    page.querySelectorAll('[data-see]').forEach((el) => el.addEventListener('click', () => detailModal(el.dataset.see, reload).catch((e) => toast(e.message, 'err'))));
    page.querySelectorAll('button[data-ok]').forEach((b) => b.addEventListener('click', () => receiveModal(list.points.find((p) => String(p.id) === b.dataset.ok), reload)));
    if ($('#cp-print')) $('#cp-print').onclick = () => printPoint({ user_name: (list.team.find((u) => String(u.id) === state.user) || {}).name || '' }, sum);
    if (JUST_SENT && !JUST_SENT.shown) { JUST_SENT.shown = true; window.scrollTo({ top: 0, behavior: 'smooth' }); const mainEl = page.closest('main'); if (mainEl) mainEl.scrollTo({ top: 0, behavior: 'smooth' }); }
    if ($('#js-close')) $('#js-close').onclick = () => { JUST_SENT = null; viewCash(); };
    const wf = $('#wa-num');
    if (wf) wf.onsubmit = async (e) => { e.preventDefault(); try { await call('/api/admin/cash/whatsapp', { method: 'POST', body: { number: wf.number.value } }); toast('Numéro enregistré ✓'); viewCash(); } catch (ex) { toast(ex.message, 'err'); } };
    const f = $('#cp-form');
    if (f && sum) {
      const upd = () => { $('#cp-gap').innerHTML = f.declared.value === '' ? '' : gapBadge((+f.declared.value || 0) - sum.expected_cash); };
      f.declared.addEventListener('input', upd);
      f.onsubmit = async (e) => {
        e.preventDefault();
        if (!sum.total_in && !sum.total_out && !confirm('Aucun encaissement ni dépense sur cette période. Envoyer quand même ?')) return;
        const body = { declared_cash: f.declared.value, note: f.note.value };
        if (range()) { body.since = range()[0]; body.until = range()[1]; }
        try {
          let r;
          try { r = await call('/api/admin/cash/points', { method: 'POST', body }); }
          catch (ex) { if (ex.status !== 409) throw ex; if (!confirm(ex.message)) return; r = await call('/api/admin/cash/points', { method: 'POST', body: { ...body, force: true } }); }
          if (!manager()) { try { const pt = await call(`/api/admin/cash/points/${r.id}`); JUST_SENT = { p: pt, s: pt.data }; } catch { /* */ } }
          state.mode = 'last';
          toast(manager() ? 'Point enregistré ✓' : 'Point envoyé à la patronne ✓'); reload();
        } catch (ex) { toast(ex.message, 'err'); }
      };
    }
  }

  routes['points-caisse'] = ['Point de caisse', viewCash];

  // ---------- Suivi SAV & encaissements (vue distincte du point de caisse) ----------
  async function viewSavTracking() {
    if (!A.me() || role() === 'reparateur') { location.hash = 'reparations'; return; }
    const from = monday(today()), to = today();
    const qs = new URLSearchParams({ since: from, until: to });
    let s;
    try { s = await call('/api/admin/cash/summary?' + qs); }
    catch (e) { page.innerHTML = '<p class="text-red-600 font-bold">' + esc(e.message) + '</p>'; return; }
    const r = s.sav_report || { days: [], items: [], totals: {} };
    const money = (n) => fmt(Number(n) || 0);
    const rows = r.items.filter(x => x.out_in).map(x => {
      const external = (x.parts || []).filter(p => p.origin === 'ailleurs').reduce((a,p) => a + (Number(p.cost)||0), 0);
      const stock = (x.parts || []).filter(p => p.origin === 'stock').map(p => p.label).join(', ');
      const elsewhere = (x.parts || []).filter(p => p.origin === 'ailleurs').map(p => p.label).join(', ');
      const net = (Number(x.total)||0) - external;
      return { ...x, external, net, stock, elsewhere };
    });
    const sum = k => rows.reduce((a,x) => a + (Number(x[k])||0),0);
    page.innerHTML = `
      <div class="flex flex-wrap items-end justify-between gap-3"><div><h2 class="text-2xl font-extrabold">Suivi SAV & encaissements</h2>
      <p class="text-sm text-ink-500">Semaine du ${dmy(from)} au ${dmy(to)} · Vue complémentaire, sans modifier le point de caisse.</p></div>
      <button id="sav-track-refresh" class="h-10 px-4 rounded-md border border-ink-200 font-bold">Actualiser</button></div>
      <div class="grid sm:grid-cols-2 lg:grid-cols-4 gap-3 mt-4">
        ${[['Clients réglés',rows.length],['Total encaissé',money(sum('total'))],['Achats externes',money(sum('external'))],['Reste après achats',money(sum('net'))]].map(([l,v])=>`<div class="rounded-xl border border-ink-200 bg-white p-4"><div class="text-xs font-bold text-ink-500">${l}</div><div class="text-xl font-extrabold mt-1">${v}</div></div>`).join('')}
      </div>
      <div class="mt-4 rounded-xl border border-ink-200 overflow-hidden"><div class="p-3 font-extrabold">Détail des réparations rendues</div>
      <div class="overflow-x-auto"><table class="w-full min-w-[850px] text-sm"><thead class="bg-ink-50 text-left text-xs text-ink-500"><tr>
      <th class="p-3">Date</th><th class="p-3">Réf. / Client</th><th class="p-3">Pièce / provenance</th><th class="p-3 text-right">Pièce facturée</th><th class="p-3 text-right">Main-d’œuvre</th><th class="p-3 text-right">Payé client</th><th class="p-3 text-right">Achat externe</th><th class="p-3 text-right">Reste FAB</th></tr></thead>
      <tbody class="divide-y divide-ink-100">${rows.map(x=>`<tr><td class="p-3 whitespace-nowrap">${dmy(x.out_day)}</td><td class="p-3"><b>${esc(x.ref)}</b><br>${esc(x.client||'')}</td>
      <td class="p-3">${x.stock ? '<span class="text-cobalt">Stock :</span> '+esc(x.stock)+'<br>' : ''}${x.elsewhere ? '<span class="text-bolt-700">Ailleurs :</span> '+esc(x.elsewhere) : '—'}</td>
      <td class="p-3 text-right">${money(x.part_amount)}</td><td class="p-3 text-right">${money(x.labor_amount)}</td><td class="p-3 text-right font-bold">${money(x.total)}</td><td class="p-3 text-right">${money(x.external)}</td><td class="p-3 text-right font-extrabold">${money(x.net)}</td></tr>`).join('') || '<tr><td colspan="8" class="p-6 text-center text-ink-400">Aucune réparation rendue cette semaine.</td></tr>'}</tbody>
      <tfoot class="bg-ink-50 font-extrabold"><tr><td class="p-3" colspan="5">TOTAL</td><td class="p-3 text-right">${money(sum('total'))}</td><td class="p-3 text-right">${money(sum('external'))}</td><td class="p-3 text-right">${money(sum('net'))}</td></tr></tfoot></table></div></div>
      <p class="text-xs text-ink-500 mt-3">Le « reste FAB » est calculé comme montant payé par le client moins les achats de pièces enregistrés comme « achetés ailleurs ». Les pièces issues du stock ne sont pas déduites ici. Les achats externes doivent être correctement enregistrés dans le suivi des pièces.</p>`;
    $('#sav-track-refresh').onclick = viewSavTracking;
  }
  routes['suivi-sav'] = ['Suivi SAV & encaissements', viewSavTracking];

})();
