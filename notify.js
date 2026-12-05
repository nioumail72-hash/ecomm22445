/*
 * Alertes WhatsApp pour le propriétaire de la boutique.
 *
 * Fournisseurs possibles (configurés par variables d'environnement) :
 *  1. Green-API (recommandé, fiable)     → GREENAPI_ID_INSTANCE + GREENAPI_API_TOKEN + GREENAPI_TO
 *     (+ GREENAPI_URL si la console Green-API indique une adresse d'API spécifique)
 *  2. CallMeBot (gratuit, simple)         → CALLMEBOT_PHONE + CALLMEBOT_APIKEY
 *     (ou plusieurs destinataires : CALLMEBOT_RECIPIENTS="2250700000000:clé1,2250500000000:clé2")
 *  3. WhatsApp Cloud API de Meta (officiel) → META_WA_TOKEN + META_WA_PHONE_ID + META_WA_TO
 *     (+ META_WA_TEMPLATE / META_WA_LANG pour envoyer via un modèle approuvé)
 * WHATSAPP_PROVIDER=greenapi|callmebot|meta|none permet de forcer le choix.
 */
const TIMEOUT = 15000;
const ADMIN_PATH = ('/' + String(process.env.ADMIN_PATH || 'admin').replace(/^\/+|\/+$/g, '')) || '/admin';
const LABELS = { greenapi: 'Green-API', callmebot: 'CallMeBot', meta: 'WhatsApp Cloud API' };

// Normalise un numéro ivoirien/international : "07 88 00 86 00" → "2250788008600"
function intl(phone) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.length === 10 && d.startsWith('0')) d = '225' + d;
  return d;
}

function greenConfig() {
  const { GREENAPI_ID_INSTANCE, GREENAPI_API_TOKEN, GREENAPI_TO } = process.env;
  if (!GREENAPI_ID_INSTANCE || !GREENAPI_API_TOKEN || !GREENAPI_TO) return null;
  return {
    id: GREENAPI_ID_INSTANCE.trim(),
    token: GREENAPI_API_TOKEN.trim(),
    to: GREENAPI_TO.split(',').map(intl).filter(Boolean),
    url: (process.env.GREENAPI_URL || 'https://api.green-api.com').trim().replace(/\/$/, ''),
  };
}

function callmebotRecipients() {
  const list = [];
  if (process.env.CALLMEBOT_RECIPIENTS) {
    for (const pair of process.env.CALLMEBOT_RECIPIENTS.split(',')) {
      const [phone, apikey] = pair.split(':').map((s) => (s || '').trim());
      if (phone && apikey) list.push({ phone, apikey });
    }
  }
  if (process.env.CALLMEBOT_PHONE && process.env.CALLMEBOT_APIKEY) {
    list.push({ phone: process.env.CALLMEBOT_PHONE.trim(), apikey: process.env.CALLMEBOT_APIKEY.trim() });
  }
  return list.map((r) => ({ phone: '+' + intl(r.phone), apikey: r.apikey }));
}

function metaConfig() {
  const { META_WA_TOKEN, META_WA_PHONE_ID, META_WA_TO } = process.env;
  if (!META_WA_TOKEN || !META_WA_PHONE_ID || !META_WA_TO) return null;
  return {
    token: META_WA_TOKEN,
    phoneId: META_WA_PHONE_ID,
    to: META_WA_TO.split(',').map((s) => s.replace(/\D/g, '')).filter(Boolean),
    template: process.env.META_WA_TEMPLATE || '',
    lang: process.env.META_WA_LANG || 'fr',
  };
}

function provider() {
  const forced = (process.env.WHATSAPP_PROVIDER || '').toLowerCase();
  if (forced === 'none') return null;
  if ((forced === 'greenapi' || !forced) && greenConfig()) return 'greenapi';
  if ((forced === 'callmebot' || !forced) && callmebotRecipients().length) return 'callmebot';
  if ((forced === 'meta' || !forced) && metaConfig()) return 'meta';
  return null;
}

