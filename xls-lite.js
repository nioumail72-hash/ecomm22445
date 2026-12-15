// Lecture minimale des anciens fichiers Excel 97-2003 (.xls, format BIFF8) sans dépendance.
// Renvoie, comme readXlsx, [{ name, rows: [[valeur, …], …] }] (texte, nombre, booléen ou null).
const MAX_STREAM = 30 * 1024 * 1024;
const END = 0xFFFFFFFA; // au-delà : fin de chaîne / secteur libre

function readCfb(buf) {
  if (buf.length < 512 || buf.readUInt32LE(0) !== 0xE011CFD0 || buf.readUInt32LE(4) !== 0xE11AB1A1) throw new Error('Fichier .xls illisible.');
  const ss = 1 << buf.readUInt16LE(30), mss = 1 << buf.readUInt16LE(32);
  const nFat = buf.readUInt32LE(44), dirStart = buf.readUInt32LE(48), cutoff = buf.readUInt32LE(56);
  const miniStart = buf.readUInt32LE(60), difStart = buf.readUInt32LE(68), nDif = buf.readUInt32LE(72);
  const sec = (n) => { const o = (n + 1) * ss; if (o + ss > buf.length + ss) throw new Error('Fichier .xls abîmé.'); return buf.slice(o, Math.min(o + ss, buf.length)); };
  // Table d'allocation (FAT) via le DIFAT
  const fatSecs = [];
  for (let i = 0; i < 109 && fatSecs.length < nFat; i++) { const v = buf.readUInt32LE(76 + i * 4); if (v < END) fatSecs.push(v); }
  for (let d = difStart, k = 0; d < END && k < nDif && fatSecs.length < nFat; k++) {
    const s = sec(d);
    for (let i = 0; i < ss / 4 - 1 && fatSecs.length < nFat; i++) { const v = s.readUInt32LE(i * 4); if (v < END) fatSecs.push(v); }
    d = s.readUInt32LE(ss - 4);
  }
  const fat = [];
  for (const f of fatSecs) { const s = sec(f); for (let i = 0; i < s.length; i += 4) fat.push(s.readUInt32LE(i)); }
  const chain = (start, table, max) => {
    const out = [];
    for (let n = start, guard = 0; n < END && n < table.length && guard < table.length; guard++) { out.push(n); if (out.length > max) throw new Error('Fichier .xls trop volumineux.'); n = table[n]; }
    return out;
  };
  const stream = (start, size) => Buffer.concat(chain(start, fat, MAX_STREAM / ss).map(sec)).slice(0, size);
  // Répertoire
  const dir = stream(dirStart, Infinity);
  const entries = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const nl = dir.readUInt16LE(o + 64);
    entries.push({ name: dir.slice(o, o + Math.max(0, nl - 2)).toString('utf16le'), type: dir[o + 66], start: dir.readUInt32LE(o + 116), size: dir.readUInt32LE(o + 120) });
  }
  const root = entries[0];
  const wb = entries.find((e) => e.type === 2 && /^(workbook|book)$/i.test(e.name));
  if (!wb) throw new Error('Ce fichier .xls ne contient pas de classeur Excel.');
  if (wb.size > MAX_STREAM) throw new Error('Fichier .xls trop volumineux.');
  if (wb.size >= cutoff) return stream(wb.start, wb.size);
  // Petit flux : mini-secteurs dans le flux racine
  const miniFat = [];
  const mf = stream(miniStart, Infinity);
  for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(mf.readUInt32LE(i));
  const ministream = stream(root.start, root.size);
  return Buffer.concat(chain(wb.start, miniFat, MAX_STREAM / mss).map((n) => ministream.slice(n * mss, (n + 1) * mss))).slice(0, wb.size);
}

// Lecteur d'octets à travers un enregistrement et ses CONTINUE (chaînes coupées en deux)
class Chunks {
  constructor(parts) { this.parts = parts; this.p = 0; this.o = 0; }
  cur() { while (this.p < this.parts.length && this.o >= this.parts[this.p].length) { this.p++; this.o = 0; } return this.parts[this.p]; }
  u8() { const b = this.cur(); if (!b) throw new Error('eof'); return b[this.o++]; }
  u16() { return this.u8() | (this.u8() << 8); }
  u32() { return (this.u16() + this.u16() * 65536) >>> 0; }
  skip(n) { while (n > 0) { const b = this.cur(); if (!b) return; const k = Math.min(n, b.length - this.o); this.o += k; n -= k; } }
  str(cch) {
    let flags = this.u8(); const rich = flags & 8 ? this.u16() : 0, ext = flags & 4 ? this.u32() : 0;
    let s = '';
    while (cch > 0) {
      let b = this.cur(); if (!b) break;
      if (this.o >= b.length) continue;
      const wide = flags & 1, per = wide ? 2 : 1;
      const n = Math.min(cch, Math.floor((b.length - this.o) / per));
      const slice = b.slice(this.o, this.o + n * per);
      s += wide ? slice.toString('utf16le') : slice.toString('latin1');
      this.o += n * per; cch -= n;
      if (cch > 0) { this.p++; this.o = 0; b = this.cur(); if (!b) break; flags = (flags & ~1) | (b[this.o++] & 1); }
    }
    this.skip(rich * 4 + ext);
    return s;
  }
}

