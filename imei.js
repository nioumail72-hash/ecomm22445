/**
 * Vérification IMEI via l'API IMEI.info (https://dash.imei.info).
 * Variables : IMEIINFO_API_KEY (obligatoire), IMEIINFO_URL (facultatif, défaut https://dash.imei.info/api).
 * Les numéros de service (ex. info de base, liste noire, iCloud) se règlent dans Admin › Réglages.
 * Chaque vérification est facturée par IMEI.info : l'admin fixe un plafond quotidien.
 */
const TIMEOUT = 30000;

const clean = (v) => String(v || '').replace(/\D/g, '');

// Contrôle de la clé de Luhn (15 chiffres) : gratuit, évite de payer une vérification pour une faute de frappe
function valid(imei) {
  const d = clean(imei);
  if (!/^\d{15}$/.test(d)) return false;
  let sum = 0;
  for (let i = 0; i < 15; i++) {
    let n = +d[i];
    if (i % 2 === 1) { n *= 2; if (n > 9) n -= 9; }
    sum += n;
  }
  return sum % 10 === 0;
}

function config() {
  const key = String(process.env.IMEIINFO_API_KEY || '').trim();
  if (!key) return null;
  return { key, url: String(process.env.IMEIINFO_URL || 'https://dash.imei.info/api').trim().replace(/\/+$/, '') };
}

async function get(path, params = {}) {
  const cfg = config();
  if (!cfg) throw new Error('Vérification IMEI non configurée : ajoutez la variable IMEIINFO_API_KEY chez l’hébergeur.');
  const qs = new URLSearchParams({ API_KEY: cfg.key, ...params });
  let res;
  try {
    res = await fetch(`${cfg.url}${path}?${qs}`, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT) });
  } catch (e) { throw new Error(`IMEI.info injoignable : ${e.message}`); }
  const raw = await res.text();
  let body = null;
  try { body = JSON.parse(raw); } catch { /* réponse non JSON */ }
  if (!res.ok) {
    const msg = (body && (body.detail || body.message || body.error)) || raw.slice(0, 160);
    const hint = res.status === 401 || res.status === 403 ? ' — vérifiez la clé IMEIINFO_API_KEY'
      : res.status === 402 ? ' — crédit IMEI.info insuffisant'
      : res.status === 404 ? ' — numéro de service inconnu (voir Réglages)'
      : res.status === 429 ? ' — trop de demandes, réessayez dans une minute' : '';
    throw new Error(`IMEI.info (HTTP ${res.status})${hint} : ${typeof msg === 'string' ? msg : JSON.stringify(msg).slice(0, 160)}`);
  }
  if (!body) throw new Error('IMEI.info : réponse illisible.');
  return body;
}

const SKIP = /^(api_?key|token|id|user|account)$/i;
const label = (k) => String(k).replace(/[_-]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());

// Aplatit la réponse (quel que soit le service) en lignes « libellé : valeur » lisibles
function flatten(obj, prefix = '', out = [], depth = 0) {
  if (!obj || typeof obj !== 'object' || depth > 2) return out;
  for (const [k, v] of Object.entries(obj)) {
    if (out.length >= 40) break;
    if (SKIP.test(k) && !prefix) continue;
    const name = prefix ? `${prefix} › ${label(k)}` : label(k);
    if (v === null || v === undefined || v === '') continue;
    if (Array.isArray(v)) { if (v.every((x) => typeof x !== 'object')) out.push([name, v.join(', ')]); else v.slice(0, 5).forEach((x, i) => flatten(x, `${name} ${i + 1}`, out, depth + 1)); }
    else if (typeof v === 'object') flatten(v, name, out, depth + 1);
    else out.push([name, typeof v === 'boolean' ? (v ? 'Oui' : 'Non') : String(v).slice(0, 300)]);
  }
  return out;
}

function pick(obj, re) {
  if (!obj || typeof obj !== 'object') return '';
  for (const [k, v] of Object.entries(obj)) if (re.test(k) && (typeof v === 'string' || typeof v === 'number') && String(v).trim()) return String(v).trim();
  for (const v of Object.values(obj)) if (v && typeof v === 'object' && !Array.isArray(v)) { const x = pick(v, re); if (x) return x; }
  return '';
}

async function check(imei, service) {
  const d = clean(imei);
  if (!valid(d)) throw new Error('IMEI invalide : il doit compter 15 chiffres (tapez *#06# sur le téléphone).');
  const svc = String(service ?? '').replace(/[^\w-]/g, '') || '0';
  const body = await get(`/check/${encodeURIComponent(svc)}/`, { imei: d });
  const status = String(body.status || '').trim();
  const result = body.result !== undefined ? body.result : body;
  const pending = /wait|progress|process|queue|pending/i.test(status) && (result === null || result === undefined || result === body);
  const failed = /error|fail|reject|refus/i.test(status);
  const src = typeof result === 'object' ? result : { result };
  return {
    imei: d,
    service: svc,
    status: status || (pending ? 'En attente' : 'Terminé'),
    pending,
    ok: !pending && !failed,
    brand: pick(src, /^(brand|brand_?name|manufacturer)$/i),
    model: pick(src, /^(model|model_?name|name|device|model_?desc)$/i),
    fields: typeof result === 'object' ? flatten(result) : [['Résultat', String(result).slice(0, 500)]],
    raw: body,
  };
}

// Solde / infos du compte (affiché dans l'admin)
async function account() {
  const body = await get('/account/account/');
  const pickBal = pick(body, /^(balance|credits?|amount|funds)$/i);
  return { balance: pickBal, fields: flatten(body).slice(0, 8) };
}

module.exports = { valid, clean, config, check, account };