async function sendCallMeBot(text) {
  const base = process.env.CALLMEBOT_URL || 'https://api.callmebot.com/whatsapp.php';
  const results = [];
  for (const r of callmebotRecipients()) {
    const url = `${base}?phone=${encodeURIComponent(r.phone)}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(r.apikey)}`;
    let res;
    try { res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) }); }
    catch (e) { throw new Error(`CallMeBot injoignable (${e.name === 'TimeoutError' ? 'délai dépassé' : e.message}). Le service est peut-être saturé : réessayez ou utilisez Green-API.`); }
    // On ne garde que le texte visible (sans scripts ni styles) de la page renvoyée
    const reply = (await res.text())
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, ' ')
      .replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    // CallMeBot répond souvent 200 même en cas d'erreur : succès seulement si le message est « queued / sent »
    const ok = res.ok && /queued|will receive|message sent|sent to/i.test(reply) && !/apikey is invalid|invalid api ?key|not (been )?activated/i.test(reply);
    if (!ok) throw new Error(`CallMeBot (${r.phone}) a répondu : « ${reply.slice(0, 220) || 'HTTP ' + res.status} »`);
    results.push({ to: r.phone, ok, status: res.status });
  }
  return results;
}

async function sendGreen(text) {
  const cfg = greenConfig();
  const results = [];
  for (const to of cfg.to) {
    let res;
    try {
      res = await fetch(`${cfg.url}/waInstance${encodeURIComponent(cfg.id)}/sendMessage/${encodeURIComponent(cfg.token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: `${to}@c.us`, message: text.slice(0, 4000) }),
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } catch (e) { throw new Error(`Green-API injoignable : ${e.message}`); }
    const raw = await res.text();
    let body = {};
    try { body = JSON.parse(raw); } catch { /* */ }
    if (!res.ok || !body.idMessage) {
      const hint = res.status === 401 || res.status === 403 ? ' — vérifiez idInstance / apiTokenInstance'
        : res.status === 466 ? ' — limite du plan gratuit atteinte (contacts autorisés)'
        : res.status === 404 ? ' — vérifiez GREENAPI_URL (adresse « apiUrl » de votre console)' : '';
      throw new Error(`Green-API (HTTP ${res.status})${hint} : ${(body.message || raw || '').toString().slice(0, 200)}`);
    }
    results.push({ to, ok: true, id: body.idMessage });
  }
  return results;
}

// Envoie un document (PDF) via Green-API : par URL publique si disponible, sinon par upload
async function sendGreenFile(file, targets) {
  const cfg = greenConfig();
  const out = [];
  for (const to of (targets || cfg.to).map(intl)) {
    let res;
    if (file.url) {
      res = await fetch(`${cfg.url}/waInstance${encodeURIComponent(cfg.id)}/sendFileByUrl/${encodeURIComponent(cfg.token)}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ chatId: `${to}@c.us`, urlFile: file.url, fileName: file.filename, caption: file.caption || '' }),
        signal: AbortSignal.timeout(TIMEOUT),
      });
    } else {
      const media = (process.env.GREENAPI_MEDIA_URL || (/\.api\.green-?api\.com/.test(cfg.url) ? cfg.url.replace('.api.', '.media.') : 'https://media.green-api.com')).replace(/\/$/, '');
      const fd = new FormData();
      fd.append('chatId', `${to}@c.us`);
      fd.append('fileName', file.filename);
      if (file.caption) fd.append('caption', file.caption);
      fd.append('file', new Blob([file.buffer], { type: 'application/pdf' }), file.filename);
      res = await fetch(`${media}/waInstance${encodeURIComponent(cfg.id)}/sendFileByUpload/${encodeURIComponent(cfg.token)}`, { method: 'POST', body: fd, signal: AbortSignal.timeout(30000) });
    }
    const raw = await res.text();
    if (!res.ok) throw new Error(`Green-API (PDF, HTTP ${res.status}) : ${raw.slice(0, 160)}`);
    out.push({ to, ok: true });
  }
  return out;
}

async function sendMeta(text) {
  const cfg = metaConfig();
  const base = process.env.META_WA_URL || 'https://graph.facebook.com/v21.0';
  const results = [];
  for (const to of cfg.to) {
    const payload = cfg.template
      ? {
          messaging_product: 'whatsapp', to, type: 'template',
          template: { name: cfg.template, language: { code: cfg.lang }, components: [{ type: 'body', parameters: [{ type: 'text', text: text.replace(/\s*\n+\s*/g, ' · ').slice(0, 1000) }] }] },
        }
      : { messaging_product: 'whatsapp', to, type: 'text', text: { body: text.slice(0, 4000) } };
    const res = await fetch(`${base}/${cfg.phoneId}/messages`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(TIMEOUT),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`WhatsApp Cloud API : ${(body.error && body.error.message) || res.status}`);
    results.push({ to, ok: true });
  }
  return results;
}

