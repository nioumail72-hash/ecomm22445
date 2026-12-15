/* CRM FAB (interface) : dépôt SAV boutique / partenaire, remise du téléphone avec signature,
   partenaires et points de période. S'ajoute à l'application admin/atelier via window.FABA. */
(function () {
  const A = window.FABA;
  if (!A) return;
  const { call, card, pill, esc, fmt, toast, $, page, date, routes } = A;
  let CFG = null;
  const cfg = async (force) => (CFG && !force ? CFG : (CFG = await call('/api/admin/sav/config')));
  const today = () => new Date().toISOString().slice(0, 10);
  const addDays = (d, n) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); };
  const monday = (d) => { const x = new Date(`${d}T00:00:00Z`); x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7)); return x.toISOString().slice(0, 10); };
  const dfr = (d) => new Date(`${String(d).slice(0, 10)}T00:00:00Z`).toLocaleDateString('fr-FR', { timeZone: 'UTC', day: 'numeric', month: 'short' });
  const role = () => (A.me() || {}).role;
  const manager = () => ['superadmin', 'admin'].includes(role());

  // ---------- Fourchettes de prix indicatives ----------
  function priceHint(src, mb, total) {
    const h = CFG && CFG.hints;
    if (!h) return '';
    if (src === 'partenaire') {
      const range = mb ? `Carte mère : à partir de ${fmt(h.mb_min)}` : `Hors carte mère : ${fmt(h.other_min)} à ${fmt(h.other_max)}`;
      if (!total) return range;
      if (mb && total < h.mb_min) return `⚠️ En dessous du tarif carte mère (${fmt(h.mb_min)} minimum).`;
      if (!mb && (total < h.other_min || total > h.other_max)) return `⚠️ Hors fourchette habituelle (${fmt(h.other_min)} à ${fmt(h.other_max)}). Panne carte mère ? Cochez la case.`;
      return `✓ ${range}`;
    }
    if (src === 'boutique' || src === 'site') {
      if (total && total < h.boutique_min) return `⚠️ En dessous du prix de départ (${fmt(h.boutique_min)}). Vérifiez avec la patronne.`;
      return h.boutique_hint || `Réparations à partir de ${fmt(h.boutique_min)}`;
    }
    return '';
  }

  // ---------- Fenêtre modale ----------
  function modal(title, icon, inner, wide) {
    const box = document.createElement('div');
    box.className = 'fixed inset-0 z-[80] bg-black/50 grid place-items-center p-3 sm:p-4';
    box.innerHTML = `<div class="bg-white rounded-xl ${wide ? 'max-w-2xl' : 'max-w-lg'} w-full p-5 shadow-xl max-h-[94vh] overflow-y-auto">
      <div class="flex items-center justify-between mb-4"><h3 class="font-extrabold text-lg flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">${icon}</span>${title}</h3><button type="button" data-x class="material-symbols-outlined text-ink-400 hover:text-ink">close</button></div>
      ${inner}</div>`;
    document.body.appendChild(box);
    const close = () => box.remove();
    box.querySelector('[data-x]').onclick = close;
    box.addEventListener('click', (e) => { if (e.target === box) close(); });
    return { box, close };
  }

  // ---------- Pavé de signature (doigt, stylet ou souris) ----------
  function signaturePad(canvas) {
    const ctx = canvas.getContext('2d');
    let drawing = false, dirty = false, last = null;
    const fit = () => {
      const r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = r.width * dpr; canvas.height = r.height * dpr;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.lineWidth = 2.4; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#0B0B0F';
      dirty = false;
    };
    const pt = (e) => { const r = canvas.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', (e) => { drawing = true; last = pt(e); canvas.setPointerCapture(e.pointerId); ctx.beginPath(); ctx.arc(last.x, last.y, 1.1, 0, Math.PI * 2); ctx.fill(); dirty = true; });
    canvas.addEventListener('pointermove', (e) => {
      if (!drawing) return;
      const p = pt(e);
      ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(p.x, p.y); ctx.stroke();
      last = p; dirty = true;
    });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => canvas.addEventListener(ev, () => { drawing = false; }));
    requestAnimationFrame(fit);
    return { clear: fit, empty: () => !dirty, data: () => (dirty ? canvas.toDataURL('image/png') : null) };
  }

  // ---------- Remise du téléphone ----------
  async function outModal(r, done) {
    await cfg();
    const partner = r.source === 'partenaire';
    const pays = Object.entries(CFG.payments).filter(([k]) => partner || k !== 'compte');
    const { box, close } = modal(`Rendre le téléphone · ${esc(r.ref)}`, 'assignment_turned_in', `
      <form id="o-form" class="space-y-4">
        <div class="rounded-lg bg-ink-50 px-3 py-2 text-sm"><b>${esc(r.brand)} ${esc(r.model)}</b> · ${esc(r.customer_name)}${r.depositor ? ` <span class="text-ink-500">(déposé par ${esc(r.depositor)})</span>` : ''}</div>
        <div><div class="label">Résultat</div>
          <div class="grid grid-cols-2 gap-2">
            <label class="cursor-pointer"><input type="radio" name="outcome" value="repare" class="peer sr-only" checked><div class="h-12 rounded-lg border-2 border-ink-200 peer-checked:border-emerald-600 peer-checked:bg-emerald-50 grid place-items-center font-extrabold text-emerald-700">✓ Réparé</div></label>
            <label class="cursor-pointer"><input type="radio" name="outcome" value="non_repare" class="peer sr-only"><div class="h-12 rounded-lg border-2 border-ink-200 peer-checked:border-red-500 peer-checked:bg-red-50 grid place-items-center font-extrabold text-red-600">✗ Pas réparé</div></label>
          </div></div>
        <div class="grid grid-cols-2 gap-3">
          <div><label class="label">Montant pièce</label><input name="part_amount" type="number" min="0" step="500" inputmode="numeric" class="field" value="${esc(r.part_amount ?? '')}" placeholder="0"></div>
          <div><label class="label">Main d'œuvre</label><input name="labor_amount" type="number" min="0" step="500" inputmode="numeric" class="field" value="${esc(r.labor_amount ?? '')}" placeholder="0"></div>
        </div>
        ${partner ? `<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="motherboard" ${r.motherboard ? 'checked' : ''} class="w-4 h-4 accent-cobalt">Panne carte mère</label>` : ''}
        <div class="rounded-lg bg-ink text-white px-4 py-3 flex items-center justify-between"><span class="text-sm font-bold">Total à encaisser</span><span id="o-total" class="text-xl font-extrabold text-bolt">0 CFA</span></div>
        <p id="o-hint" class="text-xs text-ink-500 -mt-2"></p>
        ${partner ? '<input type="hidden" name="payment_method" value="compte">' : `<div><label class="label">Règlement</label><div class="flex flex-wrap gap-2">${pays.map(([k, v], i) => `<label class="cursor-pointer"><input type="radio" name="payment_method" value="${k}" class="peer sr-only" ${i ? '' : 'checked'}><span class="inline-block rounded-full border border-ink-200 px-3 h-9 leading-9 text-sm font-bold peer-checked:bg-ink peer-checked:text-white">${esc(v)}</span></label>`).join('')}</div></div>`}
        <div><label class="label">${partner ? 'Nom de la personne qui récupère *' : 'Récupéré par'}</label><input name="picked_by" class="field" ${partner ? 'required' : ''} value="${partner ? '' : esc(r.customer_name)}" placeholder="Nom et prénom"></div>
        <div><div class="flex items-center justify-between"><span class="label !mb-0">Signature ${partner ? '' : '(facultatif)'}</span><button type="button" id="o-clear" class="text-xs font-bold text-ink-500 hover:text-red-600">Effacer</button></div>
          <canvas id="o-sig" class="mt-1 w-full h-36 rounded-lg border-2 border-dashed border-ink-300 bg-ink-50"></canvas>
          <p class="text-[11px] text-ink-500 mt-1">Faites signer avec le doigt sur l'écran.</p></div>
        <button class="w-full h-12 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">check_circle</span>Valider la remise</button>
      </form>`);
    const f = box.querySelector('#o-form');
    const pad = signaturePad(box.querySelector('#o-sig'));
    box.querySelector('#o-clear').onclick = () => pad.clear();
    const upd = () => {
      const t = (+f.part_amount.value || 0) + (+f.labor_amount.value || 0);
      box.querySelector('#o-total').textContent = fmt(t);
      box.querySelector('#o-hint').textContent = f.outcome.value === 'non_repare' && !t ? 'Pas réparé : laissez 0, ou indiquez les frais de diagnostic.' : priceHint(r.source || 'site', f.motherboard ? f.motherboard.checked : false, t);
    };
    f.addEventListener('input', upd); f.addEventListener('change', upd); upd();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const total = (+f.part_amount.value || 0) + (+f.labor_amount.value || 0);
      if (partner && pad.empty() && !confirm('Pas de signature : continuer quand même ?')) return;
      if (f.outcome.value === 'repare' && !total && !confirm('Montant à 0 : continuer quand même ?')) return;
      const btn = f.querySelector('button:not([type])'); btn.disabled = true;
      try {
        if (partner && f.motherboard && !!f.motherboard.checked !== !!r.motherboard) await call(`/api/admin/repairs/${encodeURIComponent(r.ref)}`, { method: 'PUT', body: { motherboard: f.motherboard.checked ? 1 : 0 } });
        await call(`/api/admin/sav/repairs/${encodeURIComponent(r.ref)}/out`, { method: 'POST', body: { outcome: f.outcome.value, part_amount: f.part_amount.value, labor_amount: f.labor_amount.value, payment_method: f.payment_method.value, picked_by: f.picked_by.value, signature: pad.data() } });
        close(); toast('Téléphone rendu ✓ — le reçu de prestation est prêt'); A.refreshBadge(); done && done();
      } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
    });
  }

  // ---------- Nouveau dépôt : client en boutique ou partenaire ----------
  async function viewDeposit(kind) {
    await cfg(true);
    const partner = kind === 'partenaire';
    if (partner && role() === 'reparateur') { location.hash = 'sav-depot/boutique'; return; }
    $('#page-title').textContent = partner ? 'Dépôt partenaire' : 'Client en boutique';
    // Marque : choisie dans la liste OU saisie librement si elle n'y est pas ; modèles proposés selon la marque
    const BR = CFG.brands || [];
    const devList = BR.map((b, i) => `<datalist id="ml-${i}">${b.models.map((m) => `<option value="${esc(m)}">`).join('')}</datalist>`).join('');
    const brandBox = (bg) => `<div class="space-y-2"><select data-k="brand" required class="field ${bg}"><option value="">— Marque —</option>${BR.map((b, i) => `<option value="${i}">${esc(b.name)}</option>`).join('')}<option value="autre">✏️ Autre marque…</option></select>
      <input data-k="brand_other" class="field ${bg} hidden" placeholder="Saisir la marque (ex. Ulefone, Doogee…)" maxlength="40" autocomplete="off"></div>`;
    const wireBrand = (el) => {
      const sel = el.querySelector('[data-k=brand]'), other = el.querySelector('[data-k=brand_other]'), model = el.querySelector('[data-k=model]');
      sel.addEventListener('change', () => {
        const free = sel.value === 'autre';
        other.classList.toggle('hidden', !free); other.required = free;
        if (free) other.focus();
        if (sel.value !== '' && !free) model.setAttribute('list', `ml-${sel.value}`); else model.removeAttribute('list');
      });
    };
    const readBrand = (el) => {
      const sel = el.querySelector('[data-k=brand]');
      return { brand: sel.value === 'autre' ? el.querySelector('[data-k=brand_other]').value.trim() : (BR[+sel.value] || {}).name || '', model: el.querySelector('[data-k=model]').value.trim() };
    };
    const agencies = CFG.agencies.length > 1 ? `<div><label class="label">Atelier</label><select name="agency" class="field">${CFG.agencies.map((a) => `<option>${esc(a.name)}</option>`).join('')}</select></div>` : '';
    const techSel = CFG.team.length ? `<div><label class="label">Réparateur</label><select name="assigned_to" class="field"><option value="">— Plus tard —</option>${CFG.team.map((t) => `<option value="${t.id}" ${(A.me() || {}).id === t.id ? 'selected' : ''}>${esc(t.name)}</option>`).join('')}</select></div>` : '';
    const switcher = `<div class="inline-flex rounded-lg bg-white border border-ink-200 p-1 mb-5">
      <a href="#sav-depot/boutique" class="px-4 h-9 leading-9 rounded-md text-sm font-bold ${partner ? 'text-ink-500' : 'bg-bolt text-ink'}">Client en boutique</a>
      ${role() === 'reparateur' ? '' : `<a href="#sav-depot/partenaire" class="px-4 h-9 leading-9 rounded-md text-sm font-bold ${partner ? 'bg-violet-600 text-white' : 'text-ink-500'}">Partenaire</a>`}</div>`;
    const h = CFG.hints;
    if (!partner) {
      // Un client peut déposer un ou plusieurs téléphones (mêmes marques ou non) : un seul enregistrement
      page.innerHTML = `${switcher}${devList}
        <form id="d-form" class="grid xl:grid-cols-[1fr_340px] gap-6 items-start">
          <div class="space-y-4 min-w-0">
            ${card(`<div class="p-5 md:p-6 grid sm:grid-cols-2 gap-4">
              <div><label class="label">Nom du client *</label><input name="customer_name" required class="field" placeholder="Ex. M. Kadio" autocomplete="off"></div>
              <div><label class="label">Numéro du client</label><input name="phone" inputmode="tel" class="field" placeholder="07 00 00 00 00"><p class="text-[11px] text-ink-500 mt-1">Pour le prévenir et lui envoyer le bon de dépôt et le reçu.</p></div>
            </div>`)}
            <div id="d-phones" class="space-y-4"></div>
            <button type="button" id="d-addp" class="w-full h-12 rounded-xl border-2 border-dashed border-ink-300 hover:border-bolt-700 hover:text-bolt-700 font-bold flex items-center justify-center gap-2"><span class="material-symbols-outlined">add_circle</span>Ajouter un autre téléphone du même client</button>
          </div>
          <div class="space-y-6 xl:sticky xl:top-20">
            ${card(`<div class="p-5 space-y-4">
              <div class="rounded-lg bg-bolt-50 border border-bolt-200 p-3 text-sm"><div class="font-extrabold flex items-center gap-1"><span class="material-symbols-outlined text-bolt-700">sell</span>Prix de la prestation</div><p class="text-ink-700 mt-1">${esc(h.boutique_hint || '')}</p><p class="mt-1 font-extrabold">À partir de ${fmt(h.boutique_min)} par téléphone</p></div>
              <div class="rounded-lg bg-ink text-white px-4 py-3"><div class="flex items-center justify-between"><span class="text-sm font-bold"><span id="d-count">1</span> téléphone(s)</span><span class="text-xs text-ink-300">Total annoncé</span></div><div id="d-total" class="text-2xl font-extrabold text-bolt text-right">0 CFA</div></div>
              ${agencies}${techSel}
              <button class="w-full h-12 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">save</span>Enregistrer le dépôt</button>
            </div>`)}
          </div>
        </form>`;
      const f = $('#d-form'), list = $('#d-phones');
      const renum = () => {
        [...list.children].forEach((c, i) => { c.querySelector('[data-n]').textContent = `Téléphone ${i + 1}`; c.querySelector('[data-rm]').classList.toggle('hidden', list.children.length < 2); });
        $('#d-count').textContent = list.children.length;
        $('#d-total').textContent = fmt([...list.querySelectorAll('[data-k=estimate]')].reduce((a, x) => a + (+x.value || 0), 0));
      };
      const addPhone = () => {
        const div = document.createElement('div');
        div.className = 'bg-white border border-ink-200 rounded-xl shadow-card';
        div.innerHTML = `<div class="p-5 md:p-6 space-y-4">
          <div class="flex items-center justify-between"><h3 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-bolt-700">smartphone</span><span data-n></span></h3><button type="button" data-rm class="text-sm font-bold text-ink-400 hover:text-red-600 flex items-center gap-1"><span class="material-symbols-outlined text-lg">delete</span>Retirer</button></div>
          <div class="grid sm:grid-cols-3 gap-4">
            <div><label class="label">Marque *</label>${brandBox('')}</div>
            <div><label class="label">Modèle *</label><input data-k="model" required class="field" placeholder="Ex. Note 14, Galaxy A15…" autocomplete="off" maxlength="60"></div>
            <div><label class="label">IMEI</label><input data-k="imei" inputmode="numeric" maxlength="15" class="field font-mono" placeholder="15 chiffres (*#06#)"></div>
          </div>
          <div><div class="label">Panne(s)</div><div class="flex flex-wrap gap-2">${Object.entries(CFG.issues).map(([k, v]) => `<label class="cursor-pointer"><input type="checkbox" data-issue value="${k}" class="peer sr-only"><span class="inline-block rounded-full border border-ink-200 px-3 py-1.5 text-sm font-semibold peer-checked:bg-ink peer-checked:text-white peer-checked:border-ink">${esc(v.split(' (')[0])}</span></label>`).join('')}</div></div>
          <div class="grid sm:grid-cols-[1fr_200px] gap-4">
            <div><label class="label">Détails de la panne</label><textarea data-k="description" rows="2" class="field" placeholder="Ex. écran cassé en bas à gauche, tactile OK"></textarea></div>
            <div><label class="label">Prix annoncé</label><input data-k="estimate" type="number" min="0" step="500" inputmode="numeric" class="field text-lg font-extrabold" placeholder="${h.boutique_min}"><p data-hint class="text-[11px] mt-1 text-ink-500"></p></div>
          </div></div>`;
        div.querySelector('[data-rm]').onclick = () => { div.remove(); renum(); };
        wireBrand(div);
        const est = div.querySelector('[data-k=estimate]');
        est.addEventListener('input', () => { const v = +est.value || 0; const el = div.querySelector('[data-hint]'); el.textContent = v && v < h.boutique_min ? `⚠️ En dessous du prix de départ (${fmt(h.boutique_min)}).` : ''; el.className = `text-[11px] mt-1 ${v && v < h.boutique_min ? 'text-red-600 font-bold' : 'text-ink-500'}`; renum(); });
        list.appendChild(div); renum();
        return div;
      };
      addPhone();
      $('#d-addp').onclick = () => { if (list.children.length >= 20) return toast('20 téléphones maximum par dépôt.', 'err'); addPhone().querySelector('[data-k=brand]').focus(); };
      f.addEventListener('submit', async (e) => {
        e.preventDefault();
        const items = [...list.children].map((c) => ({ ...readBrand(c), imei: c.querySelector('[data-k=imei]').value, issues: [...c.querySelectorAll('[data-issue]:checked')].map((x) => x.value), description: c.querySelector('[data-k=description]').value, estimate: c.querySelector('[data-k=estimate]').value }));
        const low = items.filter((it) => +it.estimate && +it.estimate < h.boutique_min);
        if (low.length && !confirm(`${low.length} prix annoncé(s) en dessous du prix de départ (${fmt(h.boutique_min)}). Enregistrer quand même ?`)) return;
        const body = { source: 'boutique', customer_name: f.customer_name.value, phone: f.phone.value, agency: f.agency ? f.agency.value : '', assigned_to: f.assigned_to ? f.assigned_to.value : '', items };
        try {
          const r = await call('/api/admin/sav/repairs', { method: 'POST', body });
          toast(r.refs.length > 1 ? `Dépôt de ${r.refs.length} téléphones enregistré ✓` : 'Dépôt enregistré ✓');
          location.hash = r.refs.length > 1 ? `depot/${r.deposit_ref}` : `reparation/${r.refs[0]}`;
        } catch (err) { toast(err.message, 'err'); }
      });
      f.customer_name.focus();
      return;
    }
    // Partenaire : plusieurs téléphones d'un coup, comme sur la fiche papier
    const pre = new URLSearchParams(location.hash.split('?')[1] || '').get('p');
    page.innerHTML = `${switcher}${devList}
      <form id="d-form" class="space-y-6">
        ${card(`<div class="p-5 md:p-6 grid sm:grid-cols-[1fr_1fr_auto] gap-4 items-end">
          <div><label class="label">Partenaire *</label><select name="partner_id" required class="field"><option value="">— Choisir —</option>${CFG.partners.map((p) => `<option value="${p.id}" ${String(p.id) === pre ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></div>
          <div><label class="label">Nom du déposant</label><input name="depositor" class="field" placeholder="Ex. M. Chobost"></div>
          <button type="button" id="d-newp" class="h-11 px-4 rounded-md border border-ink-200 hover:border-violet-600 hover:text-violet-700 font-bold text-sm flex items-center gap-1"><span class="material-symbols-outlined text-lg">add</span>Nouveau partenaire</button>
        </div>`)}
        ${card(`<div class="p-5 md:p-6">
          <div class="flex flex-wrap items-center justify-between gap-3 mb-3"><h2 class="font-extrabold">Téléphones déposés</h2>
            <div class="text-xs rounded-full bg-violet-50 text-violet-700 font-bold px-3 py-1.5">Carte mère : dès ${fmt(h.mb_min)} · Hors carte mère : ${fmt(h.other_min)} à ${fmt(h.other_max)}</div></div>
          <div id="d-rows" class="space-y-3"></div>
          <button type="button" id="d-add" class="mt-4 h-10 px-4 rounded-md border-2 border-dashed border-ink-300 hover:border-violet-600 hover:text-violet-700 font-bold text-sm flex items-center gap-1"><span class="material-symbols-outlined text-lg">add</span>Ajouter un téléphone</button>
        </div>`)}
        <div class="flex flex-wrap items-center justify-end gap-3">${techSel ? `<div class="w-64">${techSel}</div>` : ''}${agencies ? `<div class="w-64">${agencies}</div>` : ''}
          <button class="h-12 px-8 rounded-md bg-violet-600 hover:bg-violet-700 text-white font-extrabold flex items-center gap-2"><span class="material-symbols-outlined">save</span>Enregistrer le dépôt</button></div>
      </form>`;
    const rowsEl = $('#d-rows');
    const addRow = () => {
      const n = rowsEl.children.length + 1;
      const div = document.createElement('div');
      div.className = 'grid sm:grid-cols-[28px_1fr_1fr_1fr_1.4fr_auto_auto] gap-2 items-start rounded-lg bg-ink-50 p-2';
      div.innerHTML = `<span class="text-xs font-extrabold text-ink-400 text-center sm:pt-3">${n}</span>
        ${brandBox('!bg-white')}
        <input data-k="model" class="field !bg-white" placeholder="Modèle (ex. Note 18 Pro)" required maxlength="60" autocomplete="off">
        <input data-k="imei" inputmode="numeric" maxlength="15" class="field !bg-white font-mono" placeholder="IMEI">
        <input data-k="description" class="field !bg-white" placeholder="Problème (ex. ne s'allume pas)" required>
        <label class="flex items-center gap-1 text-xs font-bold whitespace-nowrap px-1 sm:pt-3"><input type="checkbox" data-k="motherboard" class="w-4 h-4 accent-violet-600">Carte mère</label>
        <button type="button" data-rm class="material-symbols-outlined text-ink-400 hover:text-red-600 sm:pt-3" title="Retirer">delete</button>`;
      div.querySelector('[data-rm]').onclick = () => { if (rowsEl.children.length > 1) { div.remove(); [...rowsEl.children].forEach((c, i) => { c.firstElementChild.textContent = i + 1; }); } };
      wireBrand(div);
      rowsEl.appendChild(div);
      div.querySelector('[data-k=brand]').focus();
    };
    addRow();
    $('#d-add').onclick = addRow;
    $('#d-newp').onclick = () => partnerModal(null, async (id) => { await cfg(true); location.hash = `sav-depot/partenaire?p=${id}`; viewDeposit('partenaire'); });
    $('#d-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const items = [...rowsEl.children].map((r) => ({ ...readBrand(r), imei: r.querySelector('[data-k=imei]').value, description: r.querySelector('[data-k=description]').value, motherboard: r.querySelector('[data-k=motherboard]').checked }));
      try {
        const r = await call('/api/admin/sav/repairs', { method: 'POST', body: { source: 'partenaire', partner_id: f.partner_id.value, depositor: f.depositor.value, agency: f.agency ? f.agency.value : '', assigned_to: f.assigned_to ? f.assigned_to.value : '', items } });
        toast(`${r.refs.length} téléphone(s) enregistré(s) ✓`); location.hash = r.refs.length > 1 ? `depot/${r.deposit_ref}` : `partenaire/${f.partner_id.value}`;
      } catch (err) { toast(err.message, 'err'); }
    });
  }

  // ---------- Partenaires ----------
  function partnerModal(p, done) {
    const { box, close } = modal(p ? 'Modifier le partenaire' : 'Nouveau partenaire', 'handshake', `
      <form id="p-form" class="space-y-3">
        <div><label class="label">Nom de l'entreprise *</label><input name="name" required class="field" value="${esc(p ? p.name : '')}" placeholder="Ex. Phone Store"></div>
        <div class="grid grid-cols-2 gap-3"><div><label class="label">Contact</label><input name="contact_name" class="field" value="${esc(p ? p.contact_name || '' : '')}" placeholder="Ex. M. Ibrahim"></div>
          <div><label class="label">Téléphone</label><input name="phone" inputmode="tel" class="field" value="${esc(p ? p.phone || '' : '')}"></div></div>
        <div><label class="label">Note</label><textarea name="note" rows="2" class="field" placeholder="Conditions, jour du point…">${esc(p ? p.note || '' : '')}</textarea></div>
        ${p ? `<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="active" ${p.active ? 'checked' : ''} class="w-4 h-4 accent-cobalt">Partenaire actif</label>` : ''}
        <button class="w-full h-11 rounded-md bg-violet-600 hover:bg-violet-700 text-white font-extrabold">Enregistrer</button>
      </form>`);
    const f = box.querySelector('#p-form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = { name: f.name.value, contact_name: f.contact_name.value, phone: f.phone.value, note: f.note.value };
      if (p) body.active = f.active.checked;
      try {
        const r = await call(p ? `/api/admin/sav/partners/${p.id}` : '/api/admin/sav/partners', { method: p ? 'PUT' : 'POST', body });
        close(); toast('Partenaire enregistré ✓'); done && done(p ? p.id : r.id);
      } catch (err) { toast(err.message, 'err'); }
    });
    f.name.focus();
  }
  async function viewPartners() {
    const list = await call('/api/admin/sav/partners');
    const tot = list.reduce((a, p) => ({ shop: a.shop + (p.at_shop || 0), unbilled: a.unbilled + (p.unbilled_amount || 0), unpaid: a.unpaid + p.unpaid.n }), { shop: 0, unbilled: 0, unpaid: 0 });
    const kpi = (icon, label, v, tone) => `<div class="bg-white border border-ink-200 rounded-xl p-5"><div class="flex items-center gap-2 text-ink-500 text-xs font-bold"><span class="material-symbols-outlined ${tone}">${icon}</span>${label}</div><div class="text-2xl font-extrabold mt-2">${v}</div></div>`;
    page.innerHTML = `
      <div class="grid sm:grid-cols-3 gap-4">${kpi('build', 'Téléphones partenaires à l’atelier', tot.shop, 'text-cobalt')}${kpi('pending_actions', 'Rendus, pas encore facturés', fmt(tot.unbilled), 'text-bolt-700')}${kpi('account_balance_wallet', 'Points non payés', fmt(tot.unpaid), 'text-red-600')}</div>
      <div class="mt-6 flex flex-wrap gap-2"><button id="p-new" class="h-10 px-4 rounded-md bg-violet-600 hover:bg-violet-700 text-white font-extrabold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">add_business</span>Nouveau partenaire</button>
        <a href="#sav-depot/partenaire" class="h-10 px-4 rounded-md border border-ink-200 hover:border-violet-600 hover:text-violet-700 font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">domain_add</span>Enregistrer un dépôt</a></div>
      <div class="mt-4 grid md:grid-cols-2 xl:grid-cols-3 gap-4">${list.map((p) => `
        <a href="#partenaire/${p.id}" class="bg-white border border-ink-200 rounded-xl p-5 hover:shadow-card hover:border-violet-300 transition block ${p.active ? '' : 'opacity-60'}">
          <div class="flex items-start justify-between gap-2"><div><div class="font-extrabold text-lg">${esc(p.name)}</div><div class="text-xs text-ink-500">${esc([p.contact_name, p.phone].filter(Boolean).join(' · ') || '—')}</div></div>
            <span class="w-10 h-10 rounded-full bg-violet-100 text-violet-700 grid place-items-center font-extrabold">${esc(p.name.trim()[0].toUpperCase())}</span></div>
          <div class="mt-4 grid grid-cols-3 gap-2 text-center">
            <div class="rounded-lg bg-ink-50 py-2"><div class="text-lg font-extrabold">${p.at_shop || 0}</div><div class="text-[10px] font-bold text-ink-500">À L'ATELIER</div></div>
            <div class="rounded-lg bg-bolt-50 py-2"><div class="text-sm font-extrabold leading-7">${fmt(p.unbilled_amount || 0)}</div><div class="text-[10px] font-bold text-ink-500">À FACTURER</div></div>
            <div class="rounded-lg ${p.unpaid.n ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'} py-2"><div class="text-sm font-extrabold leading-7">${p.unpaid.n ? fmt(p.unpaid.n) : 'À jour'}</div><div class="text-[10px] font-bold">IMPAYÉ</div></div>
          </div>
          <div class="mt-3 text-[11px] text-ink-500">${p.total || 0} téléphone(s) au total${p.last_in ? ` · dernier dépôt ${date(p.last_in)}` : ''}</div>
        </a>`).join('') || `<div class="md:col-span-2 xl:col-span-3 bg-white border border-dashed border-ink-300 rounded-xl p-10 text-center text-ink-500">Aucun partenaire. Ajoutez l'entreprise qui vous confie ses téléphones.</div>`}</div>`;
    $('#p-new').onclick = () => partnerModal(null, (id) => { location.hash = `partenaire/${id}`; });
  }

  async function viewPartner(arg) {
    const [id, qs] = String(arg).split('?');
    const q = new URLSearchParams(qs || '');
    const from = q.get('from') || monday(today());
    const to = q.get('to') || addDays(from, 6);
    const [d] = await Promise.all([call(`/api/admin/sav/partners/${id}?from=${from}&to=${to}`), cfg()]);
    const p = d.partner;
    $('#page-title').textContent = p.name;
    const go = (f, t) => { location.hash = `partenaire/${id}?from=${f}&to=${t}`; };
    const ST = A.REPAIR_STATUS;
    const statusCell = (r) => r.status === 'recuperee' ? `<span class="font-bold ${r.outcome === 'non_repare' ? 'text-red-600' : 'text-emerald-700'}">${r.outcome === 'non_repare' ? 'Rendu non réparé' : 'OK réparé'}</span>` : pill(ST[r.status] || [r.status, '']);
    const table = (rows, opts = {}) => `<div class="overflow-x-auto"><table class="w-full text-sm min-w-[900px]">
      <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="px-3 py-2.5">DÉPÔT</th><th class="px-3 py-2.5">DÉPOSANT</th><th class="px-3 py-2.5">MODÈLE</th><th class="px-3 py-2.5">IMEI</th><th class="px-3 py-2.5">PROBLÈME</th><th class="px-3 py-2.5">STATUT</th><th class="px-3 py-2.5">SORTIE</th><th class="px-3 py-2.5">RÉCUPÉRÉ PAR</th><th class="px-3 py-2.5 text-right">MONTANT</th>${opts.action ? '<th></th>' : ''}</tr></thead>
      <tbody class="divide-y divide-ink-100">${rows.map((r) => `<tr class="hover:bg-ink-50">
        <td class="px-3 py-2.5 whitespace-nowrap">${dfr(r.created_at)}</td><td class="px-3 py-2.5">${esc(r.depositor || '—')}</td>
        <td class="px-3 py-2.5"><a href="#reparation/${esc(r.ref)}" class="font-bold hover:text-cobalt">${esc(r.brand)} ${esc(r.model)}</a>${r.motherboard ? ' <span class="text-[10px] font-extrabold text-red-600">CM</span>' : ''}</td>
        <td class="px-3 py-2.5 font-mono text-xs">${esc(r.imei || '')}</td><td class="px-3 py-2.5 text-xs text-ink-600 max-w-[220px]">${esc([...(r.issue_labels || []), r.description].filter(Boolean).join(' · '))}</td>
        <td class="px-3 py-2.5">${statusCell(r)}</td><td class="px-3 py-2.5 whitespace-nowrap">${r.out_at ? dfr(r.out_at) : ''}</td>
        <td class="px-3 py-2.5 text-xs">${esc(r.picked_by || '')}${r.has_signature || r.signature ? ' ✍️' : ''}</td>
        <td class="px-3 py-2.5 text-right font-extrabold whitespace-nowrap">${r.status === 'recuperee' ? fmt(r.total_amount || 0) : ''}</td>
        ${opts.action ? `<td class="px-3 py-2.5 text-right"><button data-out="${esc(r.ref)}" class="h-8 px-3 rounded-md bg-emerald-600 text-white text-xs font-extrabold whitespace-nowrap">Rendre</button></td>` : ''}</tr>`).join('') || `<tr><td colspan="10" class="px-3 py-8 text-center text-ink-500">${opts.empty || 'Rien ici.'}</td></tr>`}</tbody></table></div>`;
    const unbilledTotal = d.unbilled.reduce((a, r) => a + (r.total_amount || 0), 0);
    const periodDone = d.period.filter((r) => r.status === 'recuperee');
    const periodTotal = periodDone.reduce((a, r) => a + (r.total_amount || 0), 0);
    const pays = Object.entries(CFG.payments).filter(([k]) => k !== 'compte');
    page.innerHTML = `
      <a href="#partenaires" class="inline-flex items-center gap-1 text-sm font-bold text-ink-500 hover:text-cobalt mb-4"><span class="material-symbols-outlined text-lg">arrow_back</span>Tous les partenaires</a>
      <div class="rounded-2xl bg-gradient-to-br from-violet-700 to-violet-500 text-white p-6 flex flex-wrap items-center justify-between gap-4">
        <div><div class="text-[11px] font-extrabold tracking-widest text-violet-200">PARTENAIRE</div><div class="text-2xl font-extrabold">${esc(p.name)}</div><div class="text-sm text-violet-100">${esc([p.contact_name, p.phone].filter(Boolean).join(' · ') || '')}</div>${p.note ? `<div class="text-xs text-violet-200 mt-1">${esc(p.note)}</div>` : ''}</div>
        <div class="flex flex-wrap gap-2">
          <a href="#sav-depot/partenaire?p=${p.id}" class="h-10 px-4 rounded-md bg-white text-violet-700 font-extrabold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">add</span>Nouveau dépôt</a>
          ${role() !== 'reparateur' ? '<button id="p-edit" class="h-10 px-4 rounded-md bg-white/15 hover:bg-white/25 font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">edit</span>Modifier</button>' : ''}
        </div>
        <div class="w-full grid grid-cols-2 md:grid-cols-4 gap-3">
          ${[['À l’atelier', p.at_shop || 0], ['Rendus non facturés', fmt(p.unbilled_amount || 0)], ['Impayé', fmt(p.unpaid.n)], ['Total confiés', p.total || 0]].map(([k, v]) => `<div class="rounded-xl bg-white/10 px-4 py-3"><div class="text-[10px] font-extrabold tracking-wider text-violet-200">${k.toUpperCase()}</div><div class="text-xl font-extrabold">${v}</div></div>`).join('')}
        </div>
      </div>

      ${card(`<div class="p-5"><h2 class="font-extrabold flex items-center gap-2 mb-3"><span class="material-symbols-outlined text-cobalt">build</span>À l'atelier (${d.at_shop.length})</h2>${table(d.at_shop, { action: true, empty: 'Aucun téléphone de ce partenaire à l’atelier.' })}</div>`, 'mt-6')}

      ${card(`<div class="p-5">
        <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-violet-600">date_range</span>Fiche de la période</h2>
          <div class="flex items-center gap-1">
            <button data-wk="-7" class="w-9 h-9 rounded-md border border-ink-200 hover:border-ink-400 material-symbols-outlined">chevron_left</button>
            <input type="date" id="pf" value="${from}" class="field !h-9 !w-auto text-sm"><span class="text-ink-400">→</span><input type="date" id="pt" value="${to}" class="field !h-9 !w-auto text-sm">
            <button data-wk="7" class="w-9 h-9 rounded-md border border-ink-200 hover:border-ink-400 material-symbols-outlined">chevron_right</button>
            <a href="/api/admin/sav/partners/${p.id}/preview.pdf?from=${from}&to=${to}" target="_blank" class="h-9 px-3 rounded-md border border-ink-200 hover:border-cobalt hover:text-cobalt font-bold text-sm flex items-center gap-1"><span class="material-symbols-outlined text-lg">picture_as_pdf</span>Fiche PDF</a>
          </div></div>
        <p class="text-xs text-ink-500 mb-3">Du ${dfr(from)} au ${dfr(to)} : ${d.period.length} téléphone(s), ${periodDone.length} rendu(s) pour <b>${fmt(periodTotal)}</b>.</p>
        ${table(d.period, { empty: 'Aucun mouvement sur cette période.' })}</div>`, 'mt-6')}

      <div class="mt-6 grid xl:grid-cols-[1fr_1fr] gap-6 items-start">
        ${card(`<div class="p-5">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-bolt-700">receipt_long</span>Faire le point</h2>
          <p class="text-sm text-ink-600 mt-1">Regroupe tous les téléphones rendus jusqu'au ${dfr(to)} et pas encore facturés, dans un point à remettre au partenaire (PDF), puis à marquer payé.</p>
          <div class="mt-4 rounded-xl bg-ink text-white p-4 flex items-center justify-between"><div><div class="text-[11px] font-extrabold tracking-wider text-ink-300">À FACTURER</div><div class="text-sm text-ink-300">${d.unbilled.length} téléphone(s)</div></div><div class="text-2xl font-extrabold text-bolt">${fmt(unbilledTotal)}</div></div>
          ${role() !== 'reparateur' ? `<button id="st-make" ${d.unbilled.length ? '' : 'disabled'} class="mt-4 w-full h-11 rounded-md bg-bolt hover:bg-bolt-400 disabled:opacity-50 font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">done_all</span>Clôturer le point du ${dfr(from)} au ${dfr(to)}</button>` : ''}
        </div>`)}
        ${card(`<div class="p-5"><h2 class="font-extrabold flex items-center gap-2 mb-3"><span class="material-symbols-outlined text-emerald-600">payments</span>Points & paiements</h2>
          <div class="divide-y divide-ink-100">${d.statements.map((s) => `<div class="py-3 flex flex-wrap items-center justify-between gap-2">
            <div><div class="font-bold">${dfr(s.period_start)} → ${dfr(s.period_end)} <span class="text-xs text-ink-400 font-normal">${esc(s.ref)}</span></div><div class="text-xs text-ink-500">${s.count} téléphone(s) · ${fmt(s.total)}</div></div>
            <div class="flex items-center gap-2">
              ${s.paid_at ? `${pill([`Payé ${dfr(s.paid_at)}`, 'bg-emerald-100 text-emerald-700'])}${role() !== 'reparateur' ? `<button data-unpay="${s.id}" class="text-[11px] font-bold text-ink-400 hover:text-red-600">annuler</button>` : ''}`
                : `${pill(['Non payé', 'bg-red-100 text-red-700'])}${role() !== 'reparateur' ? `<select data-method="${s.id}" class="field !h-8 !w-auto !py-0 text-xs">${pays.map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select><button data-pay="${s.id}" class="h-8 px-3 rounded-md bg-emerald-600 text-white text-xs font-extrabold">Payé</button>` : ''}`}
              <a href="/api/admin/sav/statements/${s.id}/pdf" target="_blank" class="material-symbols-outlined text-ink-400 hover:text-cobalt" title="PDF">picture_as_pdf</a>
              ${manager() && !s.paid_at ? `<button data-stdel="${s.id}" class="material-symbols-outlined text-ink-400 hover:text-red-600" title="Supprimer ce point">delete</button>` : ''}
            </div></div>`).join('') || '<p class="text-sm text-ink-500 py-4">Aucun point pour l’instant.</p>'}</div></div>`)}
      </div>`;
    page.querySelectorAll('[data-wk]').forEach((b) => b.addEventListener('click', () => { const n = +b.dataset.wk; go(addDays(from, n), addDays(to, n)); }));
    ['#pf', '#pt'].forEach((s) => $(s).addEventListener('change', () => { const f = $('#pf').value, t = $('#pt').value; if (f && t && t >= f) go(f, t); }));
    if ($('#p-edit')) $('#p-edit').onclick = () => partnerModal(p, () => viewPartner(arg));
    page.querySelectorAll('[data-out]').forEach((b) => b.addEventListener('click', async () => { const r = await call(`/api/admin/repairs/${encodeURIComponent(b.dataset.out)}`); outModal(r, () => viewPartner(arg)); }));
    if ($('#st-make')) $('#st-make').onclick = async () => {
      if (!confirm(`Clôturer le point : ${d.unbilled.length} téléphone(s) pour ${fmt(unbilledTotal)} ?`)) return;
      try { const r = await call('/api/admin/sav/statements', { method: 'POST', body: { partner_id: p.id, from, to } }); toast('Point créé ✓'); window.open(`/api/admin/sav/statements/${r.id}/pdf`, '_blank'); viewPartner(arg); }
      catch (err) { toast(err.message, 'err'); }
    };
    page.querySelectorAll('[data-pay]').forEach((b) => b.addEventListener('click', async () => {
      try { await call(`/api/admin/sav/statements/${b.dataset.pay}/pay`, { method: 'POST', body: { method: page.querySelector(`[data-method="${b.dataset.pay}"]`).value } }); toast('Paiement enregistré ✓'); viewPartner(arg); } catch (err) { toast(err.message, 'err'); }
    }));
    page.querySelectorAll('[data-unpay]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Annuler ce paiement ?')) return;
      try { await call(`/api/admin/sav/statements/${b.dataset.unpay}/pay`, { method: 'POST', body: { paid: false } }); viewPartner(arg); } catch (err) { toast(err.message, 'err'); }
    }));
    page.querySelectorAll('[data-stdel]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Supprimer ce point ? Les téléphones redeviennent « à facturer ».')) return;
      try { await call(`/api/admin/sav/statements/${b.dataset.stdel}`, { method: 'DELETE' }); toast('Point supprimé'); viewPartner(arg); } catch (err) { toast(err.message, 'err'); }
    }));
  }

  // ---------- Enregistrement des pages ----------
  // ---------- Dépôt groupé : plusieurs téléphones enregistrés ensemble ----------
  async function groupOutModal(g, done) {
    await cfg();
    const partner = g.source === 'partenaire';
    const todo = g.items.filter((r) => r.status !== 'recuperee');
    const pays = Object.entries(CFG.payments).filter(([k]) => partner || k !== 'compte');
    const { box, close } = modal(`Rendre les téléphones · ${esc(g.deposit_ref)}`, 'assignment_turned_in', `
      <form id="g-form" class="space-y-4">
        <div class="rounded-lg bg-ink-50 px-3 py-2 text-sm"><b>${esc(partner ? g.partner.name : g.customer_name)}</b>${g.depositor ? ` <span class="text-ink-500">(déposé par ${esc(g.depositor)})</span>` : ''} · cochez les téléphones rendus maintenant</div>
        <div class="space-y-2">${todo.map((r) => `<div data-ref="${esc(r.ref)}" class="rounded-lg border border-ink-200 p-3">
          <label class="flex items-center gap-2 font-bold text-sm"><input type="checkbox" data-on checked class="w-4 h-4 accent-emerald-600"><span class="flex-1">${esc(r.brand)} ${esc(r.model)} <span class="text-[11px] font-normal text-ink-500">${esc(r.ref)}${r.quote_amount ? ' · annoncé ' + fmt(r.quote_amount) : ''}</span></span></label>
          <div data-body class="mt-2 grid grid-cols-[1fr_1fr_1fr] sm:grid-cols-[150px_1fr_1fr] gap-2">
            <select data-k="outcome" class="field !h-10 text-sm"><option value="repare">✓ Réparé</option><option value="non_repare">✗ Pas réparé</option></select>
            <input data-k="part_amount" type="number" min="0" step="500" inputmode="numeric" class="field !h-10 text-sm" placeholder="Pièce" value="${esc(r.part_amount ?? '')}">
            <input data-k="labor_amount" type="number" min="0" step="500" inputmode="numeric" class="field !h-10 text-sm" placeholder="Main d'œuvre" value="${esc(r.labor_amount ?? (r.part_amount ? '' : r.quote_amount ?? ''))}">
          </div></div>`).join('')}</div>
        <div class="rounded-lg bg-ink text-white px-4 py-3 flex items-center justify-between"><span class="text-sm font-bold">Total à encaisser · <span id="g-n"></span> tél.</span><span id="g-total" class="text-xl font-extrabold text-bolt">0 CFA</span></div>
        ${partner ? '<input type="hidden" name="payment_method" value="compte">' : `<div><label class="label">Règlement</label><div class="flex flex-wrap gap-2">${pays.map(([k, v], i) => `<label class="cursor-pointer"><input type="radio" name="payment_method" value="${k}" class="peer sr-only" ${i ? '' : 'checked'}><span class="inline-block rounded-full border border-ink-200 px-3 h-9 leading-9 text-sm font-bold peer-checked:bg-ink peer-checked:text-white">${esc(v)}</span></label>`).join('')}</div></div>`}
        <div><label class="label">${partner ? 'Nom de la personne qui récupère *' : 'Récupéré par'}</label><input name="picked_by" class="field" ${partner ? 'required' : ''} value="${partner ? '' : esc(g.customer_name)}" placeholder="Nom et prénom"></div>
        <div><div class="flex items-center justify-between"><span class="label !mb-0">Signature (une seule pour tous les téléphones)</span><button type="button" id="g-clear" class="text-xs font-bold text-ink-500 hover:text-red-600">Effacer</button></div>
          <canvas id="g-sig" class="mt-1 w-full h-36 rounded-lg border-2 border-dashed border-ink-300 bg-ink-50"></canvas></div>
        <button class="w-full h-12 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">check_circle</span>Valider la remise</button>
      </form>`, true);
    const f = box.querySelector('#g-form');
    const pad = signaturePad(box.querySelector('#g-sig'));
    box.querySelector('#g-clear').onclick = () => pad.clear();
    const rows = () => [...f.querySelectorAll('[data-ref]')];
    const upd = () => {
      let t = 0, n = 0;
      rows().forEach((el) => { const on = el.querySelector('[data-on]').checked; el.querySelector('[data-body]').classList.toggle('opacity-40', !on); if (on) { n++; t += (+el.querySelector('[data-k=part_amount]').value || 0) + (+el.querySelector('[data-k=labor_amount]').value || 0); } });
      box.querySelector('#g-total').textContent = fmt(t); box.querySelector('#g-n').textContent = n;
    };
    f.addEventListener('input', upd); f.addEventListener('change', upd); upd();
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const items = rows().filter((el) => el.querySelector('[data-on]').checked).map((el) => ({ ref: el.dataset.ref, outcome: el.querySelector('[data-k=outcome]').value, part_amount: el.querySelector('[data-k=part_amount]').value, labor_amount: el.querySelector('[data-k=labor_amount]').value }));
      if (!items.length) return toast('Cochez au moins un téléphone.', 'err');
      if (partner && pad.empty() && !confirm('Pas de signature : continuer quand même ?')) return;
      const zero = items.filter((it) => it.outcome === 'repare' && !(+it.part_amount || 0) && !(+it.labor_amount || 0));
      if (zero.length && !confirm(`${zero.length} téléphone(s) réparé(s) à 0 F : continuer quand même ?`)) return;
      const btn = f.querySelector('button:not([type])'); btn.disabled = true;
      try {
        const r = await call(`/api/admin/sav/deposits/${encodeURIComponent(g.deposit_ref)}/out`, { method: 'POST', body: { items, payment_method: f.payment_method.value, picked_by: f.picked_by.value, signature: pad.data() } });
        close(); toast(`${r.count} téléphone(s) rendu(s) ✓ — ${fmt(r.total)}`); A.refreshBadge(); done && done();
      } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
    });
  }

  async function viewDepot(dep) {
    const g = await call(`/api/admin/sav/deposits/${encodeURIComponent(dep)}`);
    const partner = g.source === 'partenaire';
    const who = partner ? g.partner.name : g.customer_name;
    const phone = partner ? (g.partner && g.partner.phone) : g.phone;
    const abs = (u) => location.origin + u;
    const msgDepot = `Bonjour ${who}, voici votre bon de dépôt ${g.deposit_ref} (${g.count} téléphone(s)) chez FAB : ${abs(g.depot_url)}`;
    const msgDone = `Bonjour ${who}, merci ! Voici votre reçu de prestation ${g.deposit_ref} (${g.returned} téléphone(s), ${fmt(g.total)}) : ${abs(g.prestation_url)}`;
    page.innerHTML = `
      <div class="flex flex-wrap items-center gap-2 mb-4 text-sm"><a href="#reparations" class="font-bold text-cobalt flex items-center gap-1"><span class="material-symbols-outlined text-lg">arrow_back</span>Réparations</a>${partner ? `<span class="text-ink-300">·</span><a href="#partenaire/${g.partner.id}" class="font-bold text-violet-700">${esc(g.partner.name)}</a>` : ''}</div>
      <div class="rounded-2xl ${partner ? 'bg-violet-700' : 'bg-ink'} text-white p-6 flex flex-wrap items-center gap-5">
        <span class="w-14 h-14 rounded-xl bg-white/10 grid place-items-center"><span class="material-symbols-outlined text-3xl">${partner ? 'domain' : 'inventory_2'}</span></span>
        <div class="flex-1 min-w-[220px]"><div class="text-xs font-extrabold tracking-widest ${partner ? 'text-violet-200' : 'text-bolt'}">DÉPÔT GROUPÉ · ${partner ? 'PARTENAIRE' : 'CLIENT EN BOUTIQUE'}</div>
          <div class="text-2xl font-extrabold">${esc(who)}</div><div class="text-sm opacity-80">${esc(g.deposit_ref)} · ${date(g.created_at)}${g.depositor ? ` · déposé par ${esc(g.depositor)}` : ''}${phone ? ` · ${esc(phone)}` : ''}</div></div>
        <div class="grid grid-cols-3 gap-4 text-center"><div><div class="text-2xl font-extrabold">${g.count}</div><div class="text-[11px] opacity-70">téléphones</div></div><div><div class="text-2xl font-extrabold">${g.at_shop}</div><div class="text-[11px] opacity-70">à l'atelier</div></div><div><div class="text-2xl font-extrabold">${g.returned}</div><div class="text-[11px] opacity-70">rendus</div></div></div>
      </div>
      <div class="mt-4 flex flex-wrap gap-2">
        ${g.at_shop ? `<button id="g-out" class="h-11 px-5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center gap-2"><span class="material-symbols-outlined">assignment_turned_in</span>Rendre ${g.at_shop > 1 ? 'les téléphones' : 'le téléphone'}</button>` : ''}
        <a href="/api/admin/sav/deposits/${encodeURIComponent(g.deposit_ref)}/pdf" target="_blank" class="h-11 px-4 rounded-md border border-ink-200 bg-white hover:border-ink-400 font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">description</span>Bon de dépôt</a>
        ${g.returned ? `<a href="/api/admin/sav/deposits/${encodeURIComponent(g.deposit_ref)}/pdf?type=prestation" target="_blank" class="h-11 px-4 rounded-md border border-ink-200 bg-white hover:border-ink-400 font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">receipt_long</span>Reçu de prestation</a>` : ''}
        ${phone ? `<a href="${A.waLink(phone, g.returned ? msgDone : msgDepot)}" target="_blank" class="h-11 px-4 rounded-md bg-[#22C55E] hover:bg-[#16A34A] text-white font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">chat</span>Envoyer ${g.returned ? 'le reçu' : 'le bon'} sur WhatsApp</a>` : ''}
      </div>
      ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[720px]"><thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="px-4 py-3">#</th><th class="px-4 py-3">APPAREIL</th><th class="px-4 py-3">PANNE</th><th class="px-4 py-3">STATUT</th><th class="px-4 py-3 text-right">ANNONCÉ</th><th class="px-4 py-3 text-right">FACTURÉ</th><th class="px-4 py-3"></th></tr></thead>
        <tbody class="divide-y divide-ink-100">${g.items.map((r, i) => `<tr class="hover:bg-ink-50 cursor-pointer" data-go="${esc(r.ref)}">
          <td class="px-4 py-3 text-ink-400 font-bold">${i + 1}</td>
          <td class="px-4 py-3"><b>${esc(r.brand)} ${esc(r.model)}</b><div class="text-[11px] text-ink-500">${esc(r.ref)}${r.imei ? ' · IMEI ' + esc(r.imei) : ''}${r.motherboard ? ' · carte mère' : ''}</div></td>
          <td class="px-4 py-3 text-ink-600 max-w-[260px]">${esc([...(r.issue_labels || []).map((x) => x.split(' (')[0]), r.description].filter(Boolean).join(' · ') || '—')}</td>
          <td class="px-4 py-3">${pill(A.REPAIR_STATUS[r.status] || [r.status, 'bg-ink-100'])}${r.status === 'recuperee' ? `<div class="text-[11px] mt-1 font-bold ${r.outcome === 'non_repare' ? 'text-red-600' : 'text-emerald-700'}">${r.outcome === 'non_repare' ? 'Pas réparé' : 'Réparé'}</div>` : ''}</td>
          <td class="px-4 py-3 text-right">${r.quote_amount ? fmt(r.quote_amount) : '—'}</td>
          <td class="px-4 py-3 text-right font-bold">${r.status === 'recuperee' ? fmt(r.total_amount || 0) : '—'}</td>
          <td class="px-4 py-3 text-right"><span class="material-symbols-outlined text-ink-300">chevron_right</span></td></tr>`).join('')}</tbody>
        <tfoot class="bg-ink-50 font-extrabold"><tr><td colspan="4" class="px-4 py-3 text-right text-xs text-ink-500">TOTAL</td><td class="px-4 py-3 text-right">${fmt(g.quote_total)}</td><td class="px-4 py-3 text-right">${fmt(g.total)}</td><td></td></tr></tfoot></table></div>`, 'mt-4')}`;
    page.querySelectorAll('[data-go]').forEach((tr) => tr.addEventListener('click', () => { location.hash = `reparation/${tr.dataset.go}`; }));
    if ($('#g-out')) $('#g-out').onclick = () => groupOutModal(g, () => viewDepot(dep));
  }
  // ---------- Retrouver un client (réservation en ligne, dépôt, commande du site) ----------
  const ORDER_ST = { nouvelle: ['Nouvelle', 'bg-bolt text-ink'], en_attente_acompte: ['Attente acompte', 'bg-amber-100 text-amber-800'], confirmee: ['Confirmée', 'bg-cobalt-50 text-cobalt'], en_livraison: ['En livraison', 'bg-indigo-50 text-indigo-700'], livree: ['Remise / livrée', 'bg-emerald-100 text-emerald-700'], annulee: ['Annulée', 'bg-red-100 text-red-700'] };
  const SRC_L = { site: ['Réservation en ligne', 'bg-cobalt-50 text-cobalt'], boutique: ['Boutique', 'bg-bolt-100 text-bolt-700'], partenaire: ['Partenaire', 'bg-violet-100 text-violet-700'] };
  async function viewLookup(arg) {
    await cfg();
    $('#page-title').textContent = 'Retrouver un client';
    const q0 = arg ? decodeURIComponent(arg) : '';
    const shop = role() !== 'reparateur';
    page.innerHTML = `
      <form id="lk-form" class="max-w-3xl">
        <label class="label">${shop ? 'N° de réservation ou de commande, nom, téléphone ou IMEI' : 'N° de réservation, nom, téléphone ou IMEI'}</label>
        <div class="flex gap-2"><div class="relative flex-1"><span class="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-ink-400">search</span>
          <input name="q" value="${esc(q0)}" class="field !pl-10 !bg-white !h-12 text-lg font-bold" placeholder="Ex. REP-7K2M9Q${shop ? ', FAB-…' : ''}, 07 00 00 00 00, Kouassi" autocomplete="off" autofocus></div>
          <button class="h-12 px-5 rounded-md bg-ink text-white font-extrabold">Rechercher</button></div>
        <p class="text-[11px] text-ink-500 mt-1">Le client a réservé sur le site ? Demandez-lui le numéro reçu par SMS/WhatsApp ou son numéro de téléphone.</p>
      </form>
      <div id="lk-res" class="mt-6 space-y-6 max-w-4xl"></div>`;
    const res = $('#lk-res');
    $('#lk-form').addEventListener('submit', (e) => { e.preventDefault(); const q = e.target.q.value.trim(); history.replaceState(null, '', `#recherche/${encodeURIComponent(q)}`); run(q); });
    async function run(q) {
      if (q.length < 2) { res.innerHTML = ''; return; }
      res.innerHTML = '<div class="text-ink-500">Recherche…</div>';
      let d;
      try { d = await call(`/api/admin/sav/lookup?q=${encodeURIComponent(q)}`); } catch (err) { res.innerHTML = ''; return toast(err.message, 'err'); }
      const rep = d.repairs.map((r) => `
        <div class="bg-white border border-ink-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
          <span class="w-10 h-10 rounded-lg bg-ink-50 grid place-items-center"><span class="material-symbols-outlined text-ink-600">smartphone</span></span>
          <a href="#reparation/${esc(r.ref)}" class="flex-1 min-w-[200px]"><b class="block">${esc(r.brand)} ${esc(r.model)} <span class="text-ink-400 font-bold text-xs">${esc(r.ref)}</span></b>
            <span class="text-xs text-ink-600">${esc(r.customer_name)}${r.phone ? ' · ' + esc(r.phone) : ''}${r.source === 'site' ? ` · RDV ${A.rdv(r.appointment_date, r.appointment_time)}` : ` · déposé le ${date(r.created_at)}`}${r.deposit_ref ? ' · ' + esc(r.deposit_ref) : ''}</span></a>
          <span class="flex flex-wrap items-center gap-1">${pill(SRC_L[r.source] || SRC_L.site)}${pill(A.REPAIR_STATUS[r.status] || [r.status, ''])}</span>
          ${['nouvelle', 'confirmee'].includes(r.status) ? `<button data-arrive="${esc(r.ref)}" class="h-10 px-4 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold text-sm flex items-center gap-1"><span class="material-symbols-outlined text-lg">how_to_reg</span>Client arrivé</button>` : ''}
        </div>`).join('');
      const ord = d.orders.map((o) => {
        const rest = Math.max(0, o.total - (o.deposit_status === 'valide' ? o.deposit_amount : 0));
        const open = !['livree', 'annulee'].includes(o.status);
        return `<div class="bg-white border border-ink-200 rounded-xl p-4 space-y-3">
          <div class="flex flex-wrap items-center gap-3"><span class="w-10 h-10 rounded-lg bg-cobalt-50 grid place-items-center"><span class="material-symbols-outlined text-cobalt">shopping_bag</span></span>
            <span class="flex-1 min-w-[200px]"><b class="block">Commande ${esc(o.ref)}</b><span class="text-xs text-ink-600">${esc(o.customer_name)} · ${esc(o.phone)} · ${date(o.created_at)} · ${o.delivery_mode === 'retrait' ? 'Retrait en boutique' : esc(o.city)}</span></span>
            ${pill(ORDER_ST[o.status] || [o.status, ''])}</div>
          <div class="rounded-lg bg-ink-50 divide-y divide-ink-100 text-sm">${o.items.map((i) => `<div class="px-3 py-1.5 flex justify-between gap-3"><span>${i.qty} × ${esc(i.name)}</span><b>${fmt(i.qty * i.price)}</b></div>`).join('')}</div>
          <div class="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm"><span>Total <b>${fmt(o.total)}</b></span>${o.deposit_amount ? `<span>Acompte ${fmt(o.deposit_amount)} ${o.deposit_status === 'valide' ? '<b class="text-emerald-700">validé</b>' : `<b class="text-amber-700">${o.deposit_status === 'a_verifier' ? 'à vérifier' : 'non reçu'}</b>`}</span>` : ''}${open ? `<span>Reste à encaisser <b class="text-lg">${fmt(rest)}</b></span>` : ''}</div>
          ${open ? `<button data-hand="${esc(o.ref)}" data-rest="${rest}" class="h-11 px-5 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold text-sm flex items-center gap-2"><span class="material-symbols-outlined text-lg">handshake</span>Remettre au client</button>` : ''}
        </div>`;
      }).join('');
      res.innerHTML = (rep ? `<section><h2 class="font-extrabold mb-2 flex items-center gap-2"><span class="material-symbols-outlined">build</span>Réparations et réservations (${d.repairs.length})</h2><div class="space-y-2">${rep}</div></section>` : '')
        + (ord ? `<section><h2 class="font-extrabold mb-2 flex items-center gap-2"><span class="material-symbols-outlined">shopping_bag</span>Commandes du site (${d.orders.length})</h2><div class="space-y-3">${ord}</div></section>` : '')
        || `<div class="bg-white border border-ink-200 rounded-xl p-8 text-center text-ink-500">Aucun résultat pour « ${esc(q)} ». Vérifiez le numéro ou cherchez par téléphone.</div>`;
      res.querySelectorAll('[data-arrive]').forEach((b) => b.addEventListener('click', async () => {
        try { await call(`/api/admin/sav/repairs/${encodeURIComponent(b.dataset.arrive)}/arrived`, { method: 'POST' }); toast('Client accueilli : téléphone en diagnostic ✓'); location.hash = `reparation/${b.dataset.arrive}`; } catch (err) { toast(err.message, 'err'); }
      }));
      res.querySelectorAll('[data-hand]').forEach((b) => b.addEventListener('click', () => {
        const m = modal(`Remettre la commande ${b.dataset.hand}`, 'handshake', `<form class="space-y-4">
          <div class="grid sm:grid-cols-2 gap-4"><div><label class="label">Montant encaissé maintenant</label><input name="amount" type="number" min="0" step="100" inputmode="numeric" class="field text-lg font-extrabold" value="${b.dataset.rest}"></div>
          <div><label class="label">Mode de paiement</label><select name="method" class="field">${Object.entries(CFG.payments).filter(([k]) => k !== 'compte').map(([k, v]) => `<option value="${k}">${esc(v)}</option>`).join('')}</select></div></div>
          <p class="text-xs text-ink-500">Mettez 0 si tout a déjà été payé en ligne. Le montant ira dans le point de caisse.</p>
          <button class="w-full h-12 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold">Confirmer la remise</button></form>`);
        m.box.querySelector('form').addEventListener('submit', async (e) => {
          e.preventDefault();
          try { await call(`/api/admin/sav/orders/${encodeURIComponent(b.dataset.hand)}/handover`, { method: 'POST', body: { amount: e.target.amount.value, method: e.target.method.value } }); m.close(); toast('Commande remise au client ✓'); run(q); } catch (err) { toast(err.message, 'err'); }
        });
      }));
    }
    run(q0);
  }
  // ---------- Zone de travail (patronne) : ventes et enregistrements uniquement à la boutique ----------
  async function viewZone() {
    if (!manager()) { location.hash = 'reparations'; return; }
    const z = await call('/api/admin/zone');
    const here = { lat: z.lat, lng: z.lng };
    page.innerHTML = `<div class="max-w-2xl space-y-6">
      ${card(`<form id="z-form" class="p-5 md:p-6 space-y-5">
        <div class="rounded-lg bg-cobalt-50 border border-cobalt/20 p-4 text-sm text-ink-700"><b class="block mb-1">Comment ça marche</b>
          La vendeuse et les réparateurs peuvent <b>consulter</b> leur espace partout, mais <b>vendre, déposer un téléphone, rendre un téléphone, saisir une dépense, sortir une pièce ou envoyer un point de caisse</b> uniquement s’ils sont dans la zone ci-dessous (position GPS de leur téléphone). Les tentatives hors zone apparaissent dans l’activité du tableau de bord.</div>
        <label class="flex items-center gap-3 font-extrabold"><input type="checkbox" name="enabled" ${z.enabled ? 'checked' : ''} class="w-5 h-5 accent-emerald-600">Activer la zone de travail</label>
        <div class="grid sm:grid-cols-[1fr_160px] gap-4">
          <div><label class="label">Nom de la zone</label><input name="label" class="field" value="${esc(z.label)}" maxlength="60"></div>
          <div><label class="label">Rayon (mètres)</label><input name="radius" type="number" min="30" max="2000" step="10" class="field" value="${z.radius}"></div>
        </div>
        <div class="rounded-lg border border-ink-200 p-4 space-y-3">
          <div class="flex flex-wrap items-center justify-between gap-2"><b>Position de la boutique</b><span id="z-pos" class="text-sm text-ink-600">${z.lat !== null ? `${z.lat.toFixed(5)}, ${z.lng.toFixed(5)} · <a target="_blank" rel="noopener" class="text-cobalt font-bold" href="https://www.google.com/maps?q=${z.lat},${z.lng}">voir sur la carte</a>` : '<span class="text-red-600 font-bold">non définie</span>'}</span></div>
          <button type="button" id="z-here" class="w-full h-11 rounded-md bg-ink text-white font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">my_location</span>Prendre ma position actuelle (je suis dans la boutique)</button>
          <p id="z-msg" class="text-xs text-ink-500">À faire une fois, depuis la boutique de Treichville, avec le GPS activé.</p>
        </div>
        <button class="w-full h-12 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold">Enregistrer</button>
      </form>`)}
    </div>`;
    const f = $('#z-form');
    $('#z-here').onclick = () => {
      const msg = $('#z-msg');
      if (!navigator.geolocation) return toast('Ce navigateur ne donne pas la position.', 'err');
      msg.textContent = 'Localisation en cours… (restez à l’intérieur de la boutique)';
      navigator.geolocation.getCurrentPosition((p) => {
        here.lat = p.coords.latitude; here.lng = p.coords.longitude;
        $('#z-pos').innerHTML = `${here.lat.toFixed(5)}, ${here.lng.toFixed(5)} · <a target="_blank" rel="noopener" class="text-cobalt font-bold" href="https://www.google.com/maps?q=${here.lat},${here.lng}">voir sur la carte</a>`;
        msg.textContent = `Position relevée (précision ~${Math.round(p.coords.accuracy)} m). Vérifiez sur la carte puis enregistrez.`;
        if (p.coords.accuracy > 100) msg.textContent += ' Précision faible : rapprochez-vous d’une fenêtre et recommencez.';
      }, (e) => { msg.textContent = e.code === 1 ? 'Localisation refusée : autorisez la position pour ce site.' : 'Position introuvable : activez le GPS et réessayez.'; }, { enableHighAccuracy: true, timeout: 30000, maximumAge: 0 });
    };
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      try { await call('/api/admin/zone', { method: 'PUT', body: { enabled: f.enabled.checked, label: f.label.value, radius: f.radius.value, lat: here.lat, lng: here.lng } }); toast('Zone de travail enregistrée ✓'); viewZone(); } catch (err) { toast(err.message, 'err'); }
    });
  }
  routes.zone = ['Zone de travail', viewZone];
  routes.recherche = ['Retrouver un client', viewLookup];
  routes.depot = ['Dépôt groupé', viewDepot];
  routes['sav-depot'] = ['Nouveau dépôt SAV', (arg) => viewDeposit(String(arg || 'boutique').split('?')[0])];
  routes.partenaires = ['Partenaires', viewPartners];
  routes.partenaire = ['Partenaire', viewPartner];
  window.FABCRM = { priceHint, outModal, groupOutModal, modal, signaturePad, cfg };
})();
