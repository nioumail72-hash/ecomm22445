(async function () {
  const { esc, fmt, api, productCard, registerProducts, skeletonCards } = FAB;
  FAB.init('');

  // Compte à rebours jusqu'à minuit (fin de la vente flash du jour)
  ['deals', 'news'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el.children.length) el.innerHTML = skeletonCards(id === 'deals' ? 6 : 5); // déjà rempli par le serveur sinon
  });

  const [settings, cats, deals, news, phones, iot] = await Promise.all([
    FAB.settings(),
    FAB.categories(),
    api('/api/products?flash=1&limit=12').catch(() => []),
    api('/api/products?is_new=1&sort=recent&limit=10').catch(() => []),
    api('/api/products?category=smartphones&limit=3').catch(() => []),
    api('/api/products?category=objets-connectes&limit=3').catch(() => []),
  ]);
  // Affichage par prix croissant (les nouveautés restent les plus récentes, triées par prix)
  news.splice(5); news.sort((a, b) => a.price - b.price);
  registerProducts([...deals, ...news, ...phones, ...iot]);

  // Réglages
  document.querySelectorAll('[data-phone]').forEach((el) => (el.textContent = (settings.phone || '').split('/')[0].trim()));
  document.querySelectorAll('[data-call]').forEach((el) => (el.href = `tel:${(settings.phone || '').split('/')[0].replace(/\s/g, '')}`));
  document.querySelectorAll('[data-threshold]').forEach((el) => (el.textContent = settings.deposit_threshold ?? 10));
  document.querySelectorAll('[data-inst-pct]').forEach((el) => (el.textContent = settings.installment_percent ?? 30));

  // Vente flash : compte à rebours jusqu'à la date de fin choisie dans l'admin
  const flash = settings.flash || {};
  if (flash.live && flash.end) {
    document.getElementById('hero-flash').classList.remove('hidden');
    document.getElementById('hero-perks').classList.add('hidden');
    document.getElementById('flash-title').textContent = flash.title || 'Vente flash';
    const end = new Date(flash.end + ':00Z');
    const tick = () => {
      const t = Math.max(0, end - new Date()) / 1000;
      const d = Math.floor(t / 86400);
      const h = String(Math.floor((t % 86400) / 3600)).padStart(2, '0');
      const m = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
      const sec = String(Math.floor(t % 60)).padStart(2, '0');
      document.getElementById('hero-countdown').textContent = `${d ? d + 'j ' : ''}${h}h : ${m}m : ${sec}s`;
      document.getElementById('deal-countdown').textContent = `${d ? d + 'j ' : ''}${h}:${m}:${sec}`;
    };
    tick(); setInterval(tick, 1000);
  }

  // Rayons + catégories
  document.getElementById('rayons').innerHTML = cats.filter((c) => !c.parent_id).map((c) => `
    <li><a href="/boutique?category=${esc(c.slug)}" class="flex items-center gap-3 px-4 py-2.5 hover:bg-cobalt-50 hover:text-cobalt group">
      <span class="material-symbols-outlined text-[20px] text-ink-500 group-hover:text-cobalt">${esc(c.icon || 'category')}</span>
      <span class="flex-1 font-medium">${esc(c.name)}</span><span class="material-symbols-outlined text-base text-ink-300">chevron_right</span></a></li>`).join('');

  document.getElementById('cat-grid').innerHTML = cats.filter((c) => !c.parent_id).slice(0, 8).map((c) => `
    <a href="/boutique?category=${esc(c.slug)}" class="shrink-0 w-[118px] lg:w-auto bg-white border border-ink-200 rounded-lg p-3 text-center hover:border-cobalt hover:shadow-card transition group">
      <div class="aspect-square rounded-md bg-ink-50 grid place-items-center overflow-hidden">
        ${c.image ? FAB.img(c.image, c.name, 'w-full h-full object-contain group-hover:scale-105 transition') : `<span class="material-symbols-outlined text-4xl text-cobalt">${esc(c.icon || 'category')}</span>`}
      </div>
      <div class="mt-2 text-[13px] font-bold leading-tight line-clamp-2">${esc(c.name)}</div>
      <div class="text-[11px] text-ink-500">${c.product_count} produit${c.product_count > 1 ? 's' : ''}</div>
    </a>`).join('');

  // Les sections sans produit sont masquées (ex. catalogue en cours de remplissage)
  const show = (id, on) => document.getElementById(id).classList.toggle('hidden', !on);
  document.getElementById('deals').innerHTML = deals.slice(0, 6).map(productCard).join('');
  document.getElementById('news').innerHTML = news.slice(0, 5).map(productCard).join('');
  show('deals-wrap', deals.length > 0);
  show('news-wrap', news.length > 0);

  const mini = (p) => `
    <a href="/produit/${encodeURIComponent(p.slug)}" class="border border-ink-200 rounded-lg p-3 hover:border-cobalt hover:shadow-card transition block">
      <div class="aspect-square">${FAB.img(p.images[0], p.name, 'w-full h-full object-contain')}</div>
      <div class="text-[13px] font-semibold mt-2 line-clamp-2 min-h-[2.5em]">${esc(p.name)}</div>
      <div class="font-extrabold mt-1">${fmt(p.price)}</div>
      ${FAB.discount(p) ? `<div class="text-[11px] text-ink-400 line-through">${fmt(p.old_price)}</div>` : ''}
    </a>`;
  document.getElementById('sec-phones').innerHTML = phones.map(mini).join('');
  document.getElementById('sec-iot').innerHTML = iot.map(mini).join('');
  show('box-phones', phones.length > 0);
  show('box-iot', iot.length > 0);
  show('cats-wrap', phones.length + iot.length > 0);
  document.getElementById('cats-wrap').classList.toggle('lg:grid-cols-2', phones.length > 0 && iot.length > 0);

  // Carte « deal du jour » à droite du hero
  // Bannière animée + carte « À la une » : produits cochés « À la une » dans l'admin
  const featured = await api('/api/products?featured=1&instock=1&limit=8').catch(() => []);
  registerProducts(featured);
  initSlider(featured.filter((p) => p.images && p.images[0]));
  const top = featured[0] || deals[0];
  if (top) {
    const card = document.getElementById('hero-deal');
    card.href = `/produit/${encodeURIComponent(top.slug)}`;
    card.querySelector('[data-name]').textContent = top.name;
    card.querySelector('[data-price]').textContent = fmt(top.price);
    const img = card.querySelector('[data-img]');
    img.src = top.images[0] || FAB.placeholder;
    img.alt = top.name;
    img.onerror = () => (img.src = FAB.placeholder);
  } else {
    // Pas encore de deal : carte de présentation sans image
    const card = document.getElementById('hero-deal');
    card.href = '/boutique';
    card.querySelector('[data-img]').remove();
    card.querySelector('[data-name]').textContent = 'Smartphones, tablettes & objets connectés';
    card.querySelector('[data-price]').textContent = 'Découvrir la boutique';
  }
})();


