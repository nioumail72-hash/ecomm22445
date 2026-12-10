// Lecture minimale des fichiers Excel (.xlsx) sans dépendance : archive ZIP + XML des feuilles.
// Renvoie, pour chaque feuille, un tableau de lignes (valeurs brutes : texte, nombre ou null).
const zlib = require('zlib');

const MAX_ENTRY = 30 * 1024 * 1024; // garde-fou contre les archives piégées

function unzip(buf) {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Fichier Excel illisible (enregistrez-le au format .xlsx).');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const files = {};
  for (let n = 0; n < count && p + 46 <= buf.length; n++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20), usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32), off = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nlen).toString('utf8');
    p += 46 + nlen + elen + clen;
    if (!/^xl\/(sharedStrings\.xml|workbook\.xml|worksheets\/sheet\d+\.xml|_rels\/workbook\.xml\.rels)$/.test(name)) continue;
    if (usize > MAX_ENTRY) throw new Error('Fichier Excel trop volumineux.');
    const start = off + 30 + buf.readUInt16LE(off + 26) + buf.readUInt16LE(off + 28);
    const raw = buf.slice(start, start + csize);
    files[name] = (method === 8 ? zlib.inflateRawSync(raw, { maxOutputLength: MAX_ENTRY }) : raw).toString('utf8');
  }
  return files;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unxml = (s) => String(s).replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e) => (e[0] === '#' ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : +e.slice(1)) : ENT[e] ?? m));
const texts = (xml) => [...xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map((m) => unxml(m[1])).join('');
const colIndex = (ref) => { let n = 0; for (const ch of ref.replace(/\d+/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64); return n - 1; };

function readXlsx(buf) {
  const f = unzip(buf);
  const shared = f['xl/sharedStrings.xml'] ? [...f['xl/sharedStrings.xml'].matchAll(/<si>([\s\S]*?)<\/si>/g)].map((m) => texts(m[1])) : [];
  // Noms des feuilles (dans l'ordre du classeur)
  const rels = {};
  for (const m of (f['xl/_rels/workbook.xml.rels'] || '').matchAll(/<Relationship\b[^>]*>/g)) {
    const id = /Id="([^"]+)"/.exec(m[0]), target = /Target="([^"]+)"/.exec(m[0]);
    if (id && target) rels[id[1]] = 'xl/' + target[1].replace(/^\/?xl\//, '').replace(/^\//, '');
  }
  const sheets = [];
  for (const m of (f['xl/workbook.xml'] || '').matchAll(/<sheet\b[^>]*>/g)) {
    const name = /name="([^"]*)"/.exec(m[0]), rid = /r:id="([^"]+)"/.exec(m[0]);
    const file = rid && rels[rid[1]];
    if (file && f[file]) sheets.push({ name: unxml(name ? name[1] : 'Feuille'), xml: f[file] });
  }
  if (!sheets.length) Object.keys(f).filter((k) => k.includes('worksheets/')).sort().forEach((k, i) => sheets.push({ name: `Feuille ${i + 1}`, xml: f[k] }));
  return sheets.map(({ name, xml }) => {
    const rows = [];
    for (const rm of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/g)) {
      const rn = /\br="(\d+)"/.exec(rm[1]);
      const row = [];
      for (const cm of rm[2].matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const attrs = cm[1], inner = cm[2] || '';
        const ref = /\br="([A-Z]+\d+)"/.exec(attrs);
        const t = (/\bt="(\w+)"/.exec(attrs) || [])[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(inner);
        let val = null;
        if (t === 's') val = v ? shared[+v[1]] ?? null : null;
        else if (t === 'inlineStr') val = texts(inner);
        else if (t === 'str' || t === 'e') val = v ? unxml(v[1]) : null;
        else if (t === 'b') val = v ? v[1] === '1' : null;
        else if (v) val = Number(v[1]);
        const formula = /<f\b/.test(inner);
        row[ref ? colIndex(ref[1]) : row.length] = val === '' ? null : val;
        if (formula) row.formulas = (row.formulas || 0) + 1;
      }
      rows[rn ? +rn[1] - 1 : rows.length] = row;
    }
    return { name, rows: Array.from(rows, (r) => r || []) };
  });
}

// Numéro de série Excel → AAAA-MM-JJ (système 1900)
const excelDate = (n) => new Date(Date.UTC(1899, 11, 30) + Math.round(n) * 86400000).toISOString().slice(0, 10);

module.exports = { readXlsx, excelDate };
