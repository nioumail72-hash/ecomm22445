/* Migration du fichier Excel des ventes de la patronne vers la caisse boutique :
   envoi du fichier → aperçu modifiable (dates, prix, état…) → import des lignes cochées. */
(function () {
  const A = window.FABA;
  if (!A) return;
  const { call, card, esc, fmt, toast, $, page, routes } = A;
  const LABELS = { date: 'Date', label: 'Produit', qty: 'Quantité', unit_price: 'Prix unitaire', total: 'Vendu (total)', unit_cost: 'Prix gros (achat unitaire)', cost_total: "Prix d'achat (total)", provenance: 'Provenance', status: 'État', customer: 'Client' };
  let data = null;

  async function sendFile(file) {
    const fd = new FormData();
    fd.append('file', file);
    $('#imp-drop').innerHTML = '<div class="py-10 text-center text-ink-500 font-bold">Lecture du fichier…</div>';
    const r = await fetch('/api/admin/import/sales/preview', { method: 'POST', body: fd, credentials: 'same-origin' });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { toast(j.error || 'Fichier illisible', 'err'); return viewImport(); }
    data = j;
    data.sheets.forEach((s) => s.rows.forEach((x) => { x.on = !x.duplicate; }));
    render();
  }

  function rowWarn(x) {
    const today = new Date().toISOString().slice(0, 10);
    const w = [];
    if (!x.day) w.push('Date manquante');
    else if (x.day > today) w.push('Date dans le futur');
    if (!x.unit_price) w.push('Prix manquant');
    return w;
  }
  function totals() {
    const rows = data.sheets.flatMap((s) => s.rows).filter((x) => x.on);
    const ca = rows.reduce((a, x) => a + x.qty * x.unit_price, 0);
    const cost = rows.reduce((a, x) => a + x.qty * x.unit_cost, 0);
    const bad = rows.filter((x) => rowWarn(x).length);
    return { rows, ca, profit: ca - cost, bad };
  }
  function refreshTotals() {
    const t = totals();
    $('#imp-n').textContent = t.rows.length;
    $('#imp-ca').textContent = fmt(t.ca);
    $('#imp-profit').textContent = fmt(t.profit);
    const btn = $('#imp-go');
    btn.disabled = !t.rows.length || t.bad.length > 0;
    $('#imp-bad').textContent = t.bad.length ? `${t.bad.length} ligne(s) à corriger (en rouge) ou à décocher avant l'import.` : '';
  }

  function render() {
    const s0 = data.sheets;
    page.innerHTML = `
      <div class="flex flex-wrap items-end justify-between gap-3"><div><h2 class="text-2xl font-extrabold tracking-tight">Importer mon fichier Excel</h2>
        <p class="text-sm text-ink-500">Fichier : <b>${esc(data.filename)}</b> · vérifiez les lignes, corrigez si besoin, puis importez.</p></div>
        <button id="imp-again" class="h-10 px-4 rounded-md border border-ink-200 bg-white font-bold text-sm">Choisir un autre fichier</button></div>
      ${s0.map((s, si) => card(`<div class="p-5">
        <div class="flex flex-wrap items-center gap-2 mb-3"><h3 class="font-extrabold">Feuille « ${esc(s.sheet)} »</h3><span class="text-xs text-ink-500">· en-tête ligne ${s.header_line} · ${s.rows.length} vente(s) trouvée(s)</span></div>
        <div class="flex flex-wrap gap-1.5 mb-4">${Object.entries(s.headers).map(([k, h]) => `<span class="text-[11px] rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-1"><b>${esc(h)}</b> → ${LABELS[k] || k}</span>`).join('')}</div>
        <div class="overflow-x-auto"><table class="w-full text-sm min-w-[1100px]"><thead class="text-[11px] font-bold text-ink-500 tracking-wider text-left bg-ink-50"><tr>
          <th class="p-2 w-8"><input type="checkbox" data-all="${si}" checked class="w-4 h-4 accent-emerald-600"></th><th class="p-2">LIGNE</th><th class="p-2">À VÉRIFIER</th><th class="p-2">DATE</th><th class="p-2">PRODUIT</th><th class="p-2 text-right">QTÉ</th><th class="p-2 text-right">PRIX UNIT.</th><th class="p-2 text-right">PRIX D'ACHAT UNIT.</th><th class="p-2 text-right">TOTAL</th><th class="p-2 text-right">BÉNÉFICE</th><th class="p-2">PROVENANCE</th><th class="p-2">ÉTAT</th></tr></thead>
          <tbody class="divide-y divide-ink-100">${s.rows.map((x, i) => `<tr data-r="${si}:${i}" class="${x.duplicate ? 'opacity-50' : ''}">
            <td class="p-2"><input type="checkbox" data-k="on" ${x.on ? 'checked' : ''} class="w-4 h-4 accent-emerald-600"></td>
            <td class="p-2 text-ink-400 text-xs">${x.line}</td>
            <td class="p-2 text-[11px] leading-snug min-w-[170px] max-w-[220px]" data-w></td>
            <td class="p-2"><input type="date" data-k="day" value="${x.day || ''}" class="field !h-9 text-sm !w-[150px]"></td>
            <td class="p-2"><input data-k="label" value="${esc(x.label)}" class="field !h-9 text-sm min-w-[160px]"></td>
            <td class="p-2"><input type="number" min="1" data-k="qty" value="${x.qty}" class="field !h-9 text-sm text-right !w-[80px]"></td>
            <td class="p-2"><input type="number" min="0" data-k="unit_price" value="${x.unit_price || ''}" class="field !h-9 text-sm text-right !w-[110px]"></td>
            <td class="p-2"><input type="number" min="0" data-k="unit_cost" value="${x.unit_cost || ''}" class="field !h-9 text-sm text-right !w-[110px]"></td>
            <td class="p-2 text-right font-bold whitespace-nowrap" data-t></td><td class="p-2 text-right whitespace-nowrap" data-p></td>
            <td class="p-2"><select data-k="provenance" class="field !h-9 text-sm !w-[110px]"><option value="stock" ${x.provenance === 'stock' ? 'selected' : ''}>Stock</option><option value="commande" ${x.provenance === 'commande' ? 'selected' : ''}>Commande</option></select></td>
            <td class="p-2"><select data-k="status" class="field !h-9 text-sm !w-[110px]"><option value="paye" ${x.status === 'paye' ? 'selected' : ''}>Payé</option><option value="acompte" ${x.status === 'acompte' ? 'selected' : ''}>Acompte</option><option value="credit" ${x.status === 'credit' ? 'selected' : ''}>Crédit</option></select></td></tr>`).join('')}</tbody></table></div></div>`, 'mt-4')).join('')}
      <div class="sticky bottom-0 mt-4 -mx-4 md:-mx-8 px-4 md:px-8 py-3 bg-white/95 backdrop-blur border-t border-ink-200 flex flex-wrap items-center gap-4">
        <div class="text-sm"><b id="imp-n">0</b> vente(s) · CA <b id="imp-ca">0</b> · bénéfice <b id="imp-profit">0</b></div>
        <div id="imp-bad" class="text-xs font-bold text-red-600 flex-1"></div>
        <button id="imp-go" class="h-11 px-6 rounded-md bg-emerald-600 hover:bg-emerald-700 disabled:opacity-40 disabled:cursor-not-allowed text-white font-extrabold flex items-center gap-2 ml-auto"><span class="material-symbols-outlined">upload</span>Importer dans la caisse</button>
      </div>`;
    const paint = (tr) => {
      const [si, i] = tr.dataset.r.split(':').map(Number);
      const x = data.sheets[si].rows[i];
      const t = x.qty * x.unit_price;
      tr.querySelector('[data-t]').textContent = fmt(t);
      tr.querySelector('[data-p]').textContent = x.unit_cost ? fmt(t - x.qty * x.unit_cost) : '—';
      const live = rowWarn(x);
      const info = (x.warnings || []).filter((w) => !/Date|Prix de vente manquant/.test(w));
      tr.querySelector('[data-w]').innerHTML = [
        x.duplicate ? `<div class="font-bold text-ink-600">Déjà dans la caisse (${esc(x.duplicate)})</div>` : '',
        ...live.map((w) => `<div class="font-bold text-red-600">⛔ ${esc(w)}</div>`),
        ...info.map((w) => `<div class="text-bolt-700">⚠️ ${esc(w)}</div>`),
      ].join('') || '<span class="text-emerald-700 font-bold">✓</span>';
      tr.classList.toggle('bg-red-50', x.on && live.length > 0);
      tr.querySelector('[data-k=day]').classList.toggle('!border-red-500', !x.day || live.some((w) => w.startsWith('Date')));
    };
    page.querySelectorAll('tr[data-r]').forEach((tr) => {
      paint(tr);
      tr.addEventListener('input', (e) => {
        const k = e.target.dataset.k; if (!k) return;
        const [si, i] = tr.dataset.r.split(':').map(Number);
        const x = data.sheets[si].rows[i];
        x[k] = k === 'on' ? e.target.checked : ['qty', 'unit_price', 'unit_cost'].includes(k) ? Math.max(0, Math.round(+e.target.value || 0)) : e.target.value;
        paint(tr); refreshTotals();
      });
    });
    page.querySelectorAll('[data-all]').forEach((cb) => cb.addEventListener('change', () => {
      const si = +cb.dataset.all;
      data.sheets[si].rows.forEach((x) => { x.on = cb.checked; });
      page.querySelectorAll(`tr[data-r^="${si}:"] [data-k=on]`).forEach((c) => { c.checked = cb.checked; });
      page.querySelectorAll(`tr[data-r^="${si}:"]`).forEach(paint); refreshTotals();
    }));
    $('#imp-again').onclick = () => { data = null; viewImport(); };
    $('#imp-go').onclick = async () => {
      const t = totals();
      if (!confirm(`Importer ${t.rows.length} vente(s) pour ${fmt(t.ca)} dans la caisse boutique ?`)) return;
      try {
        const r = await call('/api/admin/import/sales/commit', { method: 'POST', body: { filename: data.filename, rows: t.rows.map(({ line, day, label, qty, unit_price, unit_cost, provenance, status, customer }) => ({ line, day, label, qty, unit_price, unit_cost, provenance, status, customer })) } });
        data = null;
        page.innerHTML = card(`<div class="p-8 text-center"><span class="material-symbols-outlined text-6xl text-emerald-600">task_alt</span>
          <h2 class="text-2xl font-extrabold mt-2">${r.count} vente(s) importée(s)</h2><p class="text-ink-600 mt-1">${fmt(r.total)} du ${esc(r.from)} au ${esc(r.to)}. Elles apparaissent dans la caisse boutique et dans le tableau de bord.</p>
          <div class="mt-5 flex flex-wrap justify-center gap-2"><a href="#dashboard" class="h-11 px-5 rounded-md bg-ink text-white font-bold flex items-center gap-2"><span class="material-symbols-outlined">monitoring</span>Voir le tableau de bord</a><a href="#caisse" class="h-11 px-5 rounded-md border border-ink-200 font-bold flex items-center">Voir la caisse</a><button id="imp-more" class="h-11 px-5 rounded-md border border-ink-200 font-bold">Importer un autre fichier</button></div></div>`, 'max-w-2xl mx-auto mt-6');
        $('#imp-more').onclick = viewImport;
        toast('Import terminé ✓');
      } catch (e) { toast(e.message, 'err'); }
    };
    refreshTotals();
  }

  async function viewImport() {
    if (!['admin', 'superadmin'].includes((A.me() || {}).role)) { if (A.me()) location.hash = 'reparations'; return; }
    if (data) return render();
    page.innerHTML = `
      <h2 class="text-2xl font-extrabold tracking-tight">Importer mon fichier Excel</h2>
      <p class="text-sm text-ink-500 mt-1">Vos ventes déjà notées dans Excel (fiche « VENTE HEBDOMADAIRE ») passent directement dans la caisse boutique et le tableau de bord. Vous pouvez importer plusieurs fichiers, une semaine après l'autre.</p>
      ${card(`<label id="imp-drop" class="block p-10 text-center cursor-pointer border-2 border-dashed border-ink-300 rounded-xl m-4 hover:border-emerald-600 hover:bg-emerald-50/40 transition">
        <span class="material-symbols-outlined text-6xl text-emerald-600">upload_file</span>
        <div class="text-lg font-extrabold mt-2">Glissez votre fichier Excel ici</div><div class="text-sm text-ink-500">ou cliquez pour le choisir · format .xlsx · 8 Mo max</div>
        <input type="file" id="imp-file" accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" class="hidden"></label>
        <div class="px-6 pb-6 grid md:grid-cols-2 gap-4 text-sm text-ink-600">
          <div><b class="text-ink">Colonnes reconnues automatiquement</b><ul class="mt-1 list-disc pl-5 space-y-0.5"><li>DATE, MARQUE DE TÉLÉPHONE (ou produit), quantité, prix unitaire</li><li>prix gros (prix d'achat unitaire) ou PRIX D'ACHAT total</li><li>PROVENANCE (stock / commande), ÉTAT (payé, acompte, crédit)</li></ul></div>
          <div><b class="text-ink">Avant d'importer, vous verrez</b><ul class="mt-1 list-disc pl-5 space-y-0.5"><li>chaque ligne, modifiable (date, prix, état…)</li><li>les erreurs à corriger (date dans le futur, prix manquant)</li><li>les ventes déjà présentes, décochées pour éviter les doublons</li></ul></div>
        </div>`, 'mt-4')}
      ${card('<div id="imp-batches" class="p-5"><div class="text-sm text-ink-400">Chargement des fichiers importés…</div></div>', 'mt-4')}`;
    loadBatches();
    const drop = $('#imp-drop'), input = $('#imp-file');
    input.addEventListener('change', () => input.files[0] && sendFile(input.files[0]));
    ['dragover', 'dragenter'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('border-emerald-600'); }));
    drop.addEventListener('dragleave', () => drop.classList.remove('border-emerald-600'));
    drop.addEventListener('drop', (e) => { e.preventDefault(); const f = e.dataTransfer.files[0]; if (f) sendFile(f); });
  }

  // Fichiers déjà importés : la patronne peut en supprimer un (ses ventes sortent des calculs)
  async function loadBatches() {
    const box = $('#imp-batches');
    if (!box) return;
    let list;
    try { list = await call('/api/admin/import/sales/batches'); } catch (e) { box.innerHTML = `<p class="text-sm text-red-600">${esc(e.message)}</p>`; return; }
    const d = (x) => (x ? `${x.slice(8, 10)}/${x.slice(5, 7)}/${x.slice(0, 4)}` : '');
    box.innerHTML = `<h3 class="font-extrabold flex items-center gap-2 mb-3"><span class="material-symbols-outlined text-emerald-600">folder_open</span>Fichiers déjà importés</h3>
      ${list.length ? `<div class="divide-y divide-ink-100">${list.map((b) => `<div class="py-3 flex flex-wrap items-center gap-3">
        <span class="material-symbols-outlined text-emerald-600">description</span>
        <div class="flex-1 min-w-[200px]"><div class="font-bold break-all">${esc(b.filename || 'Fichier')}</div><div class="text-xs text-ink-500">${b.n} vente(s) du ${d(b.since)} au ${d(b.until)} · importé le ${d(b.at)}${b.user_name ? ' par ' + esc(b.user_name) : ''}</div></div>
        <div class="text-right text-sm"><b>${fmt(b.total)}</b><div class="text-xs text-emerald-700">bénéfice ${fmt(b.profit)}</div></div>
        <button data-del-imp="${esc(b.id)}" data-name="${esc(b.filename || '')}" data-n="${b.n}" class="h-9 px-3 rounded-md text-red-600 hover:bg-red-50 border border-red-200 font-bold text-sm flex items-center gap-1"><span class="material-symbols-outlined text-base">delete</span>Supprimer</button></div>`).join('')}</div>
        <p class="mt-2 text-xs text-ink-500">Supprimer un fichier retire toutes ses ventes du chiffre d'affaires, du bénéfice et de la caisse. Vous pourrez le réimporter ensuite si besoin.</p>`
        : '<p class="text-sm text-ink-400">Aucun fichier importé pour l’instant.</p>'}`;
    box.querySelectorAll('[data-del-imp]').forEach((btn) => btn.addEventListener('click', async () => {
      if (!confirm(`Supprimer l'import « ${btn.dataset.name} » et ses ${btn.dataset.n} vente(s) ?`)) return;
      try { const r = await call(`/api/admin/import/sales/batches/${encodeURIComponent(btn.dataset.delImp)}`, { method: 'DELETE' }); toast(`${r.deleted} vente(s) supprimée(s) ✓`); loadBatches(); } catch (e) { toast(e.message, 'err'); }
    }));
  }

  routes['import-excel'] = ['Importer mon Excel', viewImport];
})();
