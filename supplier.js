/* Listes de prix des fournisseurs (photos reçues sur WhatsApp) : Claude lit l'image, on rapproche
   chaque ligne des produits du catalogue, puis la patronne choisit quoi mettre à jour.
   Variable Railway requise : ANTHROPIC_API_KEY. */
const multer = require('multer');
const Anthropic = require('@anthropic-ai/sdk').default || require('@anthropic-ai/sdk');

const MODEL = 'claude-opus-5-5';
const IMG_TYPES = { 'image/jpeg': 1, 'image/png': 1, 'image/webp': 1, 'image/gif': 1 };
// 5 photos maximum, 5 Mo chacune (limite de l'API pour une image)
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 5 } }).array('images', 5);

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
const tokens = (s) => new Set(norm(s).split(' ').filter((t) => t && !['go', 'gb', 'to', 'tb', 'the', 'de', 'avec'].includes(t)));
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

function mount(admin, d) {
  const { db, str, toInt, getSettings } = d;
  const { uniqueSlug } = require('./db');
  const isManager = (req) => ['superadmin', 'admin'].includes(req.admin.role);
  const products = () => db.prepare('SELECT id, name, brand, price, cost_price, stock, variants, active, category_id FROM products').all()
    .map((p) => { let v = []; try { v = JSON.parse(p.variants || '[]'); } catch { /* */ } return { ...p, variants: Array.isArray(v) ? v : [] }; });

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
      if (!(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)) return res.status(503).json({ error: 'Lecture automatique non configurée : ajoutez la variable ANTHROPIC_API_KEY dans Railway › Variables.' });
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
        const cat = products();
        const items = (out.items || []).slice(0, 400).map((it, i) => {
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

module.exports = { mount, score, variantOf, SCHEMA };
