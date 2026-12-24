/* Tableau de bord de la patronne : CA par activité, bénéfice, dépenses, évolution, classements,
   équipe, points à surveiller et journal d'activité (à la place des notifications WhatsApp). */
(function () {
  const A = window.FABA;
  if (!A) return;
  const { call, card, esc, fmt, $, page, date, routes, pill } = A;
  const today = () => new Date().toISOString().slice(0, 10);
  const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const monday = (d) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  const dfr = (d, o = { day: 'numeric', month: 'short' }) => new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', ...o });
  const short = (n) => { const a = Math.abs(n); return a >= 1e6 ? `${(n / 1e6).toLocaleString('fr-FR', { maximumFractionDigits: 1 })} M` : a >= 1e3 ? `${Math.round(n / 1e3).toLocaleString('fr-FR')} k` : String(Math.round(n)); };
  // Activités : couleurs catégorielles (ordre fixe, palette validée) + libellés
  const STREAMS = [
    ['sav', 'SAV particuliers', '#257de0', 'build'],
    ['partner', 'SAV partenaires', '#f47230', 'handshake'],
    ['shop', 'Ventes boutique', '#00b894', 'point_of_sale'],
    ['site', 'Ventes site', '#f2a600', 'language'],
  ];
  const EXP = { pieces: 'Achat de pièces', transport: 'Transport / livraison', loyer: 'Loyer', electricite: 'Électricité / internet', salaires: 'Salaires / primes', fournitures: 'Fournitures', marketing: 'Publicité', divers: 'Divers' };
  const ACT_ICON = { sav_in: 'person_add', sav_out: 'assignment_turned_in', partner_in: 'domain_add', partner_out: 'assignment_turned_in', partner_new: 'handshake', statement: 'receipt_long', statement_paid: 'paid', sale: 'point_of_sale', sale_pay: 'paid', sale_del: 'delete', expense: 'payments', expense_del: 'delete', part_in: 'login', part_out: 'output', part_external: 'storefront', part_adjust: 'rule', part_return: 'undo', part_new: 'memory', login: 'login', repair_status: 'sync', cash_point: 'point_of_sale', cash_point_ok: 'verified', cash_point_undo: 'undo', cash_point_del: 'delete', order_handover: 'shopping_bag', hors_zone: 'wrong_location', zone: 'share_location', supplier_read: 'document_scanner', supplier_apply: 'price_change' };
  let range = null;

  const delta = (cur, prev) => {
    if (!prev && !cur) return '<span class="text-ink-400 text-xs font-bold">—</span>';
    if (!prev) return '<span class="text-xs font-bold text-ink-500">nouveau</span>';
    const p = Math.round(((cur - prev) / Math.abs(prev)) * 100);
    const up = p >= 0;
    return `<span class="inline-flex items-center gap-0.5 whitespace-nowrap shrink-0 text-xs font-extrabold ${up ? 'text-emerald-600' : 'text-red-600'}"><span class="material-symbols-outlined text-base">${up ? 'trending_up' : 'trending_down'}</span>${up ? '+' : ''}${p} %</span>`;
  };

  // Barres empilées par semaine (SVG) + infobulle au survol
  function weeklyChart(weeks) {
    const W = 760, H = 260, L = 46, R = 8, T = 12, B = 30;
    const max = Math.max(1, ...weeks.map((w) => w.ca));
    const step = Math.pow(10, Math.floor(Math.log10(max)));
    const top = Math.ceil(max / step) * step;
    const y = (v) => T + (H - T - B) * (1 - v / top);
    const bw = (W - L - R) / weeks.length;
    const barW = Math.min(38, bw * 0.62);
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="w-full h-auto" role="img" aria-label="Chiffre d'affaires par semaine">`;
    for (let i = 0; i <= 4; i++) {
      const v = (top / 4) * i, yy = y(v);
      svg += `<line x1="${L}" x2="${W - R}" y1="${yy}" y2="${yy}" stroke="#E4E4E9" stroke-width="1"/><text x="${L - 6}" y="${yy + 4}" text-anchor="end" font-size="10" fill="#8A8A96">${short(v)}</text>`;
    }
    weeks.forEach((w, i) => {
      const x = L + i * bw + (bw - barW) / 2;
      let base = y(0);
      const segs = STREAMS.map(([k, , c]) => [w.streams[k], c]).filter(([v]) => v > 0);
      segs.forEach(([v, c], j) => {
        const h = Math.max(1, (H - T - B) * (v / top) - (j ? 2 : 0));
        const yy = base - h - (j ? 2 : 0);
        const isTop = j === segs.length - 1, r = Math.min(4, h / 2, barW / 2);
        svg += isTop
          ? `<path d="M${x},${base - (j ? 2 : 0)} V${yy + r} Q${x},${yy} ${x + r},${yy} H${x + barW - r} Q${x + barW},${yy} ${x + barW},${yy + r} V${base - (j ? 2 : 0)} Z" fill="${c}"/>`
          : `<rect x="${x}" y="${yy}" width="${barW}" height="${h}" fill="${c}"/>`;
        base = yy;
      });
      const lbl = i % (weeks.length > 8 ? 2 : 1) === 0 || i === weeks.length - 1;
      if (lbl) svg += `<text x="${x + barW / 2}" y="${H - 10}" text-anchor="middle" font-size="10" fill="${i === weeks.length - 1 ? '#0B0B0F' : '#8A8A96'}" font-weight="${i === weeks.length - 1 ? 700 : 400}">${dfr(w.start)}</text>`;
      svg += `<rect data-wi="${i}" x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" style="cursor:pointer"/>`;
    });
    return svg + `<line x1="${L}" x2="${W - R}" y1="${y(0)}" y2="${y(0)}" stroke="#C4C4CC"/></svg>`;
  }
  function dailyChart(daily) {
    const W = 760, H = 150, L = 46, R = 8, T = 10, B = 24;
    const max = Math.max(1, ...daily.map((d) => d.ca));
    const y = (v) => T + (H - T - B) * (1 - v / max);
    const bw = (W - L - R) / daily.length, barW = Math.min(26, bw - 2);
    let svg = `<svg viewBox="0 0 ${W} ${H}" class="w-full h-auto" role="img" aria-label="Chiffre d'affaires par jour">`;
    [0, max / 2, max].forEach((v) => { svg += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="#E4E4E9"/><text x="${L - 6}" y="${y(v) + 4}" text-anchor="end" font-size="10" fill="#8A8A96">${short(v)}</text>`; });
    daily.forEach((d, i) => {
      const x = L + i * bw + (bw - barW) / 2, h = (H - T - B) * (d.ca / max);
      if (d.ca > 0) { const r = Math.min(4, h / 2); svg += `<path d="M${x},${y(0)} V${y(0) - h + r} Q${x},${y(0) - h} ${x + r},${y(0) - h} H${x + barW - r} Q${x + barW},${y(0) - h} ${x + barW},${y(0) - h + r} V${y(0)} Z" fill="#257de0"/>`; }
      if (daily.length <= 14 || i % Math.ceil(daily.length / 10) === 0) svg += `<text x="${x + barW / 2}" y="${H - 8}" text-anchor="middle" font-size="10" fill="#8A8A96">${daily.length <= 7 ? dfr(d.day, { weekday: 'short' }) : dfr(d.day, { day: 'numeric' })}</text>`;
      svg += `<rect data-di="${i}" x="${L + i * bw}" y="${T}" width="${bw}" height="${H - T - B}" fill="transparent" style="cursor:pointer"/>`;
    });
    return svg + '</svg>';
  }
  // Classement en barres horizontales (une seule teinte)
  function ranked(title, icon, rows, valueOf, labelOf, fmtv, empty, extra = () => '') {
    const max = Math.max(1, ...rows.map(valueOf));
    return card(`<div class="p-5"><h3 class="font-extrabold flex items-center gap-2 mb-4"><span class="material-symbols-outlined text-cobalt">${icon}</span>${title}</h3>
      ${rows.length ? `<ol class="space-y-3">${rows.map((r, i) => `<li><div class="flex items-baseline justify-between gap-3 text-sm"><span class="truncate"><b class="text-ink-400 mr-1.5">${i + 1}</b>${esc(labelOf(r))}${extra(r)}</span><b class="whitespace-nowrap">${fmtv(r)}</b></div>
        <div class="mt-1 h-2 rounded-full bg-ink-100 overflow-hidden"><div class="h-full rounded-full bg-[#257de0]" style="width:${Math.max(3, Math.round((valueOf(r) / max) * 100))}%"></div></div></li>`).join('')}</ol>`
        : `<p class="text-sm text-ink-400 py-6 text-center">${empty}</p>`}</div>`);
  }

  async function viewBoard() {
    const role = (A.me() || {}).role;
    if (role === 'vendeur' || role === 'reparateur') { location.hash = 'reparations'; return; }
    const wk = monday(today());
    const [from, to] = range || [wk, addDays(wk, 6)];
    const d = await call(`/api/admin/report?from=${from}&to=${to}`);
    const c = d.cur, p = d.prev;
    const me = A.me() || {};
    const hour = new Date().getHours();
    const presets = [['Aujourd’hui', today(), today()], ['Cette semaine', wk, addDays(wk, 6)], ['Semaine dernière', addDays(wk, -7), addDays(wk, -1)], ['Ce mois', today().slice(0, 8) + '01', today()],
      ['Mois dernier', (() => { const x = new Date(`${today().slice(0, 8)}01T00:00:00Z`); x.setUTCMonth(x.getUTCMonth() - 1); return x.toISOString().slice(0, 10); })(), addDays(today().slice(0, 8) + '01', -1)]];
    const label = from === to ? dfr(from, { weekday: 'long', day: 'numeric', month: 'long' }) : `du ${dfr(from, { day: 'numeric', month: 'long' })} au ${dfr(to, { day: 'numeric', month: 'long', year: 'numeric' })}`;
    const share = STREAMS.map(([k, l, col]) => ({ k, l, col, v: c.streams[k] })).filter((s) => s.v > 0);
    const w = d.watch;
    const alerts = [
      w.cash_overdue && w.cash_overdue.n ? ['notification_important', `Rappel : ${w.cash_overdue.n} point(s) de caisse en attente depuis plus de 5 jours (${fmt(w.cash_overdue.amount)}) — à valider avant le point de la semaine`, '#points-caisse', 'bg-red-50 text-red-700 border-red-300 font-extrabold'] : null,
      w.cash_pending && w.cash_pending.n ? ['point_of_sale', `${w.cash_pending.n} point(s) de caisse à valider : ${fmt(w.cash_pending.amount)} à recevoir`, '#points-caisse', 'bg-emerald-50 text-emerald-800 border-emerald-200'] : null,
      w.ready ? ['inventory', `${w.ready} téléphone(s) prêt(s) à récupérer`, '#reparations', 'bg-emerald-50 text-emerald-800 border-emerald-200'] : null,
      w.stuck.length ? ['schedule', `${w.stuck.length} téléphone(s) à l’atelier depuis plus de 7 jours`, '#reparations', 'bg-bolt-50 text-bolt-700 border-bolt-200'] : null,
      w.low_parts.length ? ['warning', `${w.low_parts.length} pièce(s) en stock à risque`, '#stock', 'bg-red-50 text-red-700 border-red-200'] : null,
      w.partner_unpaid.length ? ['account_balance_wallet', `${w.partner_unpaid.length} point(s) partenaire non payé(s) : ${fmt(w.partner_unpaid.reduce((a, s) => a + s.total, 0))}`, '#partenaires', 'bg-red-50 text-red-700 border-red-200'] : null,
      w.partner_unbilled.n ? ['pending_actions', `${w.partner_unbilled.n} réparation(s) partenaire à facturer : ${fmt(w.partner_unbilled.amount)}`, '#partenaires', 'bg-violet-50 text-violet-700 border-violet-200'] : null,
      w.sales_due.n ? ['schedule', `${w.sales_due.n} vente(s) avec un reste à encaisser : ${fmt(w.sales_due.amount)}`, '#caisse', 'bg-bolt-50 text-bolt-700 border-bolt-200'] : null,
      w.orders_pending ? ['receipt_long', `${w.orders_pending} commande(s) du site en cours`, '#commandes', 'bg-cobalt-50 text-cobalt border-cobalt-100'] : null,
      w.deposits_to_check ? ['water_drop', `${w.deposits_to_check} acompte(s) Wave à vérifier`, '#commandes', 'bg-bolt-50 text-bolt-700 border-bolt-200'] : null,
      w.low_products ? ['inventory_2', `${w.low_products} produit(s) du site presque épuisé(s)`, '#produits', 'bg-ink-50 text-ink-700 border-ink-200'] : null,
    ].filter(Boolean);
    const tile = (icon, lbl, v, cur, prev, tone, sub = '') => `<div class="bg-white border border-ink-200 rounded-2xl p-5">
      <div class="flex items-center justify-between"><span class="text-xs font-bold text-ink-500">${lbl}</span><span class="w-9 h-9 rounded-lg ${tone} grid place-items-center"><span class="material-symbols-outlined text-xl">${icon}</span></span></div>
      <div class="text-2xl font-extrabold mt-2 tracking-tight">${v}</div><div class="mt-1 flex items-center gap-2">${delta(cur, prev)}<span class="text-[11px] text-ink-400">${sub || 'vs période précédente'}</span></div></div>`;
    const streamCard = ([k, lbl, col, icon], lines, href) => `<a href="${href}" class="bg-white border border-ink-200 rounded-2xl p-5 hover:shadow-card transition block">
      <div class="flex items-center gap-2"><span class="w-3 h-3 rounded-sm" style="background:${col}"></span><span class="text-sm font-extrabold">${lbl}</span><span class="material-symbols-outlined text-ink-300 ml-auto">${icon}</span></div>
      <div class="text-2xl font-extrabold mt-3">${fmt(c.streams[k])}</div><div class="mt-0.5">${delta(c.streams[k], p.streams[k])}</div>
      <div class="mt-3 pt-3 border-t border-ink-100 space-y-1 text-xs text-ink-600">${lines.map(([a, b]) => `<div class="flex justify-between gap-2"><span>${a}</span><b class="text-ink">${b}</b></div>`).join('')}</div></a>`;

    page.innerHTML = `
      <div class="flex flex-wrap items-end justify-between gap-4">
        <div><div class="text-sm text-ink-500">${hour < 12 ? 'Bonjour' : hour < 18 ? 'Bon après-midi' : 'Bonsoir'}${me.name && !me.root ? ' ' + esc(me.name.split(' ')[0]) : ''} 👋</div>
          <h2 class="text-2xl font-extrabold tracking-tight">Le point ${from === to ? 'du ' : ''}${esc(label)}</h2></div>
        <div class="flex gap-2 no-print">
          <a href="#import-excel" class="h-10 px-4 rounded-md border border-ink-200 hover:border-ink-400 font-bold text-sm flex items-center gap-1.5" title="Importer les ventes de votre fichier Excel"><span class="material-symbols-outlined text-lg">upload_file</span>Importer</a>
          <a href="/api/admin/report/export.csv?from=${from}&to=${to}" class="h-10 px-4 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">table_view</span>Exporter</a>
          <button id="db-print" class="h-10 px-4 rounded-md border border-ink-200 hover:border-ink-400 font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">print</span>Imprimer / PDF</button>
        </div>
      </div>
      <div class="mt-4 flex flex-wrap items-center gap-2 no-print">
        ${presets.map(([l, f, t]) => `<button data-pf="${f}" data-pt="${t}" class="rounded-full px-4 h-9 text-sm font-bold ${f === from && t === to ? 'bg-ink text-white' : 'bg-white border border-ink-200 hover:border-ink-400'}">${l}</button>`).join('')}
        <span class="flex items-center gap-1 w-full sm:w-auto sm:ml-auto"><button data-shift="-1" class="w-9 h-9 rounded-md border border-ink-200 bg-white material-symbols-outlined" title="Période précédente">chevron_left</button><input type="date" id="db-from" value="${from}" class="field !h-9 !w-auto flex-1 min-w-0 text-sm"><span class="text-ink-400">→</span><input type="date" id="db-to" value="${to}" class="field !h-9 !w-auto flex-1 min-w-0 text-sm"><button data-shift="1" class="w-9 h-9 rounded-md border border-ink-200 bg-white material-symbols-outlined" title="Période suivante">chevron_right</button></span>
      </div>

      <div class="mt-5 grid xl:grid-cols-[1.35fr_1fr] gap-4 [&>*]:min-w-0">
        <div class="rounded-2xl bg-ink text-white p-6 relative overflow-hidden">
          <div class="absolute -right-10 -top-10 w-48 h-48 rounded-full bg-bolt/10"></div>
          <div class="text-xs font-extrabold tracking-widest text-bolt">CHIFFRE D'AFFAIRES</div>
          <div class="mt-2 flex flex-wrap items-end gap-3"><div class="text-4xl md:text-5xl font-extrabold tracking-tight">${fmt(c.ca)}</div><div class="pb-1.5">${delta(c.ca, p.ca).replace('text-emerald-600', 'text-emerald-400').replace('text-red-600', 'text-red-400')} <span class="text-xs text-ink-400">vs ${fmt(p.ca)}</span></div></div>
          <div class="mt-5 flex h-3 rounded-full overflow-hidden gap-[2px] bg-ink-700">${share.map((s) => `<div style="width:${(s.v / c.ca) * 100}%;background:${s.col}" title="${esc(s.l)} : ${fmt(s.v)}"></div>`).join('')}</div>
          <div class="mt-4 grid sm:grid-cols-2 gap-x-6 gap-y-2">${STREAMS.map(([k, l, col]) => `<div class="flex items-center gap-2 text-sm"><span class="w-2.5 h-2.5 rounded-sm shrink-0" style="background:${col}"></span><span class="text-ink-300 flex-1 truncate">${l}</span><b>${fmt(c.streams[k])}</b><span class="text-[11px] text-ink-400 w-9 text-right">${c.ca ? Math.round((c.streams[k] / c.ca) * 100) : 0}%</span></div>`).join('')}</div>
        </div>
        <div class="grid grid-cols-2 gap-4 content-start">
          <div class="col-span-2 rounded-2xl bg-emerald-600 text-white p-6 relative overflow-hidden">
            <div class="absolute -right-8 -bottom-10 w-40 h-40 rounded-full bg-white/10"></div>
            <div class="flex items-center justify-between"><div class="text-xs font-extrabold tracking-widest text-emerald-100">BÉNÉFICE · CE QUE VOUS GAGNEZ</div><span class="material-symbols-outlined text-3xl text-emerald-100">savings</span></div>
            <div class="mt-2 flex flex-wrap items-end gap-3"><div class="text-4xl md:text-5xl font-extrabold tracking-tight">${fmt(c.gross)}</div><div class="pb-1.5">${delta(c.gross, p.gross).replace('text-emerald-600', 'text-white').replace('text-red-600', 'text-red-100')} <span class="text-xs text-emerald-100">vs ${fmt(p.gross)}</span></div></div>
            <p class="mt-2 text-sm text-emerald-50">Ventes ${fmt(c.ca)} − prix d’achat des articles et des pièces ${fmt(c.ca - c.gross)}${c.ca ? ` · marge ${Math.round((c.gross / c.ca) * 100)} %` : ''}</p>
            ${(c.shop.no_cost || 0) + (c.site.missing_cost || 0) ? `<p class="relative mt-3 text-xs font-bold bg-white/15 rounded-lg px-3 py-2">⚠ ${(c.shop.no_cost || 0) + (c.site.missing_cost || 0)} article(s) vendu(s) sans prix d’achat : le bénéfice réel est plus bas. <a href="#fournisseurs" class="underline">Renseigner les prix d’achat</a></p>` : ''}
          </div>
          ${tile('payments', 'DÉPENSES', fmt(c.expenses), c.expenses, p.expenses, 'bg-red-50 text-red-600', c.expenses_count ? `${c.expenses_count} dépense(s) : loyer, transport, salaires…` : 'aucune dépense saisie')}
          <div class="bg-white border border-ink-200 rounded-2xl p-5">
            <div class="flex items-center justify-between"><span class="text-xs font-bold text-ink-500">BÉNÉFICE NET</span><span class="w-9 h-9 rounded-lg ${c.net >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-600'} grid place-items-center"><span class="material-symbols-outlined text-xl">account_balance_wallet</span></span></div>
            <div class="text-2xl font-extrabold mt-2 tracking-tight">${fmt(c.net)}</div>
            <div class="mt-1 text-[11px] text-ink-500">${c.expenses_count ? `Bénéfice − dépenses : ce qui vous reste vraiment. ${delta(c.net, p.net)}` : '<a href="#depenses" class="font-bold text-cobalt">Saisissez vos dépenses</a> pour connaître ce qui vous reste vraiment.'}</div>
          </div>
        </div>
      </div>

      ${alerts.length ? `<div class="mt-4 grid md:grid-cols-2 xl:grid-cols-3 gap-2 no-print">${alerts.map(([ic, t, href, cls]) => `<a href="${href}" class="rounded-xl border px-4 py-3 text-sm font-bold flex items-center gap-2 hover:shadow-card transition ${cls}"><span class="material-symbols-outlined">${ic}</span><span class="flex-1">${t}</span><span class="material-symbols-outlined text-base opacity-60">chevron_right</span></a>`).join('')}</div>` : ''}

      <div class="mt-4 grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        ${streamCard(STREAMS[0], [['Téléphones rendus', c.sav.count], ['Réparés', `${c.sav.repaired} / ${c.sav.count}`], ['Total main d’œuvre', fmt(c.sav.labor)], ['Total pièces achetées ailleurs', fmt(c.sav.external)], ['À l’atelier maintenant', w.at_shop]], '#reparations')}
        ${streamCard(STREAMS[1], [['Téléphones rendus', c.partner.count], ['Réparés', `${c.partner.repaired} / ${c.partner.count}`], ['Paiements reçus', fmt(c.partner.paid)]], '#partenaires')}
        ${streamCard(STREAMS[2], [['Articles vendus', c.shop.qty], ['Bénéfice', fmt(c.shop.profit)], ['Reste à encaisser', fmt(c.shop.due)]], '#caisse')}
        ${streamCard(STREAMS[3], [['Commandes livrées', c.site.count], ['Bénéfice', c.site.ca ? fmt(c.site.profit) : '—'], ['Commandes en cours', w.orders_pending]], '#commandes')}
      </div>

      ${card(`<div class="p-5">
        <div class="flex flex-wrap items-center justify-between gap-3"><h3 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">bar_chart</span>Chiffre d'affaires par semaine</h3>
          <div class="flex flex-wrap gap-x-4 gap-y-1 text-xs">${STREAMS.map(([, l, col]) => `<span class="flex items-center gap-1.5"><span class="w-2.5 h-2.5 rounded-sm" style="background:${col}"></span>${l}</span>`).join('')}</div></div>
        <div class="relative mt-3" id="wk-wrap">${weeklyChart(d.weeks)}<div id="wk-tip" class="hidden absolute z-10 pointer-events-none bg-ink text-white text-xs rounded-lg px-3 py-2 shadow-pop min-w-[190px]"></div></div>
        <details class="mt-2 text-sm"><summary class="cursor-pointer text-xs font-bold text-ink-500">Voir en tableau</summary>
          <div class="overflow-x-auto mt-2"><table class="w-full text-xs min-w-[640px]"><thead class="text-ink-500 text-left"><tr><th class="py-1.5 pr-2">Semaine</th>${STREAMS.map(([, l]) => `<th class="py-1.5 px-2 text-right">${l}</th>`).join('')}<th class="py-1.5 px-2 text-right">Total</th><th class="py-1.5 px-2 text-right">Bénéfice</th><th class="py-1.5 px-2 text-right">Dépenses</th><th class="py-1.5 pl-2 text-right">Bénéfice net</th></tr></thead>
          <tbody class="divide-y divide-ink-100">${d.weeks.slice().reverse().map((x) => `<tr><td class="py-1.5 pr-2 whitespace-nowrap">${dfr(x.start)} → ${dfr(x.end)}</td>${STREAMS.map(([k]) => `<td class="py-1.5 px-2 text-right">${fmt(x.streams[k])}</td>`).join('')}<td class="py-1.5 px-2 text-right font-bold">${fmt(x.ca)}</td><td class="py-1.5 px-2 text-right font-bold text-emerald-700">${fmt(x.gross)}</td><td class="py-1.5 px-2 text-right">${fmt(x.expenses)}</td><td class="py-1.5 pl-2 text-right font-bold">${fmt(x.net)}</td></tr>`).join('')}</tbody></table></div></details>
      </div>`, 'mt-4')}

      ${d.daily.length > 1 ? card(`<div class="p-5"><h3 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">calendar_month</span>Jour par jour</h3><div class="relative mt-3" id="dy-wrap">${dailyChart(d.daily)}<div id="dy-tip" class="hidden absolute z-10 pointer-events-none bg-ink text-white text-xs rounded-lg px-3 py-2 shadow-pop min-w-[170px]"></div></div></div>`, 'mt-4') : ''}

      <div class="mt-4 grid md:grid-cols-2 xl:grid-cols-3 gap-4 [&>*]:min-w-0">
        ${ranked('Produits les plus vendus', 'smartphone', d.top.sold, (r) => r.qty, (r) => r.label, (r) => `${r.qty} · ${fmt(r.ca)}`, 'Aucune vente sur la période.')}
        ${ranked('Modèles les plus réparés', 'build', d.top.models, (r) => r.n, (r) => r.label, (r) => `${r.n}`, 'Aucune réparation sur la période.')}
        ${ranked('Pannes les plus fréquentes', 'healing', d.top.issues, (r) => r.n, (r) => r.label, (r) => `${r.n}`, 'Aucune panne cochée sur la période.')}
        ${ranked('Pièces les plus utilisées', 'memory', d.top.parts, (r) => r.qty, (r) => r.label, (r) => `${r.qty} · ${fmt(r.cost)}`, 'Aucune pièce sortie sur la période.', (r) => (r.external ? ` <span class="text-[10px] font-bold text-bolt-700">dont ${r.external} achetée(s) ailleurs</span>` : ''))}
        ${card(`<div class="p-5"><h3 class="font-extrabold flex items-center gap-2 mb-4"><span class="material-symbols-outlined text-cobalt">diamond</span>Réparations les plus chères</h3>
          ${d.top.repairs.length ? `<div class="divide-y divide-ink-100">${d.top.repairs.map((r) => `<a href="#reparation/${esc(r.ref)}" class="py-2 flex items-center gap-3 text-sm hover:text-cobalt"><span class="flex-1 min-w-0"><b class="block truncate">${esc(r.label)}</b><span class="text-[11px] text-ink-500">${esc(r.customer_name)} · ${r.source === 'partenaire' ? 'partenaire' : r.source === 'site' ? 'RDV site' : 'boutique'}</span></span><b>${fmt(r.ca)}</b></a>`).join('')}</div>` : '<p class="text-sm text-ink-400 py-6 text-center">Aucune réparation rendue sur la période.</p>'}</div>`)}
        ${ranked('Dépenses par catégorie', 'payments', d.expenses_by_cat, (r) => r.total, (r) => EXP[r.category] || r.category, (r) => fmt(r.total), 'Aucune dépense sur la période.')}
      </div>

      <div class="mt-4 grid xl:grid-cols-[1.4fr_1fr] gap-4 items-start [&>*]:min-w-0">
        ${card(`<div class="p-5"><h3 class="font-extrabold flex items-center gap-2 mb-3"><span class="material-symbols-outlined text-cobalt">groups</span>L'équipe sur la période</h3>
          ${d.team.length ? `<div class="overflow-x-auto"><table class="w-full text-sm min-w-[620px]"><thead class="text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="py-2 pr-2">PERSONNE</th><th class="py-2 px-2 text-center">DÉPÔTS SAISIS</th><th class="py-2 px-2 text-center">RÉPARÉS / RENDUS</th><th class="py-2 px-2 text-center">EN COURS</th><th class="py-2 px-2 text-right">PIÈCES SORTIES</th><th class="py-2 pl-2 text-right">VENTES</th></tr></thead>
            <tbody class="divide-y divide-ink-100">${d.team.map((t) => `<tr><td class="py-2.5 pr-2"><div class="flex items-center gap-2"><span class="w-8 h-8 rounded-full bg-bolt text-ink grid place-items-center font-extrabold text-xs">${esc((t.name || '?')[0].toUpperCase())}</span><span><b>${esc(t.name)}</b><span class="block text-[10px] text-ink-500">${{ reparateur: 'Réparateur', vendeur: 'Vendeuse', admin: 'Administrateur', superadmin: 'Super admin' }[t.role] || ''}</span></span></div></td>
              <td class="py-2.5 px-2 text-center">${t.deposits || '—'}</td><td class="py-2.5 px-2 text-center">${t.repairs ? `<b>${t.repaired}</b> / ${t.repairs}<div class="text-[10px] text-ink-500">${fmt(t.repair_ca)}</div>` : '—'}</td><td class="py-2.5 px-2 text-center">${t.open || '—'}</td>
              <td class="py-2.5 px-2 text-right">${t.parts_qty ? `<b>${t.parts_qty}</b><div class="text-[10px] text-ink-500">${fmt(t.parts_cost)}</div>` : '—'}</td><td class="py-2.5 pl-2 text-right">${t.sales ? `<b>${fmt(t.sales_ca)}</b><div class="text-[10px] text-ink-500">${t.sales} vente(s)</div>` : '—'}</td></tr>`).join('')}</tbody></table></div>
            <a href="#stock" class="mt-3 inline-flex items-center gap-1 text-xs font-bold text-cobalt" data-moves>Détail des pièces sorties par réparateur →</a>` : '<p class="text-sm text-ink-400 py-6 text-center">Pas encore d’activité de l’équipe sur cette période.</p>'}</div>`)}
        ${card(`<div class="p-5"><h3 class="font-extrabold flex items-center gap-2 mb-3"><span class="material-symbols-outlined text-cobalt">notifications</span>Activité récente</h3>
          <div class="space-y-3 max-h-[460px] overflow-y-auto pr-1">${d.activity.filter((a) => a.kind !== 'login').slice(0, 30).map((a) => `<div class="flex gap-3 text-sm"><span class="w-8 h-8 shrink-0 rounded-full bg-ink-100 grid place-items-center"><span class="material-symbols-outlined text-base text-ink-600">${ACT_ICON[a.kind] || 'bolt'}</span></span>
            <div class="min-w-0 flex-1"><div class="leading-snug">${a.ref && /^(SAV|PAR|REP)-/.test(a.ref) ? `<a href="#reparation/${esc(a.ref)}" class="hover:text-cobalt">${esc(a.text)}</a>` : esc(a.text)}</div><div class="text-[11px] text-ink-500">${esc(a.user_name || '')} · ${date(a.at)}</div></div>${a.amount ? `<b class="text-xs whitespace-nowrap ${a.amount < 0 ? 'text-red-600' : ''}">${fmt(a.amount)}</b>` : ''}</div>`).join('') || '<p class="text-sm text-ink-400">Rien pour l’instant.</p>'}</div></div>`)}
      </div>
      ${c.shop.no_cost || c.site.missing_cost ? `<p class="mt-3 text-xs text-ink-500">ℹ️ Bénéfice partiel : ${c.shop.no_cost ? `${c.shop.no_cost} vente(s) boutique sans prix d'achat` : ''}${c.shop.no_cost && c.site.missing_cost ? ' et ' : ''}${c.site.missing_cost ? `${c.site.missing_cost} article(s) du site sans prix d'achat (à compléter dans la fiche produit)` : ''}.</p>` : ''}`;

    const go = (f, t) => { range = [f, t]; viewBoard(); };
    page.querySelectorAll('[data-pf]').forEach((b) => b.addEventListener('click', () => go(b.dataset.pf, b.dataset.pt)));
    page.querySelectorAll('[data-shift]').forEach((b) => b.addEventListener('click', () => { const n = d.days * +b.dataset.shift; go(addDays(from, n), addDays(to, n)); }));
    ['#db-from', '#db-to'].forEach((s) => $(s).addEventListener('change', () => { const f = $('#db-from').value, t = $('#db-to').value; if (f && t && t >= f) go(f, t); }));
    $('#db-print').onclick = () => window.print();
    // Infobulles
    const hover = (wrap, tip, sel, html) => {
      const W = $(wrap), T = $(tip);
      W.querySelectorAll(sel).forEach((el) => {
        el.addEventListener('mouseenter', () => { T.innerHTML = html(el); T.classList.remove('hidden'); });
        el.addEventListener('mousemove', (e) => { const r = W.getBoundingClientRect(); const x = e.clientX - r.left; T.style.left = `${Math.min(Math.max(x - T.offsetWidth / 2, 0), r.width - T.offsetWidth)}px`; T.style.top = `${Math.max(e.clientY - r.top - T.offsetHeight - 14, 0)}px`; });
        el.addEventListener('mouseleave', () => T.classList.add('hidden'));
      });
    };
    hover('#wk-wrap', '#wk-tip', '[data-wi]', (el) => { const x = d.weeks[+el.dataset.wi]; return `<div class="font-bold mb-1">Semaine du ${dfr(x.start)} au ${dfr(x.end)}</div>${STREAMS.map(([k, l, col]) => `<div class="flex items-center gap-2"><span class="w-2 h-2 rounded-sm" style="background:${col}"></span><span class="flex-1 text-ink-300">${l}</span><b>${fmt(x.streams[k])}</b></div>`).join('')}<div class="mt-1 pt-1 border-t border-ink-700 flex justify-between"><span>Total</span><b class="text-bolt">${fmt(x.ca)}</b></div><div class="flex justify-between text-emerald-300"><span>Bénéfice</span><b>${fmt(x.gross)}</b></div><div class="flex justify-between text-ink-300"><span>Bénéfice net</span><b>${fmt(x.net)}</b></div>`; });
    if (d.daily.length > 1) hover('#dy-wrap', '#dy-tip', '[data-di]', (el) => { const x = d.daily[+el.dataset.di]; return `<div class="font-bold mb-1">${dfr(x.day, { weekday: 'long', day: 'numeric', month: 'long' })}</div>${STREAMS.filter(([k]) => x.streams[k]).map(([k, l]) => `<div class="flex justify-between gap-3"><span class="text-ink-300">${l}</span><b>${fmt(x.streams[k])}</b></div>`).join('')}<div class="mt-1 pt-1 border-t border-ink-700 flex justify-between"><span>Total</span><b class="text-bolt">${fmt(x.ca)}</b></div>`; });
  }

  // Le tableau de bord complet vit dans le Super CRM ; le back-office garde son tableau de bord boutique
  if (A.mode === 'crm') routes.dashboard = ['Tableau de bord', viewBoard];
})();
