/* Listes de prix des fournisseurs (photos reçues sur WhatsApp) : Claude lit l'image, on rapproche
   chaque ligne des produits du catalogue, puis la patronne choisit quoi mettre à jour.
   Variable Railway requise : ANTHROPIC_API_KEY. */
const multer = require('multer');
const Anthropic = require('@anthropic-ai/sdk').default || require('@anthropic-ai/sdk');
const { readXlsx } = require('./xlsx-lite');
const { readXls } = require('./xls-lite');

const MODEL = 'claude-opus-5-5';
const IMG_TYPES = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1, 'image/gif': 1 };
// 5 photos maximum, 5 Mo chacune (limite de l'API pour une image)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 5 } }).array('images', 5);
// Sans clé : fichier Excel (.xlsx / .xls) ou CSV, 5 Mo maximum
const uploadFile = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } }).single('file');

const SYSTEM = `Tu lis des listes de prix envoyées par des fournisseurs de téléphones et d'accessoires à une boutique d'Abidjan (Côte d'Ivoire).
Les listes sont souvent des captures WhatsApp, des photos d'affiches ou de tableaux, parfois manuscrites ; les prix sont en francs CFA.
Extrais chaque article avec son prix, ligne par ligne, sans rien inventer :
- brand : la marque (Samsung, Apple, Tecno, Infinix, Itel, Redmi, Xiaomi, Oppo, Vivo, Huawei, Honor…). Si la marque n'est écrite que dans un titre de section, applique-la aux lignes de la section. « iPhone » → Apple.
- model : le modèle sans la marque ni la mémoire (ex. « Galaxy A15 », « iPhone 13 Pro Max », « Spark 20 »).
- variant : la mémoire normalisée « X Go + Y Go » (RAM + stockage) ou « Y Go » si une seule valeur ; chaîne vide si absente. Exemples : « 8/256 » → « 8 Go + 256 Go », « 128GB » → « 128 Go », « 1TB » → « 1 To ».
- price : le prix en FCFA, entier, sans séparateurs (« 145.000 », « 145 000 », « 145k » → 145000 ; « 1,2M » → 1200000). S'il y a plusieurs prix (gros / détail), prends le prix de gros et mentionne l'autre dans note.
- condition : « neuf », « occasion », « reconditionné » ou chaîne vide si non indiqué.
- available : false si l'article est marqué rupture / épuisé / barré, true s'il est marqué disponible, null si rien n'est indiqué.
- qty : la quantité disponible si elle est écrite, sinon null.
- note : couleur, version (ex. « eSIM », « US », « double SIM »), ou toute précision utile ; chaîne vide sinon.
Une ligne qui ne se lit pas avec certitude : mets-la quand même avec uncertain = true. N'ajoute aucun article qui n'est pas sur l'image.
supplier : le nom du fournisseur s'il apparaît, sinon chaîne vide.`;

const nul = (t) => ({ anyOf: [{ type: t }, { type: 'null' }] });
const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['supplier', 'items'],
  properties: {
    supplier: { type: 'string' },
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['brand', 'model', 'variant', 'price', 'condition', 'available', 'qty', 'note', 'uncertain'],
        properties: {
          brand: { type: 'string' }, model: { type: 'string' }, variant: { type: 'string' },
          price: nul('integer'), condition: { type: 'string' }, available: nul('boolean'), qty: nul('integer'),
          note: { type: 'string' }, uncertain: { type: 'boolean' },
        },
      },
    },
  },
};

// ---------- Rapprochement avec le catalogue ----------
const norm = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/\+/g, ' plus ').replace(/[^a-z0-9]+/g, ' ').trim();
const tokens = (s) => new Set(norm(s).split(' ').filter((t) => t && !['go', 'gb', 'to', 'tb', 'the', 'de', 'avec', 'galaxy'].includes(t)));
const nums = (s) => (String(s || '').match(/\d+/g) || []).map(Number).filter((n) => n > 0);
function score(a, b) {
  const A = tokens(a), B = tokens(b);
  if (!A.size || !B.size) return 0;
  let inter = 0; for (const t of A) if (B.has(t)) inter++;
  // Les chiffres du modèle (A15 vs A25, 13 vs 14) doivent concorder
  const na = [...A].filter((t) => /\d/.test(t)), nb = [...B].filter((t) => /\d/.test(t));
  if (na.length && nb.length && !na.some((t) => nb.includes(t))) return 0;
  return inter / Math.max(A.size, B.size);
}
function variantOf(p, v) {
  const want = nums(v);
  if (!want.length || !p.variants.length) return '';
  const hit = p.variants.find((x) => { const n = nums(x.label); return want.every((w) => n.includes(w)); })
    || p.variants.find((x) => nums(x.label).includes(want[want.length - 1]));
  return hit ? hit.label : '';
}


