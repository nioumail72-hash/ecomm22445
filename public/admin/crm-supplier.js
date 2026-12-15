/* Prix fournisseurs : la patronne envoie la photo d'une liste de prix (WhatsApp), Claude la lit,
   puis elle choisit ligne par ligne : mettre à jour un produit, en créer un, ou ignorer. */
(function () {
  const A = window.FABA;
  if (!A) return;
  const { call, card, esc, fmt, toast, $, page, routes } = A;
  const manager = () => ['superadmin', 'admin'].includes((A.me() || {}).role);
  let CFG = null, READ = null;

  async function view() {
    if (!manager()) { location.hash = 'reparations'; return; }
    CFG = await call('/api/admin/supplier/config');
    page.innerHTML = `<div class="max-w-6xl space-y-6">
      ${card(`<form id="sp-form" class="p-5 md:p-6 space-y-4">
        <div class="flex items-start gap-3"><span class="w-11 h-11 rounded-xl bg-bolt-100 text-bolt-700 grid place-items-center shrink-0"><span class="material-symbols-outlined">document_scanner</span></span>
          <div><h2 class="font-extrabold text-lg">Liste de prix d’un fournisseur</h2><p class="text-sm text-ink-600">${CFG.configured ? 'Envoyez la photo ou la capture WhatsApp de la liste (jusqu’à 5 photos), ou le fichier Excel / CSV. Les téléphones et leurs prix sont lus automatiquement' : 'Importez le fichier Excel ou CSV de la liste : les téléphones et leurs prix sont lus automatiquement'}, puis vous choisissez ce qui va dans vos produits : prix d’achat, prix de vente, stock.</p></div></div>
        ${CFG.configured ? `<label class="block rounded-xl border-2 border-dashed border-ink-300 hover:border-bolt-700 p-6 text-center cursor-pointer">
          <input type="file" name="images" accept="image/jpeg,image/png,image/webp" multiple class="sr-only">
          <span class="material-symbols-outlined text-4xl text-ink-400">add_photo_alternate</span>
          <span class="block font-bold mt-1">Choisir les photos de la liste</span><span class="block text-xs text-ink-500">JPEG, PNG ou WebP · 5 Mo maximum par photo</span>
        </label>
        <div id="sp-thumbs" class="flex flex-wrap gap-2"></div>
        <button id="sp-go" class="w-full h-12 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold flex items-center justify-center gap-2 disabled:opacity-50" disabled><span class="material-symbols-outlined">auto_awesome</span>Lire la liste</button>
        <div class="flex items-center gap-3 text-xs font-bold text-ink-400"><span class="flex-1 h-px bg-ink-200"></span>OU<span class="flex-1 h-px bg-ink-200"></span></div>` : '<div class="rounded-lg bg-red-50 border border-red-200 p-3 text-sm text-red-700 font-bold">Lecture automatique pas encore activée</div>'}
        <div class="rounded-xl border border-ink-200 bg-ink-50 p-4">
          <div class="flex items-center gap-2 font-bold"><span class="material-symbols-outlined text-emerald-700">table_view</span>Importer le fichier Excel ou CSV de la liste</div>
          <p class="text-xs text-ink-500 mt-1">.xlsx, .xls ou .csv · une colonne avec le modèle du téléphone et une colonne avec le prix suffisent (marque, capacité, quantité si présentes).</p>
          <div class="mt-3 flex flex-col sm:flex-row gap-2">
            <label class="flex-1 h-11 rounded-md border border-ink-300 bg-white px-3 flex items-center gap-2 cursor-pointer text-sm min-w-0"><input type="file" name="file" accept=".xlsx,.xls,.csv,text/csv,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="sr-only"><span class="material-symbols-outlined text-ink-400">attach_file</span><span id="sp-fname" class="truncate text-ink-500">Choisir le fichier…</span></label>
            <button type="button" id="sp-file-go" class="h-11 px-5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center justify-center gap-2 disabled:opacity-50" disabled><span class="material-symbols-outlined">upload_file</span>Importer le fichier</button>
          </div>
        </div>
      </form>`)}
      <div id="sp-res"></div>
    </div>`;
    const f = $('#sp-form'), input = f.images, fileIn = f.file;
    fileIn.addEventListener('change', () => { const x = fileIn.files[0]; $('#sp-fname').textContent = x ? x.name : 'Choisir le fichier…'; $('#sp-fname').classList.toggle('text-ink-500', !x); $('#sp-file-go').disabled = !x; });
    $('#sp-file-go').addEventListener('click', async () => {
      const x = fileIn.files[0]; if (!x) return;
      const fd = new FormData(); fd.append('file', x);
      const btn = $('#sp-file-go'); btn.disabled = true; btn.innerHTML = '<span class="material-symbols-outlined animate-spin">progress_activity</span>Lecture…';
      try { READ = await call('/api/admin/supplier/file', { method: 'POST', body: fd }); renderRows(); $('#sp-res').scrollIntoView({ behavior: 'smooth' }); } catch (err) { toast(err.message, 'err'); }
      btn.disabled = false; btn.innerHTML = '<span class="material-symbols-outlined">upload_file</span>Importer le fichier';
    });
    if (input) input.addEventListener('change', () => {
      const files = [...input.files].slice(0, 5);
      $('#sp-thumbs').innerHTML = files.map((x) => `<img src="${URL.createObjectURL(x)}" class="h-20 w-20 object-cover rounded-lg border border-ink-200" alt="">`).join('');
      $('#sp-go').disabled = !files.length;
    });
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!input) return;
      const files = [...input.files].slice(0, 5);
      if (!files.length) return;
      const fd = new FormData(); files.forEach((x) => fd.append('images', x));
      const btn = $('#sp-go'); btn.disabled = true; btn.innerHTML = '<span class="material-symbols-outlined animate-spin">progress_activity</span>Lecture en cours… (20 à 60 secondes)';
      try { READ = await call('/api/admin/supplier/read', { method: 'POST', body: fd }); renderRows(); } catch (err) { toast(err.message, 'err'); }
      btn.disabled = false; btn.innerHTML = '<span class="material-symbols-outlined">auto_awesome</span>Lire la liste';
    });
    if (READ) renderRows();
  }

  const byId = (id) => CFG.products.find((p) => String(p.id) === String(id));
  function rowHTML(it) {
    const m = it.match;
    const cand = it.candidates.map((c) => `<option value="${c.id}" ${m && m.id === c.id ? 'selected' : ''}>${esc(c.name)} (${c.score} %)</option>`).join('');
    const others = CFG.products.filter((p) => !it.candidates.some((c) => c.id === p.id)).map((p) => `<option value="${p.id}">${esc(p.label)}${p.active ? '' : ' (masqué)'}</option>`).join('');
    const read = `${esc(it.brand)} ${esc(it.model)}${it.variant ? ` <span class="text-ink-500">${esc(it.variant)}</span>` : ''}`;
    const flags = [it.uncertain ? '<span class="text-[10px] font-extrabold rounded-full px-2 py-0.5 bg-amber-100 text-amber-800">À VÉRIFIER</span>' : '', it.available === false ? '<span class="text-[10px] font-extrabold rounded-full px-2 py-0.5 bg-red-100 text-red-700">RUPTURE</span>' : '', it.condition && it.condition !== 'neuf' ? `<span class="text-[10px] font-extrabold rounded-full px-2 py-0.5 bg-ink-100">${esc(it.condition.toUpperCase())}</span>` : ''].join(' ');
    return `<tr data-i="${it.i}" class="align-top">
      <td class="pl-3 py-3"><input type="checkbox" data-on class="w-4 h-4 accent-emerald-600 mt-2" ${it.price && (m || !it.uncertain) ? 'checked' : ''}></td>
      <td class="px-3 py-3 min-w-[200px]"><div class="font-bold">${read}</div><div class="mt-1 flex flex-wrap gap-1">${flags}</div>${it.note ? `<div class="text-[11px] text-ink-500 mt-1">${esc(it.note)}</div>` : ''}${it.qty != null ? `<div class="text-[11px] text-ink-500">Dispo chez le fournisseur : ${it.qty}</div>` : ''}</td>
      <td class="px-3 py-3 w-[130px]"><input data-k="cost" type="number" min="0" step="500" class="field !h-10 font-extrabold" value="${it.price ?? ''}"><div data-oldcost class="text-[11px] text-ink-500 mt-1"></div></td>
      <td class="px-3 py-3 min-w-[230px]"><select data-k="product" class="field !h-10 text-sm"><option value="new" ${m ? '' : 'selected'}>➕ Nouveau produit</option>${cand ? `<optgroup label="Proches">${cand}</optgroup>` : ''}<optgroup label="Tous les produits">${others}</optgroup></select>
        <select data-k="variant" class="field !h-10 text-sm mt-2 hidden"></select>
        <input data-k="name" class="field !h-10 text-sm mt-2 hidden" value="${esc(`${it.brand} ${it.model}`.trim())}" placeholder="Nom du produit"></td>
      <td class="px-3 py-3 w-[140px]"><input data-k="price" type="number" min="0" step="500" class="field !h-10"><div data-oldprice class="text-[11px] text-ink-500 mt-1"></div></td>
      <td class="px-3 py-3 w-[90px]"><input data-k="stock" type="number" min="0" step="1" class="field !h-10" placeholder="inchangé" title="Votre stock en boutique (vide = inchangé)"></td>
    </tr>`;
  }

  function renderRows() {
    const items = READ.items;
    $('#sp-res').innerHTML = !items.length ? card('<div class="p-8 text-center text-ink-500">Aucun article trouvé dans la liste. Essayez une capture plus nette ou un autre fichier.</div>') : `
      ${card(`<div class="p-5 grid md:grid-cols-[1fr_220px_1fr] gap-4 items-end">
        <div><label class="label">Fournisseur</label><input id="sp-sup" class="field" value="${esc(READ.supplier || '')}" placeholder="Nom du fournisseur"></div>
        <div><label class="label">Marge pour le prix de vente proposé</label><input id="sp-margin" type="number" min="0" step="1000" class="field font-extrabold" value="${READ.margin}"></div>
        <p class="text-xs text-ink-600">Pour un <b>nouveau produit</b>, le prix de vente proposé = prix fournisseur + marge (modifiable). Pour un produit existant, laissez le prix de vente vide pour le garder.</p>
      </div>`)}
      ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[980px]">
        <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="pl-3 py-3"><input type="checkbox" id="sp-all" class="w-4 h-4 accent-emerald-600" checked></th><th class="px-3 py-3">LU DANS LA LISTE</th><th class="px-3 py-3">PRIX D'ACHAT</th><th class="px-3 py-3">DANS MES PRODUITS</th><th class="px-3 py-3">PRIX DE VENTE</th><th class="px-3 py-3">MON STOCK</th></tr></thead>
        <tbody class="divide-y divide-ink-100">${items.map(rowHTML).join('')}</tbody></table></div>`, 'mt-4')}
      ${card(`<div class="p-5 flex flex-wrap items-end gap-4">
        <div class="w-56"><label class="label">Catégorie des nouveaux produits</label><select id="sp-cat" class="field">${CFG.categories.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select></div>
        <label class="flex items-center gap-2 text-sm font-bold h-11"><input type="checkbox" id="sp-online" class="w-4 h-4 accent-emerald-600">Mettre les nouveaux produits en ligne tout de suite</label>
        <span class="text-xs text-ink-500 flex-1 min-w-[200px]">Sinon ils sont créés masqués : ajoutez photos et description dans le back-office avant de les afficher.</span>
        <button id="sp-save" class="h-12 px-6 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-2"><span class="material-symbols-outlined">save</span><span id="sp-count">Enregistrer</span></button>
      </div>`, 'mt-4')}`;
    if (!items.length) return;
    const trs = [...document.querySelectorAll('#sp-res tr[data-i]')];
    const sync = (tr) => {
      const it = items[+tr.dataset.i];
      const sel = tr.querySelector('[data-k=product]'), vs = tr.querySelector('[data-k=variant]'), nm = tr.querySelector('[data-k=name]'), pr = tr.querySelector('[data-k=price]');
      const isNew = sel.value === 'new';
      nm.classList.toggle('hidden', !isNew);
      const p = isNew ? null : byId(sel.value);
      if (p && p.variants.length) {
        const keep = vs.value || (it.match && it.match.id === p.id ? it.match.variant : '');
        vs.innerHTML = `<option value="">Toutes capacités / produit</option>${p.variants.map((v) => `<option ${v === keep ? 'selected' : ''}>${esc(v)}</option>`).join('')}`;
        vs.classList.remove('hidden');
      } else { vs.innerHTML = ''; vs.classList.add('hidden'); }
      const cost = +tr.querySelector('[data-k=cost]').value || 0, margin = +$('#sp-margin').value || 0;
      if (isNew) { if (!pr.dataset.touched) pr.value = cost ? cost + margin : ''; pr.placeholder = ''; tr.querySelector('[data-oldprice]').textContent = cost ? `marge ${fmt(+pr.value - cost)}` : ''; tr.querySelector('[data-oldcost]').textContent = ''; }
      else {
        if (!pr.dataset.touched) pr.value = '';
        const m = it.match && it.match.id === p.id ? it.match : null;
        pr.placeholder = m ? String(m.price) : 'inchangé';
        tr.querySelector('[data-oldprice]').textContent = m ? `actuel ${fmt(m.price)}${cost ? ` · marge ${fmt((+pr.value || m.price) - cost)}` : ''}` : 'vide = inchangé';
        tr.querySelector('[data-oldcost]').textContent = m && m.cost_price ? `avant ${fmt(m.cost_price)}` : '';
      }
    };
    const count = () => { const n = trs.filter((t) => t.querySelector('[data-on]').checked).length; $('#sp-count').textContent = `Enregistrer ${n} ligne(s)`; };
    trs.forEach((tr) => {
      sync(tr);
      tr.querySelector('[data-k=price]').addEventListener('input', (e) => { e.target.dataset.touched = '1'; sync(tr); });
      tr.addEventListener('change', (e) => { if (e.target.dataset.k !== 'price') sync(tr); count(); });
      tr.querySelector('[data-k=cost]').addEventListener('input', () => sync(tr));
    });
    $('#sp-margin').addEventListener('input', () => trs.forEach(sync));
    $('#sp-all').addEventListener('change', (e) => { trs.forEach((t) => { t.querySelector('[data-on]').checked = e.target.checked; }); count(); });
    count();
    $('#sp-save').addEventListener('click', async () => {
      const rows = trs.filter((t) => t.querySelector('[data-on]').checked).map((t) => {
        const it = items[+t.dataset.i], v = (k) => t.querySelector(`[data-k=${k}]`).value;
        const isNew = v('product') === 'new';
        return { action: isNew ? 'create' : 'update', product_id: isNew ? null : v('product'), variant: isNew ? it.variant : v('variant'), name: v('name'), brand: it.brand,
          cost: v('cost'), price: v('price'), stock: v('stock'), category_id: $('#sp-cat').value, active: $('#sp-online').checked };
      });
      if (!rows.length) return toast('Cochez au moins une ligne.', 'err');
      const nNew = rows.filter((r) => r.action === 'create').length;
      if (!confirm(`Enregistrer ${rows.length} ligne(s) : ${rows.length - nNew} produit(s) mis à jour, ${nNew} nouveau(x) produit(s)${nNew && !$('#sp-online').checked ? ' (masqués)' : ''} ?`)) return;
      try {
        const r = await call('/api/admin/supplier/apply', { method: 'POST', body: { rows, supplier: $('#sp-sup').value, margin: $('#sp-margin').value } });
        toast(`${r.updated} produit(s) mis à jour, ${r.created} créé(s) ✓`);
        READ = null; view();
      } catch (err) { toast(err.message, 'err'); }
    });
  }

  if (['crm', 'admin'].includes(A.mode)) routes.fournisseurs = ['Prix fournisseurs', view];
})();
