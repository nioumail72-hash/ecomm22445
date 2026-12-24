// Restauration d'une sauvegarde (ZIP de backup.js, ou un fichier .db de DATA_DIR/sauvegardes) depuis l'admin, sans redémarrage.
// 1. le fichier arrive par morceaux (connexion lente, coupures) ; 2. il est contrôlé sans rien changer au site ;
// 3. après confirmation : copie de sécurité, photos, puis données remplacées en une seule transaction (tout ou rien).
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { promisify } = require('util');
const execFile = promisify(require('child_process').execFile);
const express = require('express');
const { DatabaseSync } = require('node:sqlite');

const PREFIX = 'fab-restauration-';
const CHUNK = 1024 * 1024; // 1 Mo
const MAX_UPLOAD = 2 * 1024 * 1024 * 1024;
const MAX_CONTENT = 4 * 1024 * 1024 * 1024;
const q = (s) => `"${String(s).replace(/"/g, '""')}"`;
const lit = (s) => `'${String(s).replace(/'/g, "''")}'`;
const mo = (n) => `${Math.ceil(n / 1048576)} Mo`;
const fail = (msg, status = 400) => Object.assign(new Error(msg), { status });

// ---------- Lecture du ZIP ----------
async function readAt(fh, pos, len) {
  const b = Buffer.alloc(len);
  const { bytesRead } = await fh.read(b, 0, len, pos);
  if (bytesRead !== len) throw fail('Fichier ZIP incomplet ou abîmé.');
  return b;
}
async function zipEntries(file) {
  const bad = () => fail('Fichier ZIP incomplet ou abîmé. Téléchargez-le à nouveau.');
  const fh = await fs.promises.open(file, 'r');
  try {
    const { size } = await fh.stat();
    if (size < 22) throw bad();
    const tail = await readAt(fh, Math.max(0, size - 65557), Math.min(size, 65557));
    const at = tail.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
    if (at < 0 || at + 22 > tail.length) throw bad();
    const count = tail.readUInt16LE(at + 10), len = tail.readUInt32LE(at + 12), start = tail.readUInt32LE(at + 16);
    if (start + len > size) throw bad();
    const dir = await readAt(fh, start, len);
    const out = [];
    let total = 0;
    for (let p = 0, i = 0; i < count; i++) {
      if (p + 46 > dir.length || dir.readUInt32LE(p) !== 0x02014b50) throw bad();
      const nameLen = dir.readUInt16LE(p + 28);
      const e = {
        flags: dir.readUInt16LE(p + 8), method: dir.readUInt16LE(p + 10), crc: dir.readUInt32LE(p + 16),
        packed: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24), offset: dir.readUInt32LE(p + 42),
        name: dir.toString('utf8', p + 46, p + 46 + nameLen).replace(/\\/g, '/'),
      };
      p += 46 + nameLen + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
      if (e.name.endsWith('/')) continue;
      if (e.flags & 1) throw fail('Ce ZIP est protégé par un mot de passe.');
      if (e.method !== 0 && e.method !== 8) throw fail('Format de compression non pris en charge : utilisez le ZIP téléchargé depuis l’admin.');
      if (e.name.startsWith('/') || /[\0:]/.test(e.name) || e.name.split('/').some((s) => !s || s === '.' || s === '..')) throw fail('Ce ZIP contient un chemin de fichier non autorisé.');
      total += e.size;
      out.push(e);
    }
    if (total > MAX_CONTENT) throw fail('Sauvegarde trop volumineuse.');
    return out;
  } finally { await fh.close(); }
}
async function extract(zip, e, dest) {
  const fh = await fs.promises.open(zip, 'r');
  let start;
  try {
    const h = await readAt(fh, e.offset, 30);
    if (h.readUInt32LE(0) !== 0x04034b50) throw fail('Fichier ZIP abîmé.');
    start = e.offset + 30 + h.readUInt16LE(26) + h.readUInt16LE(28);
  } finally { await fh.close(); }
  let crc = 0, size = 0;
  const check = new Transform({
    transform(c, _, cb) { size += c.length; if (size > e.size) return cb(fail(`Fichier abîmé dans le ZIP : ${e.name}`)); crc = zlib.crc32(c, crc); cb(null, c); },
  });
  if (!e.packed) await fs.promises.writeFile(dest, '');
  else {
    const src = fs.createReadStream(zip, { start, end: start + e.packed - 1 });
    const steps = e.method === 8 ? [src, zlib.createInflateRaw(), check] : [src, check];
    await pipeline(...steps, fs.createWriteStream(dest));
  }
  if (size !== e.size || crc !== e.crc) throw fail(`Fichier abîmé dans le ZIP : ${e.name}`);
}

