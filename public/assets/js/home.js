(async function () {
  const { esc, fmt, api, productCard, registerProducts, skeletonCards } = FAB;
  FAB.init('');

  // Compte à rebours jusqu'à minuit (fin de la vente flash du jour)
  const tick = () => {
    const now = new Date();
    const end = new Date(now); end.setHours(24, 0, 0, 0);
    const t = Math.max(0, end - now) / 1000;
    const h = String(Math.floor(t / 3600)).padStart(2, '0');
    const m = String(Math.floor((t % 3600) / 60)).padStart(2, '0');
    const s = String(Math.floor(t % 60)).padStart(2, '0');
    document.getElementById('hero-countdown').textContent = `${h}h : ${m}m : ${s}s`;
    document.getElementById('deal-countdown').textContent = `${h}:${m}:${s}`;
  };
  tick(); setInterval(tick, 1000);

  ['deals', 'news'].forEach((id) => (document.getElementById(id).innerHTML = skeletonCards(id === 'deals' ? 6 : 5)));

  const [settings, cats, deals, news, phones, iot] = await Promise.all([
    FAB.settings(),
    FAB.categories(),
    api('/api/products?featured=1&limit=12').catch(() => []),
    api('/api/products?is_new=1&sort=recent&limit=10').catch(() => []),
    api('/api/products?category=smartphones&limit=3').catch(() => []),
    api('/api/products?category=objets-connectes&limit=3').catch(() => []),
  ]);
  registerProducts([...deals, ...news, ...phones, ...iot]);

  // Réglages
  document.querySelectorAll('[data-phone]').forEach((el) => (el.textContent = (settings.phone || '').split('/')[0].trim()));
  document.querySelectorAll('[data-call]').forEach((el) => (el.href = `tel:${(settings.phone || '').split('/')[0].replace(/\s/g, '')}`));
  document.querySelectorAll('[data-threshold]').forEach((el) => (el.textContent = settings.deposit_threshold ?? 10));
  if (settings.banner_image) document.getElementById('banner-img').src = settings.banner_image;

  // Rayons + catégories
  document.getElementById('rayons').innerHTML = cats.map((c) => `
    <li><a href="/boutique?category=${esc(c.slug)}" class="flex items-center gap-3 px-4 py-2.5 hover:bg-cobalt-50 hover:text-cobalt group">
      <span class="material-symbols-outlined text-[20px] text-ink-500 group-hover:text-cobalt">${esc(c.icon || 'category')}</span>
      <span class="flex-1 font-medium">${esc(c.name)}</span><span class="material-symbols-outlined text-base text-ink-300">chevron_right</span></a></li>`).join('');

  document.getElementById('cat-grid').innerHTML = cats.slice(0, 8).map((c) => `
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
    <a href="/produit?slug=${encodeURIComponent(p.slug)}" class="border border-ink-200 rounded-lg p-3 hover:border-cobalt hover:shadow-card transition block">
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
  const top = deals.slice().sort((a, b) => b.price - a.price)[0];
  if (top) {
    const card = document.getElementById('hero-deal');
    card.href = `/produit?slug=${encodeURIComponent(top.slug)}`;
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