// ---------- Lecture d'un fichier Excel / CSV (sans clé API) ----------
const BRANDS = { apple: 'Apple', iphone: 'Apple', ipad: 'Apple', samsung: 'Samsung', galaxy: 'Samsung', tecno: 'Tecno', infinix: 'Infinix', itel: 'Itel',
  xiaomi: 'Xiaomi', redmi: 'Redmi', poco: 'Poco', oppo: 'Oppo', vivo: 'Vivo', realme: 'Realme', huawei: 'Huawei', honor: 'Honor', nokia: 'Nokia',
  google: 'Google', pixel: 'Google', motorola: 'Motorola', moto: 'Motorola', oneplus: 'OnePlus', zte: 'ZTE', alcatel: 'Alcatel', lenovo: 'Lenovo' };
const KEEP_IN_MODEL = { iphone: 1, ipad: 1, galaxy: 1, pixel: 1, redmi: 0, poco: 0 };

function parseCsv(text) {
  text = text.replace(/^﻿/, '');
  const first = text.split(/\r?\n/).find((l) => l.trim()) || '';
  const sep = [';', '\t', ',', '|'].map((c) => [c, first.split(c).length]).sort((a, b) => b[1] - a[1])[0][0];
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; continue; }
    if (ch === '"' && !cell) q = true;
    else if (ch === sep) { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') { if (ch === '\r' && text[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
    if (rows.length > 5000) break;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.map((r) => r.map((c) => (c.trim() === '' ? null : c.trim())));
}
function parseHtmlTable(html) { // « .xls » exportés par certains logiciels = page HTML
  const dec = (s) => s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (m, n) => String.fromCodePoint(+n)).trim();
  return [...html.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)].map((m) => [...m[1].matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) => dec(c[1]) || null));
}
function sheetsOf(file) {
  const name = String(file.originalname || '').toLowerCase(), buf = file.buffer;
  const isZip = buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50, isCfb = buf.length > 8 && buf.readUInt32LE(0) === 0xE011CFD0;
  if (isZip) return readXlsx(buf);
  if (isCfb) return readXls(buf);
  if (!/\.(csv|txt|xls|tsv)$/.test(name)) throw new Error('Format non accepté : envoyez un fichier Excel (.xlsx, .xls) ou CSV.');
  let text = buf.toString('utf8');
  if (text.includes('�')) text = buf.toString('latin1');
  if (/^\s*</.test(text) && /<table/i.test(text)) return [{ name: 'Feuille', rows: parseHtmlTable(text) }];
  return [{ name: 'Feuille', rows: parseCsv(text) }];
}