const rk = (v) => {
  let n;
  if (v & 2) n = v >> 2; else { const b = Buffer.alloc(8); b.writeUInt32LE((v & 0xFFFFFFFC) >>> 0, 4); n = b.readDoubleLE(0); }
  return v & 1 ? n / 100 : n;
};
const shortStr = (d, o, wideLen) => { // XLUnicodeString sans CONTINUE
  const cch = wideLen ? d.readUInt16LE(o) : d[o]; o += wideLen ? 2 : 1;
  const flags = d[o++]; if (flags & 8) o += 2; if (flags & 4) o += 4;
  return flags & 1 ? d.slice(o, o + cch * 2).toString('utf16le') : d.slice(o, o + cch).toString('latin1');
};

function readXls(buf) {
  const wb = readCfb(buf);
  const recs = [];
  for (let o = 0; o + 4 <= wb.length;) {
    const type = wb.readUInt16LE(o), len = wb.readUInt16LE(o + 2);
    recs.push({ type, data: wb.slice(o + 4, o + 4 + len) }); o += 4 + len;
  }
  if (recs[0] && recs[0].type === 0x0809 && recs[0].data.readUInt16LE(0) !== 0x0600) throw new Error('Format Excel trop ancien : enregistrez le fichier en .xlsx.');
  const names = [], sst = [], sheets = [];
  let sheet = null, pendingStr = null, inGlobals = true;
  for (let i = 0; i < recs.length; i++) {
    const { type, data: d } = recs[i];
    if (type === 0x0809) { const dt = d.readUInt16LE(2); if (!inGlobals || dt === 0x0010) { if (dt === 0x0010) { sheet = { name: names[sheets.length] || `Feuille ${sheets.length + 1}`, rows: [] }; sheets.push(sheet); } else sheet = null; } inGlobals = false; continue; }
    if (type === 0x0085) { names.push(shortStr(d, 6, false)); continue; }
    if (type === 0x00FC) {
      const parts = [d.slice(8)];
      while (recs[i + 1] && recs[i + 1].type === 0x003C) parts.push(recs[++i].data);
      const total = d.readUInt32LE(4), r = new Chunks(parts);
      try { for (let k = 0; k < total; k++) sst.push(r.str(r.u16())); } catch { /* fin de table */ }
      continue;
    }
    if (!sheet) continue;
    const put = (row, col, v) => { (sheet.rows[row] = sheet.rows[row] || [])[col] = v === '' ? null : v; };
    switch (type) {
      case 0x00FD: put(d.readUInt16LE(0), d.readUInt16LE(2), sst[d.readUInt32LE(6)] ?? null); break;
      case 0x0203: put(d.readUInt16LE(0), d.readUInt16LE(2), d.readDoubleLE(6)); break;
      case 0x027E: put(d.readUInt16LE(0), d.readUInt16LE(2), rk(d.readUInt32LE(6))); break;
      case 0x00BD: { const row = d.readUInt16LE(0); let col = d.readUInt16LE(2); for (let o = 4; o + 6 <= d.length - 2; o += 6) put(row, col++, rk(d.readUInt32LE(o + 2))); break; }
      case 0x0204: put(d.readUInt16LE(0), d.readUInt16LE(2), shortStr(d, 6, true)); break;
      case 0x0205: put(d.readUInt16LE(0), d.readUInt16LE(2), d[7] ? null : !!d[6]); break;
      case 0x0006: {
        const row = d.readUInt16LE(0), col = d.readUInt16LE(2);
        if (d.readUInt16LE(12) === 0xFFFF) { const t = d[6]; if (t === 0) pendingStr = [row, col]; else if (t === 1) put(row, col, !!d[8]); }
        else put(row, col, d.readDoubleLE(6));
        break;
      }
      case 0x0207: if (pendingStr) { put(pendingStr[0], pendingStr[1], shortStr(d, 0, true)); pendingStr = null; } break;
      case 0x000A: sheet = null; break;
      default:
    }
  }
  return sheets.map((s) => ({ name: s.name, rows: Array.from(s.rows, (r) => r || []) }));
}

module.exports = { readXls };
