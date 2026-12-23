// Sauvegarde complète de la boutique : base SQLite + photos, envoyées dans un seul fichier ZIP.
// Aucun module externe : le ZIP est écrit au fur et à mesure, un fichier à la fois.
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { promisify } = require('util');
const { once } = require('events');
const deflateRaw = promisify(zlib.deflateRaw);

const LIVE_DB = /^boutique\.db(-wal|-shm|-journal)?$/; // remplacée par une copie cohérente
const MAX = 0xffffffff; // limite du format ZIP classique (4 Go)

function* walk(dir, prefix = '') {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!prefix && LIVE_DB.test(e.name)) continue;
    const full = path.join(dir, e.name);
    if (e.isDirectory()) yield* walk(full, `${prefix}${e.name}/`);
    else if (e.isFile()) yield { full, name: `${prefix}${e.name}` };
  }
}

function dosTime(d) {
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1),
    date: ((Math.max(1980, d.getUTCFullYear()) - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

async function writeZip(files, out) {
  const central = [];
  let offset = 0;
  const write = async (buf) => {
    if (out.destroyed) throw new Error('téléchargement interrompu');
    offset += buf.length;
    if (offset > MAX) throw new Error('sauvegarde trop volumineuse (plus de 4 Go)');
    if (!out.write(buf)) await Promise.race([once(out, 'drain'), once(out, 'close')]);
  };
  for (const f of files) {
    let data, mtime;
    try { data = await fs.promises.readFile(f.full); mtime = (await fs.promises.stat(f.full)).mtime; }
    catch (e) { if (e.code === 'ENOENT') continue; throw e; } // photo supprimée entre-temps
    const name = Buffer.from(f.name, 'utf8');
    const packed = /\.(jpe?g|png|webp|gif|avif|zip)$/i.test(f.name) ? null : await deflateRaw(data);
    const body = packed || data;
    const { time, date } = dosTime(mtime);
    const meta = Buffer.alloc(26); // partie commune aux deux en-têtes
    meta.writeUInt16LE(20, 0);
    meta.writeUInt16LE(0x0800, 2); // noms en UTF-8
    meta.writeUInt16LE(packed ? 8 : 0, 4);
    meta.writeUInt16LE(time, 6);
    meta.writeUInt16LE(date, 8);
    meta.writeUInt32LE(zlib.crc32(data), 10);
    meta.writeUInt32LE(body.length, 14);
    meta.writeUInt32LE(data.length, 18);
    meta.writeUInt16LE(name.length, 22);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(offset, 10);
    central.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), meta, tail, name]));
    await write(Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), meta, name]));
    await write(body);
  }
  if (central.length > 0xffff) throw new Error('trop de fichiers pour un seul ZIP');
  const start = offset;
  const dir = Buffer.concat(central);
  await write(dir);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(central.length, 8);
  end.writeUInt16LE(central.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(start, 16);
  await write(end);
  return central.length;
}

let running = false;
// Route GET : à protéger par requireSuper (le fichier contient toutes les données clients)
module.exports = ({ db, DATA_DIR, UPLOAD_DIR, log }) => async (req, res) => {
  if (running) return res.status(429).json({ error: 'Une sauvegarde est déjà en cours, réessayez dans un instant.' });
  running = true;
  let tmp;
  try {
    tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'fab-sauvegarde-'));
    const copy = path.join(tmp, 'boutique.db');
    db.exec(`VACUUM INTO '${copy.replace(/'/g, "''")}'`); // copie cohérente, même si le site est utilisé
    const files = [{ full: copy, name: 'boutique.db' }, ...walk(DATA_DIR)];
    const rel = path.relative(path.resolve(DATA_DIR), path.resolve(UPLOAD_DIR));
    if (rel.startsWith('..') || path.isAbsolute(rel)) files.push(...walk(UPLOAD_DIR, 'uploads/'));
    const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', 'h');
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', `attachment; filename="sauvegarde-fab-${stamp}.zip"`);
    res.setHeader('Cache-Control', 'no-store');
    const n = await writeZip(files, res);
    res.end();
    if (log) log(req, n);
  } catch (e) {
    console.error('✗ Sauvegarde :', e.message);
    // En cours d'envoi : on coupe, pour que le navigateur signale un échec plutôt qu'un fichier incomplet
    if (res.headersSent) res.destroy();
    else { res.removeHeader('Content-Disposition'); res.status(500).json({ error: 'Sauvegarde impossible : ' + e.message }); }
  } finally {
    running = false;
    if (tmp) fs.rmSync(tmp, { recursive: true, force: true });
  }
};
