/* FAB – flocons de neige de fin d'année.
   Canvas léger en surimpression (ne bloque aucun clic), flocons cristallins bleu glacier
   lisibles sur fond blanc, quelques paillettes dorées aux couleurs FAB.
   Pause quand l'onglet est caché ; désactivé si l'appareil demande « réduire les animations ». */
(() => {
  const KEY = 'fab_snow_off';
  const store = {
    get() { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } },
    set(v) { try { v ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch { /* navigation privée */ } },
  };
  const season = (d = new Date()) => (d.getMonth() === 11) || (d.getMonth() === 0 && d.getDate() <= 6);
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;

  let canvas, ctx, flakes = [], raf = 0, last = 0, W = 0, H = 0, dpr = 1, wind = 0, windT = 0, running = false, btn;

  // Petit cristal à 6 branches, pré-dessiné une fois par taille/couleur (rapide à afficher)
  const sprites = new Map();
  function sprite(r, kind) {
    const k = `${r}|${kind}`;
    if (sprites.has(k)) return sprites.get(k);
    const s = Math.ceil(r * 2 + 6), c = document.createElement('canvas');
    c.width = c.height = s * dpr;
    const g = c.getContext('2d'); g.scale(dpr, dpr); g.translate(s / 2, s / 2);
    if (kind === 'gold') {
      // paillette dorée à 4 pointes
      g.fillStyle = '#FBA92B'; g.shadowColor = 'rgba(251,169,43,.8)'; g.shadowBlur = 4;
      g.beginPath();
      for (let i = 0; i < 8; i++) { const a = (i * Math.PI) / 4, l = i % 2 ? r * 0.28 : r; g.lineTo(Math.cos(a) * l, Math.sin(a) * l); }
      g.closePath(); g.fill();
    } else if (kind === 'dot') {
      const grd = g.createRadialGradient(0, 0, 0, 0, 0, r);
      grd.addColorStop(0, 'rgba(255,255,255,1)'); grd.addColorStop(0.55, 'rgba(214,232,255,.95)'); grd.addColorStop(1, 'rgba(147,197,253,0)');
      g.fillStyle = grd; g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.fill();
    } else {
      g.strokeStyle = kind === 'blue' ? 'rgba(96,165,250,.95)' : 'rgba(255,255,255,.98)';
      g.shadowColor = 'rgba(29,78,216,.35)'; g.shadowBlur = 3;
      g.lineWidth = Math.max(1, r / 6); g.lineCap = 'round';
      for (let i = 0; i < 6; i++) {
        g.save(); g.rotate((i * Math.PI) / 3);
        g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r);
        g.moveTo(0, -r * 0.55); g.lineTo(-r * 0.26, -r * 0.78); g.moveTo(0, -r * 0.55); g.lineTo(r * 0.26, -r * 0.78);
        g.moveTo(0, -r * 0.28); g.lineTo(-r * 0.16, -r * 0.42); g.moveTo(0, -r * 0.28); g.lineTo(r * 0.16, -r * 0.42);
        g.stroke(); g.restore();
      }
      g.fillStyle = kind === 'blue' ? 'rgba(191,219,254,1)' : '#fff';
      g.beginPath(); g.arc(0, 0, r * 0.14, 0, Math.PI * 2); g.fill();
    }
    const out = { c, s }; sprites.set(k, out); return out;
  }

  function make(top) {
    const z = Math.random(); // profondeur : 0 = loin (petit, lent), 1 = près
    const roll = Math.random();
    const kind = roll < 0.05 ? 'gold' : z > 0.55 ? (roll < 0.55 ? 'blue' : 'white') : 'dot';
    const r = kind === 'dot' ? 1.5 + z * 2.5 : kind === 'gold' ? 3 + z * 3 : 5 + z * 7;
    return {
      x: Math.random() * W, y: top ? -20 - Math.random() * H * 0.3 : Math.random() * H,
      r: Math.round(r), kind, z, vy: 18 + z * 42, sway: 10 + Math.random() * 22, phase: Math.random() * Math.PI * 2,
      freq: 0.4 + Math.random() * 0.9, rot: Math.random() * Math.PI, vr: (Math.random() - 0.5) * 0.9,
      alpha: kind === 'gold' ? 0.95 : 0.55 + z * 0.45, tw: Math.random() * Math.PI * 2,
    };
  }

  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    sprites.clear();
    const want = Math.round(Math.min(110, Math.max(28, (W * H) / 14000)) * (W < 640 ? 0.7 : 1));
    while (flakes.length < want) flakes.push(make(false));
    flakes.length = want;
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min((t - (last || t)) / 1000, 0.05); last = t;
    windT += dt; wind = Math.sin(windT * 0.13) * 14 + Math.sin(windT * 0.41) * 6; // brise douce et changeante
    ctx.clearRect(0, 0, W, H);
    for (const f of flakes) {
      f.phase += f.freq * dt; f.rot += f.vr * dt; f.tw += dt * 3;
      f.y += f.vy * dt;
      f.x += (Math.sin(f.phase) * f.sway * 0.9 + wind * (0.4 + f.z)) * dt;
      if (f.y > H + 20 || f.x < -30 || f.x > W + 30) { Object.assign(f, make(true)); if (f.x < 0) f.x += W; }
      const sp = sprite(f.r, f.kind);
      ctx.globalAlpha = f.kind === 'gold' ? f.alpha * (0.55 + 0.45 * Math.sin(f.tw)) : f.alpha;
      ctx.save(); ctx.translate(f.x, f.y); if (f.kind !== 'dot') ctx.rotate(f.rot);
      ctx.drawImage(sp.c, -sp.s / 2, -sp.s / 2, sp.s, sp.s);
      ctx.restore();
    }
    ctx.globalAlpha = 1;
  }

  function play() { if (!running || raf || document.hidden) return; last = 0; raf = requestAnimationFrame(frame); }
  function pause() { cancelAnimationFrame(raf); raf = 0; }

  function on() {
    if (running) return;
    running = true;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:60;';
      ctx = canvas.getContext('2d');
      addEventListener('resize', () => running && resize());
      document.addEventListener('visibilitychange', () => (document.hidden ? pause() : play()));
    }
    document.body.appendChild(canvas);
    canvas.style.opacity = '0'; canvas.style.transition = 'opacity 1.2s';
    resize(); play();
    requestAnimationFrame(() => { canvas.style.opacity = '1'; });
  }
  function off() { running = false; pause(); if (canvas) canvas.remove(); flakes = []; }

  function button() {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.style.cssText = 'position:fixed;left:14px;bottom:' + (innerWidth < 768 ? 84 : 18) + 'px;z-index:61;width:40px;height:40px;border-radius:999px;border:1px solid #DBEAFE;background:rgba(255,255,255,.92);box-shadow:0 4px 14px rgba(29,78,216,.18);font-size:20px;line-height:1;cursor:pointer;display:grid;place-items:center;backdrop-filter:blur(4px);transition:transform .2s;';
    const paint = () => {
      const isOff = store.get();
      btn.textContent = '❄';
      btn.style.color = isOff ? '#9CA3AF' : '#1D4ED8';
      btn.style.textDecoration = isOff ? 'line-through' : 'none';
      btn.title = isOff ? 'Afficher les flocons de neige' : 'Masquer les flocons de neige';
      btn.setAttribute('aria-label', btn.title);
    };
    btn.addEventListener('click', () => {
      const nowOff = !store.get(); store.set(nowOff); nowOff ? off() : on(); paint();
      btn.style.transform = 'rotate(60deg)'; setTimeout(() => { btn.style.transform = ''; }, 200);
    });
    paint();
    document.body.appendChild(btn);
  }

  window.FABSnow = {
    start(mode = 'auto') {
      if (btn || mode === 'off' || (mode !== 'on' && !season()) || reduced()) return;
      button();
      if (!store.get()) on();
    },
  };
  // Démarrage aussi si les réglages sont arrivés avant ce script (start() ne s'exécute qu'une fois)
  if (window.FAB && FAB.settings) FAB.settings().then((s) => window.FABSnow.start(s && s.snow_mode));
})();
