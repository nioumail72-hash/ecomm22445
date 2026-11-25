/*
 * Alertes WhatsApp pour le propriétaire de la boutique.
 *
 * Deux fournisseurs possibles (configurés par variables d'environnement) :
 *  1. CallMeBot (gratuit, le plus simple)  → CALLMEBOT_PHONE + CALLMEBOT_APIKEY
 *     (ou plusieurs destinataires : CALLMEBOT_RECIPIENTS="2250700000000:clé1,2250500000000:clé2")
 *  2. WhatsApp Cloud API de Meta (officiel) → META_WA_TOKEN + META_WA_PHONE_ID + META_WA_TO
 *     (+ META_WA_TEMPLATE / META_WA_LANG pour envoyer via un modèle approuvé)
 */
const TIMEOUT = 10000;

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
  return list;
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
  if ((forced === 'callmebot' || !forced) && callmebotRecipients().length) return 'callmebot';
  if ((forced === 'meta' || !forced) && metaConfig()) return 'meta';
  return null;
}

async function sendCallMeBot(text) {
  const base = process.env.CALLMEBOT_URL || 'https://api.callmebot.com/whatsapp.php';
  const results = [];
  for (const r of callmebotRecipients()) {
    const url = `${base}?phone=${encodeURIComponent(r.phone.replace(/[^\d+]/g, ''))}&text=${encodeURIComponent(text)}&apikey=${encodeURIComponent(r.apikey)}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
    const reply = (await res.text()).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    // CallMeBot peut répondre 200 même en cas d'erreur : on inspecte aussi le contenu
    const ok = res.ok && !/error|invalid|not active|wrong|incorrect/i.test(reply);
    if (!ok) throw new Error(`CallMeBot (${r.phone}) : ${reply.slice(0, 200) || res.status}`);
    results.push({ to: r.phone, ok, status: res.status });
  }
  return results;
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

async function sendWhatsApp(text) {
  const p = provider();
  if (!p) return { skipped: true, reason: 'Aucun fournisseur WhatsApp configuré' };
  const results = p === 'callmebot' ? await sendCallMeBot(text) : await sendMeta(text);
  return { provider: p, results };
}

function status() {
  const p = provider();
  return {
    provider: p,
    configured: !!p,
    recipients: p === 'callmebot' ? callmebotRecipients().map((r) => r.phone) : p === 'meta' ? metaConfig().to : [],
    template: p === 'meta' ? metaConfig().template || null : null,
  };
}

const fmt = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/ | /g, ' ')} CFA`;
const MODES = { abidjan: 'Livraison Abidjan', retrait: 'Retrait en agence', interieur: 'Intérieur du pays' };

function orderMessage(o, publicUrl) {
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
    o.notes ? `📝 ${o.notes}` : null,
    publicUrl ? `\n🔗 ${publicUrl.replace(/\/$/, '')}/admin/#commande/${o.ref}` : null,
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
    publicUrl ? `🔗 ${publicUrl.replace(/\/$/, '')}/admin/#commande/${o.ref}` : null,
  ].filter(Boolean).join('\n');
}

module.exports = { sendWhatsApp, status, orderMessage, depositMessage };
