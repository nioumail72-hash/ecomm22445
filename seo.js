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
  html = html.replace(/<title>[\s\S]*?<\/title>/, `<title>${esc(meta.title)}</title>`);
  html = html.replace(/\s*<meta name="description"[^>]*>/, '');
  html = html.replace('</title>', `</title>\n  ${tags}`);
  if (meta.body) for (const [marker, content] of meta.body) html = html.replace(marker, content);
  return html;
}

// Données structurées de la boutique (page d'accueil, réparation)
function storeLd(base, s) {
  const phone = String(s.phone || '').split('/')[0].trim();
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

module.exports = { render, storeLd, cut, plain, abs, fmtPrice, esc };
