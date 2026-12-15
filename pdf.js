/* Récapitulatif PDF d'une commande (bon de commande / bon de livraison) */
const PDFDocument = require('pdfkit');

const INK = '#0B0B0F';
const BOLT = '#FBA92B';
const COBALT = '#2563EB';
const GREY = '#5B5B68';
const LIGHT = '#F1F1F4';

// Logo FAB (mêmes tracés que le site), dessiné en vectoriel
const LOGO = {
  F: 'M468 139H735V260H604V597H711V707H604V1129H468Z',
  A: 'M708 1129 823 139H1010L1129 1129H990L966 840H870L846 1129Z',
  B: 'M1171 139C1250 128 1290 126 1330 126 1450 126 1518 172 1518 292V490C1518 578 1482 614 1412 621 1492 628 1532 672 1532 775V985C1532 1100 1462 1142 1345 1142 1290 1142 1232 1137 1171 1129ZM1307 249C1320 247 1333 247 1345 247 1366 247 1382 268 1382 292V530C1382 553 1361 570 1335 570H1307ZM1307 681H1350C1376 681 1396 700 1396 722V977C1396 1001 1376 1020 1352 1020 1336 1020 1321 1020 1307 1017Z',
  BOLT: 'M1029 122 941 525 1144 512 806 1129 894 726 692 739Z',
};

const MODES = { abidjan: 'Livraison Abidjan', retrait: 'Retrait en agence', interieur: 'Intérieur du pays' };
const STATUS = { nouvelle: 'Nouvelle', en_attente_acompte: "En attente d'acompte", confirmee: 'Confirmée', en_livraison: 'En livraison', livree: 'Livrée', annulee: 'Annulée' };
const DEPOSIT = { en_attente: 'Non payé', a_verifier: 'À vérifier', valide: 'Validé', refuse: 'Refusé' };

// Helvetica (WinAnsi) : on remplace les caractères non pris en charge
const clean = (s) => String(s ?? '')
  .replace(/[  ]/g, ' ')
  .replace(/[‘’]/g, "'")
  .replace(/[“”]/g, '"')
  .replace(/[^\x09\x0a\x0d\x20-\x7e -ÿŒœŠšŸŽž–—†•…€]/g, '');
const fmt = (n) => `${Math.round(Number(n) || 0).toLocaleString('fr-FR').replace(/[  ]/g, ' ')} CFA`;
const date = (s) => new Date(String(s).replace(' ', 'T') + 'Z').toLocaleString('fr-FR', { timeZone: 'Africa/Abidjan', dateStyle: 'long', timeStyle: 'short' });

function drawLogo(doc, x, y, h) {
  const scale = h / 1060;
  doc.save().translate(x - 440 * scale, y - 100 * scale).scale(scale);
  doc.path(LOGO.F).fill(INK);
  doc.path(LOGO.A).fill(INK);
  doc.path(LOGO.B).fill('evenodd');
  doc.path(LOGO.BOLT).fill(BOLT);
  doc.restore();
}