// ---------- Contrôle de la base ----------
function tables(db, schema = 'main') {
  const names = db.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all().map((r) => r.name);
  return new Map(names.map((n) => [n, db.prepare(`PRAGMA ${schema}.table_info(${q(n)})`).all().map((c) => c.name)]));
}
const COUNTS = [
  ['Produits', 'SELECT COUNT(*) AS n FROM products'], ['Commandes', 'SELECT COUNT(*) AS n FROM orders'],
  ['Réparations / SAV', 'SELECT COUNT(*) AS n FROM repairs'], ['Ventes en caisse', 'SELECT COUNT(*) AS n FROM sales'],
  ['Encaissements', 'SELECT COUNT(*) AS n FROM payments'], ['Dépenses', 'SELECT COUNT(*) AS n FROM expenses'],
  ['Utilisateurs', 'SELECT COUNT(*) AS n FROM admin_users'],
];
const counts = (db) => COUNTS.map(([label, sql]) => ({ label, n: db.prepare(sql).get().n }));
const lastOrder = (db) => (db.prepare('SELECT MAX(created_at) AS d FROM orders').get() || {}).d || null;

function openStaged(dir) { return new DatabaseSync(path.join(dir, 'boutique.db')); }

async function prepareDb(dir, live) {
  let s;
  try {
    s = openStaged(dir);
    if (s.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok') throw new Error('abîmée');
  } catch { throw fail('La base de données de cette sauvegarde est abîmée.'); } finally { if (s) s.close(); }
  s = openStaged(dir);
  let theirs;
  try { theirs = tables(s); } finally { s.close(); }
  if (!['products', 'orders', 'settings', 'admin_users'].every((t) => theirs.has(t))) throw fail('Ce fichier n’est pas une sauvegarde de cette boutique.');
  const ours = tables(live);
  for (const [t, cols] of theirs) {
    if (!ours.has(t) || cols.some((c) => !ours.get(t).includes(c))) throw fail('Cette sauvegarde vient d’une version plus récente du site. Mettez d’abord le site à jour.');
  }
  // Sauvegarde plus ancienne : mise à niveau par le code du site, à part, dans un autre processus
  const code = "const d=require('./db');d.fixBrandName();d.seedRepairDevices();d.migrateCatalogV2();d.migrateCatalogV3();d.migrateCatalogV4();d.migrateCatalogV5();d.migrateCatalogV6();d.db.close();";
  try {
    await execFile(process.execPath, ['--disable-warning=ExperimentalWarning', '-e', code], { cwd: __dirname, env: { ...process.env, DATA_DIR: dir }, timeout: 120000 });
  } catch (e) { console.error('✗ Mise à niveau de la sauvegarde :', e.message); throw fail('Cette sauvegarde n’a pas pu être mise à niveau pour cette version du site.'); }
}

// Remplace toutes les données de la base ouverte par celles de la sauvegarde : tout ou rien
function copyData(db, file) {
  db.exec(`ATTACH DATABASE ${lit(file)} AS sauvegarde`);
  try {
    db.exec('PRAGMA foreign_keys = OFF');
    db.transaction(() => {
      const theirs = tables(db, 'sauvegarde');
      for (const [t, cols] of tables(db)) {
        db.exec(`DELETE FROM main.${q(t)}`);
        const common = theirs.has(t) ? cols.filter((c) => theirs.get(t).includes(c)).map(q).join(', ') : '';
        if (common) db.exec(`INSERT INTO main.${q(t)} (${common}) SELECT ${common} FROM sauvegarde.${q(t)}`);
      }
      const seq = (s) => db.prepare(`SELECT 1 FROM ${s}.sqlite_master WHERE name = 'sqlite_sequence'`).get();
      if (seq('main') && seq('sauvegarde')) db.exec('DELETE FROM main.sqlite_sequence; INSERT INTO main.sqlite_sequence (name, seq) SELECT name, seq FROM sauvegarde.sqlite_sequence');
    })();
  } finally {
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('DETACH DATABASE sauvegarde');
  }
}

module.exports = ({ db, DATA_DIR, UPLOAD_DIR, onRestored }) => {
  const r = express.Router();
  let busy = false;
  const dirOf = (id) => {
    if (!/^[a-f0-9]{32}$/.test(String(id))) throw fail('Envoi inconnu.', 404);
    const dir = path.join(os.tmpdir(), PREFIX + id);
    if (!fs.existsSync(dir)) throw fail('Envoi expiré : choisissez à nouveau le fichier.', 404);
    return dir;
  };
  const wrap = (fn) => async (req, res) => {
    try { await fn(req, res); } catch (e) {
      if (!e.status) console.error('✗ Restauration :', e);
      if (!res.headersSent) res.status(e.status || 500).json({ error: e.status ? e.message : 'Restauration impossible, les données du site n’ont pas été remplacées : ' + e.message });
    }
  };
  const exclusive = (fn) => wrap(async (req, res) => {
    if (busy) throw fail('Une restauration est déjà en cours.', 409);
    busy = true;
    try { await fn(req, res); } finally { busy = false; }
  });
  const isDb = async (file) => {
    const fh = await fs.promises.open(file, 'r');
    try { const b = Buffer.alloc(16); await fh.read(b, 0, 16, 0); return b.toString('latin1') === 'SQLite format 3\0'; } finally { await fh.close(); }
  };
  // Contenu du ZIP : la base, et les photos avec leur destination
  const readZip = async (zip) => {
    const all = await zipEntries(zip);
    const base = all.filter((e) => e.name.split('/').pop() === 'boutique.db').sort((a, b) => a.name.length - b.name.length)[0];
    if (!base) throw fail('Ce ZIP ne contient pas « boutique.db » : choisissez le fichier téléchargé avec « Télécharger la sauvegarde ».');
    const root = base.name.slice(0, -'boutique.db'.length); // ZIP refait à la main : tout peut être dans un sous-dossier
    const files = [];
    for (const e of all) {
      if (e === base || !e.name.startsWith(root)) continue;
      const parts = e.name.slice(root.length).split('/');
      if (parts.length < 2 || parts[0] === 'sauvegardes') continue; // anciennes copies : inutiles ici
      files.push({ e, dest: parts[0] === 'uploads' ? path.join(UPLOAD_DIR, ...parts.slice(1)) : path.join(DATA_DIR, ...parts) });
    }
    return { base, files };
  };
  const sameSize = (f) => { try { return fs.statSync(f.dest).size === f.e.size; } catch { return false; } };

  r.post('/start', wrap(async (req, res) => {
    const size = Number(req.body && req.body.size);
    if (!Number.isSafeInteger(size) || size < 100) throw fail('Fichier vide ou illisible.');
    if (size > MAX_UPLOAD) throw fail('Fichier trop volumineux (2 Go maximum).');
    if (busy) throw fail('Une restauration est déjà en cours.', 409);
    // Un seul envoi à la fois : les précédents, abandonnés, sont effacés
    for (const n of fs.readdirSync(os.tmpdir())) if (n.startsWith(PREFIX)) fs.rmSync(path.join(os.tmpdir(), n), { recursive: true, force: true });
    const st = fs.statfsSync(os.tmpdir());
    if (st.bavail * st.bsize < size * 1.2) throw fail(`Pas assez de place sur le serveur pour recevoir ce fichier (${mo(size)}).`);
    const id = crypto.randomBytes(16).toString('hex');
    const dir = path.join(os.tmpdir(), PREFIX + id);
    fs.mkdirSync(dir, { mode: 0o700 });
    fs.writeFileSync(path.join(dir, 'envoi'), '');
    fs.writeFileSync(path.join(dir, 'taille'), String(size));
    res.json({ id, chunk: CHUNK });
  }));

  r.put('/:id', express.raw({ type: 'application/octet-stream', limit: CHUNK }), wrap(async (req, res) => {
    const dir = dirOf(req.params.id), file = path.join(dir, 'envoi');
    const at = Number(req.query.at), size = Number(fs.readFileSync(path.join(dir, 'taille'), 'utf8'));
    if (!Buffer.isBuffer(req.body) || !req.body.length) throw fail('Morceau vide.');
    const have = fs.statSync(file).size;
    // Morceau déjà reçu (réponse perdue) ou décalé : on indique simplement où reprendre
    if (at === have && have + req.body.length <= size) fs.appendFileSync(file, req.body);
    res.json({ received: fs.statSync(file).size });
  }));

  r.post('/:id/check', exclusive(async (req, res) => {
    const dir = dirOf(req.params.id), file = path.join(dir, 'envoi');
    fs.rmSync(path.join(dir, 'pret'), { force: true });
    if (fs.statSync(file).size !== Number(fs.readFileSync(path.join(dir, 'taille'), 'utf8'))) throw fail('Envoi incomplet : recommencez.');
    for (const x of ['boutique.db', 'boutique.db-wal', 'boutique.db-shm']) fs.rmSync(path.join(dir, x), { force: true });
    let files = [];
    const onlyDb = await isDb(file);
    if (onlyDb) fs.copyFileSync(file, path.join(dir, 'boutique.db'));
    else {
      const z = await readZip(file);
      files = z.files;
      await extract(file, z.base, path.join(dir, 'boutique.db'));
    }
    await prepareDb(dir, db);
    const s = openStaged(dir);
    let out;
    try { out = { counts: counts(s), last_order: lastOrder(s) }; } finally { s.close(); }
    const now = counts(db);
    fs.writeFileSync(path.join(dir, 'pret'), '1');
    res.json({
      photos: files.length, only_db: onlyDb, last_order: out.last_order, last_order_now: lastOrder(db),
      counts: out.counts.map((c, i) => ({ label: c.label, backup: c.n, current: now[i].n })),
    });
  }));

  r.post('/:id/apply', exclusive(async (req, res) => {
    const dir = dirOf(req.params.id), file = path.join(dir, 'envoi'), staged = path.join(dir, 'boutique.db');
    if (!fs.existsSync(path.join(dir, 'pret'))) throw fail('Vérifiez d’abord la sauvegarde.');
    if (String((req.body && req.body.confirm) || '').trim().toUpperCase() !== 'RESTAURER') throw fail('Tapez RESTAURER pour confirmer.');
    const files = (await isDb(file)) ? [] : (await readZip(file)).files;
    // Place nécessaire : nouvelles photos + copie de sécurité + journal d'écriture de la base
    const size = (f) => { try { return fs.statSync(f).size; } catch { return 0; } };
    const need = files.filter((f) => !sameSize(f)).reduce((n, f) => n + f.e.size, 0) + size(path.join(DATA_DIR, 'boutique.db')) + 2 * size(staged) + 5 * 1048576;
    const st = fs.statfsSync(DATA_DIR);
    if (st.bavail * st.bsize < need) throw fail(`Pas assez de place sur le disque du site : il faut ${mo(need)}, il reste ${mo(st.bavail * st.bsize)}. Rien n’a été changé.`);
    // 1. Photos : ajoutées ou remplacées, jamais supprimées
    for (const f of files) {
      fs.mkdirSync(path.dirname(f.dest), { recursive: true });
      const tmp = `${f.dest}.${process.pid}.tmp`;
      try { await extract(file, f.e, tmp); fs.renameSync(tmp, f.dest); } catch (e) { fs.rmSync(tmp, { force: true }); throw e; }
    }
    // 2. Copie de sécurité puis remplacement, sans pause entre les deux : aucune commande ne peut se glisser au milieu
    const safeDir = path.join(DATA_DIR, 'sauvegardes');
    fs.mkdirSync(safeDir, { recursive: true });
    const safe = `avant-restauration-${new Date().toISOString().replace(/[:.]/g, '-')}.db`;
    db.exec(`VACUUM INTO ${lit(path.join(safeDir, safe))}`);
    copyData(db, staged);
    try { db.exec('PRAGMA wal_checkpoint(TRUNCATE); PRAGMA optimize'); } catch { /* */ }
    for (const n of fs.readdirSync(safeDir).filter((x) => x.startsWith('avant-restauration-')).sort().slice(0, -3)) fs.rmSync(path.join(safeDir, n), { force: true });
    fs.rmSync(dir, { recursive: true, force: true });
    console.log(`♻️  Sauvegarde restaurée par ${req.admin.name} (${files.length} photo(s)) — copie de sécurité ${safe}`);
    onRestored(req, files.length);
    res.json({ ok: true, photos: files.length, safety: safe });
  }));
  return r;
};
