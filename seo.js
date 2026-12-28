/**
 * Référencement (SEO) : balises title / description / canonical / Open Graph / Twitter,
 * données structurées schema.org (JSON-LD), robots.txt et sitemap.xml.
 * Les pages restent des fichiers HTML statiques : les balises sont injectées à l'envoi.
 */
const fs = require('fs');
const path = require('path');

const PUB = path.join(__dirname, 'public');
const cache = new Map();
const readPage = (name) => {
  if (!cache.has(name) || process.env.NODE_ENV === 'development') cache.set(name, fs.readFileSync(path.join(PUB, name), 'utf8'));
  return cache.get(name);
};

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const plain = (s) => String(s || '').replace(/\s+/g, ' ').trim();
const cut = (s, n = 158) => { const t = plain(s); return t.length <= n ? t : t.slice(0, n - 1).replace(/\s+\S*$/, '') + '…'; };
const abs = (base, u) => (!u ? '' : /^https?:\/\//.test(u) ? u : `${base}${u.startsWith('/') ? '' : '/'}${u}`);
const fmtPrice = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/\u202f|\u00a0/g, ' ')} FCFA`;
// Empêche la fermeture prématurée de la balise <script> dans le JSON-LD
const ld = (obj) => `<script type="application/ld+json">${JSON.stringify(obj).replace(/</g, '\\u003c')}</script>`;

/**
 * meta : { title, description, canonical, image, type, robots, jsonld: [], bodyHtml: {selector, html} }
 */
function render(file, base, meta, settings) {
  let html = readPage(file);
  const store = settings.store_name || "FAB – Frarence's All Biz";
  const image = abs(base, meta.image || '/assets/img/og-fab.jpg');
  const tags = [
    `<meta name="description" content="${esc(meta.description)}">`,
    `<meta name="robots" content="${meta.robots || 'index, follow, max-image-preview:large'}">`,
    meta.canonical ? `<link rel="canonical" href="${esc(meta.canonical)}">` : '',
    '<meta property="og:locale" content="fr_FR">',
    `<meta property="og:site_name" content="${esc(store)}">`,
    `<meta property="og:type" content="${meta.type || 'website'}">`,
    `<meta property="og:title" content="${esc(meta.title)}">`,
    `<meta property="og:description" content="${esc(meta.description)}">`,
    meta.canonical ? `<meta property="og:url" content="${esc(meta.canonical)}">` : '',
    `<meta property="og:image" content="${esc(image)}">`,
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${esc(meta.title)}">`,
    `<meta name="twitter:description" content="${esc(meta.description)}">`,
    `<meta name="twitter:image" content="${esc(image)}">`,
    '<meta name="geo.region" content="CI-AB"><meta name="geo.placename" content="Abidjan">',
    ...(meta.extraHead || []),
    ...(meta.jsonld || []).map(ld),
  ].filter(Boolean).join('\n  ');
  // Remplacements par fonction : un « $ » dans un nom de produit ne doit pas être interprété
  html = html.replace(/<title>[\s\S]*?<\/title>/, () => `<title>${esc(meta.title)}</title>`);
  html = html.replace(/\s*<meta name="description"[^>]*>/, '');
  html = html.replace('</title>', () => `</title>\n  ${tags}`);
  if (meta.body) for (const [marker, content] of meta.body) html = html.replace(marker, typeof content === 'function' ? content : () => content);
  return html;
}

// Données structurées de la boutique (page d'accueil, réparation)
function storeLd(base, s) {
  const digits = String(s.phone || '').split('/')[0].replace(/\D/g, '');
  const phone = /^0\d{9}$/.test(digits) ? `+225${digits}` : digits && `+${digits.replace(/^00/, '')}`; // format international
  return {
    '@context': 'https://schema.org',
    '@type': 'ElectronicsStore',
    '@id': `${base}/#boutique`,
    name: s.store_name || "FAB – Frarence's All Biz",
    alternateName: 'FAB',
    url: `${base}/`,
    logo: `${base}/assets/img/logo-fab.webp`,
    image: `${base}/assets/img/og-fab.jpg`,
    description: 'Smartphones Xiaomi, Redmi et POCO, tablettes, TV, objets connectés et réparation de smartphones à Abidjan.',
    telephone: phone || undefined,
    email: s.email || undefined,
    priceRange: 'FCFA',
    currenciesAccepted: 'XOF',
    paymentAccepted: 'Espèces, Wave',
    address: { '@type': 'PostalAddress', streetAddress: s.address || 'Treichville – Gare de Bassam, centre commercial Koubessi', addressLocality: 'Abidjan', addressRegion: 'Abidjan', addressCountry: 'CI' },
    areaServed: { '@type': 'City', name: 'Abidjan' },
    sameAs: s.whatsapp ? [`https://wa.me/${String(s.whatsapp).replace(/\D/g, '')}`] : undefined,
  };
}