// Message direct à un numéro précis (codes de connexion admin) : nécessite Green-API
async function sendDirect(phone, text) {
  const cfg = greenConfig();
  if (!cfg) throw new Error('L’envoi de codes par WhatsApp nécessite Green-API (variables GREENAPI_*).');
  const to = intl(phone);
  const res = await fetch(`${cfg.url}/waInstance${encodeURIComponent(cfg.id)}/sendMessage/${encodeURIComponent(cfg.token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chatId: `${to}@c.us`, message: text }),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  const raw = await res.text();
  let body = {};
  try { body = JSON.parse(raw); } catch { /* */ }
  if (!res.ok || !body.idMessage) {
    if (res.status === 466) throw new Error('Green-API : quota du forfait gratuit atteint (nombre de contacts limité). Passez à un forfait payant, ou utilisez « Mot de passe provisoire » pour transmettre l’accès depuis votre WhatsApp.');
    throw new Error(`Green-API (HTTP ${res.status}) : ${(body.message || raw || '').toString().slice(0, 160)}`);
  }
  return true;
}

// Envoi à une liste de numéros précis (ex. réparateurs) : texte + document PDF éventuel — Green-API uniquement
async function sendToPhones(phones, text, file) {
  if (!greenConfig()) return { skipped: true, reason: 'Green-API non configuré' };
  const report = { sent: 0, failed: [] };
  for (const ph of phones) {
    try {
      await sendDirect(ph, text);
      if (file) await sendGreenFile(file, [ph]);
      report.sent++;
    } catch (e) { report.failed.push({ phone: ph, error: e.message }); console.error(`✗ WhatsApp vers ${ph} :`, e.message); }
  }
  return report;
}

// file (facultatif) : { buffer, filename, url, caption } — joint en document quand le fournisseur le permet
// ---------- Telegram (alertes du super admin) : TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID ----------
function telegramConfig() {
  const token = String(process.env.TELEGRAM_BOT_TOKEN || '').trim();
  if (!token) return null;
  return { token, chats: String(process.env.TELEGRAM_CHAT_ID || '').split(',').map((x) => x.trim()).filter((x) => /^-?\d+$/.test(x)) };
}
async function tgCall(method, body) {
  const cfg = telegramConfig();
  let res;
  try {
    res = await fetch(`${(process.env.TELEGRAM_API_URL || 'https://api.telegram.org').replace(/\/$/, '')}/bot${cfg.token}/${method}`, body instanceof FormData ? { method: 'POST', body, signal: AbortSignal.timeout(30000) }
      : { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body || {}), signal: AbortSignal.timeout(TIMEOUT) });
  } catch (e) { throw new Error(`Telegram injoignable : ${e.message}`); }
  const data = await res.json().catch(() => ({}));
  if (!data.ok) {
    const hint = res.status === 401 ? ' — vérifiez TELEGRAM_BOT_TOKEN' : res.status === 400 && /chat not found/i.test(data.description || '') ? ' — envoyez d’abord un message à votre bot, puis vérifiez TELEGRAM_CHAT_ID' : res.status === 403 ? ' — le bot est bloqué : ouvrez-le dans Telegram et appuyez sur Démarrer' : '';
    throw new Error(`Telegram (HTTP ${res.status})${hint} : ${data.description || 'erreur'}`);
  }
  return data.result;
}
// Le gras WhatsApp (*texte*) devient du gras Telegram (HTML)
const tgHtml = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\*([^*\n]+)\*/g, '<b>$1</b>');
async function sendTelegram(text, file) {
  const cfg = telegramConfig();
  if (!cfg || !cfg.chats.length) return null;
  let fileSent = false;
  for (const chat of cfg.chats) {
    await tgCall('sendMessage', { chat_id: chat, text: tgHtml(text).slice(0, 4000), parse_mode: 'HTML', disable_web_page_preview: true });
    if (file && file.buffer) {
      const fd = new FormData();
      fd.append('chat_id', chat);
      if (file.caption) fd.append('caption', file.caption);
      fd.append('document', new Blob([file.buffer], { type: 'application/pdf' }), file.filename || 'document.pdf');
      try { await tgCall('sendDocument', fd); fileSent = true; } catch (e) { console.error('✗ PDF Telegram :', e.message); }
    }
  }
  return { ok: true, chats: cfg.chats.length, fileSent };
}
// Conversations récentes du bot : pour trouver son « chat ID »
async function telegramChats() {
  if (!telegramConfig()) throw new Error('Ajoutez d’abord la variable TELEGRAM_BOT_TOKEN.');
  const me = await tgCall('getMe');
  const updates = await tgCall('getUpdates', { limit: 100 });
  const chats = new Map();
  for (const u of updates) {
    const c = (u.message || u.edited_message || u.channel_post || u.my_chat_member || {}).chat;
    if (c) chats.set(String(c.id), { id: String(c.id), name: [c.first_name, c.last_name].filter(Boolean).join(' ') || c.title || c.username || '', type: c.type });
  }
  return { bot: me.username, chats: [...chats.values()] };
}

// Alerte « boutique » : WhatsApp (fournisseur configuré) + Telegram, en parallèle
async function sendWhatsApp(text, file) {
  const tg = telegramConfig() && telegramConfig().chats.length;
  if (!provider() && !tg) return { skipped: true, reason: 'Aucun service d’alerte configuré (WhatsApp ou Telegram)' };
  const [wa, tgr] = await Promise.allSettled([provider() ? sendWA(text, file) : Promise.resolve(null), tg ? sendTelegram(text, file) : Promise.resolve(null)]);
  if (wa.status === 'rejected' && (!tg || tgr.status === 'rejected')) throw wa.reason;
  if (!provider() && tgr.status === 'rejected') throw tgr.reason;
  if (wa.status === 'rejected') console.error('✗ Alerte WhatsApp :', wa.reason.message);
  if (tgr.status === 'rejected') console.error('✗ Alerte Telegram :', tgr.reason.message);
  const w = wa.status === 'fulfilled' && wa.value ? wa.value : {};
  const t = tgr.status === 'fulfilled' ? tgr.value : null;
  return { ...w, provider: w.provider || 'telegram', fileSent: !!(w.fileSent || (t && t.fileSent)), whatsapp_error: wa.status === 'rejected' ? wa.reason.message : null, telegram: t, telegram_error: tgr.status === 'rejected' ? tgr.reason.message : null };
}

async function sendWA(text, file) {
  const p = provider();
  const results = p === 'greenapi' ? await sendGreen(text) : p === 'callmebot' ? await sendCallMeBot(text) : await sendMeta(text);
  let fileSent = false, fileError = null;
  if (file && p === 'greenapi') {
    try { await sendGreenFile(file); fileSent = true; }
    catch (e) { fileError = e.message; console.error('✗ Envoi du PDF échoué :', e.message); }
  }
  return { provider: p, results, fileSent, fileError };
}

// Green-API : numéro WhatsApp relié à l'instance (l'expéditeur) et état de la connexion
async function greenInfo() {
  const cfg = greenConfig();
  if (!cfg) return null;
  try {
    const res = await fetch(`${cfg.url}/waInstance${encodeURIComponent(cfg.id)}/getWaSettings/${encodeURIComponent(cfg.token)}`, { signal: AbortSignal.timeout(8000) });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) return { instance: cfg.id, error: `HTTP ${res.status}` };
    const sender = String(d.phone || '').replace(/\D/g, '');
    return { instance: cfg.id, sender, state: d.stateInstance || '', self: !!sender && cfg.to.includes(sender) };
  } catch (e) { return { instance: cfg.id, error: e.message }; }
}

function status() {
  const p = provider();
  const tg = telegramConfig();
  return {
    provider: p,
    label: p ? LABELS[p] : null,
    configured: !!p || !!(tg && tg.chats.length),
    whatsapp: !!p,
    telegram: tg ? { token: true, chats: tg.chats.length } : null,
    recipients: p === 'greenapi' ? greenConfig().to.map((t) => '+' + t) : p === 'callmebot' ? callmebotRecipients().map((r) => r.phone) : p === 'meta' ? metaConfig().to : [],
    template: p === 'meta' ? metaConfig().template || null : null,
  };
}

const fmt = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/ | /g, ' ')} CFA`;
const MODES = { abidjan: 'Livraison Abidjan', retrait: 'Retrait en agence', interieur: 'Intérieur du pays' };

function orderMessage(o, publicUrl, pdfUrl) {
  const lines = [
    `🛒 *Nouvelle commande ${o.ref}*`,
    `👤 ${o.customer_name} — ${o.phone}`,
    `📍 ${o.city}, ${o.address} (${MODES[o.delivery_mode] || o.delivery_mode})`,
    '',
    ...o.items.slice(0, 15).map((i) => `• ${i.qty} × ${i.name} — ${fmt(i.price * i.qty)}`),
    o.items.length > 15 ? `… et ${o.items.length - 15} autre(s) article(s)` : null,
    '',
    o.discount ? `🎟️ Code ${o.promo_code} : -${fmt(o.discount)}` : null,
    `💰 *Total : ${fmt(o.total)}* (${o.items_count} article${o.items_count > 1 ? 's' : ''})`,
    o.deposit_required ? `💧 Acompte Wave : ${fmt(o.deposit_amount)} — ${o.wave_ref ? `réf. ${o.wave_ref} à vérifier` : 'pas encore payé'}` : '💵 Paiement à la livraison',
    o.installment ? '🗓️ *Paiement en plusieurs fois demandé* — à rappeler pour fixer l’échéancier' : null,
    o.notes ? `📝 ${o.notes}` : null,
    pdfUrl ? `\n📄 Récap PDF : ${pdfUrl}` : null,
    publicUrl ? `${pdfUrl ? '' : '\n'}🔗 Admin : ${publicUrl.replace(/\/$/, '')}${ADMIN_PATH}/#commande/${o.ref}` : null,
  ];
  return lines.filter((l) => l !== null).join('\n');
}

function depositMessage(o, publicUrl) {
  return [
    `💧 *Acompte Wave déclaré — ${o.ref}*`,
    `👤 ${o.customer_name} — ${o.phone}`,
    `Montant attendu : ${fmt(o.deposit_amount)}`,
    `Réf. transaction : ${o.wave_ref}${o.wave_phone ? ` (n° ${o.wave_phone})` : ''}`,
    'À vérifier dans Wave Business puis valider dans l’admin.',
    publicUrl ? `🔗 ${publicUrl.replace(/\/$/, '')}${ADMIN_PATH}/#commande/${o.ref}` : null,
  ].filter(Boolean).join('\n');
}

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
function frDate(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]}`;
}

// space : espace vers lequel pointe le lien (admin par défaut, atelier pour les réparateurs)
function repairMessage(r, publicUrl, pdfUrl, space = { path: ADMIN_PATH, label: 'Admin' }) {
  return [
    `🔧 *Nouvelle réparation ${r.ref}*`,
    `📱 ${r.brand} ${r.model}${r.imei ? ` — IMEI ${r.imei}` : ''}`,
    r.issue_labels && r.issue_labels.length ? `⚠️ ${r.issue_labels.join(', ')}` : null,
    r.description ? `📝 ${r.description}` : null,
    r.photos && r.photos.length ? `📷 ${r.photos.length} photo(s) du téléphone : voir la fiche PDF (page 2) ou l'espace ${space.label.toLowerCase()}` : null,
    `👤 ${r.customer_name} — ${r.phone}`,
    `📅 RDV : ${frDate(r.appointment_date)} à ${r.appointment_time.replace(':', 'h')}`,
    `📍 ${r.agency}`,
    pdfUrl ? `\n📄 Bon PDF : ${pdfUrl}` : null,
    publicUrl ? `${pdfUrl ? '' : '\n'}🔗 ${space.label} : ${publicUrl.replace(/\/$/, '')}${space.path}/#reparation/${r.ref}` : null,
  ].filter(Boolean).join('\n');
}

module.exports = { greenInfo, sendWhatsApp, sendTelegram, telegramChats, sendDirect, sendToPhones, intl, canSendDirect: () => !!greenConfig(), status, orderMessage, depositMessage, repairMessage, frDate };
