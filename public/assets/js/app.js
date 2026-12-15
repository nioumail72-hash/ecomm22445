/* FAB – Frarence's All Biz : script commun (en-tête, pied de page, panier, utilitaires) */
(function () {
  const FAB = (window.FAB = {});

  // ---------- Utilitaires ----------
  FAB.esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  FAB.fmt = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/ | /g, ' ')} CFA`;
  FAB.qs = (k) => new URLSearchParams(location.search).get(k);
  FAB.discount = (p) => (p.old_price && p.old_price > p.price ? Math.round((1 - p.price / p.old_price) * 100) : 0);
  FAB.placeholder = 'data:image/svg+xml;utf8,' + encodeURIComponent(
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 200 200"><rect width="200" height="200" fill="#F1F1F4"/><path d="M108 40 96 92h26l-44 68 11-52H64z" fill="#FBA92B" opacity=".55"/></svg>'
  );
  FAB.img = (src, alt, cls = '') =>
    `<img src="${FAB.esc(src || FAB.placeholder)}" alt="${FAB.esc(alt || '')}" class="${cls}" loading="lazy" onerror="this.onerror=null;this.src=FAB.placeholder">`;

  FAB.api = async (path, opts = {}) => {
    const init = { credentials: 'same-origin', ...opts, headers: { ...(opts.headers || {}) } };
    if (opts.body && !(opts.body instanceof FormData) && typeof opts.body !== 'string') {
      init.body = JSON.stringify(opts.body);
      init.headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(path, init);
    let data = null;
    try { data = await res.json(); } catch { /* vide */ }
    if (!res.ok) {
      const err = new Error((data && data.error) || `Erreur ${res.status}`);
      err.status = res.status;
      err.data = data;
      throw err;
    }
    return data;
  };

  let settingsPromise;
  FAB.settings = () => (settingsPromise ||= FAB.api('/api/settings').catch(() => ({})));
  let categoriesPromise;
  FAB.categories = () => (categoriesPromise ||= FAB.api('/api/categories').catch(() => []));

  FAB.toast = (msg, type = 'ok') => {
    let zone = document.getElementById('toast-zone');
    if (!zone) { zone = document.createElement('div'); zone.id = 'toast-zone'; document.body.appendChild(zone); }
    const el = document.createElement('div');
    const styles = { ok: 'bg-ink text-white', err: 'bg-red-600 text-white', info: 'bg-cobalt text-white' };
    const icon = { ok: 'check_circle', err: 'error', info: 'info' }[type];
    el.className = `toast ${styles[type]} rounded-lg shadow-pop px-4 py-3 text-sm font-semibold flex items-center gap-2 max-w-xs`;
    el.innerHTML = `<span class="material-symbols-outlined text-bolt text-xl">${icon}</span><span>${FAB.esc(msg)}</span>`;
    zone.appendChild(el);
    setTimeout(() => { el.style.transition = 'opacity .3s'; el.style.opacity = '0'; setTimeout(() => el.remove(), 300); }, 3000);
  };

  // ---------- Panier (localStorage) ----------
  const CART_KEY = 'fab_cart_v1';
  const Cart = (FAB.cart = {
    read() {
      try { const c = JSON.parse(localStorage.getItem(CART_KEY) || '[]'); return Array.isArray(c) ? c : []; } catch { return []; }
    },
    write(items) {
      try { localStorage.setItem(CART_KEY, JSON.stringify(items)); } catch { /* stockage indisponible */ }
      document.dispatchEvent(new CustomEvent('cart:change'));
    },
    // Une ligne = un produit + une variante (ex. couleur) ; « key » identifie la ligne
    keyOf: (id, variant, capacity) => `${id}|${capacity || ''}|${variant || ''}`,
    normalize(items) { return items.map((i) => ({ ...i, key: i.key || Cart.keyOf(i.id, i.variant, i.capacity) })); },
    // variant = couleur ; capacity = capacité RAM/ROM (prix propre)
    add(p, qty = 1, variant = '', capacity = '') {
      const items = Cart.normalize(Cart.read());
      const key = Cart.keyOf(p.id, variant, capacity);
      const cap = capacity && (p.variants || []).find((v) => v.label === capacity);
      const line = items.find((i) => i.key === key);
      const max = Number.isFinite(p.stock) ? p.stock : 999;
      if (line) line.qty = Math.min(line.qty + qty, max);
      else items.push({ key, id: p.id, variant: variant || '', capacity: capacity || '', slug: p.slug, name: p.name, price: cap ? cap.price : p.price, old_price: cap ? cap.old_price : p.old_price, image: (p.images && p.images[0]) || p.image || '', qty: Math.min(qty, max), stock: p.stock });
      Cart.write(items);
    },
    setQty(key, qty) {
      const items = Cart.normalize(Cart.read());
      const line = items.find((i) => i.key === key);
      if (!line) return;
      line.qty = Math.max(1, Math.min(qty, line.stock ?? 999));
      Cart.write(items);
    },
    remove(key) { Cart.write(Cart.normalize(Cart.read()).filter((i) => i.key !== key)); },
    payload() { return Cart.read().map((i) => ({ id: i.id, qty: i.qty, variant: i.variant || '', capacity: i.capacity || '' })); },
    clear() { Cart.write([]); },
    count() { return Cart.read().reduce((s, i) => s + i.qty, 0); },
    total() { return Cart.read().reduce((s, i) => s + i.qty * i.price, 0); },
  });

  // ---------- Logo (SVG reproduit depuis le logo FAB) ----------
  const LETTER_F = 'M468 139H735V260H604V597H711V707H604V1129H468Z';
  const LETTER_A = 'M708 1129 823 139H1010L1129 1129H990L966 840H870L846 1129Z';
  const LETTER_B = 'M1171 139C1250 128 1290 126 1330 126 1450 126 1518 172 1518 292V490C1518 578 1482 614 1412 621 1492 628 1532 672 1532 775V985C1532 1100 1462 1142 1345 1142 1290 1142 1232 1137 1171 1129ZM1307 249C1320 247 1333 247 1345 247 1366 247 1382 268 1382 292V530C1382 553 1361 570 1335 570H1307ZM1307 681H1350C1376 681 1396 700 1396 722V977C1396 1001 1376 1020 1352 1020 1336 1020 1321 1020 1307 1017Z';
  const BOLT = 'M1029 122 941 525 1144 512 806 1129 894 726 692 739Z';
  FAB.logoSVG = ({ tagline = false, cls = '', dark = false } = {}) => {
    const ink = dark ? '#FFFFFF' : '#0B0B0F';
    const vb = tagline ? '440 100 1120 1190' : '440 100 1120 1060';
    return `<svg class="${cls}" viewBox="${vb}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="FAB – Frarence's All Biz">
      <path class="l l-f" d="${LETTER_F}" fill="${ink}"/>
      <path class="l l-a" d="${LETTER_A}" fill="${ink}"/>
      <path class="l l-b" d="${LETTER_B}" fill="${ink}" fill-rule="evenodd"/>
      <path class="bolt" d="${BOLT}" fill="#FBA92B"/>
      ${tagline ? `<text class="tagline" x="1000" y="1262" text-anchor="middle" font-family="'Plus Jakarta Sans',Arial,sans-serif" font-weight="700" font-size="104" textLength="1060" lengthAdjust="spacingAndGlyphs" fill="${ink}">FRARENCE’S ALL BIZ</text>` : ''}
    </svg>`;
  };
  FAB.logoLink = (dark = false) => `<a href="/" class="logo-mark flex items-center gap-2.5 shrink-0" aria-label="Accueil">
      ${FAB.logoSVG({ cls: 'h-9 md:h-11 w-auto', dark })}
      <span class="leading-none hidden sm:block">
        <span class="block font-extrabold text-[15px] tracking-tight ${dark ? 'text-white' : 'text-ink'}">FRARENCE’S</span>
        <span class="block font-bold text-[10px] tracking-[.18em] text-bolt-600">ALL BIZ STORE</span>
      </span></a>`;

  // ---------- Écran d'intro animé (une fois par session, ou ?intro=1) ----------
  FAB.splash = () => {
    let seen = false;
    try { seen = sessionStorage.getItem('fab_intro') === '1'; } catch { /* */ }
    const content = document.getElementById('site-content');
    if (seen && FAB.qs('intro') !== '1') return;
    try { sessionStorage.setItem('fab_intro', '1'); } catch { /* */ }
    const el = document.createElement('div');
    el.id = 'splash';
    el.setAttribute('aria-hidden', 'true');
    el.innerHTML = `<div class="flash"></div><div class="splash-inner flex flex-col items-center">${FAB.logoSVG({ tagline: true, cls: 'splash-logo' })}<div class="bar"><i></i></div></div>`;
    document.body.prepend(el);
    document.body.classList.add('splash-on');
    let done = false;
    const leave = () => {
      if (done) return; done = true;
      el.classList.add('leave');
      document.body.classList.remove('splash-on');
      if (content) content.classList.add('reveal');
      setTimeout(() => el.remove(), 750);
    };
    el.addEventListener('click', leave);
    setTimeout(leave, 2700);
  };

  // Catégories en arbre : chaque parent suivi de ses sous-catégories
  FAB.catTree = (cats) => {
    const out = [];
    cats.filter((c) => !c.parent_id).forEach((c) => {
      out.push({ c, child: false });
      cats.filter((x) => x.parent_id === c.id).forEach((x) => out.push({ c: x, child: true }));
    });
    cats.filter((c) => c.parent_id && !cats.some((p) => p.id === c.parent_id)).forEach((c) => out.push({ c, child: false }));
    return out;
  };

  // ---------- En-tête ----------
  const NAV = [
    { href: '/reparation', label: 'Réparation', icon: 'build', key: 'repair' },
    { href: '/boutique?flash=1', label: 'Vente flash', icon: 'bolt', key: 'deals', flashOnly: true },
    { href: '/boutique?is_new=1', label: 'Nouveautés', key: 'new' },
  ];

  FAB.renderHeader = async (active = '') => {
    const mount = document.getElementById('site-header');
    if (!mount) return;
    const [s, cats] = await Promise.all([FAB.settings(), FAB.categories()]);
    const wa = s.whatsapp ? `https://wa.me/${String(s.whatsapp).replace(/\D/g, '')}` : '#';
    const q = FAB.qs('q') || '';
    const curCat = FAB.qs('category') || '';
    mount.innerHTML = `
    <div class="bg-ink text-white text-[13px]">
      <div class="max-w-site mx-auto px-4 md:px-10 py-2 flex items-center justify-between gap-4">
        <div class="flex items-center gap-2 min-w-0">
          <span class="material-symbols-outlined text-bolt text-base">local_shipping</span>
          <span class="font-medium truncate">${FAB.esc(s.announcement || '')}</span>
          <span class="hidden lg:inline text-ink-400">•</span>
          <span class="hidden lg:inline text-bolt font-bold">Service client : ${FAB.esc(s.phone || '')}</span>
        </div>
        <div class="flex items-center gap-5 shrink-0">
          <a href="/reparation" class="hidden md:flex items-center gap-1 hover:text-bolt"><span class="material-symbols-outlined text-base">build</span>Réparation</a>
          <a href="/commande" class="hidden md:flex items-center gap-1 hover:text-bolt"><span class="material-symbols-outlined text-base">package_2</span>Suivre ma commande</a>
          <a href="${wa}" target="_blank" rel="noopener" class="flex items-center gap-1.5 text-bolt font-bold hover:underline"><span class="material-symbols-outlined text-base">chat</span><span class="hidden sm:inline">Commandez sur WhatsApp</span></a>
          <span class="hidden md:inline text-ink-400 text-[11px] font-bold tracking-wider">XOF (FCFA) • FR</span>
        </div>
      </div>
    </div>
    <div class="bg-white border-b border-ink-200">
      <div class="max-w-site mx-auto px-4 md:px-10 h-[72px] md:h-20 flex items-center justify-between gap-4 md:gap-6">
        ${FAB.logoLink()}
        <form action="/boutique" class="hidden md:flex flex-1 max-w-2xl h-11 border-2 border-bolt rounded-md overflow-hidden">
          <select name="category" class="bg-ink-50 border-r border-ink-200 px-3 text-sm text-ink-600 outline-none max-w-[170px]">
            <option value="">Toutes catégories</option>
            ${FAB.catTree(cats).map(({ c, child }) => `<option value="${FAB.esc(c.slug)}" ${c.slug === curCat ? 'selected' : ''}>${child ? '— ' : ''}${FAB.esc(c.name)}</option>`).join('')}
          </select>
          <input name="q" value="${FAB.esc(q)}" class="flex-1 px-4 text-sm outline-none min-w-0" placeholder="Rechercher un produit, une marque, une référence…" aria-label="Rechercher">
          <button class="bg-bolt hover:bg-bolt-600 px-5 text-ink" aria-label="Lancer la recherche"><span class="material-symbols-outlined">search</span></button>
        </form>
        <div class="flex items-center gap-2 md:gap-4">
          <a href="/commande" class="hidden lg:flex items-center gap-2 text-sm hover:text-cobalt">
            <span class="w-9 h-9 rounded-full bg-ink-100 grid place-items-center"><span class="material-symbols-outlined">local_shipping</span></span>
            <span class="leading-tight"><span class="block text-[11px] text-ink-500">Ma commande</span><span class="font-bold">Suivi</span></span>
          </a>
          <a href="/panier" class="relative flex items-center gap-2.5 bg-cobalt hover:bg-cobalt-700 text-white rounded-md pl-3 pr-3 md:pr-4 h-11 btn-press">
            <span class="relative"><span class="material-symbols-outlined">shopping_cart</span>
              <span data-cart-count class="absolute -top-2 -right-2 bg-bolt text-ink text-[10px] font-extrabold rounded-full min-w-[18px] h-[18px] px-1 grid place-items-center">0</span></span>
            <span class="hidden md:block leading-tight"><span class="block text-[10px] font-bold opacity-80">PANIER</span><span data-cart-total class="block text-sm font-extrabold text-bolt">0 CFA</span></span>
          </a>
        </div>
      </div>
      <form action="/boutique" class="md:hidden px-4 pb-3">
        <div class="flex h-10 border-2 border-bolt rounded-md overflow-hidden">
          <input name="q" value="${FAB.esc(q)}" class="flex-1 px-3 text-sm outline-none min-w-0" placeholder="Rechercher un produit…" aria-label="Rechercher">
          <button class="bg-bolt px-4" aria-label="Rechercher"><span class="material-symbols-outlined">search</span></button>
        </div>
      </form>
    </div>
    <nav class="bg-cobalt text-white">
      <div class="max-w-site mx-auto px-4 md:px-10 flex items-center gap-1 h-11 text-[13px] font-semibold">
        <div class="relative group shrink-0">
          <button class="flex items-center gap-2 bg-cobalt-800 hover:bg-cobalt-900 h-11 px-4"><span class="material-symbols-outlined text-lg">menu</span><span class="hidden sm:inline">Toutes les catégories</span><span class="material-symbols-outlined text-lg">expand_more</span></button>
          <div class="hidden group-hover:block group-focus-within:block absolute left-0 top-full w-64 bg-white text-ink rounded-b-lg shadow-pop border border-ink-200 py-2 z-50">
            ${FAB.catTree(cats).map(({ c, child }) => `<a href="/boutique?category=${FAB.esc(c.slug)}" class="flex items-center gap-3 ${child ? 'pl-11 pr-4 py-1.5 text-[13px] text-ink-600' : 'px-4 py-2 text-sm'} hover:bg-cobalt-50 hover:text-cobalt">${child ? '<span class="text-ink-300">└</span>' : `<span class="material-symbols-outlined text-[20px] text-ink-500">${FAB.esc(c.icon || 'category')}</span>`}${FAB.esc(c.name)}</a>`).join('')}
          </div>
        </div>
        <div class="flex items-center overflow-x-auto no-scrollbar flex-1">
          ${NAV.filter((n) => !n.flashOnly || (s.flash && s.flash.live)).map((n) => `<a href="${n.href}" class="flex items-center gap-1 px-3 h-11 whitespace-nowrap hover:bg-white/10 ${active === n.key ? 'bg-white/15' : ''}">${n.icon ? `<span class="material-symbols-outlined icon-fill text-bolt text-lg">${n.icon}</span>` : ''}${n.label}</a>`).join('')}
          ${cats.filter((c) => !c.parent_id).slice(0, 7).map((c) => `<a href="/boutique?category=${FAB.esc(c.slug)}" class="px-3 h-11 flex items-center whitespace-nowrap hover:bg-white/10 ${curCat === c.slug ? 'bg-white/15' : ''}">${FAB.esc(c.name)}</a>`).join('')}
        </div>
        ${s.flash && s.flash.live
          ? '<a href="/boutique?flash=1" class="shrink-0 hidden sm:flex items-center gap-1 bg-bolt text-ink font-extrabold px-3 h-8 rounded-md hover:bg-bolt-400 animate-pulse"><span class="material-symbols-outlined icon-fill text-lg">bolt</span>VENTE FLASH</a>'
          : '<a href="/boutique?promo=1" class="shrink-0 hidden sm:flex items-center gap-1 bg-bolt text-ink font-extrabold px-3 h-8 rounded-md hover:bg-bolt-400"><span class="material-symbols-outlined icon-fill text-lg">sell</span>PROMOS</a>'}
      </div>
    </nav>`;
    FAB.updateCartBadges();
  };

  FAB.updateCartBadges = () => {
    const n = Cart.count();
    document.querySelectorAll('[data-cart-count]').forEach((el) => { el.textContent = n; el.style.visibility = n ? 'visible' : 'hidden'; });
    document.querySelectorAll('[data-cart-total]').forEach((el) => (el.textContent = FAB.fmt(Cart.total())));
  };
  document.addEventListener('cart:change', FAB.updateCartBadges);
  window.addEventListener('storage', (e) => e.key === CART_KEY && FAB.updateCartBadges());

  // ---------- Pied de page ----------
  FAB.renderFooter = async () => {
    const mount = document.getElementById('site-footer');
    if (!mount) return;
    const [s, cats] = await Promise.all([FAB.settings(), FAB.categories()]);
    const wa = s.whatsapp ? `https://wa.me/${String(s.whatsapp).replace(/\D/g, '')}` : '#';
    const year = new Date().getFullYear();
    mount.innerHTML = `
    <section class="bg-cobalt text-white mt-12">
      <div class="max-w-site mx-auto px-4 md:px-10 py-8 flex flex-col md:flex-row md:items-center justify-between gap-5">
        <div><h3 class="text-xl font-extrabold">Une question avant de commander ?</h3>
        <p class="text-white/80 text-sm mt-1">Notre équipe vous répond sur WhatsApp, 7j/7 de 8h à 20h.</p></div>
        <a href="${wa}" target="_blank" rel="noopener" class="inline-flex items-center gap-2 bg-bolt hover:bg-bolt-400 text-ink font-extrabold rounded-md px-6 h-12 self-start md:self-auto btn-press"><span class="material-symbols-outlined">chat</span>Écrire sur WhatsApp</a>
      </div>
    </section>
    <footer class="bg-ink text-ink-300 text-sm">
      <div class="max-w-site mx-auto px-4 md:px-10 py-12 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-10">
        <div>
          <div class="bg-white rounded-lg inline-flex p-3">${FAB.logoSVG({ tagline: true, cls: 'h-16 w-auto' })}</div>
          <p class="mt-4 leading-relaxed">Votre partenaire Xiaomi en Côte d'Ivoire : smartphones, tablettes, TV et objets connectés, neufs et garantis.</p>
          <ul class="mt-4 space-y-2">
            <li class="flex gap-2"><span class="material-symbols-outlined text-bolt text-lg">location_on</span>${FAB.esc(s.address || '')}</li>
            <li class="flex gap-2"><span class="material-symbols-outlined text-bolt text-lg">call</span>${FAB.esc(s.phone || '')}</li>
            <li class="flex gap-2"><span class="material-symbols-outlined text-bolt text-lg">mail</span>${FAB.esc(s.email || '')}</li>
          </ul>
        </div>
        <div><h4 class="text-white font-extrabold uppercase tracking-wide border-l-4 border-bolt pl-3 mb-4">Service client</h4>
          <ul class="space-y-2.5">
            <li><a class="hover:text-bolt" href="/reparation">Réparation de smartphones</a></li>
            <li><a class="hover:text-bolt" href="/commande">Suivi de commande</a></li>
            <li><a class="hover:text-bolt" href="/aide#livraison">Livraison & délais</a></li>
            <li><a class="hover:text-bolt" href="/aide#paiement">Paiement à la livraison</a></li>
            <li><a class="hover:text-bolt" href="/aide#retours">Retours & garantie</a></li>
            <li><a class="hover:text-bolt" href="/aide">Questions fréquentes</a></li>
          </ul></div>
        <div><h4 class="text-white font-extrabold uppercase tracking-wide border-l-4 border-bolt pl-3 mb-4">Catégories</h4>
          <ul class="space-y-2.5">${cats.filter((c) => !c.parent_id).slice(0, 8).map((c) => `<li><a class="hover:text-bolt" href="/boutique?category=${FAB.esc(c.slug)}">${FAB.esc(c.name)}</a></li>`).join('')}</ul></div>
        <div><h4 class="text-white font-extrabold uppercase tracking-wide border-l-4 border-bolt pl-3 mb-4">Paiement</h4>
          <div class="grid grid-cols-2 gap-2">
            <div class="bg-white text-ink rounded-md p-3 text-center"><span class="material-symbols-outlined text-cobalt">payments</span><div class="font-extrabold text-xs mt-1">Cash à la livraison</div></div>
            <div class="bg-white text-ink rounded-md p-3 text-center"><span class="material-symbols-outlined text-[#1DC3F0]">water_drop</span><div class="font-extrabold text-xs mt-1">Wave (acompte)</div></div>
            <a href="/aide#tranches" class="col-span-2 bg-bolt text-ink rounded-md p-3 text-center hover:bg-bolt-400"><span class="material-symbols-outlined">calendar_month</span><div class="font-extrabold text-xs mt-1">Paiement par tranche : ${FAB.esc(s.installment_percent ?? 30)} % d'acompte</div></a>
          </div>
          <div class="mt-4 rounded-lg border border-ink-700 bg-ink-800 p-4">
            <div class="flex items-center gap-2 text-bolt font-bold"><span class="material-symbols-outlined">verified</span>Payez à la réception</div>
            <p class="text-xs mt-2 leading-relaxed">Vous payez votre commande au livreur. Au-delà de ${FAB.esc(s.deposit_threshold ?? 10)} articles, un acompte de ${FAB.esc(s.deposit_percent ?? 30)}% est demandé via Wave.</p>
          </div>
        </div>
      </div>
      <div class="border-t border-ink-700">
        <div class="max-w-site mx-auto px-4 md:px-10 py-5 pb-24 md:pb-5 flex flex-col md:flex-row gap-3 justify-between text-xs text-ink-400">
          <span>© ${year} ${FAB.esc(s.store_name || "Frarence's All Biz")}. Tous droits réservés.</span>
          <span class="flex gap-5"><a href="/aide#cgv" class="hover:text-white">Conditions générales de vente</a><a href="/aide#confidentialite" class="hover:text-white">Confidentialité</a></span>
        </div>
      </div>
    </footer>
    <a href="${wa}" target="_blank" rel="noopener" aria-label="WhatsApp" class="fixed z-40 right-4 bottom-20 md:bottom-6 w-14 h-14 rounded-full bg-[#22C55E] text-white grid place-items-center shadow-pop hover:scale-105 transition">
      <svg viewBox="0 0 24 24" class="w-7 h-7" fill="currentColor"><path d="M17.5 14.4c-.3-.1-1.7-.8-2-.9-.3-.1-.5-.1-.7.1-.2.3-.8.9-.9 1.1-.2.2-.3.2-.6.1-.3-.1-1.2-.5-2.4-1.5-.9-.8-1.5-1.8-1.6-2.1-.2-.3 0-.5.1-.6l.4-.5c.2-.2.2-.3.3-.5.1-.2 0-.4 0-.5l-.9-2.2c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.5.1-.8.4-.3.3-1 1-1 2.5s1.1 2.9 1.2 3.1c.1.2 2.1 3.2 5.1 4.5.7.3 1.3.5 1.7.6.7.2 1.4.2 1.9.1.6-.1 1.7-.7 2-1.4.2-.7.2-1.2.2-1.4-.1-.1-.3-.2-.6-.3zM12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2zm0 18.2c-1.5 0-3-.4-4.3-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2z"/></svg>
    </a>
    <nav class="md:hidden fixed bottom-0 inset-x-0 z-40 bg-white/95 backdrop-blur border-t border-ink-200 grid grid-cols-5 text-[10px] font-bold text-ink-600">
      <a href="/" class="flex flex-col items-center py-2"><span class="material-symbols-outlined">home</span>Accueil</a>
      <a href="/boutique" class="flex flex-col items-center py-2"><span class="material-symbols-outlined">grid_view</span>Boutique</a>
      <a href="/reparation" class="flex flex-col items-center py-2 text-bolt-700"><span class="material-symbols-outlined icon-fill">build</span>Réparer</a>
      <a href="/panier" class="flex flex-col items-center py-2 relative"><span class="material-symbols-outlined">shopping_cart</span>Panier<span data-cart-count class="absolute top-1 left-1/2 ml-1.5 bg-bolt text-ink text-[9px] rounded-full min-w-[16px] h-4 px-1 grid place-items-center">0</span></a>
      <a href="/commande" class="flex flex-col items-center py-2"><span class="material-symbols-outlined">package_2</span>Suivi</a>
    </nav>`;
    FAB.updateCartBadges();
  };

  // ---------- Carte produit ----------
  const BADGE_STYLE = {
    nouveau: ['NOUVEAU', 'bg-cobalt text-white'],
    top_deal: ['TOP DEAL', 'bg-bolt text-ink'],
    bestseller: ['BESTSELLER', 'bg-ink text-bolt'],
    promo: ['PROMO', 'bg-bolt text-ink'],
    precommande: ['PRÉCOMMANDE', 'bg-ink text-white'],
  };
  FAB.badge = (b) => (BADGE_STYLE[b] ? `<span class="${BADGE_STYLE[b][1]} text-[10px] font-extrabold tracking-wider px-1.5 py-0.5 rounded-sm">${BADGE_STYLE[b][0]}</span>` : '');
  FAB.stars = (r = 5) => {
    let h = '';
    for (let i = 1; i <= 5; i++) h += `<span class="material-symbols-outlined icon-fill text-[14px] ${i <= Math.round(r) ? 'text-bolt' : 'text-ink-200'}">star</span>`;
    return `<span class="flex items-center">${h}<span class="text-[11px] text-ink-500 ml-1 font-semibold">${Number(r).toFixed(1)}</span></span>`;
  };
  FAB.productCard = (p) => {
    const d = FAB.discount(p);
    const url = `/produit/${encodeURIComponent(p.slug)}`;
    const out = p.stock <= 0;
    const caps = p.variants || [];
    return `<article class="product-card bg-white border border-ink-200 rounded-lg overflow-hidden flex flex-col">
      <a href="${url}" class="relative block aspect-square bg-white p-4 overflow-hidden">
        <div class="absolute top-2 left-2 z-10 flex flex-col items-start gap-1">
          ${p.flash ? '<span class="bg-bolt text-ink text-[10px] font-extrabold px-1.5 py-0.5 rounded-sm flex items-center gap-0.5"><span class="material-symbols-outlined icon-fill text-[12px]">bolt</span>FLASH</span>' : ''}
          ${d ? `<span class="bg-ink text-bolt text-[11px] font-extrabold px-1.5 py-0.5 rounded-sm">-${d}%</span>` : ''}
          ${FAB.badge(p.badge)}
        </div>
        ${out ? '<span class="absolute inset-x-0 bottom-0 z-10 bg-ink/80 text-white text-center text-xs font-bold py-1">Rupture de stock</span>' : ''}
        ${FAB.img(p.images && p.images[0], p.name, 'product-img w-full h-full object-contain')}
      </a>
      <div class="p-3 flex flex-col flex-1">
        ${FAB.stars(p.rating || 5)}
        <a href="${url}" class="mt-1.5 text-[14px] font-semibold leading-snug line-clamp-2 min-h-[2.6em] hover:text-cobalt">${FAB.esc(p.name)}</a>
        ${caps.length ? `<span class="text-[11px] font-bold text-cobalt mt-1 truncate">${FAB.esc(caps.map((v) => v.label.replace(' Go + ', '/')).join(' · '))}</span>`
          : p.sku ? `<span class="text-[10px] font-bold tracking-wider text-ink-400 mt-1 uppercase truncate">Réf : ${FAB.esc(p.sku)}</span>` : ''}
        <div class="mt-auto pt-2">
          ${d ? `<div class="text-[12px] text-ink-400 line-through font-medium">${FAB.fmt(p.old_price)}</div>` : '<div class="h-[18px]"></div>'}
          <div class="text-[17px] font-extrabold text-ink tracking-tight">${caps.length > 1 ? '<span class="text-[11px] font-bold text-ink-500 mr-1">Dès</span>' : ''}${FAB.fmt(p.price)}</div>
          <button data-add="${p.id}" ${out ? 'disabled' : ''} class="btn-press mt-2.5 w-full h-9 rounded-md bg-cobalt hover:bg-cobalt-700 disabled:bg-ink-200 disabled:text-ink-400 text-white text-[12px] font-extrabold tracking-wide flex items-center justify-center gap-1.5">
            <span class="material-symbols-outlined text-[18px]">add_shopping_cart</span>${out ? 'INDISPONIBLE' : 'AJOUTER'}</button>
        </div>
      </div>
    </article>`;
  };
  FAB.skeletonCards = (n = 6) => Array.from({ length: n }, () => `<div class="bg-white border border-ink-200 rounded-lg p-3"><div class="skeleton aspect-square rounded"></div><div class="skeleton h-3 mt-3 rounded w-2/3"></div><div class="skeleton h-3 mt-2 rounded"></div><div class="skeleton h-8 mt-4 rounded"></div></div>`).join('');

  // Délégation : bouton « Ajouter » sur toutes les cartes
  FAB.productsById = new Map();
  FAB.registerProducts = (list) => list.forEach((p) => FAB.productsById.set(String(p.id), p));
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-add]');
    if (!btn) return;
    const p = FAB.productsById.get(btn.dataset.add);
    if (!p) return;
    const caps = p.variants || [];
    // Plusieurs capacités : le client choisit sur la fiche produit
    if (caps.length > 1) { location.href = `/produit/${encodeURIComponent(p.slug)}`; return; }
    FAB.cart.add(p, 1, '', caps[0] ? caps[0].label : '');
    FAB.toast(`« ${p.name.slice(0, 40)} » ajouté au panier`);
    btn.classList.add('bg-bolt', 'text-ink');
    setTimeout(() => btn.classList.remove('bg-bolt', 'text-ink'), 600);
  });

  FAB.init = (active) => {
    FAB.renderHeader(active);
    FAB.renderFooter();
    FAB.settings().then((s) => { if (window.FABSnow) window.FABSnow.start(s.snow_mode); });
  };
})();

// ---------- Application installable (PWA) ----------
// Le service worker est servi à côté du manifeste de la page (boutique, Super CRM, vente, atelier, admin).
(function () {
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  const link = document.querySelector('link[rel="manifest"]');
  if (!link) return;
  const sw = new URL('sw.js', link.href);
  window.addEventListener('load', () => { navigator.serviceWorker.register(sw.pathname, { scope: sw.pathname.replace(/sw\.js$/, '') }).catch(() => {}); });
})();
window.FABInstall = (function () {
  let deferred = null;
  const listeners = [];
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e; listeners.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f()); });
  const ua = navigator.userAgent;
  return {
    installed: () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
    canPrompt: () => !!deferred,
    ios: /iphone|ipad|ipod/i.test(ua) || (/macintosh/i.test(ua) && navigator.maxTouchPoints > 1),
    android: /android/i.test(ua),
    onChange: (f) => listeners.push(f),
    async prompt() { if (!deferred) return false; deferred.prompt(); const r = await deferred.userChoice.catch(() => ({})); deferred = null; return r.outcome === 'accepted'; },
  };
})();