// ---------- Contenu des pages envoyé par le serveur ----------
// Google (et le client sur une connexion lente) voit les produits sans attendre le JavaScript.
// Ensuite, app.js / home.js remplacent ces blocs par les versions interactives (mêmes dimensions).
const fmtCfa = (n) => fmtPrice(n).replace('FCFA', 'CFA');
const productUrl = (p) => `/produit/${encodeURIComponent(p.slug)}`;
const catUrl = (c) => `/boutique?category=${encodeURIComponent(c.slug)}`;
const picture = (p, cls) => (p.images && p.images[0] ? `<img src="${esc(p.images[0])}" alt="${esc(p.name)}" class="${cls}" loading="lazy">` : '');
const fromTxt = (p) => ((p.variants || []).length > 1 ? '<span class="text-[11px] font-bold text-ink-500 mr-1">Dès</span>' : '');

function card(p) {
  const caps = (p.variants || []).map((v) => v.label.replace(' Go + ', '/')).join(' · ');
  const old = p.old_price && p.old_price > p.price;
  return `<article class="product-card bg-white border border-ink-200 rounded-lg overflow-hidden flex flex-col">
      <a href="${productUrl(p)}" class="relative block aspect-square bg-white p-4 overflow-hidden">${picture(p, 'product-img w-full h-full object-contain')}</a>
      <div class="p-3 flex flex-col flex-1">
        <a href="${productUrl(p)}" class="text-[14px] font-semibold leading-snug line-clamp-2 min-h-[2.6em] hover:text-cobalt">${esc(p.name)}</a>
        ${caps ? `<span class="text-[11px] font-bold text-cobalt mt-1 truncate">${esc(caps)}</span>` : p.sku ? `<span class="text-[10px] font-bold tracking-wider text-ink-400 mt-1 uppercase truncate">Réf : ${esc(p.sku)}</span>` : ''}
        <div class="mt-auto pt-2">
          ${old ? `<div class="text-[12px] text-ink-400 line-through font-medium">${fmtCfa(p.old_price)}</div>` : '<div class="h-[18px]"></div>'}
          <div class="text-[17px] font-extrabold text-ink tracking-tight">${fromTxt(p)}${fmtCfa(p.price)}</div>
          <a href="${productUrl(p)}" class="btn-press mt-2.5 w-full h-9 rounded-md ${p.stock > 0 ? 'bg-cobalt hover:bg-cobalt-700 text-white' : 'bg-ink-200 text-ink-400'} text-[12px] font-extrabold tracking-wide flex items-center justify-center gap-1.5">${p.stock > 0 ? 'VOIR LE PRODUIT' : 'INDISPONIBLE'}</a>
        </div>
      </div>
    </article>`;
}

const mini = (p) => `<a href="${productUrl(p)}" class="border border-ink-200 rounded-lg p-3 hover:border-cobalt hover:shadow-card transition block">
      <div class="aspect-square">${picture(p, 'w-full h-full object-contain')}</div>
      <div class="text-[13px] font-semibold mt-2 line-clamp-2 min-h-[2.5em]">${esc(p.name)}</div>
      <div class="font-extrabold mt-1">${fmtCfa(p.price)}</div>
    </a>`;

const rayon = (c) => `<li><a href="${catUrl(c)}" class="flex items-center gap-3 px-4 py-2.5 hover:bg-cobalt-50 hover:text-cobalt group"><span class="flex-1 font-medium">${esc(c.name)}</span></a></li>`;
const filterCat = (c, current) => `<a href="${catUrl(c)}" class="flex justify-between px-2 py-1.5 rounded ${c.slug === current ? 'bg-cobalt-50 text-cobalt font-bold' : 'hover:bg-ink-50'}"><span>${esc(c.name)}</span><span class="text-ink-400 text-xs">${c.product_count}</span></a>`;

// Description complète + fiche technique d'un produit
function details(p) {
  const specs = String(p.specs || '').split('\n').map((l) => l.trim()).filter((l) => l && !/^(Couleurs|Capacités) disponibles\s*:/i.test(l))
    .map((l) => { const i = l.indexOf(':'); return i > 0 ? [l.slice(0, i).trim(), l.slice(i + 1).trim()] : ['', l]; });
  return `<div class="grid lg:grid-cols-[minmax(0,1fr)_minmax(0,460px)] gap-6 items-start">
        <div class="bg-white border border-ink-200 rounded-xl p-5 md:p-6"><h2 class="font-extrabold text-lg mb-3">Description</h2><div class="text-[15px] leading-relaxed text-ink-700 whitespace-pre-line">${esc(p.description || 'Aucune description.')}</div></div>
        ${specs.length ? `<div class="bg-white border border-ink-200 rounded-xl p-5 md:p-6"><h2 class="font-extrabold text-lg mb-3">Caractéristiques</h2><dl class="text-sm divide-y divide-ink-100">${specs.map(([k, v]) => `<div class="flex justify-between gap-4 py-2 min-w-0"><dt class="text-ink-500 shrink-0 max-w-[45%]">${esc(k)}</dt><dd class="font-semibold text-right min-w-0 [overflow-wrap:anywhere]">${esc(v)}</dd></div>`).join('')}</dl></div>` : ''}
      </div>`;
}

module.exports = { render, storeLd, cut, plain, abs, fmtPrice, esc, card, mini, rayon, filterCat, details, catUrl };
