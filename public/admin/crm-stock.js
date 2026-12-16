/* CRM FAB (interface) : stock de pièces, pièces utilisées sur une réparation, caisse boutique, dépenses */
(function () {
  const A = window.FABA;
  if (!A) return;
  const { call, card, pill, esc, fmt, toast, $, page, date, routes } = A;
  const modal = (...a) => window.FABCRM.modal(...a);
  const today = () => new Date().toISOString().slice(0, 10);
  const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const monday = (d) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  const dfr = (d) => new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' });
  const role = () => (A.me() || {}).role;
  const manager = () => ['superadmin', 'admin'].includes(role());
  const KIND_STYLE = { in: 'bg-emerald-100 text-emerald-700', out: 'bg-cobalt-50 text-cobalt', external: 'bg-bolt-100 text-bolt-700', adjust: 'bg-red-100 text-red-700', return: 'bg-ink-100 text-ink-600' };
  const kpi = (icon, label, v, tone, sub = '') => `<div class="bg-white border border-ink-200 rounded-xl p-5"><div class="flex items-center gap-2 text-ink-500 text-xs font-bold"><span class="material-symbols-outlined ${tone}">${icon}</span>${label}</div><div class="text-2xl font-extrabold mt-2">${v}</div>${sub ? `<div class="text-xs text-ink-500 mt-0.5">${sub}</div>` : ''}</div>`;
  // Sélecteur de période (jour / semaine / mois / personnalisé)
  function periodBar(from, to, go) {
    const wk = monday(today());
    const presets = [['Aujourd’hui', today(), today()], ['Cette semaine', wk, addDays(wk, 6)], ['Semaine dernière', addDays(wk, -7), addDays(wk, -1)], ['Ce mois', today().slice(0, 8) + '01', today()]];
    const html = `<div class="flex flex-wrap items-center gap-2">
      ${presets.map(([l, f, t]) => `<button data-pf="${f}" data-pt="${t}" class="rounded-full px-3 h-9 text-sm font-bold ${f === from && t === to ? 'bg-ink text-white' : 'bg-white border border-ink-200 hover:border-ink-400'}">${l}</button>`).join('')}
      <span class="flex items-center gap-1 ml-auto"><input type="date" data-from value="${from}" class="field !h-9 !w-auto text-sm"><span class="text-ink-400">→</span><input type="date" data-to value="${to}" class="field !h-9 !w-auto text-sm"></span></div>`;
    const bind = (root) => {
      root.querySelectorAll('[data-pf]').forEach((b) => b.addEventListener('click', () => go(b.dataset.pf, b.dataset.pt)));
      const f = root.querySelector('[data-from]'), t = root.querySelector('[data-to]');
      [f, t].forEach((x) => x.addEventListener('change', () => { if (f.value && t.value && t.value >= f.value) go(f.value, t.value); }));
    };
    return { html, bind };
  }

  // ---------- Stock de pièces ----------
  let stockTab = 'pieces';
  async function viewStock(arg) {
    const q = new URLSearchParams(String(arg || '').split('?')[1] || '');
    if (q.get('tab')) stockTab = q.get('tab');
    const data = await call('/api/admin/parts');
    const parts = data.parts, CATS = data.categories;
    const active = parts.filter((p) => p.active);
    const low = active.filter((p) => p.low);
    const value = active.reduce((a, p) => a + p.qty * p.cost, 0);
    const badge = document.getElementById('badge-parts');
    if (badge) { badge.textContent = low.length; badge.classList.toggle('hidden', !low.length); }
    const canEdit = role() !== 'reparateur';
    page.innerHTML = `
      <div class="grid sm:grid-cols-2 xl:grid-cols-4 gap-4">
        ${kpi('inventory', 'Références en stock', active.length, 'text-cobalt', `${active.reduce((a, p) => a + p.qty, 0)} pièces au total`)}
        ${kpi('savings', 'Valeur du stock (prix d’achat)', fmt(value), 'text-emerald-600')}
        ${kpi('warning', 'Stock à risque', low.length, low.length ? 'text-red-600' : 'text-emerald-600', low.length ? 'à racheter bientôt' : 'tout va bien')}
        ${kpi('trending_up', 'Pièces sorties (30 jours)', active.reduce((a, p) => a + p.used_30d, 0), 'text-bolt-700')}
      </div>
      <div class="mt-6 flex flex-wrap items-center gap-2">
        <div class="inline-flex rounded-lg bg-white border border-ink-200 p-1">${[['pieces', 'Pièces'], ['mouvements', 'Entrées & sorties']].map(([k, l]) => `<button data-tab="${k}" class="px-4 h-9 rounded-md text-sm font-bold ${stockTab === k ? 'bg-ink text-white' : 'text-ink-500'}">${l}</button>`).join('')}</div>
        <span class="flex-1"></span>
        ${canEdit ? '<button id="pt-new" class="h-10 px-4 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">add</span>Nouvelle pièce</button>' : ''}
        <button id="pt-ext" class="h-10 px-4 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">storefront</span>Pièce achetée ailleurs</button>
      </div>
      <div id="st-body" class="mt-4"></div>`;
    page.querySelectorAll('[data-tab]').forEach((b) => b.addEventListener('click', () => { stockTab = b.dataset.tab; viewStock(); }));
    if ($('#pt-new')) $('#pt-new').onclick = () => partModal(null, CATS, () => viewStock());
    $('#pt-ext').onclick = () => externalModal(null, parts, () => viewStock());
    if (stockTab === 'mouvements') return movesTab(parts);
    const body = $('#st-body');
    body.innerHTML = `
      ${low.length ? `<div class="mb-4 rounded-xl border border-red-200 bg-red-50 p-4"><div class="font-extrabold text-red-700 flex items-center gap-2"><span class="material-symbols-outlined">warning</span>Stock à risque : à racheter</div>
        <div class="mt-2 flex flex-wrap gap-2">${low.map((p) => `<span class="rounded-full bg-white border border-red-200 px-3 py-1 text-sm"><b>${esc(p.name)}</b> · ${p.qty} restant(s) (seuil ${p.min_qty})</span>`).join('')}</div></div>` : ''}
      <div class="relative mb-3"><span class="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-ink-400">search</span><input id="pt-q" class="field !pl-10 !bg-white" placeholder="Rechercher une pièce ou un modèle compatible…"></div>
      ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[820px]">
        <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="px-4 py-3">PIÈCE</th><th class="px-4 py-3">TYPE</th><th class="px-4 py-3 text-center">EN STOCK</th><th class="px-4 py-3 text-right">PRIX D'ACHAT</th><th class="px-4 py-3 text-right">PRIX CONSEILLÉ</th><th class="px-4 py-3 text-center">SORTIES 30 J</th><th class="px-4 py-3 text-right">ACTIONS</th></tr></thead>
        <tbody id="pt-rows" class="divide-y divide-ink-100">${parts.map((p) => `<tr data-name="${esc((p.name + ' ' + (p.compat || '') + ' ' + (CATS[p.category] || '')).toLowerCase())}" class="${p.active ? '' : 'opacity-50'}">
          <td class="px-4 py-3"><div class="font-bold">${esc(p.name)}</div>${p.compat ? `<div class="text-xs text-ink-500">${esc(p.compat)}</div>` : ''}</td>
          <td class="px-4 py-3 text-xs">${esc(CATS[p.category] || p.category)}</td>
          <td class="px-4 py-3 text-center"><span class="inline-block min-w-[44px] rounded-full px-2.5 py-1 font-extrabold ${p.low ? 'bg-red-100 text-red-700' : p.qty <= p.min_qty * 2 ? 'bg-bolt-100 text-bolt-700' : 'bg-emerald-100 text-emerald-700'}">${p.qty}</span></td>
          <td class="px-4 py-3 text-right">${fmt(p.cost)}</td><td class="px-4 py-3 text-right text-ink-500">${p.price ? fmt(p.price) : '—'}</td>
          <td class="px-4 py-3 text-center font-bold">${p.used_30d || '—'}</td>
          <td class="px-4 py-3 text-right whitespace-nowrap">
            <button data-in="${p.id}" class="h-8 px-2.5 rounded-md bg-emerald-600 text-white text-xs font-extrabold" title="Entrée en stock">+ Entrée</button>
            ${manager() ? `<button data-adj="${p.id}" class="material-symbols-outlined text-ink-400 hover:text-red-600 p-1 align-middle" title="Correction (casse, perte, recomptage)">rule</button>` : ''}
            <a href="#stock" data-hist="${p.id}" class="material-symbols-outlined text-ink-400 hover:text-cobalt p-1 align-middle" title="Historique">history</a>
            ${manager() ? `<button data-edit="${p.id}" class="material-symbols-outlined text-ink-400 hover:text-cobalt p-1 align-middle" title="Modifier">edit</button>` : ''}
          </td></tr>`).join('') || '<tr><td colspan="7" class="px-4 py-12 text-center text-ink-500">Aucune pièce. Ajoutez vos écrans, batteries, connecteurs… avec « Nouvelle pièce ».</td></tr>'}</tbody></table></div>`)}`;
    $('#pt-q').addEventListener('input', (e) => { const v = e.target.value.trim().toLowerCase(); body.querySelectorAll('#pt-rows tr[data-name]').forEach((tr) => tr.classList.toggle('hidden', v && !tr.dataset.name.includes(v))); });
    const byId = (id) => parts.find((p) => String(p.id) === String(id));
    body.querySelectorAll('[data-in]').forEach((b) => b.addEventListener('click', () => inModal(byId(b.dataset.in), () => viewStock())));
    body.querySelectorAll('[data-adj]').forEach((b) => b.addEventListener('click', () => adjustModal(byId(b.dataset.adj), () => viewStock())));
    body.querySelectorAll('[data-edit]').forEach((b) => b.addEventListener('click', () => partModal(byId(b.dataset.edit), CATS, () => viewStock())));
    body.querySelectorAll('[data-hist]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); stockTab = 'mouvements'; movesFilter = { part: a.dataset.hist }; viewStock(); }));
  }
  let movesFilter = {};
  async function movesTab(parts) {
    const f = { from: addDays(today(), -30), to: today(), ...movesFilter };
    const qs = new URLSearchParams(Object.entries(f).filter(([, v]) => v)).toString();
    const d = await call('/api/admin/parts/moves?' + qs);
    const sum = (k) => d.moves.filter((m) => m.kind === k).reduce((a, m) => a + m.total_cost, 0);
    const body = $('#st-body');
    body.innerHTML = `${card(`<div class="p-4 flex flex-wrap items-end gap-3">
        <div><label class="label">Du</label><input type="date" id="mf-from" value="${f.from}" class="field !h-10"></div><div><label class="label">Au</label><input type="date" id="mf-to" value="${f.to}" class="field !h-10"></div>
        <div><label class="label">Pièce</label><select id="mf-part" class="field !h-10"><option value="">Toutes</option>${parts.map((p) => `<option value="${p.id}" ${String(p.id) === String(f.part || '') ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
        <div><label class="label">Type</label><select id="mf-kind" class="field !h-10"><option value="">Tous</option>${Object.entries(d.kinds).map(([k, v]) => `<option value="${k}" ${k === f.kind ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label class="label">Par</label><select id="mf-user" class="field !h-10"><option value="">Tout le monde</option>${d.users.map((u) => `<option value="${u.id}" ${String(u.id) === String(f.user || '') ? 'selected' : ''}>${esc(u.name)}</option>`).join('')}</select></div>
      </div>`)}
      <div class="mt-4 grid sm:grid-cols-3 gap-4">${kpi('login', 'Achats en stock', fmt(sum('in')), 'text-emerald-600')}${kpi('build', 'Pièces utilisées (stock)', fmt(sum('out') + sum('return')), 'text-cobalt')}${kpi('storefront', 'Achetées dans un autre magasin', fmt(sum('external')), 'text-bolt-700')}</div>
      ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[900px]">
        <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="px-4 py-3">DATE</th><th class="px-4 py-3">TYPE</th><th class="px-4 py-3">PIÈCE</th><th class="px-4 py-3 text-center">QTÉ</th><th class="px-4 py-3 text-right">COÛT</th><th class="px-4 py-3">RÉPARATION / MAGASIN</th><th class="px-4 py-3">PAR</th><th></th></tr></thead>
        <tbody class="divide-y divide-ink-100">${d.moves.map((m) => `<tr>
          <td class="px-4 py-3 whitespace-nowrap text-xs">${date(m.at)}</td><td class="px-4 py-3">${pill([d.kinds[m.kind] || m.kind, KIND_STYLE[m.kind] || ''])}</td>
          <td class="px-4 py-3 font-bold">${esc(m.label)}${m.note && !m.note.startsWith('#') ? `<div class="text-xs font-normal text-ink-500">${esc(m.note)}</div>` : ''}</td>
          <td class="px-4 py-3 text-center font-extrabold">${m.kind === 'out' ? '−' : m.qty > 0 ? '+' : ''}${m.qty}</td><td class="px-4 py-3 text-right">${fmt(Math.abs(m.total_cost))}</td>
          <td class="px-4 py-3 text-xs">${m.repair_ref ? `<a href="#reparation/${esc(m.repair_ref)}" class="font-bold text-cobalt">${esc(m.repair_ref)}</a> ${esc([m.brand, m.model].filter(Boolean).join(' '))}` : ''}${m.supplier ? `<div>🏪 ${esc(m.supplier)}</div>` : ''}</td>
          <td class="px-4 py-3 text-xs font-semibold">${esc(m.user_name || '')}</td>
          <td class="px-4 py-3 text-right">${manager() ? `<button data-mdel="${m.id}" class="material-symbols-outlined text-ink-300 hover:text-red-600" title="Annuler ce mouvement">undo</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="px-4 py-12 text-center text-ink-500">Aucun mouvement sur cette période.</td></tr>'}</tbody></table></div>`, 'mt-4')}`;
    const re = () => { movesFilter = { from: $('#mf-from').value, to: $('#mf-to').value, part: $('#mf-part').value, kind: $('#mf-kind').value, user: $('#mf-user').value }; movesTab(parts); };
    ['#mf-from', '#mf-to', '#mf-part', '#mf-kind', '#mf-user'].forEach((s) => $(s).addEventListener('change', re));
    body.querySelectorAll('[data-mdel]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Annuler ce mouvement ? Le stock est recalculé.')) return;
      try { await call(`/api/admin/parts/moves/${b.dataset.mdel}`, { method: 'DELETE' }); toast('Mouvement annulé'); movesTab(parts); } catch (e) { toast(e.message, 'err'); }
    }));
  }
  function partModal(p, CATS, done) {
    const { box, close } = modal(p ? 'Modifier la pièce' : 'Nouvelle pièce', 'memory', `<form class="space-y-3">
      <div><label class="label">Nom *</label><input name="name" required class="field" value="${esc(p ? p.name : '')}" placeholder="Ex. Écran Redmi Note 14"></div>
      <div class="grid grid-cols-2 gap-3"><div><label class="label">Type</label><select name="category" class="field">${Object.entries(CATS).map(([k, v]) => `<option value="${k}" ${p && p.category === k ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
        <div><label class="label">Seuil d'alerte</label><input name="min_qty" type="number" min="0" class="field" value="${esc(p ? p.min_qty : 2)}"></div></div>
      <div><label class="label">Modèles compatibles</label><input name="compat" class="field" value="${esc(p ? p.compat || '' : '')}" placeholder="Ex. Redmi Note 14, Note 14 4G"></div>
      <div class="grid grid-cols-${p ? 2 : 3} gap-3">${p ? '' : '<div><label class="label">Quantité</label><input name="qty" type="number" min="0" class="field" value="0"></div>'}
        <div><label class="label">Prix d'achat</label><input name="cost" type="number" min="0" step="100" class="field" value="${esc(p ? p.cost : '')}"></div>
        <div><label class="label">Prix conseillé</label><input name="price" type="number" min="0" step="500" class="field" value="${esc(p ? p.price ?? '' : '')}"></div></div>
      ${p ? `<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="active" ${p.active ? 'checked' : ''} class="w-4 h-4 accent-cobalt">Pièce active</label><p class="text-xs text-ink-500">La quantité se modifie avec « + Entrée » ou « Correction » (pour garder l'historique).</p>` : ''}
      <button class="w-full h-11 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold">Enregistrer</button></form>`);
    const f = box.querySelector('form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(f).entries());
      if (p) body.active = f.active.checked;
      try { await call(p ? `/api/admin/parts/${p.id}` : '/api/admin/parts', { method: p ? 'PUT' : 'POST', body }); close(); toast('Pièce enregistrée ✓'); done(); } catch (err) { toast(err.message, 'err'); }
    });
    f.name.focus();
  }
  function inModal(p, done) {
    const { box, close } = modal(`Entrée en stock · ${esc(p.name)}`, 'login', `<form class="space-y-3">
      <div class="grid grid-cols-2 gap-3"><div><label class="label">Quantité reçue *</label><input name="qty" type="number" min="1" required class="field text-lg font-extrabold" value="1"></div>
        <div><label class="label">Prix d'achat unitaire</label><input name="unit_cost" type="number" min="0" step="100" class="field" value="${esc(p.cost)}"></div></div>
      <div><label class="label">Fournisseur</label><input name="supplier" class="field" placeholder="Ex. Grossiste Adjamé"></div>
      <div class="rounded-lg bg-ink-50 px-3 py-2 text-sm flex justify-between"><span>Stock après entrée</span><b data-after>${p.qty + 1}</b></div>
      <button class="w-full h-11 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold">Ajouter au stock</button></form>`);
    const f = box.querySelector('form');
    f.qty.addEventListener('input', () => { box.querySelector('[data-after]').textContent = p.qty + (+f.qty.value || 0); });
    f.addEventListener('submit', async (e) => { e.preventDefault(); try { await call(`/api/admin/parts/${p.id}/in`, { method: 'POST', body: Object.fromEntries(new FormData(f).entries()) }); close(); toast('Stock mis à jour ✓'); done(); } catch (err) { toast(err.message, 'err'); } });
    f.qty.select();
  }
  function adjustModal(p, done) {
    const { box, close } = modal(`Correction · ${esc(p.name)}`, 'rule', `<form class="space-y-3">
      <p class="text-sm text-ink-600">Le logiciel indique <b>${p.qty}</b> pièce(s). Saisissez la quantité réellement présente.</p>
      <div class="grid grid-cols-2 gap-3"><div><label class="label">Quantité réelle *</label><input name="real_qty" type="number" min="0" required class="field text-lg font-extrabold" value="${p.qty}"></div>
        <div><label class="label">Raison *</label><select name="reason" class="field"><option>Pièce cassée</option><option>Pièce défectueuse</option><option>Perte</option><option>Recomptage (inventaire)</option><option>Autre</option></select></div></div>
      <button class="w-full h-11 rounded-md bg-red-600 hover:bg-red-700 text-white font-extrabold">Corriger le stock</button></form>`);
    const f = box.querySelector('form');
    f.addEventListener('submit', async (e) => { e.preventDefault(); try { const r = await call(`/api/admin/parts/${p.id}/adjust`, { method: 'POST', body: Object.fromEntries(new FormData(f).entries()) }); close(); toast(r.delta ? `Stock corrigé (${r.delta > 0 ? '+' : ''}${r.delta})` : 'Aucun changement'); done(); } catch (err) { toast(err.message, 'err'); } });
  }
  function externalModal(repair, parts, done) {
    const { box, close } = modal('Pièce achetée dans un autre magasin', 'storefront', `<form class="space-y-3">
      <p class="text-sm text-ink-600">La pièce manquait en stock : on note ce qu'elle a coûté et où elle a été achetée. Elle compte dans le coût de la réparation, pas dans le stock.</p>
      ${repair ? `<div class="rounded-lg bg-ink-50 px-3 py-2 text-sm">Pour <b>${esc(repair.ref)}</b> · ${esc(repair.brand)} ${esc(repair.model)}</div>` : '<div><label class="label">Réparation (référence)</label><input name="repair_ref" class="field uppercase" placeholder="Ex. SAV-8JMGQJ (facultatif)"></div>'}
      <div><label class="label">Pièce *</label><input name="label" required list="ext-parts" class="field" placeholder="Ex. Écran Redmi 13C"><datalist id="ext-parts">${parts.map((p) => `<option value="${esc(p.name)}">`).join('')}</datalist></div>
      <div class="grid grid-cols-3 gap-3"><div><label class="label">Qté</label><input name="qty" type="number" min="1" value="1" class="field"></div>
        <div class="col-span-2"><label class="label">Prix payé (unité) *</label><input name="unit_cost" type="number" min="0" step="100" required class="field"></div></div>
      <div><label class="label">Magasin <span class="font-normal text-ink-400">(facultatif)</span></label><input name="supplier" class="field" placeholder="Ex. Boutique Ali, Adjamé"></div>
      <button class="w-full h-11 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold">Enregistrer l'achat</button></form>`);
    const f = box.querySelector('form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(f).entries());
      if (repair) body.repair_ref = repair.ref; else body.repair_ref = (body.repair_ref || '').trim().toUpperCase();
      const hit = parts.find((p) => p.name === body.label); if (hit) body.part_id = hit.id;
      try { await call('/api/admin/parts/external', { method: 'POST', body }); close(); toast('Achat enregistré ✓'); done(); } catch (err) { toast(err.message, 'err'); }
    });
    f.label.focus();
  }
  function outModal(repair, parts, done) {
    const words = `${repair.brand} ${repair.model}`.toLowerCase().split(/\s+/).filter((w) => w.length > 1);
    const score = (p) => words.reduce((a, w) => a + ((p.name + ' ' + (p.compat || '')).toLowerCase().includes(w) ? 1 : 0), 0);
    const list = parts.filter((p) => p.active).sort((a, b) => score(b) - score(a) || a.name.localeCompare(b.name));
    const { box, close } = modal(`Sortir une pièce du stock`, 'output', `<form class="space-y-3">
      <div class="rounded-lg bg-ink-50 px-3 py-2 text-sm">Pour <b>${esc(repair.ref)}</b> · ${esc(repair.brand)} ${esc(repair.model)}</div>
      <div><label class="label">Pièce *</label><select name="part_id" required class="field">${list.map((p) => `<option value="${p.id}" ${p.qty ? '' : 'disabled'}>${score(p) ? '★ ' : ''}${esc(p.name)} — ${p.qty} en stock</option>`).join('')}</select>
        <p class="text-[11px] text-ink-500 mt-1">★ = compatible avec ce modèle. Pièce absente ? Utilisez « Pièce achetée ailleurs ».</p></div>
      <div><label class="label">Quantité</label><input name="qty" type="number" min="1" value="1" class="field"></div>
      <button class="w-full h-11 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold">Sortir du stock</button></form>`);
    const f = box.querySelector('form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await call('/api/admin/parts/out', { method: 'POST', body: { repair_ref: repair.ref, items: [{ part_id: f.part_id.value, qty: f.qty.value }] } }); close(); toast('Pièce sortie du stock ✓'); done(); } catch (err) { toast(err.message, 'err'); }
    });
  }
  // Carte « Pièces utilisées » sur la fiche réparation
  async function repairParts(host, r, reload) {
    if (!host) return;
    const [d, pd] = await Promise.all([call(`/api/admin/parts/repair/${encodeURIComponent(r.ref)}`), call('/api/admin/parts')]);
    const LBL = { out: 'Stock', external: 'Acheté ailleurs', return: 'Retour stock' };
    const returned = (m) => d.moves.filter((x) => x.kind === 'return' && x.note === `#${m.id}`).reduce((a, x) => a + x.qty, 0);
    host.innerHTML = `<h2 class="font-extrabold flex items-center gap-2 mb-3"><span class="material-symbols-outlined text-cobalt">memory</span>Pièces utilisées</h2>
      ${d.moves.length ? `<div class="space-y-2">${d.moves.filter((m) => m.kind !== 'return').map((m) => { const back = returned(m); return `<div class="rounded-lg border border-ink-200 px-3 py-2 text-sm">
        <div class="flex items-start justify-between gap-2"><div><b>${m.qty} × ${esc(m.label)}</b><div class="text-[11px] text-ink-500">${LBL[m.kind] || m.kind}${m.supplier ? ` · ${esc(m.supplier)}` : ''} · ${esc(m.user_name || '')} · ${date(m.at)}</div></div><b>${fmt(m.total_cost)}</b></div>
        ${m.kind === 'out' ? `<div class="mt-1 flex flex-wrap gap-x-4 gap-y-1">${back ? `<span class="text-[11px] text-ink-500">${back} remise(s) en stock</span>` : `<button data-ret="${m.id}" class="text-[11px] font-bold text-ink-500 hover:text-cobalt">Pièce non utilisée : remettre en stock</button>`}${back < m.qty ? `<button data-toext="${m.id}" class="text-[11px] font-bold text-bolt-700 hover:underline flex items-center gap-0.5"><span class="material-symbols-outlined text-sm">storefront</span>Erreur : achetée ailleurs</button>` : ''}</div>` : ''}</div>`; }).join('')}</div>
        <div class="mt-2 flex justify-between text-sm"><span class="text-ink-500">Coût des pièces</span><b>${fmt(d.cost)}</b></div>
        ${r.total_amount ? `<div class="flex justify-between text-sm"><span class="text-ink-500">Marge sur la prestation</span><b class="${r.total_amount - d.cost >= 0 ? 'text-emerald-700' : 'text-red-600'}">${fmt(r.total_amount - d.cost)}</b></div>` : ''}`
        : '<p class="text-sm text-ink-500">Aucune pièce enregistrée pour cette réparation.</p>'}
      <div class="mt-3 grid grid-cols-2 gap-2">
        <button data-pout class="h-10 rounded-md bg-cobalt hover:bg-cobalt-700 text-white text-sm font-bold flex items-center justify-center gap-1"><span class="material-symbols-outlined text-lg">output</span>Du stock</button>
        <button data-pext class="h-10 rounded-md bg-bolt hover:bg-bolt-400 text-sm font-bold flex items-center justify-center gap-1"><span class="material-symbols-outlined text-lg">storefront</span>Acheté ailleurs</button>
      </div>`;
    host.querySelector('[data-pout]').onclick = () => outModal(r, pd.parts, reload);
    host.querySelector('[data-pext]').onclick = () => externalModal(r, pd.parts, reload);
    host.querySelectorAll('[data-toext]').forEach((b) => b.addEventListener('click', () => {
      const m = d.moves.find((x) => String(x.id) === b.dataset.toext);
      const left = m.qty - returned(m);
      const { box, close } = modal('Pièce achetée ailleurs', 'storefront', `<form class="space-y-4">
        <div class="rounded-lg bg-ink-50 px-3 py-2 text-sm"><b>${left} × ${esc(m.label)}</b><div class="text-xs text-ink-500">enregistrée « du stock » le ${date(m.at)} par ${esc(m.user_name || '')}</div></div>
        <p class="text-sm text-ink-600">La pièce sera <b>remise dans le stock</b> et notée comme achetée dans un autre magasin. Le prix payé sort de la caisse : le point de caisse est recalculé.</p>
        <div class="grid grid-cols-2 gap-3"><div><label class="label">Prix payé (par pièce) *</label><input name="unit_cost" type="number" min="1" step="any" required class="field font-extrabold"></div>
          <div><label class="label">Magasin <span class="font-normal text-ink-400">(facultatif)</span></label><input name="supplier" class="field" placeholder="Ex. Boutique Ali, Adjamé"></div></div>
        <button class="w-full h-11 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">check</span>Corriger</button></form>`);
      box.querySelector('form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target;
        try { const r2 = await call(`/api/admin/parts/moves/${m.id}/external`, { method: 'POST', body: { unit_cost: f.unit_cost.value, supplier: f.supplier.value } }); close(); toast(r2.points.length ? `Corrigé ✓ — point ${r2.points.join(', ')} mis à jour` : r2.today ? 'Corrigé ✓ — pièce remise en stock, le prix payé compte dans le point en cours' : 'Corrigé ✓ — pièce remise en stock'); reload(); } catch (ex) { toast(ex.message, 'err'); }
      });
    }));
    host.querySelectorAll('[data-ret]').forEach((b) => b.addEventListener('click', async () => {
      try { await call(`/api/admin/parts/moves/${b.dataset.ret}/return`, { method: 'POST', body: {} }); toast('Remise en stock ✓'); reload(); } catch (e) { toast(e.message, 'err'); }
    }));
  }

  // ---------- Caisse boutique ----------
  let posRange = null;
  let LAST_SALE = null;
  const absUrl = (u) => location.origin + u;
  const saleWa = (s) => (s.customer_phone && A.waLink ? A.waLink(s.customer_phone, `Bonjour${s.customer_name ? ' ' + s.customer_name : ''}, merci pour votre achat chez FAB ! Voici votre reçu ${s.ref} : ${absUrl(s.receipt_url)}`) : '');
  async function viewPos() {
    const [from, to] = posRange || [today(), today()];
    const d = await call(`/api/admin/pos/sales?from=${from}&to=${to}`);
    const pays = d.payments;
    const ST = { paye: ['Payé', 'bg-emerald-100 text-emerald-700'], acompte: ['Acompte', 'bg-bolt-100 text-bolt-700'], credit: ['Crédit', 'bg-red-100 text-red-700'] };
    const bar = periodBar(from, to, (f, t) => { posRange = [f, t]; viewPos(); });
    const showProfit = role() !== 'vendeur';
    page.innerHTML = `
      ${['crm', 'vente'].includes(A.mode) && role() === 'vendeur' ? `<a href="#points-caisse" class="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-bold text-emerald-800 flex items-center gap-2 hover:shadow-card transition"><span class="material-symbols-outlined">calculate</span><span class="flex-1">Fin de journée ou de semaine ? Faites le point de caisse et envoyez-le à la patronne.</span><span class="material-symbols-outlined">chevron_right</span></a>` : ''}
      <div class="grid grid-cols-1 xl:grid-cols-[420px_minmax(0,1fr)] gap-6 items-start [&>*]:min-w-0">
        ${card(`<form id="pos-form" class="p-5 space-y-4">
          <h2 class="font-extrabold text-lg flex items-center gap-2"><span class="material-symbols-outlined text-bolt-700">point_of_sale</span>Nouvelle vente</h2>
          <div class="relative"><label class="label">Produit *</label><input name="label" required autocomplete="off" class="field" placeholder="Tapez : Note 17, A7, 14C…"><input type="hidden" name="product_id">
            <div id="pos-sug" class="hidden absolute z-20 left-0 right-0 mt-1 bg-white border border-ink-200 rounded-lg shadow-pop max-h-72 overflow-y-auto"></div>
            <p id="pos-prod" class="text-[11px] text-ink-500 mt-1">Choisissez dans le catalogue, ou écrivez librement.</p></div>
          <div class="grid grid-cols-3 gap-3">
            <div><label class="label">Qté *</label><input name="qty" type="number" min="1" value="1" required class="field font-extrabold"></div>
            <div class="col-span-2"><label class="label">Prix de vente unitaire *</label><input name="unit_price" type="number" min="0" step="500" required class="field font-extrabold"></div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="label">Prix d'achat (gros)</label><input name="unit_cost" type="number" min="0" step="500" class="field"></div>
            <div><label class="label">Provenance</label><select name="provenance" class="field"><option value="stock">Stock</option><option value="commande">Commandé chez le fournisseur</option></select></div>
          </div>
          <div class="rounded-lg bg-ink text-white px-4 py-3"><div class="flex items-center justify-between"><span class="text-sm font-bold">Total</span><span id="pos-total" class="text-xl font-extrabold text-bolt">0 CFA</span></div>${showProfit ? '<div class="flex items-center justify-between text-xs text-ink-300 mt-0.5"><span>Bénéfice</span><span id="pos-profit">—</span></div>' : ''}</div>
          <p id="pos-warn" class="hidden text-xs font-bold text-red-600"></p>
          <div><label class="label">Règlement</label><div class="flex flex-wrap gap-2">${Object.entries(pays).map(([k, v], i) => `<label class="cursor-pointer"><input type="radio" name="payment_method" value="${k}" class="peer sr-only" ${i ? '' : 'checked'}><span class="inline-block rounded-full border border-ink-200 px-3 h-8 leading-8 text-xs font-bold peer-checked:bg-ink peer-checked:text-white">${esc(v)}</span></label>`).join('')}</div></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="label">État</label><select name="status" class="field"><option value="paye">Payé</option><option value="acompte">Acompte versé</option><option value="credit">À crédit</option></select></div>
            <div id="pos-paid" class="hidden"><label class="label">Montant reçu</label><input name="paid_amount" type="number" min="0" step="500" class="field"></div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="label">Nom du client <span id="pos-cust-req" class="hidden text-red-600">*</span></label><input name="customer_name" class="field" placeholder="Ex. M. Kouassi" maxlength="80" autocomplete="off"></div>
            <div><label class="label">Téléphone du client</label><input name="customer_phone" inputmode="tel" class="field" placeholder="07 00 00 00 00" maxlength="30"></div>
          </div>
          ${A.dayField ? A.dayField('Date de vente') : `<div><label class="label">Date de vente</label><input name="day" type="date" max="${today()}" value="${today()}" class="field"></div>`}
          <details class="text-sm"><summary class="cursor-pointer font-bold text-ink-500">Note (facultatif)</summary>
            <div class="mt-3"><input name="note" class="field" placeholder="Note"></div></details>
          <button class="w-full h-12 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">add_shopping_cart</span>Enregistrer la vente</button>
        </form>`)}
        <div class="space-y-4">
          ${LAST_SALE ? `<div class="rounded-xl border border-emerald-200 bg-emerald-50 p-4 flex flex-wrap items-center gap-3">
            <span class="material-symbols-outlined text-emerald-700 text-3xl">check_circle</span>
            <div class="flex-1 min-w-[180px]"><div class="font-extrabold">Vente ${esc(LAST_SALE.ref)} enregistrée · ${fmt(LAST_SALE.total)}</div><div class="text-xs text-ink-600">${LAST_SALE.customer_name ? `Le reçu regroupe les achats de ${esc(LAST_SALE.customer_name)} aujourd’hui.` : 'Remettez le reçu au client.'}</div></div>
            <a href="/api/admin/pos/sales/${encodeURIComponent(LAST_SALE.ref)}/receipt.pdf" target="_blank" class="h-10 px-4 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">receipt_long</span>Reçu client</a>
            ${LAST_SALE.customer_phone && LAST_SALE.receipt_url ? `<a href="${saleWa(LAST_SALE)}" target="_blank" rel="noopener" class="h-10 px-4 rounded-md bg-[#22C55E] hover:bg-[#16A34A] text-white font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">chat</span>WhatsApp</a>` : ''}
            <button type="button" id="last-close" class="material-symbols-outlined text-ink-400 hover:text-ink-700" title="Fermer">close</button>
          </div>` : ''}
          ${bar.html}
          <div class="grid sm:grid-cols-${showProfit ? 4 : 3} gap-4">${kpi('payments', 'Chiffre d’affaires', fmt(d.sum.total), 'text-emerald-600', `${d.sales.length} vente(s)`)}${kpi('smartphone', 'Articles vendus', d.sum.qty, 'text-cobalt')}${showProfit ? kpi('trending_up', 'Bénéfice', fmt(d.sum.profit), 'text-bolt-700', d.sum.total ? `marge ${Math.round(d.sum.profit / d.sum.total * 100)} %` : '') : ''}${kpi('schedule', 'Reste à encaisser', fmt(d.sum.due), d.sum.due ? 'text-red-600' : 'text-ink-400')}</div>
          ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[760px]">
            <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="px-4 py-3">DATE</th><th class="px-4 py-3">PRODUIT</th><th class="px-4 py-3 text-center">QTÉ</th><th class="px-4 py-3 text-right">PRIX</th><th class="px-4 py-3 text-right">TOTAL</th>${showProfit ? '<th class="px-4 py-3 text-right">BÉNÉFICE</th>' : ''}<th class="px-4 py-3">ÉTAT</th><th class="px-4 py-3">PAR</th><th></th></tr></thead>
            <tbody class="divide-y divide-ink-100">${d.sales.map((s) => `<tr>
              <td class="px-4 py-3 whitespace-nowrap text-xs">${dfr(s.day)}</td>
              <td class="px-4 py-3"><div class="font-bold">${esc(s.label)}</div><div class="text-[11px] text-ink-500">${s.provenance === 'commande' ? 'Commandé' : 'Stock'} · ${esc(pays[s.payment_method] || '')}</div>${s.customer_name || s.customer_phone ? `<div class="text-xs font-semibold text-ink-700 flex items-center gap-1 mt-0.5"><span class="material-symbols-outlined text-sm">person</span>${esc(s.customer_name || '')}${s.customer_phone ? ' · ' + esc(s.customer_phone) : ''}</div>` : ''}<div class="mt-1.5 flex flex-wrap gap-1.5"><a href="/api/admin/pos/sales/${encodeURIComponent(s.ref)}/receipt.pdf" target="_blank" class="h-7 px-2 rounded-md border border-emerald-300 text-emerald-700 hover:bg-emerald-50 text-xs font-bold inline-flex items-center gap-1" title="Reçu client"><span class="material-symbols-outlined text-base">receipt_long</span>Reçu</a>${s.customer_phone && s.receipt_url ? `<a href="${saleWa(s)}" target="_blank" rel="noopener" class="h-7 px-2 rounded-md border border-green-300 text-green-700 hover:bg-green-50 text-xs font-bold inline-flex items-center gap-1" title="Envoyer le reçu sur WhatsApp"><span class="material-symbols-outlined text-base">chat</span>WhatsApp</a>` : ''}</div></td>
              <td class="px-4 py-3 text-center font-bold">${s.qty}</td><td class="px-4 py-3 text-right">${fmt(s.unit_price)}</td><td class="px-4 py-3 text-right font-extrabold">${fmt(s.total)}</td>
              ${showProfit ? `<td class="px-4 py-3 text-right ${s.total - s.cost_total < 0 ? 'text-red-600' : 'text-emerald-700'} font-bold">${s.cost_total ? fmt(s.total - s.cost_total) : '<span class="text-ink-400 font-normal">prix d’achat ?</span>'}</td>` : ''}
              <td class="px-4 py-3">${pill(ST[s.status] || ST.paye)}${s.status !== 'paye' ? `<div class="text-[11px] text-ink-500 mt-1">reste ${fmt(s.total - s.paid_amount)} <button data-spay="${s.id}" class="font-bold text-cobalt">encaisser</button></div>` : ''}</td>
              <td class="px-4 py-3 text-xs">${esc(s.user_name || '')}</td>
              <td class="px-4 py-3 text-right whitespace-nowrap">${manager() ? `<button data-sdel="${s.id}" class="material-symbols-outlined text-ink-300 hover:text-red-600 align-middle ml-1" title="Supprimer">delete</button>` : ''}</td></tr>`).join('') || `<tr><td colspan="9" class="px-4 py-12 text-center text-ink-500">Aucune vente sur cette période.</td></tr>`}</tbody></table></div>`)}
        </div>
      </div>`;
    bar.bind(page);
    const f = $('#pos-form');
    if (A.wireDay) A.wireDay(f);
    let picked = null;
    const upd = () => {
      const qty = +f.qty.value || 0, unit = +f.unit_price.value || 0, cost = +f.unit_cost.value || 0;
      $('#pos-total').textContent = fmt(qty * unit);
      if ($('#pos-profit')) $('#pos-profit').textContent = cost ? fmt(qty * (unit - cost)) : '—';
      const w = $('#pos-warn'); const msgs = [];
      if (cost && unit && unit < cost) msgs.push('⚠️ Prix de vente inférieur au prix d’achat.');
      if (qty > 20) msgs.push(`⚠️ Quantité inhabituelle (${qty}) : vérifiez.`);
      if (picked && f.provenance.value === 'stock' && qty > picked.stock) msgs.push(`⚠️ Stock du site : ${picked.stock} seulement.`);
      w.textContent = msgs.join(' '); w.classList.toggle('hidden', !msgs.length);
      $('#pos-paid').classList.toggle('hidden', f.status.value === 'paye');
      // Acompte ou crédit : il faut savoir qui doit l'argent
      const owe = f.status.value !== 'paye';
      $('#pos-cust-req').classList.toggle('hidden', !owe); f.customer_name.required = owe;
    };
    f.addEventListener('input', upd); f.addEventListener('change', upd);
    // Recherche dans le catalogue
    const sug = $('#pos-sug'); let timer;
    f.label.addEventListener('input', () => {
      picked = null; f.product_id.value = ''; $('#pos-prod').textContent = 'Produit hors catalogue (texte libre).';
      clearTimeout(timer);
      const v = f.label.value.trim();
      if (v.length < 2) { sug.classList.add('hidden'); return; }
      timer = setTimeout(async () => {
        const list = await call('/api/admin/pos/products?q=' + encodeURIComponent(v)).catch(() => []);
        const opts = list.flatMap((p) => (p.variants.length ? p.variants.map((x) => ({ p, label: `${p.name} ${x.label}`, price: x.price })) : [{ p, label: p.name, price: p.price }]));
        sug.innerHTML = opts.map((o, i) => `<button type="button" data-i="${i}" class="w-full text-left px-3 py-2 hover:bg-ink-50 flex items-center justify-between gap-2 text-sm"><span><b>${esc(o.label)}</b><span class="block text-[11px] text-ink-500">Stock site : ${o.p.stock}${o.p.cost_price ? ` · achat ${fmt(o.p.cost_price)}` : ''}</span></span><span class="font-extrabold whitespace-nowrap">${fmt(o.price)}</span></button>`).join('') || '<div class="px-3 py-2 text-sm text-ink-500">Pas dans le catalogue : continuez à écrire, la vente sera en texte libre.</div>';
        sug.classList.remove('hidden');
        sug.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => {
          const o = opts[+b.dataset.i]; picked = o.p;
          f.label.value = o.label; f.product_id.value = o.p.id; f.unit_price.value = o.price; f.unit_cost.value = o.p.cost_price || '';
          $('#pos-prod').textContent = `Catalogue · stock site ${o.p.stock}`; sug.classList.add('hidden'); upd(); f.qty.focus();
        }));
      }, 200);
    });
    document.addEventListener('click', (e) => { if (!sug.contains(e.target) && e.target !== f.label) sug.classList.add('hidden'); }, { once: true });
    const submit = async (force) => {
      const body = Object.fromEntries(new FormData(f).entries());
      if (force) body.force = true;
      try { const r = await call('/api/admin/pos/sales', { method: 'POST', body }); LAST_SALE = { ...r, customer_name: (body.customer_name || '').trim(), customer_phone: (body.customer_phone || '').trim() }; toast(`Vente enregistrée ✓ ${fmt(r.total)}`); viewPos(); }
      catch (err) { if (err.status === 409 && confirm(err.message)) return submit(true); toast(err.message, 'err'); }
    };
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      const qty = +f.qty.value || 0;
      if (qty > 20 && !confirm(`Confirmer la quantité : ${qty} ?`)) return;
      if (+f.unit_cost.value && +f.unit_price.value < +f.unit_cost.value && !confirm('Le prix de vente est inférieur au prix d’achat. Continuer ?')) return;
      submit(false);
    });
    if ($('#last-close')) $('#last-close').onclick = () => { LAST_SALE = null; viewPos(); };
    page.querySelectorAll('[data-sdel]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Supprimer cette vente ? Le stock du site est remis si besoin.')) return;
      try { await call(`/api/admin/pos/sales/${b.dataset.sdel}`, { method: 'DELETE' }); toast('Vente supprimée'); viewPos(); } catch (e) { toast(e.message, 'err'); }
    }));
    page.querySelectorAll('[data-spay]').forEach((b) => b.addEventListener('click', () => {
      const PAY = { especes: 'Espèces', wave: 'Wave', orange: 'Orange Money', mtn: 'MTN MoMo', moov: 'Moov Money' };
      const m = modal('Encaisser un reste', 'paid', `<form class="space-y-4">
        <label class="block"><span class="text-sm font-bold">Montant reçu (F CFA)</span><input name="amount" type="number" min="1" class="field mt-1" placeholder="Vide = tout le reste"></label>
        <div><span class="text-sm font-bold">Mode de paiement</span><div class="mt-1 flex flex-wrap gap-2">${Object.entries(PAY).map(([k, l], i) => `<label class="cursor-pointer"><input type="radio" name="method" value="${k}" ${i ? '' : 'checked'} class="peer sr-only"><span class="block rounded-full border border-ink-200 px-3 h-9 leading-9 text-sm font-bold peer-checked:bg-ink peer-checked:text-white">${l}</span></label>`).join('')}</div></div>
        <button class="w-full h-11 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold">Enregistrer l'encaissement</button></form>`);
      m.box.querySelector('form').onsubmit = async (e) => {
        e.preventDefault(); const f = e.target;
        try { await call(`/api/admin/pos/sales/${b.dataset.spay}/pay`, { method: 'POST', body: { amount: f.amount.value, method: f.method.value } }); m.close(); toast('Encaissement enregistré ✓'); viewPos(); } catch (ex) { toast(ex.message, 'err'); }
      };
    }));
    upd(); f.label.focus();
  }

  // ---------- Dépenses ----------
  let expRange = null;
  async function viewExpenses() {
    const wk = monday(today());
    const [from, to] = expRange || [wk, addDays(wk, 6)];
    const d = await call(`/api/admin/expenses?from=${from}&to=${to}`);
    const bar = periodBar(from, to, (f, t) => { expRange = [f, t]; viewExpenses(); });
    const byCat = Object.entries(d.expenses.reduce((a, e) => { a[e.category] = (a[e.category] || 0) + e.amount; return a; }, {})).sort((a, b) => b[1] - a[1]);
    page.innerHTML = `
      <div class="grid grid-cols-1 xl:grid-cols-[380px_minmax(0,1fr)] gap-6 items-start [&>*]:min-w-0">
        ${card(`<form id="ex-form" class="p-5 space-y-4">
          <h2 class="font-extrabold text-lg flex items-center gap-2"><span class="material-symbols-outlined text-red-600">payments</span>Nouvelle dépense</h2>
          <div><label class="label">Objet *</label><input name="label" required class="field" placeholder="Ex. Transport livraison Cocody"></div>
          <div class="grid grid-cols-2 gap-3"><div><label class="label">Montant *</label><input name="amount" type="number" min="1" step="100" required class="field font-extrabold"></div>
            <div><label class="label">Catégorie</label><select name="category" class="field">${Object.entries(d.categories).map(([k, v]) => `<option value="${k}" ${k === 'divers' ? 'selected' : ''}>${v}</option>`).join('')}</select></div></div>
          ${A.dayField ? A.dayField('Date de la dépense') : `<div><label class="label">Date</label><input name="day" type="date" max="${today()}" value="${today()}" class="field"></div>`}
          <div class="grid grid-cols-2 gap-3">
            <div class="col-span-2"><label class="label">Payé par</label><select name="payment_method" class="field">${Object.entries(d.payments).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></div></div>
          <button class="w-full h-11 rounded-md bg-red-600 hover:bg-red-700 text-white font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">add</span>Enregistrer la dépense</button>
        </form>`)}
        <div class="space-y-4">
          ${bar.html}
          <div class="grid sm:grid-cols-2 gap-4">${kpi('payments', 'Total des dépenses', fmt(d.total), 'text-red-600', `${d.expenses.length} dépense(s)`)}
            <div class="bg-white border border-ink-200 rounded-xl p-5"><div class="text-ink-500 text-xs font-bold mb-2">PAR CATÉGORIE</div>${byCat.map(([k, v]) => `<div class="flex items-center gap-2 text-sm py-0.5"><span class="flex-1">${esc(d.categories[k] || k)}</span><span class="w-24 h-1.5 rounded-full bg-ink-100 overflow-hidden"><span class="block h-full bg-red-500" style="width:${Math.round(v / d.total * 100)}%"></span></span><b class="w-24 text-right">${fmt(v)}</b></div>`).join('') || '<div class="text-sm text-ink-400">—</div>'}</div></div>
          ${card(`<div class="divide-y divide-ink-100">${d.expenses.map((e) => `<div class="px-4 py-3 flex items-center gap-3">
            <div class="flex-1"><div class="font-bold">${esc(e.label)}</div><div class="text-[11px] text-ink-500">${dfr(e.day)} · ${esc(d.categories[e.category] || e.category)} · ${esc(d.payments[e.payment_method] || '')} · ${esc(e.user_name || '')}</div></div>
            <b class="text-red-600">− ${fmt(e.amount)}</b><button data-edel="${e.id}" class="material-symbols-outlined text-ink-300 hover:text-red-600">delete</button></div>`).join('') || '<p class="px-4 py-10 text-center text-ink-500">Aucune dépense sur cette période.</p>'}</div>`)}
        </div>
      </div>`;
    bar.bind(page);
    if (A.wireDay) A.wireDay($('#ex-form'));
    $('#ex-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await call('/api/admin/expenses', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) }); toast('Dépense enregistrée ✓'); viewExpenses(); } catch (err) { toast(err.message, 'err'); }
    });
    page.querySelectorAll('[data-edel]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Supprimer cette dépense ?')) return;
      try { await call(`/api/admin/expenses/${b.dataset.edel}`, { method: 'DELETE' }); toast('Dépense supprimée'); viewExpenses(); } catch (e) { toast(e.message, 'err'); }
    }));
  }

  routes.stock = ['Stock de pièces', viewStock];
  routes.caisse = ['Caisse boutique', viewPos];
  routes.depenses = ['Dépenses', viewExpenses];
  window.FABSTOCK = { repairParts, externalModal };
})();
