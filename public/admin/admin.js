/* Back-office FAB : produits, commandes, catégories, réglages */
(function () {
  const { esc, fmt, api, toast } = FAB;
  const $ = (sel, root = document) => root.querySelector(sel);
  const page = $('#page');

  const STATUS = {
    nouvelle: ['Nouvelle', 'bg-cobalt-50 text-cobalt'],
    en_attente_acompte: ['Attente acompte', 'bg-bolt-100 text-bolt-700'],
    confirmee: ['Confirmée', 'bg-indigo-50 text-indigo-700'],
    en_livraison: ['En livraison', 'bg-cobalt text-white'],
    livree: ['Livrée', 'bg-emerald-100 text-emerald-700'],
    annulee: ['Annulée', 'bg-red-100 text-red-700'],
  };
  const DEPOSIT = {
    non_requis: ['—', 'text-ink-400'],
    en_attente: ['Non payé', 'bg-ink-100 text-ink-600'],
    a_verifier: ['À vérifier', 'bg-bolt text-ink'],
    valide: ['Validé', 'bg-emerald-100 text-emerald-700'],
    refuse: ['Refusé', 'bg-red-100 text-red-700'],
  };
  const BADGES = { '': 'Aucun', nouveau: 'Nouveau', top_deal: 'Top deal', bestseller: 'Bestseller', promo: 'Promo', precommande: 'Précommande' };
  const pill = ([label, cls]) => `<span class="${cls} text-[11px] font-bold rounded-full px-2.5 py-1 whitespace-nowrap">${label}</span>`;
  const date = (s) => new Date(String(s).replace(' ', 'T') + 'Z').toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
  const waLink = (phone, text = '') => {
    let d = String(phone || '').replace(/\D/g, '');
    if (d.length === 10) d = '225' + d;
    return `https://wa.me/${d}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
  };

  // ---------- Auth ----------
  // Même application pour deux espaces : « admin » (boutique) et « atelier » (réparateurs uniquement)
  // Même application pour trois espaces : « admin » (boutique en ligne), « crm » (Super CRM) et « atelier »
  // … et « vente » : espace dédié de la vendeuse (le Super CRM est réservé à la patronne)
  const MODE = ['atelier', 'crm', 'vente'].includes(window.FAB_MODE) ? window.FAB_MODE : 'admin';
  let ME = null;
  let LINKS = {};
  // Pages du Super CRM (les autres restent dans le back-office)
  const CRM_PAGES = ['dashboard', 'recherche', 'reparations', 'reparation', 'depot', 'sav-depot', 'partenaires', 'partenaire', 'stock', 'caisse', 'points-caisse', 'suivi-sav', 'depenses', 'import-excel', 'fournisseurs', 'mot-de-passe'];
  // Lien vers une page du back-office depuis le Super CRM (et inversement)
  const adminHref = (hash) => (['crm', 'vente'].includes(MODE) && !CRM_PAGES.includes(hash.replace('#', '').split('/')[0]) ? (LINKS.admin ? LINKS.admin + hash : null) : hash);
  const crmHref = (hash) => (['crm', 'vente'].includes(MODE) ? hash : (LINKS.crm || '/supercrm/') + hash);
  // Pages accessibles par rôle limité (les autres rôles voient tout)
  const ROLE_PAGES = {
    reparateur: ['reparations', 'recherche', 'reparation', 'depot', 'mot-de-passe', 'sav-depot', 'stock'],
    vendeur: ['reparations', 'recherche', 'reparation', 'depot', 'mot-de-passe', 'sav-depot', 'partenaires', 'partenaire', 'caisse', 'points-caisse', 'suivi-sav', 'depenses', 'stock'],
  };
  async function boot() {
    const me = await api('/api/admin/me').catch(() => ({ authenticated: false }));
    if (!me.authenticated) return showLogin();
    ME = me.user;
    LINKS = me.links || {};
    // Chaque rôle a son espace : la vendeuse est envoyée dans le sien (même session), la patronne dans le Super CRM
    const boss = ['superadmin', 'admin'].includes(ME.role);
    if (['admin', 'crm', 'atelier'].includes(MODE) && ME.role === 'vendeur' && LINKS.vente) return location.replace(LINKS.vente + location.hash);
    if (MODE === 'vente' && boss && LINKS.crm) return location.replace(LINKS.crm + location.hash);
    if (['crm', 'vente'].includes(MODE) && ME.role === 'reparateur') {
      await api('/api/admin/logout', { method: 'POST' }); ME = null;
      return showLogin('password', 'Réparateurs : connectez-vous depuis l’espace atelier (lien reçu sur WhatsApp).');
    }
    // Chaque espace n'accepte que ses utilisateurs
    if (MODE === 'admin' && ME.role === 'reparateur') {
      await api('/api/admin/logout', { method: 'POST' }); ME = null;
      return showLogin('password', 'Accès réparateur : connectez-vous depuis l’espace atelier (lien reçu sur WhatsApp).');
    }
    if (MODE === 'atelier' && ME.role !== 'reparateur') {
      await api('/api/admin/logout', { method: 'POST' }); ME = null;
      return showLogin('password', 'Cet espace est réservé aux réparateurs.');
    }
    if (ME.must_change_password) return showLogin('newpwd');
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    $('#warn').classList.toggle('hidden', !(me.defaultPassword && ME.root));
    $('#side-logo').innerHTML = FAB.logoSVG({ cls: 'h-9 w-auto', dark: true });
    $('#me-name').textContent = ME.name;
    $('#me-initial').textContent = (ME.name || '?').trim()[0].toUpperCase();
    $('#me-role').textContent = ME.role === 'superadmin' ? 'SUPER ADMIN' : ME.role === 'reparateur' ? `RÉPARATEUR${ME.agency ? ' · ' + ME.agency.split('–')[0].trim().toUpperCase() : ''}` : ME.role === 'vendeur' ? 'BOUTIQUE · SAV & CAISSE' : 'ADMINISTRATEUR';
    // Réparateur : uniquement l'onglet Réparations ; vendeuse : SAV, partenaires et caisse
    const tech = ME.role === 'reparateur' || ME.role === 'vendeur';
    const allowed = ROLE_PAGES[ME.role];
    document.querySelectorAll('#side-nav [data-nav]').forEach((a) => { if (allowed) a.classList.toggle('hidden', !allowed.includes(a.dataset.nav)); });
    const newBtn = document.querySelector('header a[href="#produit/new"]');
    if (newBtn) newBtn.classList.toggle('hidden', tech);
    document.querySelectorAll('[data-super]').forEach((el) => el.classList.toggle('hidden', ME.role !== 'superadmin'));
    $('#me-pwd').classList.toggle('hidden', !!ME.root);
    // Liens entre le back-office et le Super CRM
    const la = $('#link-admin'), lc = $('#link-crm');
    if (la) { la.classList.toggle('hidden', !LINKS.admin); if (LINKS.admin) la.href = LINKS.admin; }
    if (lc && LINKS.crm) lc.href = LINKS.crm;
    // Page réservée au super admin : retour au tableau de bord pour les autres
    if (ME.role !== 'superadmin' && location.hash.startsWith('#utilisateurs')) history.replaceState(null, '', '#dashboard');
    route();
    refreshBadge();
  }


  // Écran de connexion en étapes : mot de passe · numéro (code WhatsApp) · code · nouveau mot de passe
  let authPhone = '';
  function showLogin(step = 'password', msg = '') {
    $('#app').classList.add('hidden');
    $('#login').classList.remove('hidden');
    const card = $('#auth-card');
    const head = (title, sub) => `<div class="flex justify-center">${FAB.logoSVG({ tagline: true, cls: 'h-20 w-auto' })}</div>
      <h1 class="text-xl font-extrabold text-center mt-4">${title}</h1><p class="text-sm text-ink-500 text-center mt-1">${sub}</p>`;
    const err = `<p id="auth-err" class="${msg ? '' : 'hidden'} text-sm text-red-600 mt-3">${esc(msg)}</p>`;
    const btn = (label, icon) => `<button class="mt-5 w-full h-11 rounded-md bg-bolt hover:bg-bolt-400 disabled:opacity-60 font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">${icon}</span>${label}</button>`;
    if (step === 'password') {
      card.innerHTML = `<form id="f-login">${MODE === 'atelier' ? head('Espace atelier', 'Réparateurs : connectez-vous avec votre numéro et votre mot de passe.') : MODE === 'crm' ? head('Super CRM', 'Espace de la patronne : tableau de bord, SAV, partenaires, stock, caisse.') : MODE === 'vente' ? head('Espace vendeuse', 'Boutique de Treichville : connectez-vous avec votre numéro et votre mot de passe.') : head('Espace administrateur', 'Connectez-vous avec votre numéro et votre mot de passe.')}
        <label class="label mt-6" for="a-phone">Numéro WhatsApp</label><input id="a-phone" required autocomplete="username" inputmode="tel" class="field" placeholder="07 00 00 00 00" value="${esc(authPhone)}">
        <label class="label mt-4" for="a-pwd">Mot de passe</label><input id="a-pwd" type="password" required autocomplete="current-password" class="field">
        ${err}${btn('Se connecter', 'login')}
        <button type="button" id="go-otp" class="mt-4 w-full text-sm font-bold text-cobalt hover:underline">Première connexion ou mot de passe oublié ?</button>
        <a href="/" class="block text-center text-xs text-ink-500 mt-4 hover:text-cobalt">← Retour à la boutique</a></form>`;
      $('#go-otp').onclick = () => { authPhone = $('#a-phone').value.trim(); showLogin('otp-phone'); };
      $('#f-login').onsubmit = async (e) => {
        e.preventDefault();
        authPhone = $('#a-phone').value.trim();
        try {
          const r = await api('/api/admin/login', { method: 'POST', body: { phone: authPhone, password: $('#a-pwd').value } });
          r.must_change_password ? showLogin('newpwd') : boot();
        } catch (ex) { if (ex.message.includes('Première connexion')) return showLogin('otp-phone', ''); $('#auth-err').textContent = ex.message; $('#auth-err').classList.remove('hidden'); }
      };
      (authPhone ? $('#a-pwd') : $('#a-phone')).focus();
    } else if (step === 'otp-phone') {
      card.innerHTML = `<form id="f-otp1">${head('Recevoir un code', 'Un code de connexion vous sera envoyé sur WhatsApp.')}
        <label class="label mt-6" for="o-phone">Votre numéro WhatsApp</label><input id="o-phone" required inputmode="tel" class="field" placeholder="07 00 00 00 00" value="${esc(authPhone)}">
        ${err}${btn('Recevoir mon code', 'chat')}
        <button type="button" id="back-pwd" class="mt-4 w-full text-sm font-bold text-ink-500 hover:text-cobalt">← J'ai déjà un mot de passe</button></form>`;
      $('#back-pwd').onclick = () => showLogin('password');
      $('#f-otp1').onsubmit = async (e) => {
        e.preventDefault();
        const b = e.target.querySelector('button'); b.disabled = true;
        authPhone = $('#o-phone').value.trim();
        try { await api('/api/admin/otp/request', { method: 'POST', body: { phone: authPhone } }); showLogin('otp-code'); }
        catch (ex) { $('#auth-err').textContent = ex.message; $('#auth-err').classList.remove('hidden'); b.disabled = false; }
      };
      $('#o-phone').focus();
    } else if (step === 'otp-code') {
      card.innerHTML = `<form id="f-otp2">${head('Entrez le code', `Si ce numéro a un accès, un code à 6 chiffres vient d'être envoyé sur WhatsApp au <b>${esc(authPhone)}</b>.`)}
        <div id="otp-boxes" class="mt-6 grid grid-cols-6 gap-2">${Array.from({ length: 6 }, (_, i) => `<input data-i="${i}" inputmode="numeric" autocomplete="${i ? 'off' : 'one-time-code'}" class="field !px-0 text-center text-xl font-extrabold h-12">`).join('')}</div>
        ${err}${btn('Valider', 'verified_user')}
        <div class="mt-4 flex justify-between text-sm font-bold"><button type="button" id="resend" class="text-cobalt hover:underline">Renvoyer un code</button><button type="button" id="back-pwd" class="text-ink-500 hover:text-cobalt">Annuler</button></div></form>`;
      const boxes = [...card.querySelectorAll('#otp-boxes input')];
      boxes.forEach((inp, i) => {
        inp.addEventListener('input', () => {
          const v = inp.value.replace(/\D/g, '');
          if (v.length > 1) { v.split('').slice(0, 6 - i).forEach((d, k) => (boxes[i + k].value = d)); boxes[Math.min(i + v.length, 5)].focus(); }
          else { inp.value = v; if (v && i < 5) boxes[i + 1].focus(); }
          if (boxes.every((x) => x.value)) $('#f-otp2').requestSubmit();
        });
        inp.addEventListener('keydown', (e) => { if (e.key === 'Backspace' && !inp.value && i) boxes[i - 1].focus(); });
        // Coller le code complet (copié depuis WhatsApp) dans n'importe quelle case
        inp.addEventListener('paste', (e) => {
          const v = (e.clipboardData || window.clipboardData).getData('text').replace(/\D/g, '').slice(0, 6);
          if (!v) return;
          e.preventDefault();
          v.split('').forEach((d, k) => { if (boxes[k]) boxes[k].value = d; });
          if (v.length === 6) $('#f-otp2').requestSubmit(); else boxes[v.length].focus();
        });
      });
      $('#back-pwd').onclick = () => showLogin('password');
      $('#resend').onclick = async () => {
        try { await api('/api/admin/otp/request', { method: 'POST', body: { phone: authPhone } }); toast('Nouveau code envoyé'); }
        catch (ex) { toast(ex.message, 'err'); }
      };
      $('#f-otp2').onsubmit = async (e) => {
        e.preventDefault();
        try {
          await api('/api/admin/otp/verify', { method: 'POST', body: { phone: authPhone, code: boxes.map((x) => x.value).join('') } });
          showLogin('newpwd');
        } catch (ex) { $('#auth-err').textContent = ex.message; $('#auth-err').classList.remove('hidden'); boxes.forEach((x) => (x.value = '')); boxes[0].focus(); }
      };
      boxes[0].focus();
    } else if (step === 'newpwd') {
      card.innerHTML = `<form id="f-new">${head('Créez votre mot de passe', 'Il vous servira pour vos prochaines connexions.')}
        <label class="label mt-6" for="n1">Nouveau mot de passe</label><input id="n1" type="password" required autocomplete="new-password" class="field" minlength="8">
        <div class="mt-2 h-1.5 rounded-full bg-ink-100 overflow-hidden"><div id="strength" class="h-full w-0 transition-all"></div></div>
        <p class="text-xs text-ink-500 mt-1">8 caractères minimum, avec des lettres et des chiffres.</p>
        <label class="label mt-4" for="n2">Confirmez</label><input id="n2" type="password" required autocomplete="new-password" class="field">
        ${err}${btn('Enregistrer et entrer', 'lock')}</form>`;
      $('#n1').addEventListener('input', (e) => {
        const v = e.target.value; let sc = 0;
        if (v.length >= 8) sc++; if (v.length >= 12) sc++; if (/[a-z]/i.test(v) && /\d/.test(v)) sc++; if (/[^a-z0-9]/i.test(v)) sc++;
        $('#strength').style.width = `${sc * 25}%`;
        $('#strength').className = `h-full transition-all ${sc <= 1 ? 'bg-red-500' : sc === 2 ? 'bg-bolt' : 'bg-emerald-500'}`;
      });
      $('#f-new').onsubmit = async (e) => {
        e.preventDefault();
        if ($('#n1').value !== $('#n2').value) { $('#auth-err').textContent = 'Les deux mots de passe ne correspondent pas.'; $('#auth-err').classList.remove('hidden'); return; }
        try { await api('/api/admin/password', { method: 'POST', body: { new_password: $('#n1').value } }); toast('Mot de passe créé ✓'); boot(); }
        catch (ex) { if (ex.status === 401) return showLogin('password', 'Session expirée : reconnectez-vous.'); $('#auth-err').textContent = ex.message; $('#auth-err').classList.remove('hidden'); }
      };
      $('#n1').focus();
    }
  }
  $('#logout').addEventListener('click', async () => { await api('/api/admin/logout', { method: 'POST' }); ME = null; history.replaceState(null, '', location.pathname); showLogin(); });

  // Toute réponse 401 renvoie à la connexion
  const call = async (...args) => {
    try { return await api(...args); } catch (e) {
      if (e.status === 401) showLogin();
      if (e.status === 403 && /mot de passe/i.test(e.message)) showLogin('newpwd');
      throw e;
    }
  };

  // Menu mobile
  const sidebar = $('#sidebar'); const backdrop = $('#side-backdrop');
  const closeMenu = () => { sidebar.classList.add('hidden'); backdrop.classList.add('hidden'); };
  $('#menu').addEventListener('click', () => { sidebar.classList.remove('hidden'); sidebar.classList.add('flex'); backdrop.classList.remove('hidden'); });
  backdrop.addEventListener('click', closeMenu);

  // Installer l'application (ordinateur, Android, iPhone)
  function installHelp() {
    const I = window.FABInstall || {};
    const steps = I.ios
      ? ['Ouvrez cette page dans <b>Safari</b>.', 'Touchez le bouton <b>Partager</b> <span class="material-symbols-outlined align-middle text-lg">ios_share</span> en bas de l’écran.', 'Choisissez <b>« Sur l’écran d’accueil »</b>, puis <b>Ajouter</b>.']
      : I.android
        ? ['Ouvrez cette page dans <b>Chrome</b>.', 'Touchez le menu <b>⋮</b> en haut à droite.', 'Choisissez <b>« Installer l’application »</b> ou <b>« Ajouter à l’écran d’accueil »</b>.']
        : ['Ouvrez cette page dans <b>Chrome</b> ou <b>Microsoft Edge</b>.', 'Cliquez sur l’icône <b>Installer</b> <span class="material-symbols-outlined align-middle text-lg">install_desktop</span> à droite de la barre d’adresse (ou menu <b>⋮</b> › <b>« Installer… »</b>).', 'L’application s’ouvre dans sa propre fenêtre et apparaît dans le menu Démarrer / le Dock.'];
    const o = document.createElement('div');
    o.className = 'fixed inset-0 z-[90] bg-black/60 grid place-items-center p-4';
    o.innerHTML = `<div class="bg-white rounded-2xl max-w-md w-full p-6 shadow-pop text-ink"><div class="flex items-center gap-3"><img src="/assets/img/app/icon-192.png" alt="" class="w-12 h-12 rounded-xl border border-ink-200"><div class="flex-1"><div class="font-extrabold text-lg">Installer l’application</div><div class="text-xs text-ink-500">${I.ios ? 'iPhone / iPad' : I.android ? 'Téléphone Android' : 'Ordinateur'}</div></div><button type="button" data-x class="material-symbols-outlined text-ink-400 hover:text-ink-700">close</button></div>
      <ol class="mt-4 space-y-3 text-sm">${steps.map((t, i) => `<li class="flex gap-3"><span class="w-6 h-6 shrink-0 rounded-full bg-bolt text-ink font-extrabold grid place-items-center text-xs">${i + 1}</span><span>${t}</span></li>`).join('')}</ol>
      <p class="mt-4 text-xs text-ink-500">Une fois installée, l’application s’ouvre comme les autres, avec l’icône FAB. Il faut toujours Internet pour l’utiliser.</p></div>`;
    o.addEventListener('click', (e) => { if (e.target === o || e.target.closest('[data-x]')) o.remove(); });
    document.body.appendChild(o);
  }
  async function doInstall() {
    const I = window.FABInstall;
    if (I && I.canPrompt()) { if (await I.prompt()) toast('Application installée ✓'); return; }
    installHelp();
  }
  function mountInstall() {
    const I = window.FABInstall;
    if (!I || I.installed()) return;
    const shop = document.querySelector('#sidebar a[href="/"]');
    if (shop && !document.getElementById('install-app')) {
      const a = document.createElement('button');
      a.type = 'button'; a.id = 'install-app';
      a.className = 'w-full flex items-center gap-3 px-3 py-2.5 rounded-md bg-bolt/15 text-bolt hover:bg-bolt hover:text-ink font-bold';
      a.innerHTML = '<span class="material-symbols-outlined">install_mobile</span>Installer l’application';
      a.addEventListener('click', doInstall);
      shop.parentNode.insertBefore(a, shop);
    }
    const card = document.getElementById('auth-card');
    if (card && !document.getElementById('install-login')) {
      const b = document.createElement('button');
      b.type = 'button'; b.id = 'install-login';
      b.className = 'mt-4 mx-auto flex items-center gap-2 text-sm font-bold text-bolt hover:text-white';
      b.innerHTML = '<span class="material-symbols-outlined">install_mobile</span>Installer l’application sur cet appareil';
      b.addEventListener('click', doInstall);
      card.insertAdjacentElement('afterend', b);
    }
    I.onChange(() => { if (I.installed()) ['install-app', 'install-login'].forEach((id) => { const el = document.getElementById(id); if (el) el.remove(); }); });
  }
  mountInstall();

  async function refreshBadge() {
    if (ME && ROLE_PAGES[ME.role]) return;
    try {
      const s = await call('/api/admin/stats');
      const n = s.pending;
      const b = $('#badge-orders');
      if (b) { b.textContent = n; b.classList.toggle('hidden', !n); }
      if ($('#badge-cash')) call('/api/admin/cash/points').then((c) => { $('#badge-cash').textContent = c.pending; $('#badge-cash').classList.toggle('hidden', !c.pending); }).catch(() => {});
      if ($('#badge-flash')) call('/api/admin/flash').then((f) => $('#badge-flash').classList.toggle('hidden', !f.live)).catch(() => {});
      const br = $('#badge-repairs');
      br.textContent = s.repairs_pending; br.classList.toggle('hidden', !s.repairs_pending);
    } catch { /* */ }
  }

  // ---------- Routeur ----------
  const routes = {
    dashboard: ['Tableau de bord', viewDashboard],
    produits: ['Produits', viewProducts],
    produit: ['Produit', viewProductForm],
    commandes: ['Commandes', viewOrders],
    commande: ['Commande', viewOrder],
    categories: ['Catégories', viewCategories],
    promos: ['Codes promo', viewPromos],
    flash: ['Vente flash', viewFlash],
    reparations: ['Réparations', viewRepairs],
    utilisateurs: ['Utilisateurs', viewUsers],
    'mot-de-passe': ['Mon mot de passe', viewMyPassword],
    reparation: ['Réparation', viewRepair],
    modeles: ['Modèles & photos (réparation)', viewRepairModels],
    import: ['Importer des produits', viewImport],
    reglages: ['Réglages & paiement', viewSettings],
  };
  async function route() {
    let [key, arg] = (location.hash.slice(1) || 'dashboard').split('/');
    if (ME && ROLE_PAGES[ME.role] && !ROLE_PAGES[ME.role].includes(key)) { history.replaceState(null, '', '#reparations'); key = 'reparations'; arg = undefined; }
    // Super CRM : les pages de la boutique en ligne s'ouvrent dans le back-office
    if (MODE === 'crm' && !CRM_PAGES.includes(key)) {
      if (ME && LINKS.admin && routes[key]) return location.assign(LINKS.admin + location.hash);
      history.replaceState(null, '', '#dashboard'); key = 'dashboard'; arg = undefined;
    }
    const r = routes[key] || routes.dashboard;
    $('#page-title').textContent = r[0];
    // Bouton « retour au tableau de bord » sur toutes les pages (accueil = réparations pour l'atelier et la boutique)
    const home = ME && ROLE_PAGES[ME.role] ? 'reparations' : 'dashboard';
    let back = $('#back-home');
    if (!back) {
      back = document.createElement('a');
      back.id = 'back-home';
      back.className = 'h-9 pl-2 pr-3 rounded-full bg-ink-100 hover:bg-bolt text-ink text-sm font-bold flex items-center gap-1 transition whitespace-nowrap';
      $('#page-title').before(back);
    }
    back.href = `#${home}`;
    back.title = home === 'dashboard' ? 'Retour au tableau de bord' : 'Retour aux réparations';
    back.innerHTML = `<span class="material-symbols-outlined text-lg">arrow_back</span><span class="hidden sm:inline">${home === 'dashboard' ? 'Tableau de bord' : 'Réparations'}</span>`;
    back.classList.toggle('hidden', key === home || !routes[key]);
    document.querySelectorAll('[data-nav]').forEach((a) => {
      const on = a.dataset.nav === key || (key === 'commande' && a.dataset.nav === 'commandes') || ((key === 'reparation' || key === 'modeles' || key === 'depot') && a.dataset.nav === 'reparations') || (key === 'partenaire' && a.dataset.nav === 'partenaires') || (key === 'produit' && arg !== 'new' && a.dataset.nav === 'produits');
      const isNewLink = a.dataset.nav === 'produit';
      const active = isNewLink ? key === 'produit' && arg === 'new' : on;
      a.classList.toggle('bg-ink-800', active); a.classList.toggle('text-white', active);
    });
    if (window.innerWidth < 1024) closeMenu();
    page.innerHTML = '<div class="skeleton h-40 rounded-xl"></div>';
    try { await r[1](arg ? decodeURIComponent(arg) : undefined); }
    catch (e) { if (e.status !== 401) page.innerHTML = `<div class="bg-red-50 border border-red-200 text-red-700 rounded-xl p-4">${esc(e.message)}</div>`; }
    window.scrollTo(0, 0);
  }
  window.addEventListener('hashchange', route);

  const card = (inner, cls = '') => `<div class="bg-white border border-ink-200 rounded-xl ${cls}">${inner}</div>`;

  // ---------- Tableau de bord ----------
  async function viewDashboard() {
    const s = await call('/api/admin/stats');
    const crmBanner = ME && ['superadmin', 'admin'].includes(ME.role) ? `<a href="${esc(crmHref(''))}" class="mb-4 rounded-2xl bg-ink text-white p-5 flex flex-wrap items-center gap-4 hover:shadow-pop transition">
      <span class="w-12 h-12 rounded-xl bg-bolt text-ink grid place-items-center"><span class="material-symbols-outlined text-2xl">monitoring</span></span>
      <span class="flex-1 min-w-[200px]"><b class="block text-lg">Super CRM</b><span class="text-sm text-ink-300">Chiffre d'affaires, SAV, partenaires, stock de pièces, caisse et dépenses : tout le suivi est sur un lien à part.</span></span>
      <span class="h-10 px-4 rounded-md bg-bolt text-ink font-extrabold text-sm flex items-center gap-1.5">Ouvrir<span class="material-symbols-outlined text-lg">open_in_new</span></span></a>` : '';
    const kpi = (icon, label, value, tone, href) => `<a href="${href}" class="bg-white border border-ink-200 rounded-xl p-5 hover:shadow-card transition block">
      <div class="flex items-center justify-between"><span class="text-xs font-bold text-ink-500">${label}</span><span class="w-9 h-9 rounded-lg ${tone} grid place-items-center"><span class="material-symbols-outlined text-xl">${icon}</span></span></div>
      <div class="text-2xl font-extrabold mt-2 tracking-tight">${value}</div></a>`;
    page.innerHTML = `
      ${crmBanner}
      <div class="grid grid-cols-2 xl:grid-cols-4 gap-4">
        ${kpi('pending_actions', 'COMMANDES EN COURS', s.pending, 'bg-cobalt-50 text-cobalt', '#commandes')}
        ${kpi('build', 'RÉPARATIONS EN COURS', s.repairs_pending, 'bg-bolt-100 text-bolt-700', '#reparations')}
        ${kpi('event', 'RDV ATELIER AUJOURD’HUI', s.repairs_today, 'bg-cobalt-50 text-cobalt', '#reparations')}
        ${kpi('water_drop', 'ACOMPTES À VÉRIFIER', s.deposits_to_check, 'bg-bolt-100 text-bolt-700', '#commandes')}
        ${kpi('payments', 'CA LIVRÉ', fmt(s.revenue), 'bg-emerald-50 text-emerald-700', '#commandes')}
        ${kpi('hourglass_top', 'CA EN COURS', fmt(s.revenue_pending), 'bg-ink-100 text-ink-700', '#commandes')}
        ${kpi('inventory_2', 'PRODUITS', s.products, 'bg-cobalt-50 text-cobalt', '#produits')}
        ${kpi('warning', 'STOCK FAIBLE (≤ 3)', s.low_stock, 'bg-red-50 text-red-600', '#produits')}
        ${kpi('receipt_long', 'COMMANDES TOTALES', s.orders, 'bg-ink-100 text-ink-700', '#commandes')}
        <a href="#produit/new" class="rounded-xl p-5 bg-bolt hover:bg-bolt-400 flex flex-col justify-between"><span class="material-symbols-outlined text-3xl">add_box</span><span class="font-extrabold">Ajouter un produit →</span></a>
      </div>
      ${card(`<div class="p-5 flex items-center justify-between"><h2 class="font-extrabold">Dernières commandes</h2><a href="#commandes" class="text-sm font-bold text-cobalt">Tout voir</a></div>
        ${s.recent.length ? `<div class="overflow-x-auto"><table class="w-full text-sm"><tbody class="divide-y divide-ink-100">${s.recent.map((o) => `
          <tr class="hover:bg-ink-50 cursor-pointer" onclick="location.hash='commande/${esc(o.ref)}'">
            <td class="px-5 py-3 font-bold">${esc(o.ref)}</td><td class="px-5 py-3">${esc(o.customer_name)}</td>
            <td class="px-5 py-3 font-bold whitespace-nowrap">${fmt(o.total)}</td><td class="px-5 py-3">${pill(STATUS[o.status] || [o.status, ''])}</td>
            <td class="px-5 py-3">${o.deposit_status !== 'non_requis' ? pill(DEPOSIT[o.deposit_status]) : ''}</td>
            <td class="px-5 py-3 text-ink-500 whitespace-nowrap">${date(o.created_at)}</td></tr>`).join('')}</tbody></table></div>`
        : '<p class="px-5 pb-6 text-ink-500 text-sm">Aucune commande pour le moment.</p>'}`, 'mt-6')}`;
  }

  // ---------- Produits ----------
  let productsCache = [];
  async function viewProducts() {
    const [list, cats] = await Promise.all([call('/api/admin/products'), call('/api/categories')]);
    productsCache = list;
    page.innerHTML = `
      ${card(`<div class="p-4 flex flex-wrap gap-3 items-center">
        <div class="relative flex-1 min-w-[200px]"><span class="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-ink-400">search</span><input id="p-search" class="field !pl-10" placeholder="Rechercher par nom, marque, référence…"></div>
        <select id="p-cat" class="field !w-auto"><option value="">Toutes catégories</option>${cats.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}</select>
        <select id="p-filter" class="field !w-auto"><option value="">Tous</option><option value="low">Stock faible</option><option value="out">Rupture</option><option value="inactive">Masqués</option><option value="featured">À la une</option></select>
      </div>`)}
      ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[760px]">
        <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="px-4 py-3">PRODUIT</th><th class="px-4 py-3">CATÉGORIE</th><th class="px-4 py-3">PRIX</th><th class="px-4 py-3">STOCK</th><th class="px-4 py-3">STATUT</th><th class="px-4 py-3 text-right">ACTIONS</th></tr></thead>
        <tbody id="p-rows" class="divide-y divide-ink-100"></tbody></table></div>`, 'mt-4')}`;
    const draw = () => {
      const q = $('#p-search').value.toLowerCase();
      const c = $('#p-cat').value;
      const f = $('#p-filter').value;
      const rows = productsCache.filter((p) =>
        (!q || [p.name, p.brand, p.sku].join(' ').toLowerCase().includes(q)) &&
        (!c || String(p.category_id) === c) &&
        (!f || (f === 'low' && p.stock > 0 && p.stock <= 3) || (f === 'out' && p.stock <= 0) || (f === 'inactive' && !p.active) || (f === 'featured' && p.featured)));
      $('#p-rows').innerHTML = rows.map((p) => `
        <tr class="hover:bg-ink-50">
          <td class="px-4 py-3"><div class="flex items-center gap-3"><div class="w-12 h-12 shrink-0 border border-ink-200 rounded-md bg-white p-1">${FAB.img(p.images[0], '', 'w-full h-full object-contain')}</div>
            <div class="min-w-0"><a href="#produit/${p.id}" class="font-semibold hover:text-cobalt line-clamp-1">${esc(p.name)}</a><div class="text-[11px] text-ink-400 font-bold uppercase">${esc(p.sku || '')} ${p.brand ? '· ' + esc(p.brand) : ''}</div></div></div></td>
          <td class="px-4 py-3 text-ink-600">${esc(p.category_name || '—')}</td>
          <td class="px-4 py-3 whitespace-nowrap"><b>${fmt(p.price)}</b>${p.old_price ? `<div class="text-[11px] text-ink-400 line-through">${fmt(p.old_price)}</div>` : ''}</td>
          <td class="px-4 py-3"><span class="font-bold ${p.stock <= 0 ? 'text-red-600' : p.stock <= 3 ? 'text-bolt-700' : ''}">${p.stock}</span></td>
          <td class="px-4 py-3"><div class="flex flex-wrap gap-1">${p.active ? pill(['En ligne', 'bg-emerald-100 text-emerald-700']) : pill(['Masqué', 'bg-ink-100 text-ink-500'])}${p.featured ? pill(['À la une', 'bg-bolt text-ink']) : ''}${(p.variants || []).length ? pill([`${p.variants.length} capacité(s)`, 'bg-cobalt-50 text-cobalt']) : ''}${p.is_new ? pill(['Nouveau', 'bg-cobalt-50 text-cobalt']) : ''}</div></td>
          <td class="px-4 py-3 text-right whitespace-nowrap">
            <a href="/produit/${encodeURIComponent(p.slug)}" target="_blank" class="material-symbols-outlined text-ink-400 hover:text-cobalt p-1" title="Voir">visibility</a>
            <a href="#produit/${p.id}" class="material-symbols-outlined text-ink-400 hover:text-cobalt p-1" title="Modifier">edit</a>
            <button data-dup="${p.id}" class="material-symbols-outlined text-ink-400 hover:text-cobalt p-1" title="Dupliquer">content_copy</button>
            <button data-del="${p.id}" class="material-symbols-outlined text-ink-400 hover:text-red-600 p-1" title="Supprimer">delete</button>
          </td></tr>`).join('') || '<tr><td colspan="6" class="px-4 py-10 text-center text-ink-500">Aucun produit.</td></tr>';
    };
    ['#p-search', '#p-cat', '#p-filter'].forEach((s) => $(s).addEventListener('input', draw));
    $('#p-rows').addEventListener('click', async (e) => {
      const del = e.target.closest('[data-del]');
      const dup = e.target.closest('[data-dup]');
      if (del) {
        const p = productsCache.find((x) => x.id == del.dataset.del);
        if (!confirm(`Supprimer définitivement « ${p.name} » ?`)) return;
        await call(`/api/admin/products/${p.id}`, { method: 'DELETE' });
        productsCache = productsCache.filter((x) => x !== p); draw(); toast('Produit supprimé');
      }
      if (dup) {
        const p = productsCache.find((x) => x.id == dup.dataset.dup);
        const res = await call('/api/admin/products', { method: 'POST', body: { ...p, name: `${p.name} (copie)`, active: false } });
        toast('Produit dupliqué (masqué)'); location.hash = `produit/${res.id}`;
      }
    });
    draw();
  }

  // ---------- Formulaire produit ----------
  async function viewProductForm(id) {
    const isNew = !id || id === 'new';
    const cats = await call('/api/categories');
    let p = { name: '', brand: '', sku: '', category_id: '', price: '', old_price: '', stock: 1, badge: '', description: '', specs: '', images: [], variants: [], featured: false, is_new: true, active: true };
    if (!isNew) {
      const all = productsCache.length ? productsCache : await call('/api/admin/products');
      const found = all.find((x) => String(x.id) === String(id)) || (await call('/api/admin/products')).find((x) => String(x.id) === String(id));
      if (!found) throw new Error('Produit introuvable');
      p = { ...found };
    }
    $('#page-title').textContent = isNew ? 'Ajouter un produit' : 'Modifier le produit';
    let images = [...p.images];

    page.innerHTML = `
      <form id="pform" class="grid xl:grid-cols-[1fr_320px] gap-6 items-start" novalidate>
        <div class="space-y-6">
          ${card(`<div class="p-5 md:p-6 space-y-4">
            <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">info</span>Informations</h2>
            <div><label class="label">Nom du produit *</label><input name="name" required class="field" value="${esc(p.name)}" placeholder="Ex. Console PS5 Slim Édition Standard 1To"></div>
            <div class="grid sm:grid-cols-3 gap-4">
              <div><label class="label">Catégorie</label><select name="category_id" class="field"><option value="">— Aucune —</option>${FAB.catTree(cats).map(({ c, child }) => `<option value="${c.id}" ${c.id == p.category_id ? 'selected' : ''}>${child ? '   └ ' : ''}${esc(c.name)}</option>`).join('')}</select></div>
              <div><label class="label">Marque</label><input name="brand" class="field" value="${esc(p.brand || '')}" placeholder="Sony, Samsung…"></div>
              <div><label class="label">Référence (SKU)</label><input name="sku" class="field uppercase" value="${esc(p.sku || '')}" placeholder="PS5_SLIM_STD"></div>
            </div>
            <div><label class="label">Description</label><textarea name="description" rows="5" class="field" placeholder="Décrivez le produit, ses points forts, ce qui est inclus…">${esc(p.description || '')}</textarea></div>
            <div><div class="flex flex-wrap items-end justify-between gap-2 mb-1.5"><label class="label !mb-0">Fiche technique <span class="font-normal text-ink-500">(une ligne par caractéristique, format « Clé: Valeur »)</span></label>
              <button type="button" id="spec-tpl" class="text-xs font-bold text-cobalt border border-cobalt-200 rounded-md px-2.5 py-1 hover:bg-cobalt-50 flex items-center gap-1"><span class="material-symbols-outlined text-base">playlist_add</span>Insérer le modèle smartphone / tablette</button></div>
              <textarea name="specs" rows="10" class="field font-mono text-[13px]" placeholder="Capacité: 1 To&#10;Couleur: Blanc&#10;Garantie: 12 mois">${esc(p.specs || '')}</textarea></div>
          </div>`)}

          ${card(`<div class="p-5 md:p-6">
            <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">photo_library</span>Photos <span class="text-xs font-normal text-ink-500">(la première est l'image principale)</span></h2>
            <label id="drop" class="mt-4 flex flex-col items-center justify-center gap-2 border-2 border-dashed border-ink-300 hover:border-cobalt rounded-xl p-8 text-center cursor-pointer bg-ink-50 transition">
              <span class="material-symbols-outlined text-4xl text-cobalt">cloud_upload</span>
              <span class="font-bold">Glissez vos photos ici ou cliquez pour choisir</span>
              <span class="text-xs text-ink-500">JPG, PNG, WEBP — 5 Mo max par photo, jusqu'à 8 à la fois</span>
              <input id="files" type="file" accept="image/*" multiple class="hidden">
            </label>
            <div class="flex gap-2 mt-3"><input id="img-url" class="field" placeholder="…ou collez l'URL d'une image (https://…)"><button type="button" id="add-url" class="shrink-0 border border-ink-200 hover:border-cobalt rounded-md px-4 font-bold text-sm">Ajouter</button></div>
            <div id="uploading" class="hidden mt-3 text-sm text-cobalt font-semibold flex items-center gap-2"><span class="material-symbols-outlined animate-spin">progress_activity</span>Envoi des photos…</div>
            <div id="thumbs" class="grid grid-cols-3 sm:grid-cols-5 gap-3 mt-4"></div>
          </div>`)}
        </div>

        <div class="space-y-6 xl:sticky xl:top-24">
          ${card(`<div class="p-5 space-y-4">
            <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-bolt-700">sell</span>Prix & stock</h2>
            <div class="rounded-lg border border-cobalt-100 bg-cobalt-50/40 p-3">
              <div class="flex items-center justify-between"><span class="label !mb-0">Mémoire (RAM + stockage) & prix</span><button type="button" id="var-add" class="text-xs font-bold text-cobalt flex items-center gap-0.5"><span class="material-symbols-outlined text-base">add</span>Ajouter</button></div>
              <p class="text-[11px] text-ink-500 mt-1">Ex. « 8/256 » → 8 Go + 256 Go. Laissez vide pour un produit à prix unique.</p>
              <div id="var-rows" class="space-y-2 mt-2"></div>
            </div>
            <div id="price-wrap"><label class="label">Prix de vente (CFA) *</label><input name="price" type="number" min="0" step="1" required class="field text-lg font-bold" value="${esc(p.price)}"></div>
            <div><label class="label">Ancien prix barré (CFA)</label><input name="old_price" type="number" min="0" step="1" class="field" value="${esc(p.old_price || '')}" placeholder="Laisser vide si pas de promo"><p id="disc" class="text-xs text-emerald-700 font-bold mt-1"></p></div>
            <div><label class="label">Quantité en stock *</label><input name="stock" type="number" min="0" step="1" class="field" value="${esc(p.stock)}"></div>
            <div><label class="label">Prix d'achat / prix de gros (CFA)</label><input name="cost_price" type="number" min="0" step="1" class="field" value="${esc(p.cost_price || '')}" placeholder="Interne, jamais affiché sur le site"><p class="text-xs text-ink-500 mt-1">Sert au calcul du bénéfice dans la caisse et le tableau de bord.</p></div>
            <div><label class="label">Badge</label><select name="badge" class="field">${Object.entries(BADGES).map(([k, v]) => `<option value="${k}" ${k === (p.badge || '') ? 'selected' : ''}>${v}</option>`).join('')}</select></div>
            <div class="space-y-2.5 pt-1 text-sm">
              <label class="flex items-center justify-between gap-3"><span><b>En ligne</b><span class="block text-xs text-ink-500">Visible dans la boutique</span></span><input type="checkbox" name="active" class="w-5 h-5 accent-cobalt" ${p.active ? 'checked' : ''}></label>
              <label class="flex items-center justify-between gap-3"><span><b>À la une</b><span class="block text-xs text-ink-500">Dans la bannière animée de l'accueil</span></span><input type="checkbox" name="featured" class="w-5 h-5 accent-cobalt" ${p.featured ? 'checked' : ''}></label>
              <label class="flex items-center justify-between gap-3"><span><b>Nouveauté</b><span class="block text-xs text-ink-500">Affiché dans « Nouveautés »</span></span><input type="checkbox" name="is_new" class="w-5 h-5 accent-cobalt" ${p.is_new ? 'checked' : ''}></label>
            </div>
          </div>`)}
          ${card(`<div class="p-5"><div class="text-xs font-bold text-ink-500 mb-3">APERÇU DE LA CARTE</div><div id="preview" class="max-w-[230px] mx-auto pointer-events-none"></div></div>`)}
          <div class="flex gap-3">
            <a href="#produits" class="px-4 h-12 rounded-md border border-ink-200 bg-white font-bold grid place-items-center">Annuler</a>
            <button id="save" class="flex-1 h-12 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold flex items-center justify-center gap-2 disabled:opacity-60"><span class="material-symbols-outlined">save</span>${isNew ? 'Publier le produit' : 'Enregistrer'}</button>
          </div>
        </div>
      </form>`;

    const form = $('#pform');
    const values = () => {
      const f = form.elements;
      return {
        name: f.name.value, brand: f.brand.value, sku: f.sku.value.toUpperCase(), category_id: f.category_id.value,
        price: f.price.value, old_price: f.old_price.value, stock: f.stock.value, cost_price: f.cost_price.value, badge: f.badge.value,
        description: f.description.value, specs: f.specs.value, images, variants: readVariants(),
        active: f.active.checked, featured: f.featured.checked, is_new: f.is_new.checked,
      };
    };
    const preview = () => {
      const v = values();
      const vs = v.variants.filter((x) => x.label && parseInt(x.price, 10) > 0);
      const price = vs.length ? Math.min(...vs.map((x) => parseInt(x.price, 10))) : parseInt(v.price, 10) || 0;
      const old = parseInt(v.old_price, 10) || null;
      $('#price-wrap').classList.toggle('opacity-40', vs.length > 0);
      form.elements.price.required = !vs.length;
      $('#disc').textContent = old && old > price ? `Remise affichée : -${Math.round((1 - price / old) * 100)}%` : '';
      $('#preview').innerHTML = FAB.productCard({ id: 0, slug: '', name: v.name || 'Nom du produit', sku: v.sku, price, old_price: old, variants: vs.map((x) => ({ label: capLabel(x.label), price: +x.price })), stock: parseInt(v.stock, 10) || 0, badge: v.badge, images, rating: p.rating || 5 });
    };
    // Capacités (RAM + stockage) avec prix
    const capLabel = (l) => { const m = /^\s*(\d+)\s*(?:go|gb)?\s*[/+]\s*(\d+)\s*(?:go|gb|to|tb)?\s*$/i.exec(l); if (!m) return l.trim(); const rom = +m[2]; return `${m[1]} Go + ${rom >= 1024 && rom % 1024 === 0 ? rom / 1024 + ' To' : rom + ' Go'}`; };
    const varRow = (v = {}) => `<div class="var-row grid grid-cols-[1fr_1fr_28px] gap-2 items-center">
        <input class="field !py-2 v-label" placeholder="8/256" value="${esc(v.label || '')}">
        <input class="field !py-2 v-price" type="number" min="0" step="1" placeholder="Prix" value="${esc(v.price ?? '')}">
        <button type="button" class="v-del material-symbols-outlined text-ink-400 hover:text-red-600" title="Retirer">close</button></div>`;
    const readVariants = () => [...document.querySelectorAll('#var-rows .var-row')].map((r) => ({ label: capLabel(r.querySelector('.v-label').value), price: r.querySelector('.v-price').value }));
    const drawThumbs = () => {
      $('#thumbs').innerHTML = images.map((u, i) => `
        <div class="relative group border-2 ${i === 0 ? 'border-cobalt' : 'border-ink-200'} rounded-lg bg-white aspect-square p-1.5">
          ${FAB.img(u, '', 'w-full h-full object-contain')}
          ${i === 0 ? '<span class="absolute top-1 left-1 bg-cobalt text-white text-[9px] font-bold rounded px-1">PRINCIPALE</span>' : ''}
          <div class="absolute inset-x-1 bottom-1 flex justify-between opacity-100 sm:opacity-0 group-hover:opacity-100 transition">
            <button type="button" data-left="${i}" class="w-7 h-7 rounded bg-white/90 border border-ink-200 material-symbols-outlined text-base" title="Déplacer à gauche">chevron_left</button>
            <button type="button" data-rm="${i}" class="w-7 h-7 rounded bg-white/90 border border-ink-200 material-symbols-outlined text-base text-red-600" title="Retirer">close</button>
            <button type="button" data-right="${i}" class="w-7 h-7 rounded bg-white/90 border border-ink-200 material-symbols-outlined text-base" title="Déplacer à droite">chevron_right</button>
          </div>
        </div>`).join('');
      preview();
    };
    $('#thumbs').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      const i = Number(b.dataset.left ?? b.dataset.rm ?? b.dataset.right);
      if (b.dataset.rm !== undefined) images.splice(i, 1);
      else if (b.dataset.left !== undefined && i > 0) [images[i - 1], images[i]] = [images[i], images[i - 1]];
      else if (b.dataset.right !== undefined && i < images.length - 1) [images[i + 1], images[i]] = [images[i], images[i + 1]];
      drawThumbs();
    });

    async function uploadFiles(files) {
      const list = [...files].filter((f) => f.type.startsWith('image/'));
      if (!list.length) return;
      const tooBig = list.find((f) => f.size > 5 * 1024 * 1024);
      if (tooBig) return toast(`« ${tooBig.name} » dépasse 5 Mo`, 'err');
      const fd = new FormData();
      list.slice(0, 8).forEach((f) => fd.append('images', f));
      $('#uploading').classList.remove('hidden');
      try {
        const res = await call('/api/admin/upload', { method: 'POST', body: fd });
        images.push(...res.urls); drawThumbs();
        toast(`${res.urls.length} photo(s) ajoutée(s)`);
      } catch (e) { toast(e.message, 'err'); }
      finally { $('#uploading').classList.add('hidden'); $('#files').value = ''; }
    }
    $('#files').addEventListener('change', (e) => uploadFiles(e.target.files));
    const drop = $('#drop');
    ['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('border-cobalt', 'bg-cobalt-50'); }));
    ['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('border-cobalt', 'bg-cobalt-50'); }));
    drop.addEventListener('drop', (e) => uploadFiles(e.dataTransfer.files));
    $('#add-url').addEventListener('click', () => {
      const u = $('#img-url').value.trim();
      if (!/^https?:\/\//.test(u)) return toast('URL invalide (doit commencer par https://)', 'err');
      images.push(u); $('#img-url').value = ''; drawThumbs();
    });

    $('#var-rows').innerHTML = (p.variants || []).map(varRow).join('');
    $('#var-add').addEventListener('click', () => { $('#var-rows').insertAdjacentHTML('beforeend', varRow()); preview(); });
    $('#var-rows').addEventListener('click', (e) => { if (e.target.closest('.v-del')) { e.target.closest('.var-row').remove(); preview(); } });
    $('#var-rows').addEventListener('change', (e) => { if (e.target.classList.contains('v-label')) { e.target.value = capLabel(e.target.value); preview(); } });
    $('#spec-tpl').addEventListener('click', () => {
      const tpl = ['Écran: ', 'Résolution: ', 'Processeur: ', 'RAM: ', 'Stockage: ', 'Appareil photo arrière: ', 'Appareil photo avant: ', 'Batterie: ', 'Charge rapide: ',
        'Système: ', 'Réseau: ', 'SIM: ', 'Couleurs disponibles: ', 'Dimensions: ', 'Poids: ', 'Garantie: '];
      const ta = form.elements.specs;
      const have = new Set(ta.value.split('\n').map((l) => l.split(':')[0].trim().toLowerCase()));
      const add = tpl.filter((l) => !have.has(l.split(':')[0].toLowerCase()));
      ta.value = (ta.value.trim() ? ta.value.trim() + '\n' : '') + add.join('\n');
      ta.focus();
    });
    form.addEventListener('input', preview);
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const v = values();
      if (!v.name.trim()) { form.elements.name.focus(); return toast('Le nom est obligatoire', 'err'); }
      const okVariants = v.variants.filter((x) => x.label && parseInt(x.price, 10) > 0);
      if (v.variants.length && okVariants.length !== v.variants.length) return toast('Complétez chaque capacité (ex. 8/256) avec son prix, ou retirez la ligne.', 'err');
      if (!okVariants.length && (v.price === '' || Number(v.price) < 0)) { form.elements.price.focus(); return toast('Indiquez un prix valide', 'err'); }
      if (v.old_price && Number(v.old_price) <= Number(v.price)) toast("L'ancien prix doit être supérieur au prix de vente : il sera ignoré.", 'info');
      $('#save').disabled = true;
      try {
        if (isNew) {
          await call('/api/admin/products', { method: 'POST', body: v });
          toast('Produit publié ✓');
        } else {
          await call(`/api/admin/products/${p.id}`, { method: 'PUT', body: v });
          toast('Modifications enregistrées ✓');
        }
        productsCache = [];
        location.hash = 'produits';
      } catch (err) { toast(err.message, 'err'); $('#save').disabled = false; }
    });
    drawThumbs();
  }

  // ---------- Commandes ----------
  // ---------- Suppression (super admin) : commandes et réparations de test ----------
  const isSuper = () => !!ME && ME.role === 'superadmin';
  const selCell = (ref) => (isSuper() ? `<td class="pl-4 py-3" onclick="event.stopPropagation()"><input type="checkbox" data-sel="${esc(ref)}" class="w-4 h-4 accent-red-600"></td>` : '');
  async function deleteRefs(kind, refs) {
    const orders = kind === 'commandes';
    const msg = `Supprimer DÉFINITIVEMENT ${refs.length} ${kind} ?\n\n${refs.slice(0, 8).join(', ')}${refs.length > 8 ? '…' : ''}\n\n${orders ? 'Les articles des commandes non annulées sont remis en stock. ' : 'Les photos sont aussi effacées. '}Cette action est irréversible.`;
    if (!confirm(msg)) return false;
    const out = await call(orders ? '/api/admin/orders/delete' : '/api/admin/repairs-delete', { method: 'POST', body: { refs } });
    toast(`${out.deleted} ${kind} supprimée(s) ✓`);
    refreshBadge();
    return true;
  }
  function bulkDelete(kind, reload) {
    if (!isSuper()) return;
    const boxes = [...page.querySelectorAll('[data-sel]')];
    if (!boxes.length) return;
    const bar = document.createElement('div');
    bar.className = 'hidden fixed bottom-4 left-1/2 -translate-x-1/2 lg:ml-32 z-[70] bg-ink text-white rounded-xl shadow-xl px-4 py-3 flex items-center gap-4';
    bar.innerHTML = `<span data-n class="text-sm font-bold"></span><button data-go class="h-9 px-4 rounded-md bg-red-600 hover:bg-red-700 font-bold text-sm flex items-center gap-1"><span class="material-symbols-outlined text-lg">delete</span>Supprimer</button><button data-cancel class="text-sm text-white/70 hover:text-white">Annuler</button>`;
    page.appendChild(bar);
    const sel = () => boxes.filter((b) => b.checked).map((b) => b.dataset.sel);
    const sync = () => { const n = sel().length; bar.classList.toggle('hidden', !n); bar.querySelector('[data-n]').textContent = `${n} ${kind} sélectionnée(s)`; };
    boxes.forEach((b) => b.addEventListener('change', sync));
    const all = page.querySelector('[data-all]');
    if (all) all.addEventListener('change', () => { boxes.forEach((b) => (b.checked = all.checked)); sync(); });
    bar.querySelector('[data-cancel]').onclick = () => { boxes.forEach((b) => (b.checked = false)); if (all) all.checked = false; sync(); };
    bar.querySelector('[data-go]').onclick = async () => { try { if (await deleteRefs(kind, sel())) reload(); } catch (e) { toast(e.message, 'err'); } };
  }

  async function viewOrders() {
    const params = new URLSearchParams(sessionStorage.getItem('fab_admin_orders_filter') || '');
    const status = params.get('status') || '';
    const q = params.get('q') || '';
    const deposit = params.get('deposit') || '';
    const qs = new URLSearchParams();
    if (status) qs.set('status', status);
    if (q) qs.set('q', q);
    if (deposit) qs.set('deposit', deposit);
    const list = await call('/api/admin/orders?' + qs.toString());
    const tabs = [['', 'Toutes'], ...Object.entries(STATUS).map(([k, v]) => [k, v[0]])];
    page.innerHTML = `
      <div class="flex gap-2 overflow-x-auto no-scrollbar pb-1">
        ${tabs.map(([k, l]) => `<button data-status="${k}" class="shrink-0 rounded-full px-4 h-9 text-sm font-bold ${status === k && !deposit ? 'bg-ink text-white' : 'bg-white border border-ink-200 hover:border-ink-400'}">${l}</button>`).join('')}
        <button data-deposit="a_verifier" class="shrink-0 rounded-full px-4 h-9 text-sm font-bold flex items-center gap-1 ${deposit ? 'bg-bolt text-ink' : 'bg-white border border-bolt text-bolt-700'}"><span class="material-symbols-outlined text-base">water_drop</span>Acomptes à vérifier</button>
      </div>
      <form id="o-search" class="mt-4 relative"><span class="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-ink-400">search</span><input name="q" value="${esc(q)}" class="field !pl-10 !bg-white" placeholder="Rechercher : référence, nom, téléphone…"></form>
      ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[820px]">
        <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr>${isSuper() ? '<th class="pl-4 py-3 w-8"><input type="checkbox" data-all class="w-4 h-4 accent-red-600" title="Tout sélectionner"></th>' : ''}<th class="px-4 py-3">RÉF.</th><th class="px-4 py-3">CLIENT</th><th class="px-4 py-3">ARTICLES</th><th class="px-4 py-3">TOTAL</th><th class="px-4 py-3">STATUT</th><th class="px-4 py-3">ACOMPTE WAVE</th><th class="px-4 py-3">DATE</th></tr></thead>
        <tbody class="divide-y divide-ink-100">${list.map((o) => `
          <tr class="hover:bg-ink-50 cursor-pointer" data-ref="${esc(o.ref)}">
            ${selCell(o.ref)}
            <td class="px-4 py-3 font-extrabold whitespace-nowrap">${esc(o.ref)} <a href="/api/admin/orders/${encodeURIComponent(o.ref)}/pdf" target="_blank" onclick="event.stopPropagation()" class="material-symbols-outlined text-base text-ink-400 hover:text-cobalt align-middle" title="Récap PDF">picture_as_pdf</a></td>
            <td class="px-4 py-3"><div class="font-semibold">${esc(o.customer_name)}</div><div class="text-xs text-ink-500">${esc(o.phone)} · ${esc(o.city)}</div>${o.installment ? '<span class="inline-block mt-1 bg-bolt text-ink text-[10px] font-extrabold rounded px-1.5">PAR TRANCHE</span>' : ''}</td>
            <td class="px-4 py-3">${o.items_count}</td>
            <td class="px-4 py-3 font-bold whitespace-nowrap">${fmt(o.total)}</td>
            <td class="px-4 py-3">${pill(STATUS[o.status] || [o.status, ''])}</td>
            <td class="px-4 py-3">${o.deposit_required ? `${pill(DEPOSIT[o.deposit_status])}<div class="text-[11px] text-ink-500 mt-1">${fmt(o.deposit_amount)}</div>` : '<span class="text-ink-300">—</span>'}</td>
            <td class="px-4 py-3 text-ink-500 whitespace-nowrap">${date(o.created_at)}</td>
          </tr>`).join('') || '<tr><td colspan="8" class="px-4 py-12 text-center text-ink-500">Aucune commande.</td></tr>'}</tbody></table></div>`, 'mt-4')}`;
    const setFilter = (o) => { sessionStorage.setItem('fab_admin_orders_filter', new URLSearchParams(o).toString()); viewOrders(); };
    page.querySelectorAll('[data-status]').forEach((b) => b.addEventListener('click', () => setFilter({ status: b.dataset.status, q })));
    page.querySelector('[data-deposit]').addEventListener('click', () => setFilter(deposit ? { q } : { deposit: 'a_verifier', q }));
    $('#o-search').addEventListener('submit', (e) => { e.preventDefault(); setFilter({ status, deposit, q: e.target.q.value }); });
    page.querySelectorAll('[data-ref]').forEach((tr) => tr.addEventListener('click', () => (location.hash = `commande/${tr.dataset.ref}`)));
    bulkDelete('commandes', viewOrders);
  }

  async function viewOrder(ref) {
    const [o, s] = await Promise.all([call(`/api/admin/orders/${encodeURIComponent(ref)}`), FAB.settings()]);
    $('#page-title').textContent = `Commande ${o.ref}`;
    const mode = (s.delivery && s.delivery[o.delivery_mode]) || { label: o.delivery_mode };
    const msg = `Bonjour ${o.customer_name}, ici ${s.store_name || "Frarence's All Biz"}. Concernant votre commande ${o.ref} (${fmt(o.total)})…`;
    page.innerHTML = `
      <a href="#commandes" class="inline-flex items-center gap-1 text-sm font-bold text-ink-500 hover:text-cobalt mb-4"><span class="material-symbols-outlined text-lg">arrow_back</span>Retour aux commandes</a>
      <div class="grid xl:grid-cols-[1fr_360px] gap-6 items-start">
        <div class="space-y-6">
          ${card(`<div class="p-5 md:p-6"><div class="flex flex-wrap items-center justify-between gap-3">
            <div><div class="text-2xl font-extrabold">${esc(o.ref)}</div><div class="text-xs text-ink-500">Passée le ${date(o.created_at)} · mise à jour ${date(o.updated_at)}</div></div>
            <div class="flex flex-wrap items-center gap-2">
              ${pill(STATUS[o.status] || [o.status, ''])}
              <a href="/api/admin/orders/${encodeURIComponent(o.ref)}/pdf" target="_blank" class="border border-ink-200 hover:border-cobalt hover:text-cobalt rounded-md px-3 h-9 flex items-center gap-1.5 text-sm font-bold"><span class="material-symbols-outlined text-lg">picture_as_pdf</span>Voir le PDF</a>
              <a href="/api/admin/orders/${encodeURIComponent(o.ref)}/pdf?download=1" class="border border-ink-200 hover:border-cobalt hover:text-cobalt rounded-md w-9 h-9 grid place-items-center" title="Télécharger le PDF"><span class="material-symbols-outlined text-lg">download</span></a>
              ${isSuper() ? `<button type="button" id="del-one" class="border border-red-200 text-red-600 hover:bg-red-50 rounded-md w-9 h-9 grid place-items-center" title="Supprimer définitivement (super admin)"><span class="material-symbols-outlined text-lg">delete</span></button>` : ''}
            </div></div>
            <div class="divide-y divide-ink-100 mt-4">${o.items.map((i) => `
              <div class="flex gap-3 py-3 items-center"><div class="w-14 h-14 shrink-0 border border-ink-100 rounded p-1 bg-white">${FAB.img(i.image, '', 'w-full h-full object-contain')}</div>
              <div class="flex-1 min-w-0 text-sm"><div class="font-semibold">${esc(i.name)}</div><div class="text-[11px] text-ink-400 font-bold uppercase">${esc(i.sku || '')}</div></div>
              <div class="text-sm text-ink-600 whitespace-nowrap">${i.qty} × ${fmt(i.price)}</div><div class="font-bold text-sm w-28 text-right">${fmt(i.qty * i.price)}</div></div>`).join('')}</div>
            <div class="border-t border-ink-200 pt-3 mt-1 text-sm space-y-1 max-w-xs ml-auto">
              <div class="flex justify-between"><span>Sous-total (${o.items_count} art.)</span><b>${fmt(o.subtotal)}</b></div>
              ${o.discount ? `<div class="flex justify-between text-emerald-700"><span>Code ${esc(o.promo_code)}</span><b>-${fmt(o.discount)}</b></div>` : ''}
              <div class="flex justify-between"><span>Livraison</span><b>${fmt(o.delivery_fee)}</b></div>
              <div class="flex justify-between text-base"><span class="font-bold">Total</span><b>${fmt(o.total)}</b></div>
              ${o.deposit_required ? `<div class="flex justify-between text-bolt-700"><span>Acompte Wave</span><b>${fmt(o.deposit_amount)}</b></div><div class="flex justify-between text-cobalt"><span>À encaisser à la livraison</span><b>${fmt(o.total - (o.deposit_status === 'valide' ? o.deposit_amount : 0))}</b></div>` : '<div class="flex justify-between text-cobalt"><span>À encaisser à la livraison</span><b>' + fmt(o.total) + '</b></div>'}
            </div></div>`)}

          ${o.deposit_required ? card(`<div class="p-5 md:p-6">
            <div class="flex flex-wrap items-center justify-between gap-2"><h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined icon-fill text-[#1DC3F0]">water_drop</span>Acompte Wave — ${fmt(o.deposit_amount)}</h2>${pill(DEPOSIT[o.deposit_status])}</div>
            <dl class="grid sm:grid-cols-2 gap-3 text-sm mt-4">
              <div class="bg-ink-50 rounded-lg p-3"><dt class="text-xs font-bold text-ink-500">RÉF. TRANSACTION</dt><dd class="font-mono font-bold mt-0.5 break-all">${esc(o.wave_ref || '— pas encore fournie —')}</dd></div>
              <div class="bg-ink-50 rounded-lg p-3"><dt class="text-xs font-bold text-ink-500">N° WAVE DU CLIENT</dt><dd class="font-bold mt-0.5">${esc(o.wave_phone || '—')}</dd></div>
            </dl>
            <p class="text-xs text-ink-500 mt-3">Vérifiez dans votre application Wave Business que le paiement de ${fmt(o.deposit_amount)} a bien été reçu avant de valider.</p>
            <div class="flex flex-wrap gap-2 mt-4">
              <button data-dep="valide" class="bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-md px-4 h-10 flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">check</span>Valider l'acompte</button>
              <button data-dep="refuse" class="bg-white border border-red-300 text-red-600 hover:bg-red-50 font-bold rounded-md px-4 h-10">Refuser</button>
              <button data-dep="en_attente" class="bg-white border border-ink-200 hover:border-ink-400 font-bold rounded-md px-4 h-10">Remettre en attente</button>
            </div></div>`, 'border-bolt') : ''}
        </div>

        <div class="space-y-6">
          ${card(`<div class="p-5 text-sm space-y-3">
            <h2 class="font-extrabold">Client & livraison</h2>
            <div><b class="text-base">${esc(o.customer_name)}</b><br><a href="tel:${esc(o.phone.replace(/\s/g, ''))}" class="text-cobalt font-bold">${esc(o.phone)}</a></div>
            <div><span class="text-xs font-bold text-ink-500">ADRESSE</span><br>${esc(o.city)} — ${esc(o.address)}</div>
            <div><span class="text-xs font-bold text-ink-500">MODE</span><br>${esc(mode.label)} (${fmt(o.delivery_fee)})</div>
            ${o.installment ? '<div class="bg-bolt rounded-md p-3 font-bold flex gap-2"><span class="material-symbols-outlined">calendar_month</span>Paiement en plusieurs fois demandé : rappeler le client pour fixer l’échéancier.</div>' : ''}
            ${o.notes ? `<div class="bg-bolt-50 rounded-md p-3"><span class="text-xs font-bold text-ink-500">NOTE DU CLIENT</span><br>${esc(o.notes)}</div>` : ''}
            <div class="grid grid-cols-2 gap-2 pt-1">
              <a href="tel:${esc(o.phone.replace(/\s/g, ''))}" class="border border-ink-200 hover:border-cobalt rounded-md h-10 flex items-center justify-center gap-1 font-bold"><span class="material-symbols-outlined text-lg">call</span>Appeler</a>
              <a href="${waLink(o.phone, msg)}" target="_blank" rel="noopener" class="bg-[#22C55E] text-white rounded-md h-10 flex items-center justify-center gap-1 font-bold"><span class="material-symbols-outlined text-lg">chat</span>WhatsApp</a>
            </div>
            <div class="flex items-center justify-between gap-2 pt-2 border-t border-ink-100 text-xs">
              <span class="flex items-center gap-1 ${o.notified ? 'text-emerald-700' : 'text-ink-500'}"><span class="material-symbols-outlined text-base">${o.notified ? 'notifications_active' : 'notifications_off'}</span>${o.notified ? 'Alerte WhatsApp envoyée' : 'Alerte WhatsApp non envoyée'}</span>
              <button id="renotify" class="font-bold text-cobalt hover:underline">Renvoyer</button>
            </div></div>`)}
          ${card(`<form id="o-form" class="p-5 space-y-4">
            <h2 class="font-extrabold">Traitement</h2>
            <div><label class="label">Statut de la commande</label><select name="status" class="field">${Object.entries(STATUS).map(([k, v]) => `<option value="${k}" ${k === o.status ? 'selected' : ''}>${v[0]}</option>`).join('')}</select>
              <p class="text-xs text-ink-500 mt-1">Passer en « Annulée » remet automatiquement les articles en stock.</p></div>
            <div><label class="label">Note interne</label><textarea name="admin_note" rows="3" class="field" placeholder="Visible uniquement par l'équipe">${esc(o.admin_note || '')}</textarea></div>
            <button class="w-full h-11 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold">Enregistrer</button>
          </form>`)}
        </div>
      </div>`;
    if ($('#del-one')) $('#del-one').addEventListener('click', async () => { try { if (await deleteRefs('commandes', [o.ref])) location.hash = 'commandes'; } catch (err) { toast(err.message, 'err'); } });

    const save = async (body, msgOk) => {
      await call(`/api/admin/orders/${encodeURIComponent(o.ref)}`, { method: 'PUT', body });
      toast(msgOk); refreshBadge(); viewOrder(o.ref);
    };
    $('#renotify').addEventListener('click', async () => {
      try {
        const r = await call(`/api/admin/orders/${encodeURIComponent(o.ref)}/notify`, { method: 'POST' });
        toast(r.fileError ? `Alerte envoyée, mais PDF non joint : ${r.fileError}` : r.fileSent ? 'Alerte WhatsApp + PDF envoyés ✓' : 'Alerte WhatsApp envoyée ✓ (lien PDF inclus)', r.fileError ? 'info' : 'ok');
        viewOrder(o.ref);
      }
      catch (e) { toast(e.message, 'err'); }
    });
    $('#o-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target.elements;
      if (f.status.value === 'annulee' && o.status !== 'annulee' && !confirm('Annuler cette commande ? Les articles seront remis en stock.')) return;
      save({ status: f.status.value, admin_note: f.admin_note.value }, 'Commande mise à jour ✓');
    });
    page.querySelectorAll('[data-dep]').forEach((b) => b.addEventListener('click', () => {
      const v = b.dataset.dep;
      const body = { deposit_status: v };
      if (v === 'valide' && ['nouvelle', 'en_attente_acompte'].includes(o.status)) body.status = 'confirmee';
      if (v !== 'valide' && o.status === 'confirmee') body.status = 'en_attente_acompte';
      save(body, v === 'valide' ? 'Acompte validé — commande confirmée ✓' : 'Statut de l’acompte mis à jour');
    }));
  }

  // ---------- Catégories ----------
  async function viewCategories() {
    const cats = await call('/api/categories');
    page.innerHTML = `
      <div class="grid lg:grid-cols-[1fr_360px] gap-6 items-start">
        ${card(`<div class="divide-y divide-ink-100">${FAB.catTree(cats).map(({ c, child }) => `
          <form data-cat="${c.id}" class="p-4 ${child ? 'pl-10 bg-ink-50/60' : ''} grid sm:grid-cols-[48px_1fr_130px_1fr_170px_auto] gap-3 items-center">
            <div class="w-12 h-12 rounded-lg bg-ink-50 grid place-items-center overflow-hidden">${c.image ? FAB.img(c.image, '', 'w-full h-full object-contain') : `<span class="material-symbols-outlined text-cobalt">${esc(c.icon)}</span>`}</div>
            <input name="name" value="${esc(c.name)}" class="field" aria-label="Nom">
            <input name="icon" value="${esc(c.icon || '')}" class="field font-mono text-xs" aria-label="Icône" title="Nom d'icône Material Symbols">
            <input name="image" value="${esc(c.image || '')}" class="field text-xs" placeholder="URL image (facultatif)" aria-label="Image">
            <select name="parent_id" class="field text-xs" aria-label="Catégorie parente"><option value="">Catégorie principale</option>${cats.filter((x) => !x.parent_id && x.id !== c.id).map((x) => `<option value="${x.id}" ${x.id === c.parent_id ? 'selected' : ''}>Dans : ${esc(x.name)}</option>`).join('')}</select>
            <div class="flex items-center gap-1 justify-end"><span class="text-xs text-ink-500 mr-2 whitespace-nowrap">${c.product_count} prod.</span>
              <button class="material-symbols-outlined text-ink-400 hover:text-cobalt p-1.5" title="Enregistrer">save</button>
              <button type="button" data-del="${c.id}" class="material-symbols-outlined text-ink-400 hover:text-red-600 p-1.5" title="Supprimer">delete</button></div>
          </form>`).join('') || '<p class="p-6 text-ink-500">Aucune catégorie.</p>'}</div>`)}
        ${card(`<form id="new-cat" class="p-5 space-y-4">
          <h2 class="font-extrabold">Nouvelle catégorie</h2>
          <div><label class="label">Nom *</label><input name="name" required class="field" placeholder="Ex. Smartphones"></div>
          <div><label class="label">Sous-catégorie de…</label><select name="parent_id" class="field"><option value="">— Catégorie principale —</option>${cats.filter((x) => !x.parent_id).map((x) => `<option value="${x.id}">${esc(x.name)}</option>`).join('')}</select></div>
          <div><label class="label">Icône</label><input name="icon" class="field font-mono" placeholder="smartphone"><p class="text-xs text-ink-500 mt-1">Nom d'une icône sur <a class="text-cobalt underline" href="https://fonts.google.com/icons" target="_blank" rel="noopener">fonts.google.com/icons</a></p></div>
          <div><label class="label">Image (URL)</label><input name="image" class="field" placeholder="https://… ou /uploads/…"></div>
          <button class="w-full h-11 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold">Ajouter la catégorie</button>
        </form>`)}
      </div>`;
    page.querySelectorAll('[data-cat]').forEach((f) => f.addEventListener('submit', async (e) => {
      e.preventDefault();
      await call(`/api/admin/categories/${f.dataset.cat}`, { method: 'PUT', body: Object.fromEntries(new FormData(f).entries()) });
      toast('Catégorie enregistrée ✓'); viewCategories();
    }));
    page.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      if (!confirm('Supprimer cette catégorie ? Les produits concernés resteront en ligne, sans catégorie.')) return;
      await call(`/api/admin/categories/${b.dataset.del}`, { method: 'DELETE' });
      toast('Catégorie supprimée'); viewCategories();
    }));
    $('#new-cat').addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await call('/api/admin/categories', { method: 'POST', body: Object.fromEntries(new FormData(e.target).entries()) });
        toast('Catégorie ajoutée ✓'); viewCategories();
      } catch (err) { toast(err.message, 'err'); }
    });
  }

  // ---------- Réparations ----------
  const REPAIR_STATUS = {
    nouvelle: ['Nouveau RDV', 'bg-bolt text-ink'],
    confirmee: ['Confirmé', 'bg-cobalt-50 text-cobalt'],
    en_diagnostic: ['En diagnostic', 'bg-indigo-50 text-indigo-700'],
    en_reparation: ['En réparation', 'bg-cobalt text-white'],
    prete: ['Prêt à récupérer', 'bg-emerald-100 text-emerald-700'],
    recuperee: ['Récupéré', 'bg-ink-100 text-ink-600'],
    annulee: ['Annulé', 'bg-red-100 text-red-700'],
  };
  const DAYS_FR = ['dim.', 'lun.', 'mar.', 'mer.', 'jeu.', 'ven.', 'sam.'];
  const rdv = (d, t) => { const x = new Date(`${d}T00:00:00Z`); return `${DAYS_FR[x.getUTCDay()]} ${x.getUTCDate()}/${String(x.getUTCMonth() + 1).padStart(2, '0')} · ${t.replace(':', 'h')}`; };
  async function viewRepairs() {
    const f = new URLSearchParams(sessionStorage.getItem('fab_admin_repairs_filter') || 'open=1');
    const list = await call('/api/admin/repairs?' + f.toString());
    const tabs = [['open=1', 'À l’atelier'], ['when=today', 'RDV du jour'], ['when=upcoming', 'RDV à venir'], ['source=boutique', 'Boutique'], ['source=partenaire', 'Partenaires'], ['source=site', 'Site'], ['', 'Toutes'], ...Object.entries(REPAIR_STATUS).map(([k, v]) => [`status=${k}`, v[0]])];
    const SRC = { site: ['Site', 'bg-cobalt-50 text-cobalt'], boutique: ['Boutique', 'bg-bolt-100 text-bolt-700'], partenaire: ['Partenaire', 'bg-violet-100 text-violet-700'] };
    const cur = [...f.entries()].filter(([k]) => k !== 'q').map(([k, v]) => `${k}=${v}`).join('&');
    page.innerHTML = `
      <div class="flex gap-2 overflow-x-auto no-scrollbar pb-1">${tabs.map(([q, l]) => `<button data-f="${q}" class="shrink-0 rounded-full px-4 h-9 text-sm font-bold ${cur === q ? 'bg-ink text-white' : 'bg-white border border-ink-200 hover:border-ink-400'}">${l}</button>`).join('')}</div>
      <div class="mt-4 flex flex-wrap gap-2">
        <a href="#sav-depot/boutique" class="h-10 px-4 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">person_add</span>Client en boutique</a>
        <a href="#sav-depot/partenaire" class="h-10 px-4 rounded-md bg-violet-600 hover:bg-violet-700 text-white font-extrabold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">domain_add</span>Dépôt partenaire</a>
        <a href="#recherche" class="h-10 px-4 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">person_search</span>Retrouver une réservation</a>
        <button id="imei-tool" class="h-10 px-4 rounded-md bg-ink text-white font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">fingerprint</span>Vérifier un IMEI</button>
        ${ME && ['reparateur', 'vendeur'].includes(ME.role) ? '' : '<a href="#modeles" class="h-10 px-4 rounded-md border border-ink-200 hover:border-cobalt hover:text-cobalt font-bold text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">add_photo_alternate</span>Modèles & photos de la page Réparation</a>'}
      </div>
      <form id="r-search" class="mt-4 relative"><span class="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-ink-400">search</span><input name="q" value="${esc(f.get('q') || '')}" class="field !pl-10 !bg-white" placeholder="Rechercher partout : n° de réservation, client, téléphone, modèle, IMEI…"></form>
      ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[860px]">
        <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr>${isSuper() ? '<th class="pl-4 py-3 w-8"><input type="checkbox" data-all class="w-4 h-4 accent-red-600" title="Tout sélectionner"></th>' : ''}<th class="px-4 py-3">RDV / DÉPÔT</th><th class="px-4 py-3">RÉF.</th><th class="px-4 py-3">APPAREIL</th><th class="px-4 py-3">PROBLÈME(S)</th><th class="px-4 py-3">CLIENT</th><th class="px-4 py-3">ATELIER / RÉPARATEUR</th><th class="px-4 py-3">STATUT</th></tr></thead>
        <tbody class="divide-y divide-ink-100">${list.map((r) => `
          <tr class="hover:bg-ink-50 cursor-pointer" data-ref="${esc(r.ref)}">
            ${selCell(r.ref)}
            <td class="px-4 py-3 font-extrabold whitespace-nowrap">${rdv(r.appointment_date, r.appointment_time)}${r.out_at ? `<div class="text-[11px] font-semibold text-ink-500">Rendu ${date(r.out_at)}</div>` : ''}</td>
            <td class="px-4 py-3 font-bold whitespace-nowrap">${esc(r.ref)}<div class="mt-1 flex items-center gap-1">${pill(SRC[r.source] || SRC.site)}${r.deposit_count > 1 ? `<a href="#depot/${esc(r.deposit_ref)}" data-stop class="text-[11px] font-extrabold rounded-full px-2 py-1 bg-bolt-100 text-bolt-700 hover:bg-bolt hover:text-ink" title="Dépôt groupé ${esc(r.deposit_ref)}">×${r.deposit_count}</a>` : ''}</div></td>
            <td class="px-4 py-3"><div class="font-semibold">${esc(r.brand)} ${esc(r.model)}</div>${r.photos && r.photos !== '[]' ? '<div class="text-[11px] text-cobalt font-bold flex items-center gap-1"><span class="material-symbols-outlined text-sm">photo_camera</span>Photos</div>' : ''}</td>
            <td class="px-4 py-3 text-xs text-ink-600 max-w-[240px]">${esc(r.issue_labels.map((x) => x.split(' (')[0]).join(', ') || (r.description || '').slice(0, 60))}</td>
            <td class="px-4 py-3"><div class="font-semibold">${esc(r.customer_name)}</div><div class="text-xs text-ink-500">${esc(r.source === 'partenaire' ? (r.depositor ? 'Déposé par ' + r.depositor : '') : r.phone)}</div></td>
            <td class="px-4 py-3 text-xs">${esc(r.agency)}${r.assigned_name ? `<div class="mt-1 font-bold text-cobalt flex items-center gap-1"><span class="material-symbols-outlined text-sm">engineering</span>${esc(r.assigned_name)}</div>` : '<div class="mt-1 text-ink-400">Non assignée</div>'}</td>
            <td class="px-4 py-3">${pill(REPAIR_STATUS[r.status] || [r.status, ''])}${r.outcome ? `<div class="text-[11px] font-bold mt-1 ${r.outcome === 'repare' ? 'text-emerald-700' : 'text-red-600'}">${r.outcome === 'repare' ? 'Réparé' : 'Non réparé'}</div>` : ''}${r.total_amount ? `<div class="text-[11px] font-extrabold mt-1">${fmt(r.total_amount)}</div>` : r.quote_amount ? `<div class="text-[11px] text-ink-500 mt-1">Devis ${fmt(r.quote_amount)}</div>` : ''}</td>
          </tr>`).join('') || '<tr><td colspan="8" class="px-4 py-12 text-center text-ink-500">Aucune réparation.</td></tr>'}</tbody></table></div>`, 'mt-4')}`;
    const setF = (q, search) => { const p = new URLSearchParams(q); if (search) p.set('q', search); sessionStorage.setItem('fab_admin_repairs_filter', p.toString()); viewRepairs(); };
    page.querySelectorAll('[data-f]').forEach((b) => b.addEventListener('click', () => setF(b.dataset.f, f.get('q'))));
    $('#r-search').addEventListener('submit', (e) => { e.preventDefault(); const v = e.target.q.value.trim(); setF(v ? '' : cur, v); });
    page.querySelectorAll('[data-ref]').forEach((tr) => tr.addEventListener('click', (e) => { if (e.target.closest('[data-stop]')) return; location.hash = `reparation/${tr.dataset.ref}`; }));
    $('#imei-tool').addEventListener('click', () => imeiModal());
    bulkDelete('réparations', viewRepairs);
  }

  // ---------- Vérification IMEI ----------
  const luhn = (d) => /^\d{15}$/.test(d) && [...d].reduce((a, c, i) => { let n = +c; if (i % 2) { n *= 2; if (n > 9) n -= 9; } return a + n; }, 0) % 10 === 0;
  function imeiResultHTML(x) {
    if (!x) return '';
    const head = x.pending ? pill(['En attente', 'bg-bolt-100 text-bolt-700']) : x.ok ? pill(['Vérifié', 'bg-emerald-100 text-emerald-700']) : pill([esc(x.status || 'Échec'), 'bg-red-100 text-red-700']);
    return `<div class="rounded-lg border border-ink-200 p-3 text-sm space-y-2">
      <div class="flex flex-wrap items-center justify-between gap-2"><b>${esc(x.label || 'Vérification')}</b>${head}</div>
      ${x.brand || x.model ? `<div class="text-base font-extrabold">${esc([x.brand, x.model].filter(Boolean).join(' '))}</div>` : ''}
      <table class="w-full text-xs"><tbody class="divide-y divide-ink-100">${(x.fields || []).map(([k, v]) => `<tr><td class="py-1 pr-2 text-ink-500 align-top">${esc(k)}</td><td class="py-1 font-semibold break-all">${esc(v)}</td></tr>`).join('')}</tbody></table>
      <div class="text-[11px] text-ink-400">IMEI ${esc(x.imei)}${x.checked_at ? ` · ${new Date(x.checked_at).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}` : ''}${x.checked_by ? ` · ${esc(x.checked_by)}` : ''}</div>
      ${x.pending ? '<p class="text-xs text-bolt-700">Le résultat n’est pas encore prêt chez IMEI.info : relancez la vérification dans quelques instants.</p>' : ''}
    </div>`;
  }
  // Formulaire IMEI réutilisable (fiche réparation ou outil libre)
  async function imeiForm(host, { value = '', ref = null, last = null, onDone } = {}) {
    let cfg = { configured: false, services: [] };
    try { cfg = await call('/api/admin/repairs-imei/config'); } catch { /* */ }
    host.innerHTML = `
      <div class="space-y-3">
        <div class="flex gap-2"><input data-imei value="${esc(value)}" inputmode="numeric" maxlength="20" class="field font-mono tracking-wider" placeholder="IMEI (15 chiffres, *#06#)">
          ${ref ? '<button type="button" data-save class="shrink-0 px-3 rounded-md border border-ink-200 hover:border-cobalt text-sm font-bold" title="Enregistrer l’IMEI sans le vérifier">Enregistrer</button>' : ''}</div>
        <div class="flex gap-2"><select data-svc class="field !py-2 text-sm" ${cfg.services.length ? '' : 'disabled'}>${cfg.services.map((x) => `<option value="${esc(x.id)}">${esc(x.label)}</option>`).join('') || '<option>Aucun service configuré</option>'}</select>
          <button type="button" data-check class="shrink-0 px-4 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-bold text-sm flex items-center gap-1"><span class="material-symbols-outlined text-lg">fingerprint</span>Vérifier</button></div>
        ${cfg.configured && cfg.services.length ? `<p class="text-[11px] text-ink-400">Vérification payante (IMEI.info) · ${cfg.used_today}/${cfg.limit} aujourd’hui</p>`
          : `<div class="text-xs rounded-lg bg-bolt-50 border border-bolt-200 p-3 space-y-1"><b>Vérification pas encore activée :</b>
              ${!cfg.configured ? '<div>• Ajoutez la variable <code>IMEIINFO_API_KEY</code> (clé IMEI.info) dans Railway › Variables, puis attendez le redéploiement.</div>' : ''}
              ${!cfg.services.length ? `<div>• Indiquez les services IMEI.info dans ${ME && ME.role !== 'reparateur' ? '<a href="#reglages" class="text-cobalt font-bold underline">Réglages › Vérification IMEI</a>' : 'Réglages › Vérification IMEI (administrateur)'}.</div>` : ''}
              <div class="text-ink-500">En attendant, « Enregistrer » garde l’IMEI sur la réparation.</div></div>`}
        <p data-err class="hidden text-xs text-red-700 bg-red-50 rounded p-2"></p>
        <div data-out>${imeiResultHTML(last)}</div>
      </div>`;
    const q = (sel) => host.querySelector(sel);
    const num = () => q('[data-imei]').value.replace(/\D/g, '');
    const fail = (m) => { q('[data-err]').textContent = m; q('[data-err]').classList.toggle('hidden', !m); };
    if (q('[data-save]')) q('[data-save]').addEventListener('click', async () => {
      if (num() && !luhn(num())) return fail('IMEI invalide : vérifiez les 15 chiffres.');
      fail('');
      try { await call(`/api/admin/repairs/${encodeURIComponent(ref)}/imei`, { method: 'POST', body: { imei: num(), save_only: true } }); toast('IMEI enregistré ✓'); }
      catch (e) { fail(e.message); }
    });
    if (q('[data-check]')) q('[data-check]').addEventListener('click', async () => {
      if (!luhn(num())) return fail('IMEI invalide : 15 chiffres attendus (tapez *#06# sur le téléphone).');
      if (!cfg.configured) return fail('Vérification impossible : la clé IMEIINFO_API_KEY n’est pas encore ajoutée dans Railway.');
      if (!cfg.services.length) return fail('Vérification impossible : aucun service IMEI.info n’est indiqué dans Réglages › Vérification IMEI.');
      fail('');
      const b = q('[data-check]'); b.disabled = true; b.innerHTML = '<span class="material-symbols-outlined text-lg animate-spin">progress_activity</span>Vérification…';
      try {
        const body = { imei: num(), service: q('[data-svc]').value };
        const out = await call(ref ? `/api/admin/repairs/${encodeURIComponent(ref)}/imei` : '/api/admin/repairs-imei/check', { method: 'POST', body });
        q('[data-out]').innerHTML = imeiResultHTML(out);
        if (onDone) onDone(out);
      } catch (e) { fail(e.message); }
      finally { b.disabled = false; b.innerHTML = '<span class="material-symbols-outlined text-lg">fingerprint</span>Vérifier'; }
    });
  }
  function imeiModal() {
    const box = document.createElement('div');
    box.className = 'fixed inset-0 z-[80] bg-black/50 grid place-items-center p-4';
    box.innerHTML = `<div class="bg-white rounded-xl max-w-lg w-full p-5 shadow-xl max-h-[90vh] overflow-y-auto">
      <div class="flex items-center justify-between mb-3"><h3 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">fingerprint</span>Vérifier un IMEI</h3><button data-x class="material-symbols-outlined text-ink-400 hover:text-ink">close</button></div>
      <p class="text-xs text-ink-500 mb-3">Pour un client au comptoir, avant de prendre un téléphone en réparation.</p>
      <div data-host></div></div>`;
    document.body.appendChild(box);
    box.querySelector('[data-x]').onclick = () => box.remove();
    box.addEventListener('click', (e) => { if (e.target === box) box.remove(); });
    imeiForm(box.querySelector('[data-host]'));
  }

  // ---------- Modèles & photos de la page Réparation ----------
  let rmBrand = null;
  async function viewRepairModels() {
    const { brands, cams } = await call('/api/admin/repair-models');
    if (!brands.some((b) => b.id === rmBrand)) rmBrand = brands[0] ? brands[0].id : null;
    const b = brands.find((x) => x.id === rmBrand);
    const onlyMissing = sessionStorage.getItem('fab_rm_missing') === '1';
    const total = brands.reduce((a, x) => a + x.models.length, 0);
    const withPhoto = brands.reduce((a, x) => a + x.models.filter((m) => m.image).length, 0);
    const CAM_LABEL = { apple: 'Apple (3 objectifs en carré)', samsung: 'Samsung (objectifs alignés)', xiaomi: 'Xiaomi (bloc carré)', pixel: 'Pixel (barre)', round: 'Rond (Huawei, Honor…)', default: 'Standard' };
    const gImg = (m) => `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(`${b.name} ${m.model} png fond blanc`)}`;
    page.innerHTML = `
      <a href="#reparations" class="inline-flex items-center gap-1 text-sm font-bold text-ink-500 hover:text-cobalt mb-4"><span class="material-symbols-outlined text-lg">arrow_back</span>Retour aux réparations</a>
      <p class="text-sm text-ink-600 mb-4 max-w-3xl">Ces marques et modèles sont proposés aux clients sur la page <a href="/reparation" target="_blank" class="text-cobalt font-bold">Réparation</a>. Un modèle avec photo s'affiche en 3D ; sans photo, une maquette 3D aux couleurs de la marque est utilisée. <b>${withPhoto}/${total}</b> modèles ont une photo. Utilisez de préférence les photos officielles des marques (pages produit / espaces presse).</p>
      <div class="grid lg:grid-cols-[260px_minmax(0,1fr)] gap-6 items-start">
        <div class="space-y-4">
          ${card(`<div class="p-2 max-h-[60vh] overflow-y-auto">${brands.map((x) => `<button data-b="${x.id}" class="w-full flex items-center justify-between gap-2 rounded-lg px-3 h-11 text-sm font-bold ${x.id === rmBrand ? 'bg-ink text-white' : 'hover:bg-ink-50'} ${x.active ? '' : 'opacity-50'}">
              <span class="flex items-center gap-2 truncate"><span class="w-3 h-3 rounded-full shrink-0" style="background:${esc(x.color)}"></span>${esc(x.name)}</span>
              <span class="text-[11px] font-semibold ${x.id === rmBrand ? 'text-white/70' : 'text-ink-500'}">${x.models.filter((m) => m.image).length}/${x.models.length}</span></button>`).join('') || '<p class="p-3 text-sm text-ink-500">Aucune marque.</p>'}</div>`)}
          ${card(`<form id="rm-brand-new" class="p-4 space-y-3"><h3 class="font-extrabold text-sm">Ajouter une marque</h3>
            <input name="name" required class="field" placeholder="Ex. Nothing"><div class="flex gap-2"><input name="color" type="color" value="#1D4ED8" class="h-11 w-14 rounded border border-ink-200"><select name="cam" class="field">${cams.map((c) => `<option value="${c}">${esc(CAM_LABEL[c] || c)}</option>`).join('')}</select></div>
            <button class="w-full h-10 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold text-sm">Ajouter</button>
            <p class="text-[11px] text-ink-500">Tecno, itel et Infinix restent exclus (SAV officiel).</p></form>`)}
        </div>
        <div class="space-y-4">${!b ? '' : `
          ${card(`<form id="rm-brand" class="p-4 flex flex-wrap items-end gap-3">
            <div class="grow min-w-[160px]"><label class="label">Marque</label><input name="name" value="${esc(b.name)}" class="field"></div>
            <div><label class="label">Couleur</label><input name="color" type="color" value="${esc(b.color)}" class="h-11 w-14 rounded border border-ink-200"></div>
            <div><label class="label">Maquette 3D</label><select name="cam" class="field">${cams.map((c) => `<option value="${c}" ${c === b.cam ? 'selected' : ''}>${esc(CAM_LABEL[c] || c)}</option>`).join('')}</select></div>
            <label class="flex items-center gap-2 text-sm h-11"><input type="checkbox" name="active" ${b.active ? 'checked' : ''} class="w-4 h-4 accent-cobalt">Visible</label>
            <button class="h-11 px-4 rounded-md bg-cobalt text-white font-bold text-sm">Enregistrer</button>
            <button type="button" id="rm-brand-del" class="h-11 px-3 rounded-md text-red-600 hover:bg-red-50 material-symbols-outlined" title="Supprimer la marque et ses modèles">delete</button>
          </form>`)}
          ${card(`<form id="rm-add" class="p-4 grid sm:grid-cols-[minmax(0,1fr)_auto] gap-3 items-end">
            <div><label class="label">Ajouter des modèles ${esc(b.name)} <span class="font-normal text-ink-500">(un par ligne)</span></label><textarea name="model" rows="2" class="field" placeholder="Ex. Galaxy A57&#10;Galaxy A37"></textarea></div>
            <button class="h-11 px-5 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold text-sm">Ajouter</button></form>`)}
          <label class="flex items-center gap-2 text-sm"><input type="checkbox" id="rm-missing" ${onlyMissing ? 'checked' : ''} class="w-4 h-4 accent-cobalt">Afficher seulement les modèles sans photo</label>
          <div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">${b.models.filter((m) => !onlyMissing || !m.image).map((m) => `
            <div class="bg-white border border-ink-200 rounded-xl p-3 flex flex-col gap-2 ${m.active ? '' : 'opacity-60'}" data-m="${m.id}">
              <div class="relative h-40 rounded-lg bg-ink-50 grid place-items-center overflow-hidden" data-drop>
                ${m.image ? `<img src="${esc(m.image)}" alt="" class="max-h-full max-w-full object-contain">` : `<div class="text-center text-ink-400 text-xs"><span class="material-symbols-outlined text-4xl">add_photo_alternate</span><div>Glissez une photo ici</div></div>`}
              </div>
              <input data-name value="${esc(m.model)}" class="field !py-1.5 text-sm font-bold">
              <div class="flex flex-wrap items-center gap-1 text-xs">
                <label class="cursor-pointer border border-ink-200 hover:border-cobalt rounded-md px-2 h-8 flex items-center gap-1 font-bold"><span class="material-symbols-outlined text-base">upload</span>Photo<input type="file" accept="image/*" data-file class="hidden"></label>
                <button type="button" data-url class="border border-ink-200 hover:border-cobalt rounded-md px-2 h-8 font-bold" title="Coller l'adresse d'une image">URL</button>
                <a href="${gImg(m)}" target="_blank" rel="noopener" class="border border-ink-200 hover:border-cobalt rounded-md px-2 h-8 flex items-center font-bold" title="Chercher une photo sur Google Images">Chercher</a>
                ${m.image ? '<button type="button" data-noimg class="material-symbols-outlined text-ink-400 hover:text-red-600 text-lg px-1" title="Retirer la photo">hide_image</button>' : ''}
                <button type="button" data-toggle class="material-symbols-outlined text-ink-400 hover:text-cobalt text-lg px-1" title="${m.active ? 'Masquer' : 'Afficher'}">${m.active ? 'visibility' : 'visibility_off'}</button>
                <button type="button" data-del class="material-symbols-outlined text-ink-400 hover:text-red-600 text-lg px-1 ml-auto" title="Supprimer">delete</button>
              </div>
            </div>`).join('') || '<p class="text-sm text-ink-500">Aucun modèle.</p>'}</div>`}
        </div>
      </div>`;
    const reload = () => viewRepairModels();
    const run = async (fn, ok) => { try { await fn(); if (ok) toast(ok); reload(); } catch (e) { toast(e.message, 'err'); } };
    page.querySelectorAll('[data-b]').forEach((x) => x.addEventListener('click', () => { rmBrand = +x.dataset.b; reload(); }));
    $('#rm-brand-new').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target.elements; run(async () => { const r = await call('/api/admin/repair-brands', { method: 'POST', body: { name: f.name.value, color: f.color.value, cam: f.cam.value } }); rmBrand = r.id; }, 'Marque ajoutée ✓'); });
    if (!b) return;
    $('#rm-brand').addEventListener('submit', (e) => { e.preventDefault(); const f = e.target.elements; run(() => call(`/api/admin/repair-brands/${b.id}`, { method: 'PUT', body: { name: f.name.value, color: f.color.value, cam: f.cam.value, active: f.active.checked } }), 'Marque enregistrée ✓'); });
    $('#rm-brand-del').addEventListener('click', () => confirm(`Supprimer ${b.name} et ses ${b.models.length} modèle(s) ?`) && run(() => call(`/api/admin/repair-brands/${b.id}`, { method: 'DELETE' }), 'Marque supprimée'));
    $('#rm-add').addEventListener('submit', (e) => { e.preventDefault(); run(() => call('/api/admin/repair-devices', { method: 'POST', body: { brand_id: b.id, model: e.target.elements.model.value } }), 'Modèle(s) ajouté(s) ✓'); });
    $('#rm-missing').addEventListener('change', (e) => { sessionStorage.setItem('fab_rm_missing', e.target.checked ? '1' : '0'); reload(); });
    const put = (id, body, ok) => run(() => call(`/api/admin/repair-devices/${id}`, { method: 'PUT', body }), ok);
    const uploadTo = async (id, file) => {
      if (!file || !file.type.startsWith('image/')) return toast('Choisissez une image.', 'err');
      const fd = new FormData(); fd.append('images', file);
      try { const r = await call('/api/admin/upload', { method: 'POST', body: fd }); put(id, { image: r.urls[0] }, 'Photo ajoutée ✓'); }
      catch (e) { toast(e.message, 'err'); }
    };
    page.querySelectorAll('[data-m]').forEach((el) => {
      const id = el.dataset.m;
      const m = b.models.find((x) => String(x.id) === id);
      el.querySelector('[data-name]').addEventListener('change', (e) => put(id, { model: e.target.value }, 'Nom modifié ✓'));
      el.querySelector('[data-file]').addEventListener('change', (e) => uploadTo(id, e.target.files[0]));
      el.querySelector('[data-url]').addEventListener('click', () => { const u = prompt('Adresse de l’image (https://…)', m.image && m.image.startsWith('http') ? m.image : ''); if (u !== null && u.trim()) put(id, { image: u.trim() }, 'Photo ajoutée ✓'); });
      const noimg = el.querySelector('[data-noimg]'); if (noimg) noimg.addEventListener('click', () => put(id, { image: '' }, 'Photo retirée'));
      el.querySelector('[data-toggle]').addEventListener('click', () => put(id, { active: !m.active }, m.active ? 'Modèle masqué' : 'Modèle visible'));
      el.querySelector('[data-del]').addEventListener('click', () => confirm(`Supprimer ${m.model} ?`) && run(() => call(`/api/admin/repair-devices/${id}`, { method: 'DELETE' }), 'Modèle supprimé'));
      const drop = el.querySelector('[data-drop]');
      drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('ring-2', 'ring-cobalt'); });
      drop.addEventListener('dragleave', () => drop.classList.remove('ring-2', 'ring-cobalt'));
      drop.addEventListener('drop', (e) => { e.preventDefault(); drop.classList.remove('ring-2', 'ring-cobalt'); uploadTo(id, e.dataTransfer.files[0]); });
    });
  }

  async function viewRepair(ref) {
    const tech = ME && ME.role === 'reparateur';
    const shop = ME && ME.role === 'vendeur';
    const [r, s, team] = await Promise.all([call(`/api/admin/repairs/${encodeURIComponent(ref)}`), FAB.settings(), call('/api/admin/repairs-team').catch(() => [])]);
    $('#page-title').textContent = `Réparation ${r.ref}`;
    const receiptUrl = new URL(r.receipt_url, location.origin).href;
    const serviceUrl = new URL(r.service_receipt_url, location.origin).href;
    const src = r.source || 'site';
    const out = r.status === 'recuperee';
    const PAYL = { especes: 'Espèces', wave: 'Wave', orange: 'Orange Money', mtn: 'MTN MoMo', moov: 'Moov Money', compte: 'Sur le compte du partenaire' };
    const handover = out
      ? `<div class="p-5 text-sm space-y-3">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-emerald-600">task_alt</span>Téléphone rendu</h2>
          <div class="rounded-lg ${r.outcome === 'non_repare' ? 'bg-red-50 text-red-700' : 'bg-emerald-50 text-emerald-700'} px-3 py-2 font-extrabold">${r.outcome === 'non_repare' ? 'Non réparé' : 'Réparé'} · ${fmt(r.total_amount || 0)}</div>
          <div class="text-xs text-ink-600 space-y-1">${r.part_amount ? `<div>Pièce : <b>${fmt(r.part_amount)}</b></div>` : ''}${r.labor_amount ? `<div>Main d'œuvre : <b>${fmt(r.labor_amount)}</b></div>` : ''}
            <div>Le ${r.out_at ? date(r.out_at) : '—'}${r.out_by_name ? ` par ${esc(r.out_by_name)}` : ''}</div>
            <div>Récupéré par <b>${esc(r.picked_by || r.customer_name)}</b>${r.payment_method ? ` · ${esc(PAYL[r.payment_method] || r.payment_method)}` : ''}</div></div>
          ${r.signature ? `<div class="rounded-lg border border-ink-200 bg-white p-2"><img src="/api/admin/sav/repairs/${encodeURIComponent(r.ref)}/signature" alt="Signature" class="max-h-24 mx-auto"></div>` : ''}
          <div class="grid grid-cols-2 gap-2">
            <a href="/api/admin/repairs/${encodeURIComponent(r.ref)}/pdf?type=prestation" target="_blank" class="border border-ink-200 hover:border-cobalt rounded-md h-10 flex items-center justify-center gap-1 font-bold"><span class="material-symbols-outlined text-lg">receipt</span>Reçu</a>
            <a href="${waLink(r.phone, `Bonjour ${r.customer_name}, voici votre reçu de prestation ${r.ref} (${r.brand} ${r.model}) : ${serviceUrl}\nMerci de votre confiance !`)}" target="_blank" rel="noopener" class="bg-[#22C55E] text-white rounded-md h-10 flex items-center justify-center gap-1 font-bold"><span class="material-symbols-outlined text-lg">chat</span>WhatsApp</a>
          </div>
          ${r.statement_id ? '<p class="text-xs text-violet-700 font-bold">Inclus dans un point partenaire.</p>' : ''}
          ${!tech && !shop && !r.statement_id ? '<button id="reopen" class="text-xs font-bold text-ink-500 hover:text-red-600">Annuler la remise (erreur de saisie)</button>' : ''}
        </div>`
      : `<div class="p-5 text-sm space-y-3">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">assignment_return</span>Remise du téléphone</h2>
          <p class="text-ink-600">Quand le client ${src === 'partenaire' ? '(ou le partenaire) ' : ''}récupère son téléphone : résultat, montant${src === 'partenaire' ? ', nom et signature de la personne qui récupère' : ' et signature'}. Le reçu de prestation est ensuite prêt à envoyer.</p>
          <button id="hand-out" class="w-full h-11 rounded-md bg-emerald-600 hover:bg-emerald-700 text-white font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">assignment_turned_in</span>Rendre le téléphone</button>
        </div>`;
    const msg = `Bonjour ${r.customer_name}, ici l'atelier ${s.store_name || "Frarence's All Biz"}. Votre réparation ${r.ref} (${r.brand} ${r.model}) : `;
    page.innerHTML = `
      <a href="#reparations" class="inline-flex items-center gap-1 text-sm font-bold text-ink-500 hover:text-cobalt mb-4"><span class="material-symbols-outlined text-lg">arrow_back</span>Retour aux réparations</a>
      ${r.deposit ? `<a href="#depot/${esc(r.deposit.ref)}" class="mb-4 rounded-xl border-2 border-bolt bg-bolt-50 px-4 py-3 flex flex-wrap items-center gap-3 hover:shadow-card transition">
        <span class="material-symbols-outlined text-bolt-700 text-3xl">inventory_2</span>
        <span class="flex-1 min-w-[200px]"><b class="block">Dépôt groupé ${esc(r.deposit.ref)} · ${r.deposit.items.length} téléphones</b><span class="text-xs text-ink-600">${r.deposit.items.map((x) => `${esc(x.brand)} ${esc(x.model)}${x.ref === r.ref ? ' (celui-ci)' : ''}`).join(' · ')}</span></span>
        <span class="text-sm font-extrabold flex items-center gap-1">Voir le dépôt<span class="material-symbols-outlined">chevron_right</span></span></a>` : ''}
      <div class="grid xl:grid-cols-[1fr_360px] gap-6 items-start">
        <div class="space-y-6">
          ${card(`<div class="p-5 md:p-6">
            <div class="flex flex-wrap items-start justify-between gap-3">
              <div><div class="text-2xl font-extrabold">${esc(r.brand)} ${esc(r.model)}</div><div class="text-xs text-ink-500">${esc(r.ref)} · ${src === 'site' ? 'demandé' : 'enregistré'} le ${date(r.created_at)}</div></div>
              <div class="flex flex-wrap items-center gap-2">${pill(REPAIR_STATUS[r.status] || [r.status, ''])}
                <a href="/api/admin/repairs/${encodeURIComponent(r.ref)}/pdf" target="_blank" class="border border-ink-200 hover:border-cobalt hover:text-cobalt rounded-md px-3 h-9 flex items-center gap-1.5 text-sm font-bold"><span class="material-symbols-outlined text-lg">picture_as_pdf</span>Fiche atelier</a>${ME.role === 'reparateur' ? '' : `<a href="${r.status === 'recuperee' ? `/api/admin/repairs/${encodeURIComponent(r.ref)}/pdf?type=prestation` : r.deposit_ref ? `/api/admin/sav/deposits/${encodeURIComponent(r.deposit_ref)}/pdf` : `/api/admin/repairs/${encodeURIComponent(r.ref)}/pdf?type=recu`}" target="_blank" class="border border-emerald-300 text-emerald-700 hover:bg-emerald-50 rounded-md px-3 h-9 flex items-center gap-1.5 text-sm font-bold" title="${r.status === 'recuperee' ? 'Reçu de prestation (téléphone rendu)' : r.deposit_ref ? 'Bon de dépôt à remettre au client' : 'Bon de réservation du client'}"><span class="material-symbols-outlined text-lg">receipt_long</span>Reçu client</a>`}${isSuper() ? `<button type="button" id="del-one" class="border border-red-200 text-red-600 hover:bg-red-50 rounded-md w-9 h-9 grid place-items-center" title="Supprimer définitivement (super admin)"><span class="material-symbols-outlined text-lg">delete</span></button>` : ''}</div>
            </div>
            ${src === 'site'
              ? `<div class="mt-5 rounded-xl bg-bolt p-4 flex items-center gap-3"><span class="material-symbols-outlined text-3xl">event</span><div><div class="text-[11px] font-extrabold tracking-wider">RENDEZ-VOUS PRIS SUR LE SITE</div><div class="text-lg font-extrabold">${rdv(r.appointment_date, r.appointment_time)}</div><div class="text-sm">${esc(r.agency)}${r.agency_address ? ' — ' + esc(r.agency_address) : ''}</div></div></div>`
              : `<div class="mt-5 rounded-xl ${src === 'partenaire' ? 'bg-violet-600 text-white' : 'bg-bolt'} p-4 flex items-center gap-3"><span class="material-symbols-outlined text-3xl">${src === 'partenaire' ? 'domain' : 'storefront'}</span><div><div class="text-[11px] font-extrabold tracking-wider">${src === 'partenaire' ? 'DÉPÔT PARTENAIRE' : 'CLIENT EN BOUTIQUE'}</div><div class="text-lg font-extrabold">Déposé le ${date(r.created_at)}</div><div class="text-sm">${src === 'partenaire' ? `${r.partner ? `<a href="#partenaire/${r.partner.id}" class="underline font-bold">${esc(r.partner.name)}</a>` : esc(r.customer_name)}${r.depositor ? ' · déposé par ' + esc(r.depositor) : ''}` : esc(r.agency)}${r.created_by_name ? ` · enregistré par ${esc(r.created_by_name)}` : ''}</div></div></div>`}
            ${r.motherboard ? '<div class="mt-4 inline-flex items-center gap-1 rounded-full bg-red-50 text-red-700 px-3 py-1 text-xs font-extrabold"><span class="material-symbols-outlined text-sm">memory</span>Panne carte mère</div>' : ''}
            <div class="mt-6 mb-2 flex items-center gap-3"><h3 class="font-extrabold flex-1">Problème(s) signalé(s)</h3>${ME.role === 'reparateur' || !window.FABCRM ? '' : '<button type="button" id="edit-issue" class="text-sm font-bold text-cobalt hover:underline flex items-center gap-1"><span class="material-symbols-outlined text-base">edit</span>Modifier la panne</button>'}</div>
            <div class="flex flex-wrap gap-2">${r.issue_labels.map((l) => `<span class="bg-ink-100 rounded-full px-3 py-1 text-sm font-semibold">${esc(l)}</span>`).join('') || '<span class="text-sm text-ink-500">—</span>'}</div>
            ${r.description ? `<div class="mt-4 bg-bolt-50 rounded-lg p-4 text-sm"><div class="text-xs font-bold text-ink-500 mb-1">${src === 'site' ? 'DESCRIPTION DU CLIENT' : 'PANNE DÉCRITE AU DÉPÔT'}</div>${esc(r.description)}</div>` : ''}
            ${(r.photos || []).length ? `<h3 class="font-extrabold mt-6 mb-2">Photos envoyées par le client</h3>
              <div class="grid grid-cols-2 sm:grid-cols-3 gap-3">${r.photos.map((n) => { const u = `/api/admin/repairs/${encodeURIComponent(r.ref)}/photos/${encodeURIComponent(n)}`; return `<a href="${u}" target="_blank" rel="noopener" class="block aspect-square rounded-lg overflow-hidden border border-ink-200 bg-ink-50"><img src="${u}" alt="Photo du téléphone" class="w-full h-full object-cover hover:scale-105 transition-transform"></a>`; }).join('')}</div>` : ''}
          </div>`)}
        </div>
        <div class="space-y-6">
          ${card(`<div class="p-5 text-sm space-y-3">
            <h2 class="font-extrabold">Client</h2>
            <div><b class="text-base">${esc(r.customer_name)}</b><br><a href="tel:${esc(r.phone.replace(/\s/g, ''))}" class="text-cobalt font-bold">${esc(r.phone)}</a></div>
            <div class="grid grid-cols-2 gap-2">
              <a href="tel:${esc(r.phone.replace(/\s/g, ''))}" class="border border-ink-200 hover:border-cobalt rounded-md h-10 flex items-center justify-center gap-1 font-bold"><span class="material-symbols-outlined text-lg">call</span>Appeler</a>
              <a href="${waLink(r.phone, msg)}" target="_blank" rel="noopener" class="bg-[#22C55E] text-white rounded-md h-10 flex items-center justify-center gap-1 font-bold"><span class="material-symbols-outlined text-lg">chat</span>WhatsApp</a>
            </div>
            ${src === 'site' ? `<a href="${waLink(r.phone, `Bonjour ${r.customer_name}, voici votre bon de réservation ${r.ref} : ${receiptUrl}`)}" target="_blank" rel="noopener" class="text-xs font-bold text-cobalt hover:underline flex items-center gap-1"><span class="material-symbols-outlined text-base">receipt_long</span>Renvoyer le reçu au client sur WhatsApp</a>` : ''}
            <div class="${src === 'site' ? 'flex' : 'hidden'} items-center justify-between gap-2 pt-2 border-t border-ink-100 text-xs">
              <span class="flex items-center gap-1 ${r.notified ? 'text-emerald-700' : 'text-ink-500'}"><span class="material-symbols-outlined text-base">${r.notified ? 'notifications_active' : 'notifications_off'}</span>${r.notified ? 'Alerte envoyée' : 'Alerte non envoyée'}</span>
              ${tech || shop || src !== 'site' ? '' : '<button id="rnotify" class="font-bold text-cobalt hover:underline">Renvoyer l\'alerte</button>'}
            </div></div>`)}
          ${card(handover, out ? 'border-emerald-200' : 'border-cobalt-100')}
          ${card('<div id="r-parts" class="p-5"></div>')}
          ${card(`<div class="p-5"><h2 class="font-extrabold flex items-center gap-2 mb-3"><span class="material-symbols-outlined text-cobalt">fingerprint</span>IMEI</h2><div id="r-imei"></div></div>`)}
          ${card(`<form id="r-form" class="p-5 space-y-4">
            <h2 class="font-extrabold">Suivi atelier</h2>
            <div><label class="label">Réparateur assigné</label>
              ${tech
                ? `<div class="flex items-center justify-between gap-2 rounded-md border border-ink-200 px-3 h-11 text-sm"><span>${r.assigned_to ? esc((team.find((t) => t.id === r.assigned_to) || {}).name || 'Assignée') : 'Personne'}</span>${r.assigned_to === ME.id ? '' : `<button type="button" id="take" class="text-cobalt font-bold">Me l'attribuer</button>`}</div>`
                : `<select name="assigned_to" class="field"><option value="">— Non assignée —</option>${team.filter((t) => t.active).map((t) => `<option value="${t.id}" ${t.id === r.assigned_to ? 'selected' : ''}>${esc(t.name)}${t.agency ? ' · ' + esc(t.agency.split('–')[0].trim()) : ''}</option>`).join('')}</select>
                   <p class="text-xs text-ink-500 mt-1">${team.length ? 'Le réparateur choisi reçoit la demande et la fiche PDF sur WhatsApp.' : 'Ajoutez des réparateurs dans Utilisateurs.'}</p>`}
            </div>
            <div><label class="label">Statut</label><select name="status" class="field">${Object.entries(REPAIR_STATUS).map(([k, v]) => `<option value="${k}" ${k === r.status ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div>
            <div><label class="label">Prix annoncé au client / devis (CFA)</label><input name="quote_amount" type="number" min="0" step="500" value="${esc(r.quote_amount ?? '')}" class="field" placeholder="Après diagnostic"></div>
            <div class="rounded-lg bg-ink-50 p-3 space-y-2">
              <div class="text-[11px] font-extrabold tracking-wider text-ink-500">MONTANT DE LA PRESTATION</div>
              <div class="grid grid-cols-2 gap-2"><div><label class="label">Pièce</label><input name="part_amount" type="number" min="0" step="500" value="${esc(r.part_amount ?? '')}" class="field" ${r.statement_id ? 'disabled' : ''}></div>
                <div><label class="label">Main d'œuvre</label><input name="labor_amount" type="number" min="0" step="500" value="${esc(r.labor_amount ?? '')}" class="field" ${r.statement_id ? 'disabled' : ''}></div></div>
              <div class="flex justify-between text-sm"><span class="text-ink-500">Total</span><b id="r-total">${fmt(r.total_amount || 0)}</b></div>
              ${src === 'partenaire' ? `<label class="flex items-center gap-2 text-sm"><input type="checkbox" name="motherboard" value="1" ${r.motherboard ? 'checked' : ''} class="w-4 h-4 accent-cobalt">Panne carte mère</label>` : ''}
              <p id="r-hint" class="text-[11px] text-ink-500"></p>
            </div>
            ${src === 'site' ? `<div class="grid grid-cols-2 gap-2"><div><label class="label">Date du RDV</label><input name="appointment_date" type="date" value="${esc(r.appointment_date)}" class="field"></div>
              <div><label class="label">Heure</label><input name="appointment_time" type="time" step="900" value="${esc(r.appointment_time)}" class="field"></div></div>` : ''}
            <div><label class="label">Note interne</label><textarea name="admin_note" rows="3" class="field" placeholder="Diagnostic, pièces à commander…">${esc(r.admin_note || '')}</textarea></div>
            <button class="w-full h-11 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold">Enregistrer</button>
          </form>`)}
        </div>
      </div>`;
    if ($('#del-one')) $('#del-one').addEventListener('click', async () => { try { if (await deleteRefs('réparations', [r.ref])) location.hash = 'reparations'; } catch (err) { toast(err.message, 'err'); } });
    let lastImei = null; try { lastImei = r.imei_check ? JSON.parse(r.imei_check) : null; } catch { /* */ }
    imeiForm($('#r-imei'), { value: r.imei || '', ref: r.ref, last: lastImei });
    // Total pièce + main d'œuvre en direct, avec la fourchette indicative
    const rf = $('#r-form');
    const upd = () => {
      const t = (+rf.part_amount.value || 0) + (+rf.labor_amount.value || 0);
      $('#r-total').textContent = fmt(t);
      if (window.FABCRM) $('#r-hint').textContent = FABCRM.priceHint(src, rf.motherboard ? rf.motherboard.checked : false, t);
    };
    ['part_amount', 'labor_amount'].forEach((k) => rf[k].addEventListener('input', upd));
    if (rf.motherboard) rf.motherboard.addEventListener('change', upd);
    upd();
    if (window.FABCRM) FABCRM.cfg().then(upd).catch(() => {});
    if (window.FABSTOCK) FABSTOCK.repairParts($('#r-parts'), r, () => viewRepair(r.ref));
    if ($('#hand-out')) $('#hand-out').addEventListener('click', () => FABCRM.outModal(r, () => viewRepair(r.ref)));
    if ($('#reopen')) $('#reopen').addEventListener('click', async () => {
      if (!confirm('Annuler la remise ? Le téléphone repasse en « Prêt à récupérer ».')) return;
      try { await call(`/api/admin/sav/repairs/${encodeURIComponent(r.ref)}/reopen`, { method: 'POST' }); toast('Remise annulée'); viewRepair(r.ref); } catch (err) { toast(err.message, 'err'); }
    });
    $('#r-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      if (e.target.motherboard) body.motherboard = e.target.motherboard.checked ? 1 : 0;
      try {
        const out = await call(`/api/admin/repairs/${encodeURIComponent(r.ref)}`, { method: 'PUT', body });
        toast(out.alerted ? (out.alerted.sent ? 'Mise à jour ✓ — réparateur prévenu sur WhatsApp' : 'Mise à jour ✓ — alerte WhatsApp non envoyée') : 'Réparation mise à jour ✓', out.alerted && !out.alerted.sent ? 'info' : 'ok');
        refreshBadge(); viewRepair(r.ref);
      } catch (err) { toast(err.message, 'err'); }
    });
    if ($('#edit-issue')) $('#edit-issue').onclick = async () => {
      let cfgR; try { cfgR = await api('/api/repair/config'); } catch (e) { return toast(e.message, 'err'); }
      const { box, close } = FABCRM.modal(`Modifier la panne · ${esc(r.ref)}`, 'edit', `<form id="ei-form" class="space-y-4">
        <div class="rounded-lg bg-ink-50 px-3 py-2 text-sm"><b>${esc(r.brand)} ${esc(r.model)}</b> · ${esc(r.customer_name)}</div>
        <div><div class="label">Panne(s)</div><div class="grid sm:grid-cols-2 gap-2">${Object.entries(cfgR.issues).map(([k, v]) => `<label class="flex items-center gap-2 rounded-lg border border-ink-200 px-3 py-2 text-sm cursor-pointer has-[:checked]:border-cobalt has-[:checked]:bg-cobalt-50"><input type="checkbox" name="issue" value="${esc(k)}" ${r.issues.includes(k) ? 'checked' : ''} class="w-4 h-4 accent-cobalt">${esc(v)}</label>`).join('')}</div></div>
        <div><label class="label">Description de la panne</label><textarea name="description" rows="3" maxlength="1000" class="field" placeholder="Ex. écran cassé en haut à gauche, tactile ne répond plus">${esc(r.description || '')}</textarea></div>
        <button class="w-full h-11 rounded-md bg-cobalt hover:opacity-90 text-white font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">save</span>Enregistrer la correction</button></form>`);
      box.querySelector('#ei-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const f = e.target;
        const issues = [...f.querySelectorAll('[name=issue]:checked')].map((c) => c.value);
        try { await call(`/api/admin/repairs/${encodeURIComponent(r.ref)}`, { method: 'PUT', body: { issues, description: f.description.value } }); close(); toast('Panne corrigée ✓'); viewRepair(r.ref); } catch (ex) { toast(ex.message, 'err'); }
      });
    };
    const take = document.getElementById('take');
    if (take) take.addEventListener('click', async () => {
      try { await call(`/api/admin/repairs/${encodeURIComponent(r.ref)}`, { method: 'PUT', body: { assigned_to: ME.id } }); toast('Réparation attribuée ✓'); viewRepair(r.ref); }
      catch (err) { toast(err.message, 'err'); }
    });
    if (!$('#rnotify')) return;
    $('#rnotify').addEventListener('click', async () => {
      try { const out = await call(`/api/admin/repairs/${encodeURIComponent(r.ref)}/notify`, { method: 'POST' }); toast(out.fileSent ? 'Alerte + PDF envoyés ✓' : 'Alerte envoyée ✓'); viewRepair(r.ref); }
      catch (err) { toast(err.message, 'err'); }
    });
  }

  // Restaurer une sauvegarde (super admin) : envoi par morceaux, contrôle, puis confirmation
  function mountRestore() {
    const box = $('#restore-box');
    if (!box) return;
    const title = `<h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">upload_file</span>Restaurer une sauvegarde</h2>`;
    const day = (d) => (d ? new Date(`${d.replace(' ', 'T')}Z`).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : 'aucune');
    const start = (err = '') => {
      box.innerHTML = `${title}
        <p class="text-sm text-ink-600 mt-1">Choisissez le fichier ZIP téléchargé avec le bouton ci-dessus. Il est d'abord vérifié : rien ne change sur le site avant votre confirmation.</p>
        ${err ? `<p id="restore-err" class="text-sm rounded-lg bg-red-50 text-red-700 p-3 mt-3">${esc(err)}</p>` : ''}
        <label class="mt-3 w-full h-11 rounded-md border border-ink-200 font-extrabold flex items-center justify-center gap-2 cursor-pointer"><span class="material-symbols-outlined">upload_file</span>Choisir la sauvegarde<input id="restore-file" type="file" accept=".zip,.db" class="sr-only"></label>`;
      $('#restore-file').addEventListener('change', (e) => { if (e.target.files[0]) send(e.target.files[0]); });
    };
    const progress = (label, pct) => {
      if (!$('#restore-bar')) box.innerHTML = `${title}<p id="restore-label" class="text-sm text-ink-600 mt-3"></p>
        <div class="mt-2 h-2 rounded-full bg-ink-100 overflow-hidden"><div id="restore-bar" class="h-2 bg-emerald-500 transition-all w-0"></div></div>
        <p class="text-xs text-ink-500 mt-2">Gardez cette page ouverte.</p>`;
      $('#restore-label').textContent = label;
      $('#restore-bar').style.width = `${pct}%`;
    };
    const leave = (e) => { e.preventDefault(); };
    const send = async (file) => {
      window.addEventListener('beforeunload', leave);
      try {
        progress('Préparation…', 0);
        const { id, chunk } = await call('/api/admin/restore/start', { method: 'POST', body: { size: file.size } });
        let at = 0, tries = 0;
        while (at < file.size) {
          try {
            const res = await fetch(`/api/admin/restore/${id}?at=${at}`, { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: file.slice(at, at + chunk) });
            const out = await res.json().catch(() => ({}));
            if (!res.ok) throw Object.assign(new Error(out.error || `Erreur ${res.status}`), { stop: res.status < 500 && res.status !== 408 });
            if (out.received <= at) throw new Error('Envoi bloqué');
            at = out.received; tries = 0;
          } catch (e) {
            if (e.stop || ++tries > 6) throw new Error(e.stop ? e.message : 'Connexion interrompue pendant l’envoi. Réessayez.');
            await new Promise((ok) => setTimeout(ok, tries * 1500));
          }
          const pct = Math.floor((at / file.size) * 100);
          progress(tries ? 'Connexion instable, nouvel essai…' : `Envoi du fichier… ${pct} %`, pct);
        }
        progress('Vérification de la sauvegarde…', 100);
        review(id, await call(`/api/admin/restore/${id}/check`, { method: 'POST' }));
      } catch (e) { start(e.message); } finally { window.removeEventListener('beforeunload', leave); }
    };
    const review = (id, r) => {
      const newer = r.last_order_now && (!r.last_order || r.last_order_now > r.last_order);
      box.innerHTML = `${title}
        <p class="text-sm rounded-lg bg-emerald-50 text-emerald-700 p-3 mt-3">Sauvegarde valide ✓ ${r.only_db ? 'Base seule, sans photos.' : `${r.photos} photo(s) et fichier(s).`}</p>
        <table class="w-full text-sm mt-3"><thead><tr class="text-left text-ink-500"><th class="py-2">Données</th><th class="text-right">Sur le site</th><th class="text-right">Sauvegarde</th></tr></thead>
          <tbody>${r.counts.map((c) => `<tr class="border-t border-ink-200"><td class="py-2">${esc(c.label)}</td><td class="text-right">${c.current}</td><td class="text-right font-extrabold">${c.backup}</td></tr>`).join('')}
          <tr class="border-t border-ink-200"><td class="py-2">Dernière commande</td><td class="text-right">${esc(day(r.last_order_now))}</td><td class="text-right font-extrabold">${esc(day(r.last_order))}</td></tr></tbody></table>
        <p class="text-sm rounded-lg bg-red-50 text-red-700 p-3 mt-3">${newer ? '<b>Attention : le site a des commandes plus récentes que cette sauvegarde. Elles disparaîtront.</b> ' : ''}Toutes les données du site (produits, commandes, clients, caisse, réglages, utilisateurs) seront remplacées par celles de la sauvegarde. Une copie de la base actuelle est gardée sur le serveur.</p>
        <form id="restore-form" class="mt-4"><label class="label">Tapez <b>RESTAURER</b> pour confirmer</label><input name="confirm" class="field" autocomplete="off" placeholder="RESTAURER">
          <button class="mt-3 w-full h-11 rounded-md bg-red-600 hover:bg-red-700 disabled:opacity-60 text-white font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">restart_alt</span>Remplacer les données du site</button>
          <button type="button" id="restore-cancel" class="mt-3 w-full text-sm text-ink-500">Annuler</button></form>`;
      $('#restore-cancel').onclick = () => start();
      $('#restore-form').addEventListener('submit', async (e) => {
        e.preventDefault();
        const word = e.target.confirm.value;
        if (word.trim().toUpperCase() !== 'RESTAURER') return toast('Tapez RESTAURER pour confirmer.', 'err');
        progress('Restauration en cours…', 100);
        try {
          await call(`/api/admin/restore/${id}/apply`, { method: 'POST', body: { confirm: word } });
          box.innerHTML = `${title}<p id="restore-ok" class="text-sm rounded-lg bg-emerald-50 text-emerald-700 p-3 mt-3"><b>Sauvegarde restaurée ✓</b> Le site utilise maintenant ces données. Vous devrez peut-être vous reconnecter.</p>
            <button type="button" id="restore-reload" class="mt-3 w-full h-11 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold">Recharger l'admin</button>`;
          $('#restore-reload').onclick = () => location.reload();
        } catch (ex) { start(ex.message); }
      });
    };
    start();
  }

  // Réinitialisation des données d'essai (super admin)
  async function mountReset() {
    const box = $('#reset-box');
    if (!box) return;
    let parts;
    try { parts = await call('/api/admin/reset-data'); } catch (e) { box.innerHTML = `<p class="text-sm text-red-600">${esc(e.message)}</p>`; return; }
    box.innerHTML = `
      <h2 class="font-extrabold flex items-center gap-2 text-red-700"><span class="material-symbols-outlined">restart_alt</span>Réinitialiser les données d'essai</h2>
      <p class="text-sm text-ink-600 mt-1">Efface les ventes, SAV et encaissements saisis pendant les essais pour repartir de zéro. Les produits, pièces, partenaires, clients du site et utilisateurs sont gardés ; le stock vendu ou utilisé pendant les essais est remis. Une copie complète de la base est faite avant.</p>
      <form id="reset-form" class="mt-4 grid lg:grid-cols-[minmax(0,1fr)_320px] gap-5 items-end">
        <div class="space-y-2">${parts.map((p) => `<label class="flex items-center gap-3 rounded-lg border border-ink-200 px-3 py-2 text-sm cursor-pointer hover:border-red-300"><input type="checkbox" name="part" value="${p.key}" ${p.key === 'rdv' || !p.count ? '' : 'checked'} class="w-4 h-4 accent-red-600"><span class="flex-1">${esc(p.label)}</span><b class="${p.count ? '' : 'text-ink-400'}">${p.count}</b></label>`).join('')}</div>
        <div><label class="label">Tapez <b>EFFACER</b> pour confirmer</label><input name="confirm" class="field" autocomplete="off" placeholder="EFFACER">
          <button class="mt-3 w-full h-11 rounded-md bg-red-600 hover:bg-red-700 text-white font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">delete_sweep</span>Tout effacer</button></div>
      </form>`;
    $('#reset-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target;
      const chosen = [...f.querySelectorAll('[name=part]:checked')].map((c) => c.value);
      if (!chosen.length) return toast('Cochez ce qu’il faut effacer.', 'err');
      if (f.confirm.value.trim().toUpperCase() !== 'EFFACER') return toast('Tapez EFFACER pour confirmer.', 'err');
      if (!confirm('Effacer définitivement ces données ? Cette action ne peut pas être annulée depuis l’écran.')) return;
      try {
        const r = await call('/api/admin/reset-data', { method: 'POST', body: { parts: chosen, confirm: f.confirm.value } });
        toast(`Données effacées ✓ (${r.done.map((d) => d.deleted).reduce((a, b) => a + b, 0)} éléments)`);
        mountReset();
      } catch (ex) { toast(ex.message, 'err'); }
    });
  }

  // ---------- Utilisateurs (super admin) ----------
  async function viewUsers() {
    const [users, me, rcfg] = await Promise.all([call('/api/admin/users'), call('/api/admin/me'), api('/api/repair/config').catch(() => ({ agencies: [] }))]);
    const ROLES = { admin: 'Administrateur', superadmin: 'Super admin', reparateur: 'Réparateur', vendeur: 'Vendeuse (SAV & caisse)' };
    const agencyOpts = (cur) => `<option value="">Tous les ateliers</option>${rcfg.agencies.map((a) => `<option value="${esc(a.name)}" ${a.name === cur ? 'selected' : ''}>${esc(a.name)}</option>`).join('')}`;
    page.innerHTML = `
      <div class="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_360px] [&>*]:min-w-0 gap-6 items-start">
        ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[640px]">
          <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="px-4 py-3">NOM</th><th class="px-4 py-3">NUMÉRO</th><th class="px-4 py-3">RÔLE</th><th class="px-4 py-3">STATUT</th><th class="px-4 py-3">DERNIÈRE CONNEXION</th><th class="px-4 py-3 text-right">ACTIONS</th></tr></thead>
          <tbody class="divide-y divide-ink-100">${users.map((u) => `<tr>
            <td class="px-4 py-3"><div class="font-bold">${esc(u.name)}</div>${u.role === 'reparateur' ? `<select data-agency="${u.id}" class="mt-1 field !py-1 !w-auto text-[11px]">${agencyOpts(u.agency || '')}</select>
              <label class="mt-1 flex items-center gap-1 text-[11px] text-ink-600"><input type="checkbox" data-notify="${u.id}" ${u.notify ? 'checked' : ''} class="accent-cobalt">Alertes WhatsApp des réparations</label>` : ''}</td>
            <td class="px-4 py-3">+${esc(u.phone)}</td>
            <td class="px-4 py-3"><select data-role="${u.id}" class="field !py-1 !w-auto text-xs">${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${u.role === k ? 'selected' : ''}>${v}</option>`).join('')}</select></td>
            <td class="px-4 py-3">${!u.active ? pill(['Désactivé', 'bg-red-100 text-red-700']) : !u.has_password ? pill(['Invité', 'bg-bolt-100 text-bolt-700']) : pill(['Actif', 'bg-emerald-100 text-emerald-700'])}</td>
            <td class="px-4 py-3 text-xs text-ink-500">${u.last_login_at ? date(u.last_login_at) : 'Jamais'}</td>
            <td class="px-4 py-3 text-right whitespace-nowrap">
              <button data-invite="${u.id}" class="material-symbols-outlined text-ink-400 hover:text-[#22C55E] p-1" title="Envoyer l'invitation WhatsApp">send</button>
              <button data-temp="${u.id}" class="material-symbols-outlined text-ink-400 hover:text-cobalt p-1" title="Mot de passe provisoire (à envoyer depuis votre WhatsApp)">key</button>
              <button data-reset="${u.id}" class="material-symbols-outlined text-ink-400 hover:text-bolt-700 p-1" title="Réinitialiser le mot de passe">lock_reset</button>
              <button data-toggle="${u.id}" data-active="${u.active}" class="material-symbols-outlined text-ink-400 hover:text-cobalt p-1" title="${u.active ? 'Désactiver' : 'Réactiver'}">${u.active ? 'person_off' : 'person_check'}</button>
              <button data-del="${u.id}" class="material-symbols-outlined text-ink-400 hover:text-red-600 p-1" title="Supprimer">delete</button>
            </td></tr>`).join('') || '<tr><td colspan="6" class="px-4 py-10 text-center text-ink-500">Aucun utilisateur. Ajoutez la patronne avec le formulaire.</td></tr>'}</tbody></table></div>`)}
        ${card(`<form id="u-form" class="p-5 space-y-4">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">person_add</span>Nouvel accès admin</h2>
          <div><label class="label">Nom</label><input name="name" required class="field" placeholder="Ex. Madame Koné"></div>
          <div><label class="label">Numéro WhatsApp</label><input name="phone" required inputmode="tel" class="field" placeholder="07 00 00 00 00"></div>
          <div><label class="label">Rôle</label><select name="role" class="field"><option value="admin">Administrateur (tout sauf les utilisateurs)</option><option value="reparateur">Réparateur (onglet Réparations uniquement)</option><option value="vendeur">Vendeuse (SAV boutique, partenaires, caisse)</option><option value="superadmin">Super admin</option></select></div>
          <div id="u-tech" class="hidden space-y-3 rounded-lg bg-bolt-50 border border-bolt-200 p-3">
            <div><label class="label">Atelier</label><select name="agency" class="field">${agencyOpts('')}</select></div>
            <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="notify" checked class="w-4 h-4 accent-cobalt">Recevoir chaque demande de réparation + fiche PDF sur WhatsApp</label>
          </div>
          <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="invite" checked class="w-4 h-4 accent-cobalt">Envoyer l'invitation sur WhatsApp</label>
          <button class="w-full h-11 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold">Créer l'accès</button>
          ${me.otp_available ? '' : '<p class="text-xs text-red-600">Green-API n’est pas configuré : les codes WhatsApp ne pourront pas être envoyés.</p>'}
          <p class="text-xs text-ink-500">À sa première connexion, la personne reçoit un code sur WhatsApp puis crée son mot de passe. Chaque connexion vous est signalée par WhatsApp.</p>
        </form>`)}
      </div>
      ${card(`<div class="p-5">
        <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">download</span>Sauvegarde de la boutique</h2>
        <p class="text-sm text-ink-600 mt-1">Télécharge un fichier ZIP avec toute la base de données (produits, commandes, clients, SAV, caisse) et toutes les photos. Il contient des données privées : ne le partagez pas.</p>
        <a href="/api/admin/backup" download class="mt-3 w-full h-11 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold flex items-center justify-center gap-2"><span class="material-symbols-outlined">download</span>Télécharger la sauvegarde</a>
      </div>`, 'mt-6')}
      ${card('<div id="restore-box" class="p-5"></div>', 'mt-6')}
      ${card(`<div id="reset-box" class="p-5"><div class="text-sm text-ink-400">Chargement…</div></div>`, 'mt-6 border-2 !border-red-200')}`;
    // Secours : mot de passe provisoire envoyé depuis le WhatsApp de l'admin (sans Green-API)
    const tempAccess = async (id, why = '') => {
      try {
        const r = await call(`/api/admin/users/${id}/temp-password`, { method: 'POST' });
        const wa = `https://wa.me/${r.phone}?text=${encodeURIComponent(r.message)}`;
        const box = document.createElement('div');
        box.className = 'fixed inset-0 z-[80] bg-black/50 grid place-items-center p-4';
        box.innerHTML = `<div class="bg-white rounded-xl max-w-md w-full p-5 space-y-4 shadow-xl">
          <h3 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">key</span>Accès prêt à envoyer</h3>
          ${why ? `<p class="text-xs rounded-lg bg-red-50 text-red-700 p-3">${esc(why)}</p>` : ''}
          <p class="text-sm text-ink-600">Mot de passe provisoire (la personne devra le changer à sa première connexion) :</p>
          <div class="text-2xl font-mono font-extrabold tracking-wider text-center bg-ink-50 rounded-lg py-3 select-all">${esc(r.password)}</div>
          <a href="${wa}" target="_blank" rel="noopener" class="flex items-center justify-center gap-2 h-11 rounded-md bg-[#22C55E] text-white font-extrabold"><span class="material-symbols-outlined">send</span>Envoyer depuis mon WhatsApp</a>
          <button data-copy class="w-full h-10 rounded-md border border-ink-200 font-bold text-sm">Copier le message</button>
          <button data-close class="w-full text-sm text-ink-500">Fermer</button>
        </div>`;
        document.body.appendChild(box);
        box.querySelector('[data-copy]').onclick = async () => { try { await navigator.clipboard.writeText(r.message); toast('Message copié ✓'); } catch { toast('Copie impossible', 'err'); } };
        box.querySelector('[data-close]').onclick = () => { box.remove(); viewUsers(); };
      } catch (e) { toast(e.message, 'err'); }
    };
    const invite = async (id) => {
      try { await call(`/api/admin/users/${id}/invite`, { method: 'POST' }); return true; }
      catch (e) {
        if (e.data && e.data.fallback && confirm(`${e.message}\n\nCréer un mot de passe provisoire et l'envoyer depuis votre propre WhatsApp ?`)) { await tempAccess(id, e.message); return null; }
        throw e;
      }
    };
    const act = async (fn, okMsg) => { try { await fn(); toast(okMsg); viewUsers(); } catch (e) { if (!e.silent) toast(e.message, 'err'); } };
    $('#u-form').elements.role.addEventListener('change', (e) => $('#u-tech').classList.toggle('hidden', e.target.value !== 'reparateur'));
    page.querySelectorAll('[data-agency]').forEach((s2) => s2.addEventListener('change', () => act(() => call(`/api/admin/users/${s2.dataset.agency}`, { method: 'PUT', body: { agency: s2.value } }), 'Atelier mis à jour')));
    page.querySelectorAll('[data-notify]').forEach((c) => c.addEventListener('change', () => act(() => call(`/api/admin/users/${c.dataset.notify}`, { method: 'PUT', body: { notify: c.checked } }), c.checked ? 'Alertes activées' : 'Alertes désactivées')));
    $('#u-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const f = e.target.elements;
      act(async () => {
        const r = await call('/api/admin/users', { method: 'POST', body: { name: f.name.value, phone: f.phone.value, role: f.role.value, agency: f.agency.value, notify: f.notify.checked } });
        if (f.invite.checked && (await invite(r.id)) === null) throw Object.assign(new Error(''), { silent: true });
      }, f.invite.checked ? 'Accès créé et invitation envoyée ✓' : 'Accès créé ✓');
    });
    page.querySelectorAll('[data-role]').forEach((s2) => s2.addEventListener('change', () => act(() => call(`/api/admin/users/${s2.dataset.role}`, { method: 'PUT', body: { role: s2.value } }), 'Rôle mis à jour')));
    page.querySelectorAll('[data-invite]').forEach((b) => b.addEventListener('click', async () => { try { if (await invite(b.dataset.invite)) { toast('Invitation envoyée sur WhatsApp ✓'); viewUsers(); } } catch (e) { toast(e.message, 'err'); } }));
    page.querySelectorAll('[data-temp]').forEach((b) => b.addEventListener('click', () => confirm('Créer un mot de passe provisoire ? L’ancien mot de passe ne fonctionnera plus.') && tempAccess(b.dataset.temp)));
    page.querySelectorAll('[data-reset]').forEach((b) => b.addEventListener('click', () => confirm('Réinitialiser ce mot de passe ? La personne sera déconnectée et devra se reconnecter avec un code WhatsApp.') && act(() => call(`/api/admin/users/${b.dataset.reset}/reset`, { method: 'POST' }), 'Mot de passe réinitialisé')));
    page.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', () => act(() => call(`/api/admin/users/${b.dataset.toggle}`, { method: 'PUT', body: { active: b.dataset.active !== '1' } }), b.dataset.active === '1' ? 'Accès désactivé' : 'Accès réactivé')));
    page.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', () => confirm('Supprimer définitivement cet accès ?') && act(() => call(`/api/admin/users/${b.dataset.del}`, { method: 'DELETE' }), 'Accès supprimé')));
    mountRestore();
    mountReset();
  }

  async function viewMyPassword() {
    page.innerHTML = card(`<form id="mp" class="p-5 md:p-6 space-y-4 max-w-md">
      <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">key</span>Changer mon mot de passe</h2>
      <div><label class="label">Mot de passe actuel</label><input name="current" type="password" required autocomplete="current-password" class="field"></div>
      <div><label class="label">Nouveau mot de passe</label><input name="n1" type="password" required autocomplete="new-password" class="field"><p class="text-xs text-ink-500 mt-1">8 caractères minimum, lettres et chiffres.</p></div>
      <div><label class="label">Confirmez</label><input name="n2" type="password" required autocomplete="new-password" class="field"></div>
      <button class="h-11 px-6 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold">Enregistrer</button>
      <p class="text-xs text-ink-500">Vos autres sessions ouvertes (autres téléphones ou ordinateurs) seront déconnectées.</p></form>`, 'max-w-xl');
    $('#mp').addEventListener('submit', async (e) => {
      e.preventDefault();
      const f = e.target.elements;
      if (f.n1.value !== f.n2.value) return toast('Les deux mots de passe ne correspondent pas.', 'err');
      try { await call('/api/admin/password', { method: 'POST', body: { current_password: f.current.value, new_password: f.n1.value } }); toast('Mot de passe changé ✓'); e.target.reset(); }
      catch (err) { toast(err.message, 'err'); }
    });
  }

  // ---------- Vente flash ----------
  async function viewFlash() {
    const [f, products] = await Promise.all([call('/api/admin/flash'), call('/api/admin/products')]);
    let items = f.items.map((i) => ({ product_id: i.product_id, flash_price: i.flash_price }));
    const byId = new Map(products.map((p) => [p.id, p]));
    const inAWeek = new Date(Date.now() + 7 * 86400000).toISOString().slice(0, 10) + 'T23:59';
    page.innerHTML = `
      <div class="space-y-6 max-w-5xl">
        <div class="rounded-xl p-5 flex flex-wrap items-center gap-4 ${f.live ? 'bg-emerald-50 border border-emerald-200' : 'bg-ink-100 border border-ink-200'}">
          <span class="material-symbols-outlined icon-fill text-3xl ${f.live ? 'text-emerald-600' : 'text-ink-400'}">bolt</span>
          <div class="flex-1"><div class="font-extrabold">${f.live ? 'Vente flash EN COURS sur le site' : f.active ? 'Vente flash programmée (pas encore commencée ou terminée)' : 'Aucune vente flash en ce moment'}</div>
          <div class="text-sm text-ink-600">${f.live ? `Se termine le ${date(f.end.replace('T', ' ') + ':00')}.` : 'Les sections « Vente flash » et les comptes à rebours sont masqués sur le site.'}</div></div>
        </div>
        ${card(`<form id="fl-form" class="p-5 md:p-6 space-y-5">
          <div class="grid sm:grid-cols-[1fr_auto] gap-4 items-end">
            <div><label class="label">Titre affiché</label><input name="title" value="${esc(f.title)}" class="field" placeholder="Ex. Black Friday, Vente flash de la semaine"></div>
            <label class="flex items-center gap-3 h-11 px-4 rounded-md border border-ink-200 font-bold"><input type="checkbox" name="active" class="w-5 h-5 accent-emerald-600" ${f.active ? 'checked' : ''}>Activer</label>
          </div>
          <div class="grid sm:grid-cols-2 gap-4">
            <div><label class="label">Début <span class="font-normal text-ink-500">(vide = immédiatement)</span></label><input name="start" type="datetime-local" value="${esc(f.start)}" class="field"></div>
            <div><label class="label">Fin *</label><input name="end" type="datetime-local" value="${esc(f.end || inAWeek)}" class="field"></div>
          </div>
          <div>
            <div class="label">Produits en vente flash</div>
            <div class="relative"><span class="material-symbols-outlined absolute left-3 top-1/2 -translate-y-1/2 text-ink-400">search</span><input id="fl-search" class="field !pl-10" placeholder="Rechercher un produit à ajouter…" autocomplete="off"></div>
            <div id="fl-results" class="hidden mt-1 border border-ink-200 rounded-lg max-h-64 overflow-y-auto divide-y divide-ink-100 bg-white"></div>
            <div id="fl-items" class="mt-3 space-y-2"></div>
          </div>
          <div class="flex justify-end"><button class="h-12 px-8 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold flex items-center gap-2"><span class="material-symbols-outlined">save</span>Enregistrer la vente flash</button></div>
        </form>`)}
        <p class="text-xs text-ink-500">Astuce : préparez la vente flash de la semaine à l'avance avec une date de début ; elle s'affiche automatiquement au bon moment, puis disparaît à la date de fin.</p>
      </div>`;
    const drawItems = () => {
      $('#fl-items').innerHTML = items.map((it, i) => {
        const p = byId.get(it.product_id); if (!p) return '';
        const pct = it.flash_price && it.flash_price < p.price ? Math.round((1 - it.flash_price / p.price) * 100) : 0;
        return `<div class="grid grid-cols-[48px_1fr_150px_70px_28px] gap-3 items-center border border-ink-200 rounded-lg p-2">
          <div class="w-12 h-12 bg-white rounded border border-ink-100 p-1">${FAB.img(p.images[0], '', 'w-full h-full object-contain')}</div>
          <div class="min-w-0"><div class="font-semibold text-sm truncate">${esc(p.name)}</div><div class="text-xs text-ink-500">Prix normal ${fmt(p.price)}${p.stock <= 0 ? ' · <span class="text-red-600 font-bold">rupture</span>' : ''}</div></div>
          <input data-fp="${i}" type="number" min="1" step="1" value="${esc(it.flash_price || '')}" class="field !py-2 font-bold" placeholder="Prix flash">
          <span class="text-sm font-extrabold ${pct ? 'text-emerald-700' : 'text-ink-300'}">${pct ? '-' + pct + ' %' : '—'}</span>
          <button type="button" data-rm="${i}" class="material-symbols-outlined text-ink-400 hover:text-red-600">close</button></div>`;
      }).join('') || '<p class="text-sm text-ink-500">Aucun produit. Recherchez un produit ci-dessus pour l’ajouter.</p>';
    };
    drawItems();
    $('#fl-items').addEventListener('input', (e) => { if (e.target.dataset.fp !== undefined) items[+e.target.dataset.fp].flash_price = parseInt(e.target.value, 10) || 0; });
    $('#fl-items').addEventListener('change', drawItems);
    $('#fl-items').addEventListener('click', (e) => { const b = e.target.closest('[data-rm]'); if (b) { items.splice(+b.dataset.rm, 1); drawItems(); } });
    const res = $('#fl-results');
    $('#fl-search').addEventListener('input', (e) => {
      const q = e.target.value.trim().toLowerCase();
      if (q.length < 2) { res.classList.add('hidden'); return; }
      const found = products.filter((p) => p.active && !items.some((i) => i.product_id === p.id) && [p.name, p.brand, p.sku].join(' ').toLowerCase().includes(q)).slice(0, 12);
      res.innerHTML = found.map((p) => `<button type="button" data-add-fl="${p.id}" class="w-full text-left px-3 py-2 hover:bg-cobalt-50 flex items-center gap-3"><span class="w-8 h-8 shrink-0">${FAB.img(p.images[0], '', 'w-full h-full object-contain')}</span><span class="flex-1 text-sm font-semibold truncate">${esc(p.name)}</span><span class="text-xs text-ink-500">${fmt(p.price)}</span></button>`).join('') || '<p class="px-3 py-2 text-sm text-ink-500">Aucun produit trouvé.</p>';
      res.classList.remove('hidden');
    });
    res.addEventListener('click', (e) => {
      const b = e.target.closest('[data-add-fl]'); if (!b) return;
      const p = byId.get(+b.dataset.addFl);
      items.push({ product_id: p.id, flash_price: Math.round((p.price * 0.9) / 500) * 500 });
      $('#fl-search').value = ''; res.classList.add('hidden'); drawItems();
    });
    $('#fl-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const fe = e.target.elements;
      try {
        const r = await call('/api/admin/flash', { method: 'PUT', body: { title: fe.title.value, active: fe.active.checked, start: fe.start.value, end: fe.end.value, items } });
        toast(r.live ? 'Vente flash en ligne ✓' : fe.active.checked ? 'Vente flash enregistrée (programmée)' : 'Vente flash désactivée');
        refreshBadge(); viewFlash();
      } catch (err) { toast(err.message, 'err'); }
    });
  }

  // ---------- Codes promo ----------
  async function viewPromos(editId) {
    const list = await call('/api/admin/promos');
    const today = new Date().toISOString().slice(0, 10);
    const state = (p) => {
      if (!p.active) return ['Désactivé', 'bg-ink-100 text-ink-500'];
      if (p.expires_at && today > p.expires_at) return ['Expiré', 'bg-red-100 text-red-700'];
      if (p.starts_at && today < p.starts_at) return ['Programmé', 'bg-cobalt-50 text-cobalt'];
      if (p.max_uses != null && p.used_count >= p.max_uses) return ['Épuisé', 'bg-bolt-100 text-bolt-700'];
      return ['Actif', 'bg-emerald-100 text-emerald-700'];
    };
    const remise = (p) => (p.type === 'fixed' ? `-${fmt(p.value)}` : `-${p.value}%${p.max_discount ? ` <span class="text-ink-400 text-xs">(max ${fmt(p.max_discount)})</span>` : ''}`);
    const blank = { code: '', type: 'percent', value: 10, min_order: 0, max_discount: '', max_uses: '', starts_at: '', expires_at: '', active: 1, description: '' };
    const editing = editId ? list.find((p) => String(p.id) === String(editId)) : null;
    const p = editing || blank;
    page.innerHTML = `
      <div class="grid xl:grid-cols-[minmax(0,1fr)_360px] gap-6 items-start">
        ${card(`<div class="overflow-x-auto"><table class="w-full text-sm min-w-[720px]">
          <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="px-4 py-3">CODE</th><th class="px-4 py-3">REMISE</th><th class="px-4 py-3">CONDITIONS</th><th class="px-4 py-3">UTILISATIONS</th><th class="px-4 py-3">STATUT</th><th class="px-4 py-3 text-right">ACTIONS</th></tr></thead>
          <tbody class="divide-y divide-ink-100">${list.map((c) => `
            <tr class="hover:bg-ink-50 ${editing && editing.id === c.id ? 'bg-cobalt-50' : ''}">
              <td class="px-4 py-3"><span class="font-mono font-extrabold bg-bolt-50 border border-bolt-200 rounded px-2 py-1">${esc(c.code)}</span>${c.description ? `<div class="text-xs text-ink-500 mt-1.5 max-w-[240px]">${esc(c.description)}</div>` : ''}</td>
              <td class="px-4 py-3 font-bold whitespace-nowrap">${remise(c)}</td>
              <td class="px-4 py-3 text-xs text-ink-600">${c.min_order ? `Dès ${fmt(c.min_order)}<br>` : ''}${c.starts_at ? `Du ${c.starts_at} ` : ''}${c.expires_at ? `jusqu’au ${c.expires_at}` : c.starts_at ? '' : 'Sans date limite'}</td>
              <td class="px-4 py-3"><b>${c.used_count}</b>${c.max_uses != null ? ` / ${c.max_uses}` : ''}<div class="text-[11px] text-ink-500">${fmt(c.total_discount)} offerts</div></td>
              <td class="px-4 py-3">${pill(state(c))}</td>
              <td class="px-4 py-3 text-right whitespace-nowrap">
                <button data-toggle="${c.id}" class="material-symbols-outlined text-ink-400 hover:text-cobalt p-1" title="${c.active ? 'Désactiver' : 'Activer'}">${c.active ? 'toggle_on' : 'toggle_off'}</button>
                <a href="#promos/${c.id}" class="material-symbols-outlined text-ink-400 hover:text-cobalt p-1" title="Modifier">edit</a>
                <button data-del="${c.id}" class="material-symbols-outlined text-ink-400 hover:text-red-600 p-1" title="Supprimer">delete</button>
              </td></tr>`).join('') || '<tr><td colspan="6" class="px-4 py-12 text-center text-ink-500">Aucun code promo. Créez le premier avec le formulaire.</td></tr>'}</tbody></table></div>`)}
        ${card(`<form id="promo-form" class="p-5 space-y-4">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-bolt-700">confirmation_number</span>${editing ? `Modifier ${esc(editing.code)}` : 'Nouveau code promo'}</h2>
          <div><label class="label">Code *</label><div class="flex gap-2"><input name="code" required value="${esc(p.code)}" class="field font-mono uppercase" placeholder="EX. TABASKI25"><button type="button" id="gen" class="shrink-0 border border-ink-200 rounded-md px-3 text-sm font-bold hover:border-cobalt" title="Générer">🎲</button></div></div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="label">Type</label><select name="type" class="field"><option value="percent" ${p.type === 'percent' ? 'selected' : ''}>Pourcentage (%)</option><option value="fixed" ${p.type === 'fixed' ? 'selected' : ''}>Montant fixe (CFA)</option></select></div>
            <div><label class="label">Valeur *</label><input name="value" type="number" min="1" required value="${esc(p.value)}" class="field"></div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="label">Achat minimum (CFA)</label><input name="min_order" type="number" min="0" value="${esc(p.min_order || '')}" class="field" placeholder="0"></div>
            <div id="maxd"><label class="label">Remise max (CFA)</label><input name="max_discount" type="number" min="0" value="${esc(p.max_discount ?? '')}" class="field" placeholder="Illimitée"></div>
          </div>
          <div class="grid grid-cols-2 gap-3">
            <div><label class="label">Début</label><input name="starts_at" type="date" value="${esc(p.starts_at || '')}" class="field"></div>
            <div><label class="label">Fin</label><input name="expires_at" type="date" value="${esc(p.expires_at || '')}" class="field"></div>
          </div>
          <div><label class="label">Nombre max d'utilisations</label><input name="max_uses" type="number" min="1" value="${esc(p.max_uses ?? '')}" class="field" placeholder="Illimité"></div>
          <div><label class="label">Description interne</label><input name="description" value="${esc(p.description || '')}" class="field" placeholder="Ex. Campagne Facebook novembre"></div>
          <label class="flex items-center justify-between text-sm"><b>Actif</b><input type="checkbox" name="active" class="w-5 h-5 accent-cobalt" ${p.active ? 'checked' : ''}></label>
          <div class="flex gap-2">
            ${editing ? '<a href="#promos" class="px-4 h-11 rounded-md border border-ink-200 font-bold grid place-items-center">Annuler</a>' : ''}
            <button class="flex-1 h-11 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold">${editing ? 'Enregistrer' : 'Créer le code'}</button>
          </div>
        </form>`)}
      </div>`;
    const form = $('#promo-form');
    const syncType = () => $('#maxd').classList.toggle('opacity-40', form.elements.type.value === 'fixed');
    form.elements.type.addEventListener('change', syncType); syncType();
    $('#gen').addEventListener('click', () => {
      const a = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      form.elements.code.value = 'FAB' + Array.from({ length: 5 }, () => a[Math.floor(Math.random() * a.length)]).join('');
    });
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(form).entries());
      body.active = form.elements.active.checked;
      try {
        if (editing) await call(`/api/admin/promos/${editing.id}`, { method: 'PUT', body });
        else await call('/api/admin/promos', { method: 'POST', body });
        toast(editing ? 'Code promo mis à jour ✓' : 'Code promo créé ✓');
        if (editing) location.hash = 'promos'; else viewPromos();
      } catch (err) { toast(err.message, 'err'); }
    });
    page.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', async () => {
      const c = list.find((x) => x.id == b.dataset.del);
      if (!confirm(`Supprimer le code ${c.code} ?`)) return;
      await call(`/api/admin/promos/${c.id}`, { method: 'DELETE' }); toast('Code supprimé'); location.hash === '#promos' ? viewPromos() : (location.hash = 'promos');
    }));
    page.querySelectorAll('[data-toggle]').forEach((b) => b.addEventListener('click', async () => {
      const c = list.find((x) => x.id == b.dataset.toggle);
      await call(`/api/admin/promos/${c.id}`, { method: 'PUT', body: { ...c, active: !c.active } });
      toast(c.active ? 'Code désactivé' : 'Code activé'); viewPromos(editId);
    }));
  }

  // ---------- Import CSV ----------
  // Colonnes acceptées (en-têtes insensibles à la casse et aux accents)
  const IMPORT_COLS = {
    name: ['nom', 'name', 'produit', 'titre', 'designation'],
    category: ['categorie', 'category', 'rayon'],
    brand: ['marque', 'brand'],
    sku: ['reference', 'ref', 'sku', 'code'],
    price: ['prix', 'price', 'prix_fournisseur', 'prix_achat'],
    old_price: ['ancien_prix', 'prix_barre', 'old_price', 'prix_avant'],
    stock: ['stock', 'quantite', 'qte'],
    description: ['description', 'desc'],
    specs: ['caracteristiques', 'specs', 'fiche_technique'],
    images: ['images', 'image', 'photos', 'photo', 'url_image'],
    badge: ['badge'],
    variants: ['capacites', 'capacite', 'ram_rom', 'variantes', 'memoire'],
    is_new: ['nouveau', 'nouveaute', 'is_new'],
    featured: ['deal', 'deal_du_jour', 'featured'],
    active: ['en_ligne', 'actif', 'active'],
  };
  const norm = (h) => String(h).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
  function parseCSV(text) {
    text = text.replace(/^\uFEFF/, '');
    const first = text.split(/\r?\n/)[0] || '';
    const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ';' : (first.includes('\t') ? '\t' : ',');
    const rows = []; let row = []; let field = ''; let q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else q = false; }
        else field += c;
      } else if (c === '"') q = true;
      else if (c === delim) { row.push(field); field = ''; }
      else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(field); rows.push(row); row = []; field = ''; }
      else field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    const nonEmpty = rows.filter((r) => r.some((x) => String(x).trim() !== ''));
    if (nonEmpty.length < 2) return { rows: [], unknown: [] };
    const headers = nonEmpty[0].map(norm);
    const map = {}; const unknown = [];
    headers.forEach((h, idx) => {
      const key = Object.keys(IMPORT_COLS).find((k) => IMPORT_COLS[k].includes(h));
      if (key) map[idx] = key; else if (h) unknown.push(nonEmpty[0][idx]);
    });
    return {
      rows: nonEmpty.slice(1).map((r) => { const o = {}; r.forEach((v, idx) => { if (map[idx]) o[map[idx]] = String(v).trim(); }); return o; }),
      unknown,
    };
  }
  const TEMPLATE = [
    'nom;categorie;marque;reference;prix;ancien_prix;stock;description;caracteristiques;images;badge;nouveau;deal',
    '"Xiaomi Redmi Note 14 8/256 Go";Smartphones;Xiaomi;RN14-8-256;150000;165000;10;"Écran AMOLED 6,67"", grande autonomie.";"RAM: 8 Go|Stockage: 256 Go|Batterie: 5500 mAh";https://exemple.com/photo1.jpg|https://exemple.com/photo2.jpg;nouveau;oui;non',
    '"Xiaomi Redmi Pad SE 8.7";Tablettes;Xiaomi;RPAD-SE87;80000;;5;"Tablette compacte pour toute la famille.";"Écran: 8,7 pouces|Stockage: 128 Go";;;;',
  ].join('\r\n');

  async function viewImport() {
    const cats = await call('/api/categories');
    let parsed = { rows: [], unknown: [] };
    page.innerHTML = `
      <div class="space-y-6 max-w-6xl">
        ${card(`<div class="p-5 md:p-6">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">upload_file</span>Importer un catalogue (Excel / CSV)</h2>
          <ol class="text-sm text-ink-600 mt-2 space-y-1 list-decimal pl-5">
            <li>Téléchargez le <button id="tpl" class="text-cobalt font-bold underline">modèle de fichier</button> et ouvrez-le dans Excel ou Google Sheets.</li>
            <li>Une ligne par produit. Indiquez le <b>prix fournisseur</b> : la majoration est ajoutée automatiquement. Plusieurs photos ou caractéristiques : séparez-les par <code class="bg-ink-100 px-1 rounded">|</code>.</li>
            <li>Enregistrez au format <b>CSV</b> (Fichier › Enregistrer sous › CSV), puis choisissez le fichier ci-dessous.</li>
          </ol>
          <div class="grid md:grid-cols-[1fr_220px_auto] gap-4 mt-5 items-end">
            <label class="block"><span class="label">Fichier CSV</span><input id="csv" type="file" accept=".csv,text/csv,.txt" class="field !py-2"></label>
            <label class="block"><span class="label">Majoration par produit (CFA)</span><input id="markup" type="number" min="0" step="500" value="5000" class="field font-bold"></label>
            <label class="flex items-center gap-2 text-sm h-11"><input id="replace" type="checkbox" class="w-5 h-5 accent-red-600"><span><b>Remplacer</b> tout le catalogue</span></label>
          </div>
          <p class="text-xs text-ink-500 mt-2">Sans « Remplacer », les produits dont la référence existe déjà sont mis à jour, les autres sont ajoutés. Les catégories inconnues sont créées automatiquement.</p>
          <div id="preview" class="mt-5"></div>
        </div>`)}
        ${card(`<div class="p-5 md:p-6">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-bolt-700">price_change</span>Ajuster les prix existants</h2>
          <p class="text-sm text-ink-500 mt-1">Ajoute (ou retire, avec un montant négatif) un montant à tous les prix, y compris les prix barrés.</p>
          <form id="bulk" class="grid sm:grid-cols-[200px_1fr_auto] gap-3 mt-4">
            <input name="amount" type="number" step="500" value="5000" class="field font-bold" aria-label="Montant">
            <select name="category_id" class="field"><option value="">Tous les produits</option>${cats.map((c) => `<option value="${c.id}">${esc(c.name)} (${c.product_count})</option>`).join('')}</select>
            <button class="h-11 px-5 rounded-md bg-bolt hover:bg-bolt-400 font-extrabold">Appliquer</button>
          </form>
        </div>`)}
      </div>`;

    $('#tpl').addEventListener('click', () => {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob(['\uFEFF' + TEMPLATE], { type: 'text/csv;charset=utf-8' }));
      a.download = 'modele-import-produits.csv'; a.click();
    });
    const drawPreview = () => {
      const markup = Math.max(0, parseInt($('#markup').value, 10) || 0);
      const { rows, unknown } = parsed;
      if (!rows.length) { $('#preview').innerHTML = ''; return; }
      const price = (v) => { const n = parseInt(String(v || '').replace(/[^\d]/g, ''), 10); return Number.isFinite(n) ? n : null; };
      const bad = rows.filter((r) => !r.name || price(r.price) == null).length;
      $('#preview').innerHTML = `
        <div class="flex flex-wrap items-center justify-between gap-3 mb-3">
          <div class="text-sm"><b>${rows.length}</b> produit(s) détecté(s)${bad ? ` · <span class="text-red-600 font-bold">${bad} ligne(s) incomplète(s) (nom ou prix) ignorée(s)</span>` : ''}
            ${unknown.length ? `<div class="text-xs text-ink-500 mt-1">Colonnes ignorées : ${unknown.map(esc).join(', ')}</div>` : ''}</div>
          <button id="do-import" class="h-11 px-6 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold flex items-center gap-2 disabled:opacity-60"><span class="material-symbols-outlined">cloud_upload</span>Importer ${rows.length - bad} produit(s)</button>
        </div>
        <div class="overflow-x-auto border border-ink-200 rounded-lg"><table class="w-full text-sm min-w-[720px]">
          <thead class="bg-ink-50 text-[11px] font-bold text-ink-500 tracking-wider text-left"><tr><th class="px-3 py-2">PHOTO</th><th class="px-3 py-2">NOM</th><th class="px-3 py-2">CATÉGORIE</th><th class="px-3 py-2">PRIX FOURNISSEUR</th><th class="px-3 py-2">PRIX DE VENTE</th><th class="px-3 py-2">STOCK</th></tr></thead>
          <tbody class="divide-y divide-ink-100">${rows.slice(0, 50).map((r) => {
            const p = price(r.price); const img = String(r.images || '').split('|')[0].trim();
            return `<tr class="${!r.name || p == null ? 'bg-red-50' : ''}"><td class="px-3 py-2"><div class="w-10 h-10 border border-ink-200 rounded bg-white p-0.5">${FAB.img(img, '', 'w-full h-full object-contain')}</div></td>
              <td class="px-3 py-2 font-semibold">${esc(r.name || '— manquant —')}<div class="text-[11px] text-ink-400">${esc(r.sku || '')} ${r.brand ? '· ' + esc(r.brand) : ''}</div></td>
              <td class="px-3 py-2">${esc(r.category || '—')}</td>
              <td class="px-3 py-2 text-ink-500 whitespace-nowrap">${p == null ? '<span class="text-red-600">invalide</span>' : fmt(p)}</td>
              <td class="px-3 py-2 font-extrabold whitespace-nowrap">${p == null ? '—' : fmt(p + markup)}</td>
              <td class="px-3 py-2">${esc(r.stock || '10')}</td></tr>`; }).join('')}</tbody></table></div>
        ${rows.length > 50 ? `<p class="text-xs text-ink-500 mt-2">Aperçu des 50 premières lignes.</p>` : ''}`;
      $('#do-import').addEventListener('click', async () => {
        const replace = $('#replace').checked;
        if (replace && !confirm('Remplacer TOUT le catalogue ? Les produits actuels seront supprimés (les commandes passées sont conservées).')) return;
        $('#do-import').disabled = true;
        try {
          const r = await call('/api/admin/import', { method: 'POST', body: { rows, markup, replace } });
          $('#preview').innerHTML = `<div class="rounded-lg border border-emerald-200 bg-emerald-50 p-4 text-sm">
            <div class="font-extrabold text-emerald-800">Import terminé ✓</div>
            <div class="mt-1">${r.created} produit(s) ajouté(s), ${r.updated} mis à jour${r.deleted ? `, ${r.deleted} supprimé(s)` : ''}${r.categories_created ? `, ${r.categories_created} catégorie(s) créée(s)` : ''}.</div>
            ${r.errors.length ? `<ul class="mt-2 text-red-700 text-xs list-disc pl-5">${r.errors.slice(0, 30).map((e) => `<li>Ligne ${e.line}${e.name ? ` (${esc(e.name)})` : ''} : ${esc(e.error)}</li>`).join('')}</ul>` : ''}
            <a href="#produits" class="inline-block mt-3 font-bold text-cobalt">Voir les produits →</a></div>`;
          productsCache = [];
        } catch (e) { toast(e.message, 'err'); $('#do-import').disabled = false; }
      });
    };
    $('#csv').addEventListener('change', async (e) => {
      const f = e.target.files[0]; if (!f) return;
      let text = await f.text();
      if (text.includes('\uFFFD')) text = new TextDecoder('windows-1252').decode(await f.arrayBuffer()); // CSV Excel (ANSI)
      parsed = parseCSV(text);
      if (!parsed.rows.length) toast('Aucune ligne lisible : vérifiez que le fichier est bien un CSV avec une ligne d’en-têtes.', 'err');
      drawPreview();
    });
    $('#markup').addEventListener('input', drawPreview);
    $('#bulk').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      const label = e.target.category_id.selectedOptions[0].textContent;
      if (!confirm(`Ajouter ${fmt(body.amount)} à « ${label} » ?`)) return;
      try { const r = await call('/api/admin/products/bulk-price', { method: 'POST', body }); toast(`${r.updated} prix ajusté(s) ✓`); productsCache = []; }
      catch (err) { toast(err.message, 'err'); }
    });
  }

  // ---------- Réglages ----------
  async function viewSettings() {
    const [s, n] = await Promise.all([call('/api/admin/settings'), call('/api/admin/notifications')]);
    const f = (name, label, opts = {}) => `<div class="${opts.full ? 'sm:col-span-2' : ''}"><label class="label">${label}</label><input name="${name}" type="${opts.type || 'text'}" ${opts.type === 'number' ? 'min="0"' : ''} value="${esc(s[name] ?? '')}" class="field" placeholder="${esc(opts.ph || '')}">${opts.help ? `<p class="text-xs text-ink-500 mt-1">${opts.help}</p>` : ''}</div>`;
    page.innerHTML = `
      <div class="max-w-4xl mb-6">${card(`<div class="p-5 md:p-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-[#22C55E]">notifications_active</span>Alertes WhatsApp des nouvelles commandes</h2>
          ${n.whatsapp ? pill([`Actif · ${esc(n.label || n.provider)}`, 'bg-emerald-100 text-emerald-700']) : pill(['Non configuré', 'bg-ink-100 text-ink-600'])}
        </div>
        ${n.whatsapp
          ? `<p class="text-sm text-ink-600 mt-2">Chaque nouvelle commande (et chaque acompte Wave déclaré) est envoyée sur WhatsApp à : <b>${n.recipients.map(esc).join(', ')}</b>.</p>
             ${n.green ? (n.green.error
               ? `<p class="text-xs text-red-700 bg-red-50 rounded p-2 mt-2">Instance Green-API ${esc(n.green.instance)} injoignable (${esc(n.green.error)}) : vérifiez GREENAPI_ID_INSTANCE, GREENAPI_API_TOKEN et GREENAPI_URL.</p>`
               : `<p class="text-sm text-ink-600 mt-1">Expéditeur : <b>${n.green.sender ? '+' + esc(n.green.sender) : 'numéro inconnu'}</b> <span class="text-ink-400">(instance ${esc(n.green.instance)} · ${n.green.state === 'authorized' ? '<span class="text-emerald-700 font-bold">connectée</span>' : `<span class="text-red-600 font-bold">${esc(n.green.state || 'état inconnu')}</span>`})</span></p>
                  ${n.green.state && n.green.state !== 'authorized' ? '<p class="text-xs text-red-700 bg-red-50 rounded p-2 mt-2">L’instance n’est pas connectée : scannez à nouveau le QR code dans la console Green-API.</p>' : ''}
                  ${n.green.self ? `<p class="text-xs text-bolt-700 bg-bolt-50 border border-bolt-200 rounded p-2 mt-2"><b>Attention :</b> +${esc(n.green.sender)} est à la fois l’expéditeur et un destinataire. WhatsApp range alors les alertes dans la discussion « Moi / Vous » de ce numéro, <b>sans notification</b>. Mettez dans <code>GREENAPI_TO</code> un autre numéro (celui qui doit recevoir), ou reliez à Green-API un numéro dédié à la boutique.</p>` : ''}`) : ''}
             ${n.public_url ? '' : '<p class="text-xs text-bolt-700 mt-1">Astuce : définissez <code>PUBLIC_URL</code> pour inclure un lien direct vers la commande dans l’alerte.</p>'}
             <button id="test-wa" type="button" class="mt-4 bg-[#22C55E] hover:brightness-95 text-white font-bold rounded-md px-4 h-10 flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">send</span>Envoyer un message de test</button>`
          : `<p class="text-sm text-ink-600 mt-2">Pour recevoir chaque commande sur votre WhatsApp, configurez un des services ci-dessous (variables à ajouter chez l'hébergeur, puis redémarrer) :</p>
             <div class="grid md:grid-cols-2 gap-3 mt-3 text-sm">
               <div class="rounded-lg border-2 border-emerald-200 bg-emerald-50/50 p-4"><div class="font-extrabold flex items-center gap-2">Green-API ${pill(['Recommandé', 'bg-emerald-100 text-emerald-700'])}</div>
                 <ol class="list-decimal pl-5 mt-2 space-y-1 text-[13px]">
                   <li>Créez un compte sur <a class="text-cobalt underline" href="https://green-api.com/en" target="_blank" rel="noopener">green-api.com</a> et une instance (plan « Developer » gratuit).</li>
                   <li>Scannez le QR code avec <b>un WhatsApp secondaire</b> (Appareils connectés) : c'est lui qui enverra les alertes.</li>
                   <li>Ajoutez <code class="bg-white px-1 rounded">GREENAPI_ID_INSTANCE</code>, <code class="bg-white px-1 rounded">GREENAPI_API_TOKEN</code>, <code class="bg-white px-1 rounded">GREENAPI_TO</code> (votre numéro qui reçoit) et, si indiqué dans la console, <code class="bg-white px-1 rounded">GREENAPI_URL</code>.</li>
                 </ol></div>
               <div class="rounded-lg border border-ink-200 p-4"><div class="font-extrabold">CallMeBot <span class="text-xs font-normal text-ink-500">(gratuit, parfois instable)</span></div>
                 <ol class="list-decimal pl-5 mt-2 space-y-1 text-[13px]">
                   <li>Récupérez le numéro du bot sur <a class="text-cobalt underline" href="https://www.callmebot.com/blog/free-api-whatsapp-messages/" target="_blank" rel="noopener">callmebot.com</a> et envoyez-lui <code class="bg-ink-100 px-1 rounded">I allow callmebot to send me messages</code>.</li>
                   <li>Ajoutez <code class="bg-ink-100 px-1 rounded">CALLMEBOT_PHONE</code> (le numéro qui a envoyé le message) et <code class="bg-ink-100 px-1 rounded">CALLMEBOT_APIKEY</code>.</li>
                 </ol></div>
             </div>
             <p class="text-xs text-ink-500 mt-2">Alternative officielle : WhatsApp Cloud API de Meta (voir le guide DEPLOIEMENT.md).</p>`}
      </div>`)}</div>
      <div class="max-w-4xl mb-6">${card(`<div class="p-5 md:p-6">
        <div class="flex flex-wrap items-center justify-between gap-3">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-[#229ED9]">send</span>Alertes Telegram (super admin)</h2>
          ${n.telegram && n.telegram.chats ? pill([`Actif · ${n.telegram.chats} destinataire(s)`, 'bg-emerald-100 text-emerald-700']) : n.telegram ? pill(['Chat ID manquant', 'bg-bolt-100 text-bolt-700']) : pill(['Non configuré', 'bg-ink-100 text-ink-600'])}
        </div>
        <p class="text-sm text-ink-600 mt-2">Recevez les mêmes alertes que sur WhatsApp (commandes, acomptes, réparations, connexions) avec les PDF, sur Telegram : gratuit et sans limite.</p>
        <ol class="list-decimal pl-5 mt-3 space-y-1 text-[13px] text-ink-700">
          <li>Dans Telegram, ouvrez <b>@BotFather</b>, envoyez <code class="bg-ink-100 px-1 rounded">/newbot</code>, choisissez un nom (ex. « FAB Alertes ») : il vous donne un <b>token</b>.</li>
          <li>Railway › Variables : <code class="bg-ink-100 px-1 rounded">TELEGRAM_BOT_TOKEN</code> = ce token. Attendez le redéploiement.</li>
          <li>Ouvrez votre bot dans Telegram, appuyez sur <b>Démarrer</b> et envoyez-lui « bonjour ».</li>
          <li>Cliquez ci-dessous sur « Trouver mon chat ID », puis ajoutez <code class="bg-ink-100 px-1 rounded">TELEGRAM_CHAT_ID</code> = ce numéro (plusieurs : séparés par des virgules).</li>
        </ol>
        <div class="mt-4 flex flex-wrap gap-2">
          ${n.telegram ? '<button id="tg-chats" type="button" class="border border-ink-200 hover:border-[#229ED9] font-bold rounded-md px-4 h-10 text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">badge</span>Trouver mon chat ID</button>' : ''}
          ${n.telegram && n.telegram.chats ? '<button id="test-tg" type="button" class="bg-[#229ED9] hover:brightness-95 text-white font-bold rounded-md px-4 h-10 text-sm flex items-center gap-1.5"><span class="material-symbols-outlined text-lg">send</span>Tester Telegram</button>' : ''}
        </div>
        <div id="tg-out" class="mt-3 text-sm"></div>
      </div>`)}</div>
      <form id="s-form" class="space-y-6 max-w-4xl">
        ${card(`<div class="p-5 md:p-6">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined icon-fill text-[#1DC3F0]">water_drop</span>Paiement & acompte Wave</h2>
          <p class="text-sm text-ink-500 mt-1">Les commandes se paient à la livraison. Un acompte Wave est exigé uniquement lorsque le client commande <b>plus de</b> N articles.</p>
          <div class="grid sm:grid-cols-2 gap-4 mt-4">
            ${f('deposit_threshold', 'Seuil : acompte si plus de … articles', { type: 'number', help: 'Ex. 10 → acompte exigé à partir de 11 articles.' })}
            ${f('deposit_percent', 'Montant de l’acompte (% du total)', { type: 'number', help: 'Ex. 30 → 30% du total (livraison incluse).' })}
            ${f('wave_number', 'Numéro Wave de réception', { ph: '07 00 00 00 00' })}
            ${f('wave_name', 'Nom affiché du compte Wave')}
            ${f('installment_percent', 'Paiement par tranche : acompte indicatif (%)', { type: 'number', help: 'Affiché sur les fiches produits, le panier et l’aide (ex. 30).' })}
            ${f('wave_link', 'Lien de paiement Wave (facultatif)', { full: true, ph: 'https://pay.wave.com/m/…', help: 'Votre lien marchand Wave Business : un bouton « Payer avec Wave » sera affiché au client.' })}
          </div></div>`)}
        ${card(`<div class="p-5 md:p-6">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-bolt-700">build</span>Atelier réparation</h2>
          <div class="mt-4"><label class="label">Ateliers (un par ligne : <code>Nom | adresse</code>)</label><textarea name="repair_agencies" rows="3" class="field font-mono text-[13px]">${esc(s.repair_agencies || '')}</textarea></div>
          <div class="mt-4"><div class="label">Jours d'ouverture</div><div id="rdays" class="flex flex-wrap gap-2">${['Dim', 'Lun', 'Mar', 'Mer', 'Jeu', 'Ven', 'Sam'].map((d, i) => `<label class="flex items-center gap-1.5 border border-ink-200 rounded-md px-3 h-10 text-sm font-semibold"><input type="checkbox" value="${i}" class="accent-cobalt" ${String(s.repair_days || '').split(',').includes(String(i)) ? 'checked' : ''}>${d}</label>`).join('')}</div></div>
          <div class="grid grid-cols-2 sm:grid-cols-5 gap-4 mt-4">
            ${f('repair_open', 'Ouverture', { type: 'time' })}
            ${f('repair_close', 'Fermeture', { type: 'time' })}
            ${f('repair_slot_minutes', 'Durée créneau (min)', { type: 'number' })}
            ${f('repair_slot_capacity', 'Clients / créneau', { type: 'number' })}
            ${f('repair_days_ahead', 'Réservable à (jours)', { type: 'number' })}
          </div></div>`)}
        ${card(`<div class="p-5 md:p-6">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">fingerprint</span>Vérification IMEI (IMEI.info)</h2>
            <span id="imei-status">${pill(['…', 'bg-ink-100 text-ink-600'])}</span>
          </div>
          <p class="text-sm text-ink-600 mt-2">Dans une fiche réparation, l'atelier vérifie l'IMEI du téléphone (modèle exact, et selon le service : liste noire, iCloud, opérateur…). Chaque vérification est facturée sur votre compte IMEI.info. La clé API se met chez l'hébergeur : variable <code>IMEIINFO_API_KEY</code>.</p>
          <div class="grid sm:grid-cols-2 gap-4 mt-4">
            <div class="sm:col-span-2"><label class="label">Services proposés (un par ligne : <code>numéro | libellé</code>)</label><textarea name="imei_services" rows="3" class="field font-mono text-[13px]" placeholder="1 | Infos de base (marque, modèle)&#10;5 | Liste noire / vol">${esc(s.imei_services || '')}</textarea>
              <p class="text-xs text-ink-500 mt-1">Les numéros et prix des services sont dans votre tableau de bord IMEI.info, rubrique <b>Services</b>. Le premier est utilisé par défaut.</p></div>
            ${f('imei_daily_limit', 'Plafond de vérifications par jour', { type: 'number', help: 'Protège votre crédit IMEI.info en cas d’erreur ou d’abus.' })}
          </div></div>`)}
        ${card(`<div class="p-5 md:p-6">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-bolt-700">sell</span>Prix indicatifs du SAV</h2>
          <p class="text-sm text-ink-600 mt-1">Affichés à la vendeuse quand elle enregistre une réparation, avec une alerte si le prix saisi sort de la fourchette.</p>
          <div class="grid sm:grid-cols-2 gap-4 mt-4">
            ${f('sav_min_boutique', 'Client en boutique : prix de départ (CFA)', { type: 'number' })}
            ${f('sav_hint_boutique', 'Phrase affichée à la vendeuse', {})}
            ${f('sav_partner_mb_min', 'Partenaire : carte mère à partir de (CFA)', { type: 'number' })}
            <div class="grid grid-cols-2 gap-2">${f('sav_partner_other_min', 'Hors carte mère : de', { type: 'number' })}${f('sav_partner_other_max', 'à (CFA)', { type: 'number' })}</div>
          </div></div>`)}
        ${card(`<div class="p-5 md:p-6">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-cobalt">local_shipping</span>Livraison</h2>
          <div class="grid sm:grid-cols-3 gap-4 mt-4">
            ${f('fee_abidjan', 'Frais Abidjan (CFA)', { type: 'number' })}
            ${f('fee_interieur', 'Frais intérieur (CFA)', { type: 'number' })}
            ${f('fee_retrait', 'Retrait en agence (CFA)', { type: 'number' })}
          </div>
          <div class="grid sm:grid-cols-2 gap-3 mt-4 text-sm">
            <label class="flex items-center justify-between gap-3 border border-ink-200 rounded-lg p-3"><span><b>Proposer « Retrait en agence »</b><span class="block text-xs text-ink-500">Affiché dans le panier si activé</span></span><input type="checkbox" name="enable_retrait" class="w-5 h-5 accent-cobalt" ${s.enable_retrait === '1' ? 'checked' : ''}></label>
            <label class="flex items-center justify-between gap-3 border border-ink-200 rounded-lg p-3"><span><b>Proposer « Intérieur du pays »</b><span class="block text-xs text-ink-500">Affiché dans le panier si activé</span></span><input type="checkbox" name="enable_interieur" class="w-5 h-5 accent-cobalt" ${s.enable_interieur === '1' ? 'checked' : ''}></label>
          </div>
          <p class="text-xs text-ink-500 mt-2">La livraison Abidjan est toujours proposée.</p>
          <div class="grid sm:grid-cols-2 gap-4 mt-4">${f('pickup_address', 'Adresse(s) de retrait', { full: true })}</div></div>`)}
        ${card(`<div class="p-5 md:p-6">
          <h2 class="font-extrabold flex items-center gap-2"><span class="material-symbols-outlined text-bolt-700">storefront</span>Boutique & contact</h2>
          <div class="grid sm:grid-cols-2 gap-4 mt-4">
            ${f('store_name', 'Nom de la boutique')}
            ${f('email', 'E-mail de contact', { type: 'email' })}
            ${f('phone', 'Téléphone(s) service client')}
            ${f('whatsapp', 'Numéro WhatsApp (format international)', { ph: '2250700000000', help: 'Chiffres uniquement, avec l’indicatif 225.' })}
            ${f('address', 'Adresse', { full: true })}
            ${f('announcement', 'Message du bandeau supérieur', { full: true })}
            ${f('banner_image', 'Image de la bannière « Mobilité » (URL)', { full: true })}
            <div class="sm:col-span-2"><label class="label">❄️ Flocons de neige sur le site</label><select name="snow_mode" class="field">${[['auto', 'Automatique : du 1er décembre au 6 janvier'], ['on', 'Toujours activés'], ['off', 'Désactivés']].map(([k, v]) => `<option value="${k}" ${k === (s.snow_mode || 'auto') ? 'selected' : ''}>${v}</option>`).join('')}</select>
              <p class="text-xs text-ink-500 mt-1">Chaque visiteur peut aussi les masquer avec le petit bouton ❄ en bas à gauche.</p></div>
          </div></div>`)}
        <div class="flex justify-end"><button class="h-12 px-8 rounded-md bg-cobalt hover:bg-cobalt-700 text-white font-extrabold flex items-center gap-2"><span class="material-symbols-outlined">save</span>Enregistrer les réglages</button></div>
      </form>`;
    call('/api/admin/repairs-imei/config?balance=1').then((c) => {
      const el = $('#imei-status'); if (!el) return;
      el.innerHTML = !c.configured ? pill(['Clé API manquante', 'bg-ink-100 text-ink-600'])
        : c.account_error ? `<span title="${esc(c.account_error)}">${pill(['Clé API refusée ?', 'bg-red-100 text-red-700'])}</span>`
        : pill([`Actif${c.account && c.account.balance ? ' · solde ' + esc(c.account.balance) : ''} · ${c.used_today}/${c.limit} aujourd’hui`, 'bg-emerald-100 text-emerald-700']);
    }).catch(() => {});
    const tgc = $('#tg-chats');
    if (tgc) tgc.addEventListener('click', async () => {
      const out = $('#tg-out');
      try {
        const r = await call('/api/admin/notifications/telegram-chats');
        out.innerHTML = r.chats.length
          ? `<div class="rounded-lg bg-ink-50 p-3">Bot <b>@${esc(r.bot)}</b> — conversations trouvées :<ul class="mt-2 space-y-1">${r.chats.map((c) => `<li><code class="bg-white px-2 py-0.5 rounded font-bold select-all">${esc(c.id)}</code> ${esc(c.name)} <span class="text-ink-400">(${esc(c.type)})</span></li>`).join('')}</ul><p class="text-xs text-ink-500 mt-2">Copiez votre numéro dans la variable <code>TELEGRAM_CHAT_ID</code> sur Railway.</p></div>`
          : `<p class="text-bolt-700">Aucune conversation : ouvrez <b>@${esc(r.bot)}</b> dans Telegram, appuyez sur Démarrer, envoyez « bonjour », puis recliquez.</p>`;
      } catch (e) { out.innerHTML = `<p class="text-red-600">${esc(e.message)}</p>`; }
    });
    const tgt = $('#test-tg');
    if (tgt) tgt.addEventListener('click', async () => {
      tgt.disabled = true;
      try { await call('/api/admin/notifications/test-telegram', { method: 'POST' }); toast('Message Telegram envoyé ✓'); }
      catch (e) { toast(e.message, 'err'); } finally { tgt.disabled = false; }
    });
    const t = $('#test-wa');
    if (t) t.addEventListener('click', async () => {
      t.disabled = true;
      try { await call('/api/admin/notifications/test', { method: 'POST' }); toast('Message de test envoyé ✓ Vérifiez votre WhatsApp.'); }
      catch (e) { toast(e.message, 'err'); }
      finally { t.disabled = false; }
    });
    $('#s-form').addEventListener('submit', async (e) => {
      e.preventDefault();
      const body = Object.fromEntries(new FormData(e.target).entries());
      body.enable_retrait = e.target.elements.enable_retrait.checked ? '1' : '0';
      body.enable_interieur = e.target.elements.enable_interieur.checked ? '1' : '0';
      body.repair_days = [...document.querySelectorAll('#rdays input:checked')].map((x) => x.value).join(',');
      await call('/api/admin/settings', { method: 'PUT', body });
      toast('Réglages enregistrés ✓');
    });
  }

  // Modules complémentaires (CRM : SAV boutique, partenaires, caisse, stock…) : ils ajoutent leurs pages ici
  window.FABA = {
    routes, call, card, pill, esc, fmt, toast, $, page, date, waLink, isSuper, refreshBadge, rdv,
    REPAIR_STATUS, me: () => ME, route: () => route(), mode: MODE, adminHref, crmHref, links: () => LINKS,
    hooks: { repairList: [], repairDetail: [], settings: [] },
  };
  // Démarrage après le chargement des modules (scripts « defer » éventuels)
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot); else setTimeout(boot, 0);
})();