// variant : 'bon' (bon de commande/livraison, pour la boutique) ou 'recu' (reçu remis au client)
function buildOrderPdf(o, settings = {}, variant = 'bon') {
  const isReceipt = variant === 'recu';
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Commande ${o.ref}`, Author: clean(settings.store_name || "Frarence's All Biz") } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const W = doc.page.width;
    const L = 40;
    const R = W - 40;

    // En-tête noir
    doc.rect(0, 0, W, 96).fill(INK);
    doc.roundedRect(L, 18, 70, 60, 6).fill('#FFFFFF');
    drawLogo(doc, L + 9, 24, 48);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text("FRARENCE'S ALL BIZ", L + 84, 26);
    doc.fillColor(BOLT).font('Helvetica-Bold').fontSize(8).text('SMARTPHONES  •  TABLETTES  •  TV  •  OBJETS CONNECTÉS', L + 84, 45, { characterSpacing: 1 });
    doc.fillColor('#C4C4CC').font('Helvetica').fontSize(8).text(clean(`${settings.phone || ''}${settings.address ? '  •  ' + settings.address : ''}`), L + 84, 60, { width: 300 });
    doc.fillColor('#FFFFFF').font('Helvetica').fontSize(9).text(isReceipt ? 'REÇU DE COMMANDE' : 'BON DE COMMANDE', R - 200, 26, { width: 200, align: 'right' });
    doc.fillColor(BOLT).font('Helvetica-Bold').fontSize(18).text(o.ref, R - 200, 40, { width: 200, align: 'right' });
    doc.fillColor('#C4C4CC').font('Helvetica').fontSize(8).text(clean(date(o.created_at)), R - 200, 64, { width: 200, align: 'right' });

    // Bandeau statut
    let y = 112;
    const statusTxt = clean(`Statut : ${STATUS[o.status] || o.status}`);
    doc.roundedRect(L, y, R - L, 26, 4).fill(o.deposit_required ? '#FFF8EB' : '#EFF4FF');
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text(statusTxt, L + 12, y + 8);
    const payTxt = o.deposit_required
      ? clean(`Acompte Wave ${fmt(o.deposit_amount)} : ${DEPOSIT[o.deposit_status] || o.deposit_status}${o.wave_ref ? ` (réf. ${o.wave_ref})` : ''}`)
      : o.installment ? 'Paiement en plusieurs fois (échéancier à convenir)' : 'Paiement intégral à la livraison';
    doc.fillColor(o.deposit_required ? '#B86E05' : COBALT).font('Helvetica-Bold').fontSize(10).text(payTxt, L + 200, y + 8, { width: R - L - 212, align: 'right' });

    // Client & livraison
    y += 42;
    const colW = (R - L - 16) / 2;
    const box = (x, title, lines) => {
      doc.roundedRect(x, y, colW, 92, 6).lineWidth(0.8).stroke('#E4E4E9');
      doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8).text(title, x + 12, y + 10, { characterSpacing: 0.8 });
      let yy = y + 26;
      lines.forEach(([txt, bold]) => {
        doc.fillColor(INK).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 11 : 9.5).text(clean(txt), x + 12, yy, { width: colW - 24, lineBreak: true, height: 30, ellipsis: true });
        yy = doc.y + 3;
      });
    };
    box(L, 'CLIENT', [[o.customer_name, true], [`Tél. / WhatsApp : ${o.phone}`]]);
    box(L + colW + 16, 'LIVRAISON', [[MODES[o.delivery_mode] || o.delivery_mode, true], [`${o.city} — ${o.address}`]]);

    // Tableau des articles
    y += 108;
    const cols = { name: L + 10, qty: R - 210, price: R - 150, total: R - 10 };
    doc.rect(L, y, R - L, 24).fill(INK);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5);
    doc.text('ARTICLE', cols.name, y + 8);
    doc.text('QTÉ', cols.qty - 20, y + 8, { width: 40, align: 'center' });
    doc.text('PRIX UNIT.', cols.price - 10, y + 8, { width: 80, align: 'right' });
    doc.text('TOTAL', cols.total - 90, y + 8, { width: 90, align: 'right' });
    y += 24;
    o.items.forEach((it, i) => {
      const nameH = doc.font('Helvetica-Bold').fontSize(9.5).heightOfString(clean(it.name), { width: cols.qty - cols.name - 30 });
      const rowH = Math.max(30, nameH + (it.sku ? 20 : 12));
      if (y + rowH > doc.page.height - 200) { doc.addPage(); y = 40; }
      if (i % 2 === 1) doc.rect(L, y, R - L, rowH).fill('#F8F8FA');
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(clean(it.name), cols.name, y + 7, { width: cols.qty - cols.name - 30 });
      if (it.sku) doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text(clean(`Réf. ${it.sku}`), cols.name, doc.y + 1);
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(10).text(String(it.qty), cols.qty - 20, y + 8, { width: 40, align: 'center' });
      doc.font('Helvetica').fontSize(9.5).text(fmt(it.price), cols.price - 30, y + 8, { width: 100, align: 'right' });
      doc.font('Helvetica-Bold').text(fmt(it.price * it.qty), cols.total - 110, y + 8, { width: 110, align: 'right' });
      y += rowH;
      doc.moveTo(L, y).lineTo(R, y).lineWidth(0.5).stroke('#E4E4E9');
    });

    // Totaux
    y += 14;
    const tx = R - 280;
    const line = (label, value, opts = {}) => {
      doc.fillColor(opts.color || INK).font(opts.bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(opts.size || 10);
      doc.text(clean(label), tx, y, { width: 175, lineBreak: false });
      doc.text(clean(value), tx + 150, y, { width: 130, align: 'right', lineBreak: false });
      y += (opts.size || 10) + 9;
    };
    line(`Sous-total (${o.items_count} article${o.items_count > 1 ? 's' : ''})`, fmt(o.subtotal));
    if (o.discount) line(`Code promo ${o.promo_code}`, `-${fmt(o.discount)}`, { color: '#047857' });
    line('Livraison', o.delivery_fee ? fmt(o.delivery_fee) : 'Gratuite');
    doc.moveTo(tx, y - 2).lineTo(R, y - 2).lineWidth(1).stroke(INK);
    y += 6;
    doc.roundedRect(tx - 8, y - 6, R - tx + 8, 32, 4).fill(BOLT);
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(13).text('TOTAL', tx, y + 3);
    doc.text(fmt(o.total), tx + 110, y + 3, { width: 170, align: 'right' });
    y += 40;
    if (o.deposit_required) {
      const paid = o.deposit_status === 'valide';
      line(`Acompte Wave ${paid ? '(validé)' : '(attendu)'}`, fmt(o.deposit_amount), { color: '#B86E05', bold: true });
      line('Reste à encaisser à la livraison', fmt(o.total - o.deposit_amount), { color: COBALT, bold: true, size: 11 });
    } else {
      line('À encaisser à la livraison', fmt(o.total), { color: COBALT, bold: true, size: 11 });
    }

    // Note client
    if (o.notes) {
      y += 14;
      const h = doc.font('Helvetica').fontSize(9.5).heightOfString(clean(o.notes), { width: R - L - 24 }) + 30;
      doc.roundedRect(L, y, R - L, h, 6).fill('#FFF8EB');
      doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8).text('NOTE DU CLIENT', L + 12, y + 9);
      doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(clean(o.notes), L + 12, y + 22, { width: R - L - 24 });
      y += h + 10;
    }

    // Reçu client : message de remerciement et conditions ; bon : zones de signature
    if (isReceipt) {
      y += 10;
      doc.roundedRect(L, y, R - L, 70, 6).fill('#EFF4FF');
      doc.fillColor(COBALT).font('Helvetica-Bold').fontSize(11).text('Merci pour votre commande !', L + 14, y + 12);
      doc.fillColor(INK).font('Helvetica').fontSize(8.5).text(clean(
        `Conservez ce reçu : il vous sera demandé à la livraison. ${o.deposit_required ? 'Votre commande sera préparée dès réception de l’acompte Wave. ' : ''}`
        + `Paiement du solde au livreur. Suivi : référence ${o.ref} + votre numéro sur notre site, rubrique « Suivre ma commande ». `
        + `Service client : ${settings.phone || ''}.`), L + 14, y + 30, { width: R - L - 28 });
    } else if (y < doc.page.height - 150) {
      const sy = doc.page.height - 140;
      ['Signature du livreur', 'Signature du client (bon pour réception)'].forEach((t, i) => {
        const x = L + i * (colW + 16);
        doc.roundedRect(x, sy, colW, 60, 6).lineWidth(0.8).dash(3, { space: 3 }).stroke('#C4C4CC').undash();
        doc.fillColor(GREY).font('Helvetica').fontSize(8).text(clean(t), x + 10, sy + 8);
      });
    }

    // Pied de page
    doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text(
      clean(`${settings.store_name || "Frarence's All Biz"}  •  ${settings.email || ''}  •  Merci pour votre confiance !`),
      L, doc.page.height - 60, { width: R - L, align: 'center', lineBreak: false },
    );
    doc.end();
  });
}

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const frDay = (iso) => { const d = new Date(`${iso}T00:00:00Z`); return `${DAYS[d.getUTCDay()]} ${d.getUTCDate()} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const REPAIR_STATUS = { nouvelle: 'Rendez-vous enregistré', confirmee: 'Rendez-vous confirmé', en_diagnostic: 'En diagnostic', en_reparation: 'En réparation', prete: 'Prêt à récupérer', recuperee: 'Récupéré', annulee: 'Annulé' };

// Bon de réservation réparation : 'recu' (client) ou 'bon' (fiche atelier avec zones de contrôle)
function buildRepairPdf(r, settings = {}, variant = 'recu') {
  const isReceipt = variant === 'recu';
  const isDeposit = (r.source || 'site') !== 'site'; // téléphone déposé en boutique (client ou partenaire)
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Réparation ${r.ref}`, Author: clean(settings.store_name || "Frarence's All Biz") } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
    const W = doc.page.width, L = 40, R = W - 40;

    doc.rect(0, 0, W, 96).fill(INK);
    doc.roundedRect(L, 18, 70, 60, 6).fill('#FFFFFF');
    drawLogo(doc, L + 9, 24, 48);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text("FRARENCE'S ALL BIZ", L + 84, 26);
    doc.fillColor(BOLT).font('Helvetica-Bold').fontSize(8).text('ATELIER RÉPARATION SMARTPHONES', L + 84, 45, { characterSpacing: 1 });
    doc.fillColor('#C4C4CC').font('Helvetica').fontSize(8).text(clean(settings.phone || ''), L + 84, 60, { width: 300 });
    doc.fillColor('#FFFFFF').font('Helvetica').fontSize(9).text(isReceipt ? (isDeposit ? 'REÇU CLIENT' : 'BON DE RÉSERVATION') : 'FICHE ATELIER', R - 200, 26, { width: 200, align: 'right' });
    doc.fillColor(BOLT).font('Helvetica-Bold').fontSize(18).text(r.ref, R - 200, 40, { width: 200, align: 'right' });
    doc.fillColor('#C4C4CC').font('Helvetica').fontSize(8).text(clean(`Créé le ${date(r.created_at)}`), R - 200, 64, { width: 200, align: 'right' });

    // Rendez-vous (bloc mis en avant)
    let y = 116;
    doc.roundedRect(L, y, R - L, 74, 8).fill(BOLT);
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(9).text(isDeposit ? 'TÉLÉPHONE DÉPOSÉ EN BOUTIQUE' : 'VOTRE RENDEZ-VOUS', L + 16, y + 12, { characterSpacing: 1 });
    doc.font('Helvetica-Bold').fontSize(17).text(clean(isDeposit || !r.appointment_date ? `Déposé le ${date(r.created_at)}` : `${frDay(r.appointment_date)} à ${String(r.appointment_time || '').replace(':', 'h')}`), L + 16, y + 26, { width: R - L - 32 });
    doc.font('Helvetica').fontSize(10).text(clean(`${r.agency}${r.agency_address ? ' — ' + r.agency_address : ''}`), L + 16, y + 50, { width: R - L - 32 });
    y += 90;

    // Statut
    doc.roundedRect(L, y, R - L, 26, 4).fill('#EFF4FF');
    doc.fillColor(COBALT).font('Helvetica-Bold').fontSize(10).text(clean(`Statut : ${REPAIR_STATUS[r.status] || r.status}`), L + 12, y + 8);
    if (r.quote_amount) doc.fillColor(INK).text(clean(`Devis : ${fmt(r.quote_amount)}`), L + 200, y + 8, { width: R - L - 212, align: 'right' });
    y += 42;

    // Appareil & client
    const colW = (R - L - 16) / 2;
    const box = (x, title, lines) => {
      doc.roundedRect(x, y, colW, 84, 6).lineWidth(0.8).stroke('#E4E4E9');
      doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8).text(title, x + 12, y + 10, { characterSpacing: 0.8 });
      let yy = y + 26;
      lines.forEach(([t, bold]) => { doc.fillColor(INK).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(bold ? 12 : 9.5).text(clean(t), x + 12, yy, { width: colW - 24 }); yy = doc.y + 3; });
    };
    box(L, 'APPAREIL', [[`${r.brand} ${r.model}`, true], ...(r.imei ? [[`IMEI : ${r.imei}`]] : [])]);
    box(L + colW + 16, 'CLIENT', [[r.customer_name, true], [`Tél. / WhatsApp : ${r.phone}`]]);
    y += 100;

    // Problèmes signalés
    doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8).text('PROBLÈME(S) SIGNALÉ(S)', L, y, { characterSpacing: 0.8 });
    y += 16;
    (r.issue_labels || []).forEach((label) => {
      doc.circle(L + 5, y + 5, 3).fill(BOLT);
      doc.fillColor(INK).font('Helvetica').fontSize(10.5).text(clean(label), L + 16, y);
      y = doc.y + 5;
    });
    if (r.description) {
      y += 4;
      const h = doc.font('Helvetica').fontSize(9.5).heightOfString(clean(r.description), { width: R - L - 24 }) + 28;
      doc.roundedRect(L, y, R - L, h, 6).fill('#F8F8FA');
      doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8).text('DESCRIPTION DU CLIENT', L + 12, y + 9);
      doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(clean(r.description), L + 12, y + 21, { width: R - L - 24 });
      y += h;
    }
    y += 16;

    if (isReceipt) {
      doc.roundedRect(L, y, R - L, 96, 6).fill('#EFF4FF');
      doc.fillColor(COBALT).font('Helvetica-Bold').fontSize(11).text(isDeposit ? 'À conserver' : 'Le jour du rendez-vous', L + 14, y + 12);
      doc.fillColor(INK).font('Helvetica').fontSize(9).text(clean(isDeposit
        ? `• Ce reçu (ou la référence ${r.ref}) vous sera demandé pour récupérer votre téléphone.\n`
        + '• Diagnostic gratuit : le devis vous est communiqué avant toute réparation.\n'
        + '• Nous vous prévenons par téléphone ou WhatsApp dès que votre téléphone est prêt.\n'
        + `• Une question ? Appelez-nous au ${settings.phone || ''}.`
        : `• Présentez ce bon (ou la référence ${r.ref}) à l'accueil de l'atelier.\n`
        + '• Apportez votre téléphone avec son chargeur si possible, et sauvegardez vos données.\n'
        + '• Pensez au code de déverrouillage : il peut être nécessaire pour tester l’appareil.\n'
        + '• Diagnostic gratuit : le devis vous est communiqué avant toute réparation.\n'
        + `• Un empêchement ? Prévenez-nous au ${settings.phone || ''}.`), L + 14, y + 30, { width: R - L - 28, lineGap: 2 });
    } else {
      // Fiche atelier : cases à remplir
      const fields = ['Code / schéma de déverrouillage', 'État à la réception (rayures, chocs)', 'Diagnostic du technicien', 'Pièce(s) remplacée(s)', 'Montant facturé'];
      fields.forEach((f) => {
        if (y > doc.page.height - 170) return;
        doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8).text(clean(f.toUpperCase()), L, y);
        doc.moveTo(L, y + 26).lineTo(R, y + 26).lineWidth(0.6).dash(2, { space: 3 }).stroke('#C4C4CC').undash();
        y += 36;
      });
      const sy = doc.page.height - 140;
      ['Signature du technicien', 'Signature du client (dépôt / retrait)'].forEach((t, i) => {
        const x = L + i * (colW + 16);
        doc.roundedRect(x, sy, colW, 60, 6).lineWidth(0.8).dash(3, { space: 3 }).stroke('#C4C4CC').undash();
        doc.fillColor(GREY).font('Helvetica').fontSize(8).text(clean(t), x + 10, sy + 8);
      });
    }
    doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text(
      clean(`${settings.store_name || "Frarence's All Biz"}  •  Réparation toutes marques (hors Tecno, itel, Infinix)  •  ${settings.email || ''}`),
      L, doc.page.height - 60, { width: R - L, align: 'center', lineBreak: false });
    // Fiche atelier : photos du téléphone envoyées par le client (page 2)
    const pics = isReceipt ? [] : (r.photo_paths || []).filter((f) => /\.(jpe?g|png)$/i.test(f));
    if (pics.length) {
      doc.addPage();
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(14).text(clean(`Photos envoyées par le client — ${r.ref}`), L, 40);
      doc.fillColor(GREY).font('Helvetica').fontSize(9).text(clean(`${r.brand} ${r.model} · ${r.customer_name}`), L, 60);
      const cw = (R - L - 16) / 2, ch = 330;
      pics.forEach((f, i) => {
        const x = L + (i % 2) * (cw + 16), y0 = 86 + Math.floor(i / 2) * (ch + 16);
        try { doc.image(f, x, y0, { fit: [cw, ch], align: 'center', valign: 'center' }); } catch { /* image illisible */ }
        doc.roundedRect(x, y0, cw, ch, 6).lineWidth(0.6).stroke('#E4E4E9');
      });
    }
    doc.end();
  });
}

const PAY = { especes: 'Espèces', wave: 'Wave', orange: 'Orange Money', mtn: 'MTN MoMo', moov: 'Moov Money', compte: 'Sur le compte du partenaire' };
const dayFr = (d) => (d ? new Date(String(d).slice(0, 10) + 'T00:00:00Z').toLocaleDateString('fr-FR', { timeZone: 'UTC', day: '2-digit', month: '2-digit', year: '2-digit' }) : '');

// En-tête noir commun (logo + titre à droite)
function header(doc, settings, title, refv, sub) {
  const W = doc.page.width, L = 40, R = W - 40;
  doc.rect(0, 0, W, 96).fill(INK);
  doc.roundedRect(L, 18, 70, 60, 6).fill('#FFFFFF');
  drawLogo(doc, L + 9, 24, 48);
  doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text("FRARENCE'S ALL BIZ", L + 84, 26);
  doc.fillColor(BOLT).font('Helvetica-Bold').fontSize(8).text('ATELIER RÉPARATION SMARTPHONES', L + 84, 45, { characterSpacing: 1 });
  doc.fillColor('#C4C4CC').font('Helvetica').fontSize(8).text(clean(settings.phone || ''), L + 84, 60, { width: 260 });
  doc.fillColor('#FFFFFF').font('Helvetica').fontSize(9).text(clean(title), R - 220, 26, { width: 220, align: 'right' });
  doc.fillColor(BOLT).font('Helvetica-Bold').fontSize(18).text(clean(refv), R - 220, 40, { width: 220, align: 'right' });
  if (sub) doc.fillColor('#C4C4CC').font('Helvetica').fontSize(8).text(clean(sub), R - 220, 64, { width: 220, align: 'right' });
}
function footer(doc, settings) {
  doc.page.margins.bottom = 0;
  doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text(
    clean(`${settings.store_name || "Frarence's All Biz"}  •  ${settings.address || 'Abidjan'}  •  ${settings.phone || ''}`),
    40, doc.page.height - 50, { width: doc.page.width - 80, align: 'center', lineBreak: false });
}

// Reçu de prestation : remis au client (ou au partenaire) quand le téléphone est rendu
function buildServiceReceiptPdf(r, settings = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 30, info: { Title: `Reçu de prestation ${r.ref}` } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const W = doc.page.width, L = 30, R = W - 30;
    // En-tête compact (A5)
    doc.rect(0, 0, W, 78).fill(INK);
    doc.roundedRect(L, 14, 56, 50, 5).fill('#FFFFFF');
    drawLogo(doc, L + 8, 19, 40);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(12).text("FRARENCE'S ALL BIZ", L + 66, 20);
    doc.fillColor(BOLT).font('Helvetica-Bold').fontSize(7).text('ATELIER RÉPARATION', L + 66, 36, { characterSpacing: 1 });
    doc.fillColor('#C4C4CC').font('Helvetica').fontSize(7).text(clean(settings.phone || ''), L + 66, 48, { width: 150 });
    doc.fillColor('#FFFFFF').font('Helvetica').fontSize(8).text('REÇU DE PRESTATION', R - 150, 20, { width: 150, align: 'right' });
    doc.fillColor(BOLT).font('Helvetica-Bold').fontSize(15).text(r.ref, R - 150, 32, { width: 150, align: 'right' });
    doc.fillColor('#C4C4CC').font('Helvetica').fontSize(7).text(clean(`Rendu le ${r.out_at ? date(r.out_at) : '—'}`), R - 150, 52, { width: 150, align: 'right' });

    let y = 94;
    const done = r.outcome !== 'non_repare';
    doc.roundedRect(L, y, R - L, 30, 5).fill(done ? '#DCFCE7' : '#FEE2E2');
    doc.fillColor(done ? '#047857' : '#B91C1C').font('Helvetica-Bold').fontSize(11).text(done ? 'RÉPARÉ' : 'NON RÉPARÉ — téléphone rendu', L + 12, y + 10);
    y += 42;
    const row = (k, v, bold) => {
      doc.fillColor(GREY).font('Helvetica').fontSize(8.5).text(clean(k), L, y, { width: 110 });
      doc.fillColor(INK).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).text(clean(v || '—'), L + 112, y, { width: R - L - 112 });
      y = Math.max(doc.y, y + 12) + 5;
    };
    if (r.partner) { row('Partenaire', r.partner.name, true); if (r.depositor) row('Déposé par', r.depositor); }
    else { row('Client', r.customer_name, true); if (r.phone) row('Téléphone', r.phone); }
    row('Appareil', `${r.brand} ${r.model}`, true);
    if (r.imei) row('IMEI', r.imei);
    row('Panne', [...(r.issue_labels || []), r.description].filter(Boolean).join(' · '));
    row('Déposé le', date(r.created_at));
    if (r.tech_name) row('Technicien', r.tech_name);
    y += 6;
    // Montants
    const lines = [];
    if (r.part_amount) lines.push(['Pièce', r.part_amount]);
    if (r.labor_amount) lines.push(["Main d'œuvre", r.labor_amount]);
    const boxH = 26 + lines.length * 16 + 30;
    doc.roundedRect(L, y, R - L, boxH, 6).fill(LIGHT);
    let yy = y + 12;
    doc.fillColor(GREY).font('Helvetica-Bold').fontSize(7.5).text('MONTANT DE LA PRESTATION', L + 12, yy, { characterSpacing: 0.8 }); yy += 16;
    lines.forEach(([k, v]) => { doc.fillColor(INK).font('Helvetica').fontSize(9.5).text(clean(k), L + 12, yy); doc.text(fmt(v), L + 12, yy, { width: R - L - 24, align: 'right' }); yy += 16; });
    doc.moveTo(L + 12, yy + 2).lineTo(R - 12, yy + 2).lineWidth(0.6).stroke('#D4D4DC');
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text('TOTAL', L + 12, yy + 9); doc.fillColor(COBALT).text(fmt(r.total_amount || 0), L + 12, yy + 9, { width: R - L - 24, align: 'right' });
    y += boxH + 8;
    if (r.payment_method) { doc.fillColor(GREY).font('Helvetica').fontSize(8.5).text(clean(`Règlement : ${PAY[r.payment_method] || r.payment_method}`), L, y); y = doc.y + 8; }
    // Signature de retrait
    doc.fillColor(GREY).font('Helvetica-Bold').fontSize(7.5).text(clean(`RÉCUPÉRÉ PAR : ${String(r.picked_by || r.customer_name).toUpperCase()}`), L, y, { characterSpacing: 0.6 });
    y += 12;
    doc.roundedRect(L, y, 170, 62, 5).lineWidth(0.6).dash(3, { space: 3 }).stroke('#C4C4CC').undash();
    if (r.signature_path) { try { doc.image(r.signature_path, L + 4, y + 3, { fit: [162, 56], align: 'center', valign: 'center' }); } catch { /* */ } }
    doc.fillColor(GREY).font('Helvetica').fontSize(7).text(done ? 'Garantie : conservez ce reçu. La garantie couvre la pièce remplacée, hors casse, oxydation ou ouverture par un tiers.' : 'Merci de votre confiance.', L + 184, y + 6, { width: R - L - 184, lineGap: 1.5 });
    doc.page.margins.bottom = 0;
    doc.fillColor(GREY).font('Helvetica').fontSize(6.5).text(clean(`${settings.store_name || "Frarence's All Biz"} • ${settings.address || 'Abidjan'}`), L, doc.page.height - 34, { width: R - L, align: 'center', lineBreak: false });
    doc.end();
  });
}

// Point partenaire : même présentation que la fiche papier (dépôt, déposant, modèle, IMEI, problème, statut, sortie, récupéré par, montant)
function buildStatementPdf(st, partner, rows, settings = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', layout: 'landscape', margin: 30, info: { Title: `Point ${partner.name} ${st.period_start} - ${st.period_end}` } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const L = 30, R = doc.page.width - 30;
    header(doc, settings, st.preview ? 'FICHE PARTENAIRE (APERÇU)' : 'POINT PARTENAIRE', st.preview ? partner.name.slice(0, 22) : st.ref, `Période du ${dayFr(st.period_start)} au ${dayFr(st.period_end)}`);
    let y = 110;
    doc.fillColor(GREY).font('Helvetica-Bold').fontSize(8).text('PARTENAIRE', L, y, { characterSpacing: 0.8 });
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(15).text(clean(partner.name), L, y + 11);
    doc.fillColor(GREY).font('Helvetica').fontSize(9).text(clean([partner.contact_name, partner.phone].filter(Boolean).join(' · ')), L, y + 30);
    const repaired = rows.filter((r) => r.status === 'recuperee');
    const tiles = [['TÉLÉPHONES', String(rows.length)], ['RENDUS', String(repaired.length)], ['MONTANT', fmt(st.total)]];
    tiles.forEach(([k, v], i) => {
      const w = 130, x = R - (3 - i) * (w + 8) + 8;
      doc.roundedRect(x, y, w, 44, 6).fill(i === 2 ? BOLT : LIGHT);
      doc.fillColor(i === 2 ? INK : GREY).font('Helvetica-Bold').fontSize(7.5).text(k, x + 10, y + 8, { characterSpacing: 0.8 });
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(14).text(clean(v), x + 10, y + 21, { width: w - 20 });
    });
    y += 62;
    const cols = [['DÉPÔT', 52], ['DÉPOSANT', 82], ['MODÈLE', 110], ['IMEI', 92], ['PROBLÈME', 150], ['STATUT', 70], ['SORTIE', 52], ['RÉCUPÉRÉ PAR', 106], ['MONTANT', 68]];
    const drawHead = () => {
      doc.rect(L, y, R - L, 20).fill(INK);
      let x = L;
      cols.forEach(([t, w]) => { doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5).text(t, x + 4, y + 7, { width: w - 8, align: t === 'MONTANT' ? 'right' : 'left' }); x += w; });
      y += 20;
    };
    drawHead();
    const ST = { recuperee: 'Rendu', annulee: 'Annulé', prete: 'Prêt', en_reparation: 'En réparation', en_diagnostic: 'En diagnostic' };
    rows.forEach((r, i) => {
      const cells = [dayFr(r.created_at), r.depositor || '', `${r.brand} ${r.model}`, r.imei || '', [...(r.issue_labels || []), r.description].filter(Boolean).join(' · '),
        r.status === 'recuperee' ? (r.outcome === 'non_repare' ? 'Rendu non réparé' : 'OK réparé') : (ST[r.status] || 'À l’atelier'),
        r.out_at ? dayFr(r.out_at) : '', r.picked_by || '', r.status === 'recuperee' ? fmt(r.total_amount || 0) : ''];
      doc.font('Helvetica').fontSize(8);
      const h = Math.max(22, ...cells.map((c, k) => doc.heightOfString(clean(c), { width: cols[k][1] - 8 }) + 10));
      if (y + h > doc.page.height - 70) { doc.addPage(); y = 40; drawHead(); }
      if (i % 2) doc.rect(L, y, R - L, h).fill('#F8F8FA');
      let x = L;
      cells.forEach((c, k) => {
        const isAmt = k === 8;
        doc.fillColor(k === 5 && /OK/.test(c) ? '#047857' : INK).font(isAmt || k === 2 ? 'Helvetica-Bold' : 'Helvetica').fontSize(8).text(clean(c), x + 4, y + 5, { width: cols[k][1] - 8, align: isAmt ? 'right' : 'left' });
        x += cols[k][1];
      });
      doc.moveTo(L, y + h).lineTo(R, y + h).lineWidth(0.4).stroke('#E4E4E9');
      y += h;
    });
    if (!rows.length) { doc.fillColor(GREY).font('Helvetica').fontSize(10).text('Aucun téléphone sur cette période.', L, y + 12); y += 30; }
    if (y > doc.page.height - 120) { doc.addPage(); y = 40; }
    y += 10;
    doc.roundedRect(R - 240, y, 240, 34, 6).fill(INK);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(10).text('TOTAL À RÉGLER', R - 228, y + 12);
    doc.fillColor(BOLT).fontSize(13).text(fmt(st.total), R - 228, y + 10, { width: 216, align: 'right' });
    if (st.paid_at) doc.fillColor('#047857').font('Helvetica-Bold').fontSize(10).text(clean(`PAYÉ le ${dayFr(st.paid_at)} (${PAY[st.paid_method] || st.paid_method || ''})`), L, y + 12);
    y += 54;
    ['Pour FAB (cachet et signature)', `Pour ${partner.name}`].forEach((t, i) => {
      const w = 220, x = i ? R - w : L;
      doc.roundedRect(x, y, w, 56, 6).lineWidth(0.7).dash(3, { space: 3 }).stroke('#C4C4CC').undash();
      doc.fillColor(GREY).font('Helvetica').fontSize(8).text(clean(t), x + 10, y + 8);
    });
    footer(doc, settings);
    doc.end();
  });
}

// Dépôt groupé (plusieurs téléphones du même client ou partenaire) :
// « bon de dépôt » à l'arrivée, « reçu de prestation » quand les téléphones sont rendus
function buildDepositPdf(g, settings = {}, type = 'depot') {
  return new Promise((resolve, reject) => {
    const receipt = type === 'prestation';
    const items = receipt ? g.items.filter((r) => r.status === 'recuperee') : g.items;
    const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `${receipt ? 'Reçu de prestation' : 'Bon de dépôt'} ${g.deposit_ref}` } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const L = 40, R = doc.page.width - 40;
    header(doc, settings, receipt ? 'REÇU DE PRESTATION' : 'BON DE DÉPÔT', g.deposit_ref, `${items.length} téléphone(s) · ${receipt ? 'rendu(s)' : 'déposé(s) le ' + date(g.created_at)}`);
    let y = 112;
    const kv = (k, v, x, w) => { doc.fillColor(GREY).font('Helvetica-Bold').fontSize(7.5).text(clean(k), x, y, { characterSpacing: 0.6 }); doc.fillColor(INK).font('Helvetica-Bold').fontSize(11).text(clean(v || '—'), x, y + 10, { width: w }); };
    if (g.partner) { kv('PARTENAIRE', g.partner.name, L, 250); kv('DÉPOSÉ PAR', g.depositor || '—', L + 270, 220); }
    else { kv('CLIENT', g.customer_name, L, 250); kv('TÉLÉPHONE', g.phone || '—', L + 270, 220); }
    y += 40;
    // Tableau des téléphones
    const cols = receipt
      ? [['#', 18], ['APPAREIL / IMEI', 170], ['PANNE', 150], ['RÉSULTAT', 75], ['MONTANT', R - L - 413]]
      : [['#', 18], ['APPAREIL / IMEI', 180], ['PANNE', 215], ['PRIX ANNONCÉ', R - L - 413]];
    const head = () => {
      doc.rect(L, y, R - L, 20).fill(INK);
      let x = L;
      cols.forEach(([t, w], i) => { doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(7.5).text(t, x + 5, y + 7, { width: w - 10, align: i === cols.length - 1 ? 'right' : 'left' }); x += w; });
      y += 20;
    };
    head();
    let total = 0;
    items.forEach((r, i) => {
      const panne = [...(r.issue_labels || []), r.description].filter(Boolean).join(' · ') || '—';
      const amount = receipt ? r.total_amount || 0 : r.quote_amount || 0;
      total += amount;
      const cells = receipt
        ? [String(i + 1), `${r.brand} ${r.model}${r.imei ? '\nIMEI ' + r.imei : ''}`, panne, r.outcome === 'non_repare' ? 'Non réparé' : 'Réparé', amount ? fmt(amount) : '—']
        : [String(i + 1), `${r.brand} ${r.model}${r.imei ? '\nIMEI ' + r.imei : ''}`, panne, amount ? fmt(amount) : 'À définir'];
      doc.font('Helvetica').fontSize(8.5);
      const h = Math.max(...cells.map((c, j) => doc.heightOfString(clean(c), { width: cols[j][1] - 10 }))) + 12;
      if (y + h > doc.page.height - 190) { doc.addPage(); y = 40; head(); }
      if (i % 2) doc.rect(L, y, R - L, h).fill(LIGHT);
      let x = L;
      cells.forEach((c, j) => {
        const last = j === cells.length - 1;
        doc.fillColor(receipt && j === 3 ? (r.outcome === 'non_repare' ? '#B91C1C' : '#047857') : INK).font(j === 1 || last ? 'Helvetica-Bold' : 'Helvetica').fontSize(8.5)
          .text(clean(c), x + 5, y + 6, { width: cols[j][1] - 10, align: last ? 'right' : 'left' });
        x += cols[j][1];
      });
      y += h;
    });
    doc.moveTo(L, y).lineTo(R, y).lineWidth(0.6).stroke('#D4D4DC');
    y += 10;
    doc.roundedRect(R - 230, y, 230, 34, 6).fill(INK);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(9).text(receipt ? 'TOTAL' : 'TOTAL ANNONCÉ', R - 220, y + 12);
    doc.fillColor(BOLT).fontSize(13).text(fmt(total), R - 220, y + 10, { width: 210, align: 'right' });
    if (receipt && g.payment_method) doc.fillColor(GREY).font('Helvetica').fontSize(8.5).text(clean(`Règlement : ${PAY[g.payment_method] || g.payment_method}`), L, y + 4);
    y += 52;
    if (y > doc.page.height - 170) { doc.addPage(); y = 40; }
    if (receipt) {
      doc.fillColor(GREY).font('Helvetica-Bold').fontSize(7.5).text(clean(`RÉCUPÉRÉ PAR : ${String(g.picked_by || g.customer_name || '').toUpperCase()}`), L, y, { characterSpacing: 0.6 });
      doc.roundedRect(L, y + 12, 220, 70, 5).lineWidth(0.6).dash(3, { space: 3 }).stroke('#C4C4CC').undash();
      if (g.signature_path) { try { doc.image(g.signature_path, L + 4, y + 15, { fit: [212, 64], align: 'center', valign: 'center' }); } catch { /* */ } }
      doc.fillColor(GREY).font('Helvetica').fontSize(8).text('Garantie : conservez ce reçu. La garantie couvre la pièce remplacée, hors casse, oxydation ou ouverture par un tiers.', L + 240, y + 16, { width: R - L - 240, lineGap: 2 });
    } else {
      doc.fillColor(GREY).font('Helvetica').fontSize(8).text("Les prix annoncés sont indicatifs : le montant final dépend du diagnostic et des pièces. Les téléphones non récupérés dans les 60 jours après l'avis de fin de réparation restent sous la responsabilité du client. Présentez ce bon (ou sa référence) pour récupérer vos téléphones.", L, y, { width: R - L, lineGap: 2 });
      y = doc.y + 16;
      ['Signature du client', 'Pour FAB'].forEach((t, i) => { const x = L + i * ((R - L) / 2 + 10); doc.roundedRect(x, y, (R - L) / 2 - 10, 60, 5).lineWidth(0.6).stroke('#C4C4CC'); doc.fillColor(GREY).font('Helvetica-Bold').fontSize(7.5).text(t.toUpperCase(), x + 8, y + 6); });
    }
    footer(doc, settings);
    doc.end();
  });
}

// Reçu de vente boutique (caisse) : une ou plusieurs lignes du même client le même jour
function buildSaleReceiptPdf(g, settings = {}) {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', margin: 30, info: { Title: `Reçu de vente ${g.ref}` } });
    const chunks = [];
    doc.on('data', (c) => chunks.push(c)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    const W = doc.page.width, L = 30, R = W - 30;
    doc.rect(0, 0, W, 78).fill(INK);
    doc.roundedRect(L, 14, 56, 50, 5).fill('#FFFFFF');
    drawLogo(doc, L + 8, 19, 40);
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(12).text("FRARENCE'S ALL BIZ", L + 66, 20);
    doc.fillColor(BOLT).font('Helvetica-Bold').fontSize(7).text('BOUTIQUE · TÉLÉPHONES & ACCESSOIRES', L + 66, 36, { characterSpacing: 1 });
    doc.fillColor('#C4C4CC').font('Helvetica').fontSize(7).text(clean(settings.phone || ''), L + 66, 48, { width: 150 });
    doc.fillColor('#FFFFFF').font('Helvetica').fontSize(8).text('REÇU DE VENTE', R - 150, 20, { width: 150, align: 'right' });
    doc.fillColor(BOLT).font('Helvetica-Bold').fontSize(15).text(g.ref, R - 150, 32, { width: 150, align: 'right' });
    doc.fillColor('#C4C4CC').font('Helvetica').fontSize(7).text(clean(`Le ${date(g.created_at)}`), R - 150, 52, { width: 150, align: 'right' });

    let y = 94;
    const row = (k, v, bold) => {
      doc.fillColor(GREY).font('Helvetica').fontSize(8.5).text(clean(k), L, y, { width: 90 });
      doc.fillColor(INK).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(9.5).text(clean(v || '—'), L + 92, y, { width: R - L - 92 });
      y = Math.max(doc.y, y + 12) + 5;
    };
    row('Client', g.customer_name || 'Client de passage', true);
    if (g.customer_phone) row('Téléphone', g.customer_phone);
    if (g.user_name) row('Vendu par', g.user_name);
    y += 6;
    // Articles
    const cx = { qty: R - 190, pu: R - 150, tot: R - 80 };
    doc.rect(L, y, R - L, 20).fill(LIGHT);
    doc.fillColor(GREY).font('Helvetica-Bold').fontSize(7.5);
    doc.text('ARTICLE', L + 8, y + 7); doc.text('QTÉ', cx.qty, y + 7, { width: 30, align: 'center' });
    doc.text('PRIX', cx.pu, y + 7, { width: 64, align: 'right' }); doc.text('TOTAL', cx.tot, y + 7, { width: 72, align: 'right' });
    y += 26;
    for (const it of g.lines) {
      if (y > doc.page.height - 190) { doc.addPage(); y = 40; }
      doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(clean(it.label), L + 8, y, { width: cx.qty - L - 14 });
      const h = doc.y;
      doc.font('Helvetica').fontSize(9.5).text(String(it.qty), cx.qty, y, { width: 30, align: 'center' });
      doc.text(fmt(it.unit_price), cx.pu, y, { width: 64, align: 'right' });
      doc.font('Helvetica-Bold').text(fmt(it.total), cx.tot, y, { width: 72, align: 'right' });
      y = Math.max(h, y + 12) + 6;
      doc.moveTo(L, y - 3).lineTo(R, y - 3).lineWidth(0.4).stroke('#E4E4EA');
    }
    y += 6;
    const total = g.lines.reduce((a, x) => a + x.total, 0), paid = g.lines.reduce((a, x) => a + x.paid_amount, 0), rest = total - paid;
    const boxH = rest > 0 ? 70 : 36;
    doc.roundedRect(L, y, R - L, boxH, 6).fill(LIGHT);
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(12).text('TOTAL', L + 12, y + 12); doc.fillColor(COBALT).text(fmt(total), L + 12, y + 12, { width: R - L - 24, align: 'right' });
    if (rest > 0) {
      doc.fillColor(INK).font('Helvetica').fontSize(9.5).text('Déjà payé', L + 12, y + 34); doc.text(fmt(paid), L + 12, y + 34, { width: R - L - 24, align: 'right' });
      doc.fillColor('#B91C1C').font('Helvetica-Bold').text('Reste à payer', L + 12, y + 50); doc.text(fmt(rest), L + 12, y + 50, { width: R - L - 24, align: 'right' });
    }
    y += boxH + 10;
    const pays = [...new Set(g.lines.map((x) => PAY[x.payment_method] || x.payment_method).filter(Boolean))];
    if (pays.length) { doc.fillColor(GREY).font('Helvetica').fontSize(8.5).text(clean(`Règlement : ${pays.join(', ')}${rest > 0 ? ' · paiement partiel' : ' · payé'}`), L, y); y = doc.y + 6; }
    const notes = g.lines.map((x) => x.note).filter(Boolean);
    if (notes.length) { doc.fillColor(GREY).font('Helvetica').fontSize(8).text(clean(`Note : ${notes.join(' · ')}`), L, y, { width: R - L }); y = doc.y + 6; }
    doc.fillColor(GREY).font('Helvetica').fontSize(7.5).text('Merci pour votre achat ! Conservez ce reçu.', L, y + 8, { width: R - L, align: 'center' });
    doc.page.margins.bottom = 0;
    doc.fillColor(GREY).font('Helvetica').fontSize(6.5).text(clean(`${settings.store_name || "Frarence's All Biz"} • ${settings.address || 'Abidjan'}`), L, doc.page.height - 34, { width: R - L, align: 'center', lineBreak: false });
    doc.end();
  });
}

module.exports = { buildOrderPdf, buildRepairPdf, buildServiceReceiptPdf, buildStatementPdf, buildDepositPdf, buildSaleReceiptPdf };