// ---------- Bannière animée « À la une » ----------
function initSlider(items) {
  const wrap = document.getElementById('promo-slider');
  if (!items.length) return;
  wrap.classList.remove('hidden');
  const { esc, fmt } = FAB;
  const DURATION = 5500;
  // Deux points forts : puces « Points forts » de la description, sinon caractéristiques clés
  const highlights = (p) => {
    const bullets = (p.description || '').split('\n').filter((l) => l.trim().startsWith('•')).map((l) => l.replace('•', '').trim());
    if (bullets.length) return bullets.slice(0, 2);
    const specs = (p.specs || '').split('\n');
    const pick = (re) => { const l = specs.find((x) => re.test(x)); return l ? l.split(':').slice(1).join(':').trim() : ''; };
    return [pick(/batterie/i), pick(/(caméra|appareil photo)/i), pick(/(écran|taille)/i)].filter(Boolean).slice(0, 2);
  };
  const confetti = () => Array.from({ length: 14 }, (_, i) => {
    const colors = ['#FBA92B', '#3B82F6', '#FFFFFF', '#FCB94D'];
    return `<span class="confetti" style="left:${(i * 37) % 100}%;background:${colors[i % 4]};animation-duration:${4 + (i % 5)}s;animation-delay:-${(i * 0.7) % 5}s;transform:rotate(${i * 25}deg)"></span>`;
  }).join('');
  const stage = document.getElementById('promo-stage');
  stage.innerHTML = items.map((p, i) => {
    const caps = p.variants || [];
    const cap = caps.length ? caps[0].label : '';
    const brand = (p.brand || '').toUpperCase();
    return `<a href="/produit/${encodeURIComponent(p.slug)}" class="slide ${i ? '' : 'on'} grid grid-rows-[210px_1fr] md:grid-rows-1 md:grid-cols-[1.1fr_1fr] md:items-center" data-i="${i}">
      <div class="absolute inset-0 overflow-hidden pointer-events-none">${confetti()}</div>
      <div class="relative z-10 px-6 pt-2 md:pl-14 md:pt-0 order-2 md:order-1 pb-16 md:pb-0">
        <div class="anim s-brand flex items-center gap-2"><span class="bg-bolt text-ink text-[10px] font-extrabold tracking-wider px-2 py-0.5 rounded-sm">À LA UNE</span>${p.flash ? '<span class="bg-white text-ink text-[10px] font-extrabold px-2 py-0.5 rounded-sm">VENTE FLASH</span>' : ''}</div>
        <div class="anim s-brand mt-3 text-xl md:text-2xl font-extrabold tracking-[.3em] text-white/90">${esc(brand)}</div>
        <div class="anim s-name text-2xl md:text-[40px] font-extrabold leading-tight">${esc(p.name.replace(new RegExp('^' + (p.brand || '') + '\\s*', 'i'), ''))}${cap ? `<span class="block text-lg md:text-2xl text-bolt">${esc(cap)}</span>` : ''}</div>
        <div class="anim s-specs mt-2 text-sm md:text-lg font-semibold text-white/85">${highlights(p).map(esc).join(' <span class="text-bolt">|</span> ')}</div>
        <div class="anim s-price mt-4 inline-flex items-baseline gap-2 bg-bolt text-ink rounded-lg px-4 py-2 shadow-[0_0_0_3px_#0B0B0F,0_0_0_5px_#FBA92B]">
          ${caps.length > 1 ? '<span class="text-xs font-extrabold">DÈS</span>' : ''}<span class="text-2xl md:text-3xl font-extrabold tracking-tight">${fmt(p.price).replace(' CFA', '')}</span><span class="text-xs font-extrabold">FCFA</span>
          ${p.old_price && p.old_price > p.price ? `<span class="text-xs line-through opacity-60">${fmt(p.old_price)}</span>` : ''}
        </div>
      </div>
      <div class="relative h-full order-1 md:order-2">
        <div class="podium"></div>
        <img class="anim s-img absolute inset-x-0 mx-auto bottom-[16%] h-[78%] w-auto max-w-[90%] object-contain drop-shadow-[0_30px_30px_rgba(0,0,0,.55)]" src="${esc(p.images[0])}" alt="${esc(p.name)}">
        <svg class="anim s-bolt absolute bottom-[10%] left-[18%] w-10 md:w-14" viewBox="680 110 480 1030"><path d="M1029 122 941 525 1144 512 806 1129 894 726 692 739Z" fill="#FBA92B"/></svg>
      </div>
      <span class="anim s-cta absolute z-10 right-4 bottom-4 md:right-8 md:bottom-6 bg-white text-ink text-xs md:text-sm font-extrabold rounded-md px-4 py-2">DÉCOUVRIR ›</span>
      <span class="bar" style="animation-duration:${DURATION}ms"></span>
    </a>`;
  }).join('');
  const slides = [...stage.children];
  const dots = document.getElementById('promo-dots');
  dots.innerHTML = slides.map((_, i) => `<button data-d="${i}" class="h-2 rounded-full transition-all ${i ? 'w-2 bg-white/40' : 'w-6 bg-bolt'}" aria-label="Produit ${i + 1}"></button>`).join('');
  let cur = 0, timer;
  const show = (n) => {
    cur = (n + slides.length) % slides.length;
    slides.forEach((s, i) => { s.classList.remove('on'); if (i === cur) { void s.offsetWidth; s.classList.add('on'); } });
    [...dots.children].forEach((d, i) => { d.className = `h-2 rounded-full transition-all ${i === cur ? 'w-6 bg-bolt' : 'w-2 bg-white/40'}`; });
    clearTimeout(timer); timer = setTimeout(() => show(cur + 1), DURATION);
  };
  dots.addEventListener('click', (e) => { const b = e.target.closest('[data-d]'); if (b) show(+b.dataset.d); });
  document.getElementById('promo-prev').addEventListener('click', () => show(cur - 1));
  document.getElementById('promo-next').addEventListener('click', () => show(cur + 1));
  const hide = slides.length < 2;
  ['promo-prev', 'promo-next', 'promo-dots'].forEach((id) => document.getElementById(id).classList.toggle('hidden', hide));
  // Glisser du doigt sur mobile
  let x0 = null;
  stage.addEventListener('touchstart', (e) => (x0 = e.touches[0].clientX), { passive: true });
  stage.addEventListener('touchend', (e) => { if (x0 === null) return; const dx = e.changedTouches[0].clientX - x0; if (Math.abs(dx) > 40) show(cur + (dx < 0 ? 1 : -1)); x0 = null; });
  show(0);
}
