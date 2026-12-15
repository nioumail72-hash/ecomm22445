/* Zone de travail : la vendeuse et les réparateurs ne peuvent enregistrer (ventes, dépôts, sorties,
   dépenses, stock, points de caisse…) que sur place, dans la boutique.
   Le navigateur envoie sa position GPS (en-tête X-FAB-Pos : « lat,lng,précision ») ; le serveur
   vérifie qu'elle est dans le rayon défini par la patronne. */
const STAFF = ['vendeur', 'reparateur'];

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

// Distance en mètres entre deux points GPS
function distance(a, b) {
  const R = 6371000, rad = (x) => (x * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

function zoneOf(s) {
  const lat = num(s.zone_lat), lng = num(s.zone_lng);
  return {
    enabled: s.zone_enabled === '1' && lat !== null && lng !== null,
    label: s.zone_label || 'Boutique de Treichville',
    lat, lng,
    radius: Math.min(2000, Math.max(30, parseInt(s.zone_radius, 10) || 150)),
  };
}

function parsePos(h) {
  const [lat, lng, acc] = String(h || '').split(',').map(num);
  if (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng, acc: acc === null ? 50 : Math.max(0, acc) };
}

// null = autorisé ; sinon { status, error, zone } à renvoyer
function check(req, s) {
  if (!req.admin || !STAFF.includes(req.admin.role)) return null;
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method)) return null; // consulter reste possible, enregistrer non
  if (['/password', '/logout'].includes(req.path)) return null;
  const z = zoneOf(s);
  if (!z.enabled) return null;
  const p = parsePos(req.get('x-fab-pos'));
  if (!p) return { status: 403, zone: 'nopos', error: `Localisation nécessaire : activez la position (GPS) du téléphone et autorisez-la pour ce site. Les enregistrements ne sont possibles qu’à la ${z.label}.` };
  const d = distance(z, p);
  // La précision du GPS en intérieur est limitée : on l'accepte jusqu'à 150 m
  if (d > z.radius + Math.min(p.acc, 150)) return { status: 403, zone: 'outside', distance: d, error: `Hors zone : vous êtes à environ ${d >= 1000 ? (d / 1000).toFixed(1) + ' km' : d + ' m'} de la ${z.label}. Les ventes et enregistrements se font uniquement sur place.` };
  return null;
}

function mount(admin, d) {
  const { db, getSettings, str } = d;
  const isManager = (req) => ['superadmin', 'admin'].includes(req.admin.role);
  admin.get('/zone', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à la patronne.' });
    res.json(zoneOf(getSettings()));
  });
  admin.put('/zone', (req, res) => {
    if (!isManager(req)) return res.status(403).json({ error: 'Réservé à la patronne.' });
    const b = req.body || {};
    const lat = num(b.lat), lng = num(b.lng);
    if (b.enabled && (lat === null || lng === null || Math.abs(lat) > 90 || Math.abs(lng) > 180)) return res.status(400).json({ error: 'Position de la boutique manquante : appuyez sur « Prendre ma position » depuis la boutique.' });
    const up = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');
    db.transaction(() => {
      up.run('zone_enabled', b.enabled ? '1' : '0');
      if (lat !== null && lng !== null) { up.run('zone_lat', String(lat)); up.run('zone_lng', String(lng)); }
      up.run('zone_radius', String(Math.min(2000, Math.max(30, parseInt(b.radius, 10) || 150))));
      up.run('zone_label', str(b.label, 60).trim() || 'Boutique de Treichville');
    })();
    if (d.logActivity) d.logActivity(req, 'zone', null, b.enabled ? `Zone de travail activée : ${str(b.label, 60) || 'boutique'} (rayon ${parseInt(b.radius, 10) || 150} m)` : 'Zone de travail désactivée');
    res.json(zoneOf(getSettings()));
  });
}

module.exports = { mount, check, zoneOf, distance, STAFF };