const HEAD = {
  model: /^(mod[eè]le?s?|models?|d[ée]signations?|articles?|produits?|t[ée]l[ée]phones?|appareils?|libell[ée]s?|noms?|items?|r[ée]f[ée]rences?|description)(?![a-z0-9])/i,
  brand: /^(marques?|brand|fabricant)(?![a-z0-9])/i,
  price: /^(prix|price|tarifs?|p\.?\s?u\.?|montant|co[uû]t|pv|pa|gros)(?![a-z0-9])/i,
  variant: /^(variantes?|capacit[ée]s?|stockage|m[ée]moires?|ram|rom|storage|go|gb|config)(?![a-z0-9])/i,
  qty: /^(qt[ée]s?|quantit[ée]s?|qty|stock|nombre|nb)(?![a-z0-9])/i,
  avail: /^(dispo|disponibilit[ée]|statut|status|[ée]tat stock)(?![a-z0-9])/i,
  cond: /^([ée]tat|condition|neuf\s*\/|grade)(?![a-z0-9])/i,
};
const PRICE_PREF = /gros|achat|revendeur|pa\b|fournisseur/i;
function parsePrice(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return v > 0 ? Math.round(v) : null;
  const s = String(v).toLowerCase().replace(/fcfa|cfa|f\b|xof|frs?/g, '').trim();
  const m = /(\d[\d\s.,']*)\s*(k|m)?\b/.exec(s);
  if (!m) return null;
  if (m[2]) { const n = parseFloat(m[1].replace(/\s/g, '').replace(',', '.')); return Number.isFinite(n) ? Math.round(n * (m[2] === 'k' ? 1e3 : 1e6)) : null; }
  const n = parseInt(m[1].replace(/[^\d]/g, ''), 10);
  return n > 0 ? n : null;
}
function splitVariant(text) {
  let s = String(text || ''), variant = '';
  const pair = /\b(\d{1,2})\s*(?:go|gb|g)?\s*[\/+]\s*(\d{2,4})\s*(?:go|gb|g)?\b/i.exec(s);
  if (pair) { variant = `${pair[1]} Go + ${pair[2]} Go`; s = s.replace(pair[0], ' '); }
  else {
    const one = /\b(\d{2,4}|1|2)\s*(go|gb|to|tb)\b/i.exec(s);
    if (one) { variant = `${one[1]} ${/t/i.test(one[2]) ? 'To' : 'Go'}`; s = s.replace(one[0], ' '); }
  }
  return { rest: s.replace(/\s*[-–,/]\s*$/, '').replace(/\s+/g, ' ').trim(), variant };
}
const normVariant = (v) => { if (v == null || v === '') return ''; if (typeof v === 'number') return `${v} Go`; const r = splitVariant(v); return r.variant || String(v).trim(); };
function splitBrand(model, knownBrands) {
  const words = String(model).trim().split(/\s+/), w = norm(words[0]);
  if (BRANDS[w]) return { brand: BRANDS[w], model: KEEP_IN_MODEL[w] ? words.join(' ') : words.slice(1).join(' ') || words.join(' ') };
  const kb = knownBrands.find((b) => norm(b) === w);
  if (kb) return { brand: kb, model: words.slice(1).join(' ') || words.join(' ') };
  return { brand: '', model: words.join(' ') };
}
const sectionBrand = (cells) => { // ligne-titre « SAMSUNG » / « Téléphones Tecno »
  const t = cells.filter((c) => c != null && String(c).trim()); if (t.length !== 1 || typeof t[0] !== 'string' || t[0].length > 40) return null;
  const hit = norm(t[0]).split(' ').find((w) => BRANDS[w]); return hit ? BRANDS[hit] : null;
};

const isText = (v) => typeof v === 'string' && /[a-z]{2,}/i.test(v.replace(/fcfa|cfa|xof|frs?\b|\bf\b/gi, ''));
function rowsToItems(rows, knownBrands) {
  rows = rows.filter((r) => r && r.some((c) => c != null && String(c).trim() !== ''));
  if (!rows.length) return [];
  const str_ = (c) => (c == null ? '' : String(c).trim());
  // En-tête : une ligne (parmi les 15 premières) avec une colonne « modèle » et une colonne « prix »
  let head = -1, col = {};
  for (let r = 0; r < Math.min(15, rows.length) && head < 0; r++) {
    const c = {}; const prices = [];
    rows[r].forEach((v, j) => {
      const t = str_(v); if (!t || typeof v === 'number') return;
      for (const k of Object.keys(HEAD)) if (c[k] == null && HEAD[k].test(t) && !(k === 'cond' && c.avail === j)) { if (k === 'price') prices.push([j, t]); else c[k] = j; break; }
    });
    if (prices.length) { c.price = (prices.find(([, t]) => PRICE_PREF.test(t)) || prices[0])[0]; c.other = prices.filter(([j]) => j !== c.price); }
    if (c.model != null && c.price != null) { head = r; col = c; }
  }
  if (head < 0) { // Pas d'en-tête : colonne de texte la plus remplie + colonne de prix (nombres ≥ 1000)
    const width = Math.max(...rows.map((r) => r.length));
    const txt = [], num = [];
    for (let j = 0; j < width; j++) {
      txt[j] = rows.filter((r) => isText(r[j])).length;
      num[j] = rows.filter((r) => !isText(r[j]) && (parsePrice(r[j]) || 0) >= 1000).length;
    }
    col.model = txt.indexOf(Math.max(...txt));
    const pj = num.map((n, j) => [n, j]).filter(([, j]) => j !== col.model).sort((a, b) => b[0] - a[0])[0];
    if (!pj || !pj[0] || txt[col.model] === 0) return [];
    col.price = pj[1];
  }
  // Prix écrits en milliers (« 285 » pour 285 000)
  const pv = rows.slice(head + 1).map((r) => parsePrice(r[col.price])).filter((n) => n != null).sort((a, b) => a - b);
  const median = pv.length ? pv[Math.floor(pv.length / 2)] : 0;
  const scale = (n) => (n == null ? { n } : median && median < 2000 ? { n: n * 1000 } : n < 1000 && median >= 10000 ? { n: n * 1000, doubt: true } : { n });
  const items = []; let brandNow = '';
  for (const r of rows.slice(head + 1)) {
    const sb = sectionBrand(r); if (sb) { brandNow = sb; continue; }
    let model = str_(r[col.model]); const { n: price, doubt } = scale(parsePrice(r[col.price]));
    if (!model || price == null || model.length > 120 || HEAD.model.test(model)) continue;
    let variant = col.variant != null ? normVariant(r[col.variant]) : '';
    const sv = splitVariant(model); model = sv.rest || model; if (!variant) variant = sv.variant;
    let brand = col.brand != null ? str_(r[col.brand]) : '';
    if (brand) { const b = BRANDS[norm(brand)]; if (b) brand = b; if (norm(model).startsWith(norm(brand) + ' ')) model = model.slice(brand.length).trim(); }
    else { const s2 = splitBrand(model, knownBrands); brand = s2.brand || brandNow; model = s2.model; }
    const qtyRaw = col.qty != null ? r[col.qty] : null;
    const qty = qtyRaw == null || qtyRaw === '' ? null : (Number.isFinite(+qtyRaw) ? Math.max(0, Math.round(+qtyRaw)) : null);
    const av = col.avail != null ? str_(r[col.avail]).toLowerCase() : '';
    const available = /rupture|[ée]puis|indispo|non|^0$|out/.test(av) ? false : /dispo|oui|ok|yes|stock/.test(av) ? true : qty === 0 ? false : null;
    const cond = col.cond != null ? str_(r[col.cond]).toLowerCase() : '';
    items.push({ brand, model, variant, price, condition: /occas|used|2nd|seconde/.test(cond) ? 'occasion' : /recond|refurb/.test(cond) ? 'reconditionné' : /neuf|new/.test(cond) ? 'neuf' : '',
      available, qty, note: (col.other || []).map(([j, t]) => { const v = parsePrice(r[j]); return v ? `${t} : ${scale(v).n.toLocaleString('fr-FR')} F` : ''; }).filter(Boolean).join(' · '), uncertain: !!doubt });
    if (items.length >= 400) break;
  }
  return items;
}

function mount(admin, d) {
  const { db, str, toInt, getSettings } = d;
  const { uniqueSlug } = require('./db');
  const isManager = (req) => ['superadmin', 'admin'].includes(req.admin.role);
  const products = () => db.prepare('SELECT id, name, brand, price, cost_price, stock, variants, active, category_id FROM products').all()
    .map((p) => { let v = []; try { v = JSON.parse(p.variants || '[]'); } catch { /* */ } return { ...p, variants: Array.isArray(v) ? v : [] }; });

  const withMatches = (raw) => {
    const cat = products();
    return raw.slice(0, 400).map((it, i) => {
      const label = `${it.brand} ${it.model}`.trim();
      const ranked = cat.map((p) => ({ p, s: score(label, `${p.brand && !norm(p.name).includes(norm(p.brand)) ? p.brand + ' ' : ''}${p.name}`) }))
        .filter((x) => x.s >= 0.5).sort((a, b) => b.s - a.s).slice(0, 3);
      const best = ranked[0] && ranked[0].s >= 0.75 ? ranked[0].p : null;
      return {
        i, brand: str(it.brand, 40), model: str(it.model, 80), variant: str(it.variant, 40), price: it.price != null ? Math.max(0, toInt(it.price)) : null,
        condition: str(it.condition, 20), available: it.available, qty: it.qty, note: str(it.note, 120), uncertain: !!it.uncertain,
        match: best ? { id: best.id, variant: variantOf(best, it.variant), price: best.price, cost_price: best.cost_price, stock: best.stock } : null,
        candidates: ranked.map((x) => ({ id: x.p.id, name: x.p.name, score: Math.round(x.s * 100) })),
      };
    });
  };

  admin.get('/supplier/config', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à la patronne.' });
    res.json({
      configured: !!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN),
      categories: db.prepare('SELECT id, name FROM categories ORDER BY name').all(),
      products: products().map((p) => ({ id: p.id, label: `${p.name}`, brand: p.brand, variants: p.variants.map((v) => v.label), active: p.active })),
    });
  });

  // 1. Lecture des photos par Claude + propositions de rapprochement
  admin.post('/supplier/read', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à la patronne.' });
    upload(req, res, async (err) => {
      if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Photo trop lourde (5 Mo maximum par photo).' : err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' ? '5 photos maximum à la fois.' : 'Envoi des photos impossible.' });
      const files = req.files || [];
      if (!files.length) return res.status(400).json({ error: 'Ajoutez au moins une photo de la liste de prix.' });
      const bad = files.find((f) => !IMG_TYPES[f.mimetype]);
      if (bad) return res.status(400).json({ error: `« ${bad.originalname} » : format non accepté. Envoyez une photo JPEG, PNG ou WebP (capture d'écran WhatsApp).` });
      if (!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)) return res.status(503).json({ error: 'Lecture automatique pas encore activée. Importez plutôt le fichier Excel ou CSV de la liste.' });
      try {
        const client = new Anthropic();
        const content = files.map((f) => ({ type: 'image', source: { type: 'base64', media_type: f.mimetype, data: f.buffer.toString('base64') } }));
        content.push({ type: 'text', text: files.length > 1 ? `Voici ${files.length} photos de la même liste de prix (pages ou parties). Extrais tous les articles, sans doublon.` : 'Voici la liste de prix. Extrais tous les articles.' });
        const msg = await client.beta.messages.stream({
          model: MODEL,
          max_tokens: 32000,
          betas: ['server-side-fallback-2026-07-01'],
          fallbacks: 'default',
          output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
          system: SYSTEM,
          messages: [{ role: 'user', content }],
        }).finalMessage();
        if (msg.stop_reason === 'refusal') return res.status(422).json({ error: 'La photo n’a pas pu être lue. Essayez une autre capture.' });
        if (msg.stop_reason === 'max_tokens') return res.status(422).json({ error: 'Liste trop longue pour une seule lecture : envoyez-la en plusieurs photos.' });
        const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
        let out;
        try { out = JSON.parse(text); } catch { return res.status(502).json({ error: 'Lecture incomplète : réessayez.' }); }
        const items = withMatches(out.items || []);
        if (d.logActivity) d.logActivity(req, 'supplier_read', null, `Liste de prix lue${out.supplier ? ` (${str(out.supplier, 60)})` : ''} : ${items.length} article(s)`);
        res.json({ supplier: str(out.supplier, 80), items, margin: toInt(getSettings().supplier_margin, 15000) });
      } catch (e) {
        console.error('✗ lecture liste fournisseur :', e.message);
        const st = e instanceof Anthropic.AuthenticationError ? 'Clé ANTHROPIC_API_KEY refusée : vérifiez-la dans Railway.'
          : e instanceof Anthropic.RateLimitError ? 'Trop de lectures en même temps : réessayez dans une minute.'
            : e instanceof Anthropic.BadRequestError ? 'Photo illisible pour le service de lecture : essayez une capture plus nette.'
              : 'Service de lecture indisponible : réessayez dans un instant.';
        res.status(502).json({ error: st });
      }
    });
  });

  // 1 bis. Sans clé API : fichier Excel / CSV envoyé par le fournisseur
  admin.post('/supplier/file', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à la patronne.' });
    uploadFile(req, res, (err) => {
      if (err) return res.status(400).json({ error: err.code === 'LIMIT_FILE_SIZE' ? 'Fichier trop lourd (5 Mo maximum).' : 'Envoi du fichier impossible (un seul fichier à la fois).' });
      if (!req.file) return res.status(400).json({ error: 'Choisissez le fichier Excel ou CSV de la liste de prix.' });
      let sheets;
      try { sheets = sheetsOf(req.file); } catch (e) { return res.status(400).json({ error: /illisible|ancien|format|abîmé|volumineux|classeur/i.test(e.message) ? e.message : 'Fichier illisible : enregistrez-le en .xlsx ou .csv et réessayez.' }); }
      const known = [...new Set(products().map((p) => p.brand).filter(Boolean))];
      const raw = [];
      for (const sh of sheets) { raw.push(...rowsToItems(sh.rows, known)); if (raw.length >= 400) break; }
      if (!raw.length) return res.status(422).json({ error: 'Aucun téléphone avec un prix trouvé. Le fichier doit avoir une colonne « Modèle » et une colonne « Prix ».' });
      const items = withMatches(raw);
      const supplier = str(String(req.file.originalname || '').replace(/\.[a-z0-9]+$/i, '').replace(/[_-]+/g, ' ').replace(/\b(liste|prix|tarifs?|price|list)\b/gi, '').replace(/\s+/g, ' ').trim(), 80);
      if (d.logActivity) d.logActivity(req, 'supplier_read', null, `Fichier de prix importé (${str(req.file.originalname, 60)}) : ${items.length} article(s)`);
      res.json({ supplier, items, margin: toInt(getSettings().supplier_margin, 15000), source: 'file' });
    });
  });

  // 2. Enregistrement des lignes choisies : prix d'achat, prix de vente, stock, nouveaux produits
  admin.post('/supplier/apply', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à la patronne.' });
    const b = req.body || {};
    const rows = (Array.isArray(b.rows) ? b.rows : []).slice(0, 400);
    if (!rows.length) return res.status(400).json({ error: 'Aucune ligne à enregistrer.' });
    const margin = toInt(b.margin, -1);
    const supplier = str(b.supplier, 80).trim();
    const done = { updated: 0, created: 0 };
    try {
      db.transaction(() => {
        if (margin >= 0) db.prepare("INSERT INTO settings (key, value) VALUES ('supplier_margin', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(String(margin));
        const get = db.prepare('SELECT * FROM products WHERE id = ?');
        for (const [n, r] of rows.entries()) {
          const cost = r.cost === '' || r.cost == null ? null : Math.max(0, toInt(r.cost));
          const price = r.price === '' || r.price == null ? null : Math.max(0, toInt(r.price));
          const stock = r.stock === '' || r.stock == null ? null : Math.max(0, toInt(r.stock));
          if (r.action === 'update') {
            const p = get.get(toInt(r.product_id));
            if (!p) throw Object.assign(new Error(`Ligne ${n + 1} : produit introuvable.`), { status: 400 });
            let variants = []; try { variants = JSON.parse(p.variants || '[]'); } catch { /* */ }
            let newPrice = p.price;
            if (price) {
              const vi = r.variant ? variants.findIndex((v) => v.label === r.variant) : -1;
              if (vi >= 0) { variants[vi].price = price; if (vi === 0) newPrice = price; } else newPrice = price;
            }
            // Prix d'achat : celui de la première capacité (ou du produit sans capacités)
            const firstOrNone = !variants.length || !r.variant || variants[0].label === r.variant;
            db.prepare("UPDATE products SET cost_price = ?, price = ?, variants = ?, stock = ?, updated_at = datetime('now') WHERE id = ?")
              .run(cost != null && firstOrNone ? cost : (p.cost_price ?? (cost != null ? cost : null)), newPrice, JSON.stringify(variants), stock != null ? stock : p.stock, p.id);
            done.updated++;
          } else if (r.action === 'create') {
            const name = str(r.name, 120).trim();
            if (!name) throw Object.assign(new Error(`Ligne ${n + 1} : nom du produit manquant.`), { status: 400 });
            if (!price) throw Object.assign(new Error(`Ligne ${n + 1} (${name}) : indiquez le prix de vente.`), { status: 400 });
            const cat = toInt(r.category_id) || null;
            const variant = str(r.variant, 40).trim();
            db.prepare(`INSERT INTO products (name, slug, brand, category_id, price, cost_price, stock, variants, description, active, is_new)
              VALUES (?,?,?,?,?,?,?,?,?,?,1)`).run(name, uniqueSlug('products', name), str(r.brand, 40).trim() || null, cat, price, cost, stock ?? 0,
              JSON.stringify(variant ? [{ label: variant, price }] : []), supplier ? `Fournisseur : ${supplier}` : null, r.active ? 1 : 0);
            done.created++;
          }
        }
      })();
    } catch (e) {
      return res.status(e.status || 500).json({ error: e.status ? e.message : 'Enregistrement impossible.' });
    }
    if (d.logActivity) d.logActivity(req, 'supplier_apply', null, `Prix fournisseur${supplier ? ` (${supplier})` : ''} : ${done.updated} produit(s) mis à jour, ${done.created} créé(s)`);
    res.json(done);
  });
}

module.exports = { mount, score, variantOf, SCHEMA, rowsToItems, sheetsOf, parsePrice, splitVariant };
