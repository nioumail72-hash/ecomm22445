/* FAB – feux d'artifice du Nouvel An (31 décembre et 1er janvier, heure d'Abidjan = UTC).
   Bouquet d'ouverture une fois par visite, puis une fusée de temps en temps.
   Canvas en surimpression (ne bloque aucun clic), couleurs soutenues lisibles sur fond clair.
   Pause quand l'onglet est caché ; désactivé si l'appareil demande « réduire les animations ». */
(() => {
  const KEY = 'fab_fireworks_off', SHOWN = 'fab_fireworks_shown';
  const COLORS = ['#F59E0B', '#2563EB', '#E11D48', '#7C3AED', '#059669', '#EA580C'];
  // Espaces de gestion : <script data-bouton="droite"> évite de couvrir le menu latéral (Déconnexion, etc.)
  const RIGHT = !!document.currentScript && document.currentScript.dataset.bouton === 'droite';
  const OPENING_MS = 12000, MAX_SPARKS = 700, GRAVITY = 90;

  const store = {
    get() { try { return localStorage.getItem(KEY) === '1'; } catch { return false; } },
    set(v) { try { v ? localStorage.setItem(KEY, '1') : localStorage.removeItem(KEY); } catch { /* navigation privée */ } },
  };
  // Vrai la première fois de la visite seulement
  const firstShow = () => { try { if (sessionStorage.getItem(SHOWN)) return false; sessionStorage.setItem(SHOWN, '1'); } catch { /* navigation privée */ } return true; };
  const season = (d = new Date()) => (d.getUTCMonth() === 11 && d.getUTCDate() === 31) || (d.getUTCMonth() === 0 && d.getUTCDate() === 1);
  const reduced = () => window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rand = (a, b) => a + Math.random() * (b - a);
  const pick = (a) => a[Math.floor(Math.random() * a.length)];

  let canvas, ctx, W = 0, H = 0, raf = 0, last = 0, timer = 0, openingUntil = 0, running = false;
  let rockets = [], sparks = [];

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = innerWidth; H = innerHeight;
    canvas.width = W * dpr; canvas.height = H * dpr;
    canvas.style.width = W + 'px'; canvas.style.height = H + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function launch() {
    const targetY = rand(H * 0.12, H * 0.45);
    rockets.push({ x: rand(W * 0.1, W * 0.9), y: H + 10, vx: rand(-25, 25), vy: -Math.sqrt(2 * GRAVITY * 4 * (H + 10 - targetY)), color: pick(COLORS) });
    if (!raf) { last = 0; raf = requestAnimationFrame(frame); }
  }

  function burst(x, y, color) {
    const n = Math.min(W < 640 ? 55 : 90, MAX_SPARKS - sparks.length);
    const speed = rand(170, 260) * (W < 640 ? 0.75 : 1), ring = Math.random() < 0.3, second = pick(COLORS);
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.05, 0.05), v = speed * (ring ? rand(0.9, 1) : Math.sqrt(rand(0.05, 1)));
      sparks.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, age: 0, life: rand(1.1, 1.9), size: rand(1.6, 3), color: i % 3 ? color : second });
    }
  }

  function streak(p, len, width, alpha) {
    ctx.globalAlpha = alpha; ctx.strokeStyle = p.color; ctx.lineWidth = width;
    ctx.beginPath(); ctx.moveTo(p.x, p.y); ctx.lineTo(p.x - p.vx * len, p.y - p.vy * len); ctx.stroke();
  }

  function frame(t) {
    const dt = Math.min((t - (last || t)) / 1000, 0.05); last = t;
    ctx.clearRect(0, 0, W, H); ctx.lineCap = 'round';
    rockets = rockets.filter((r) => {
      r.vy += GRAVITY * 4 * dt; r.x += r.vx * dt; r.y += r.vy * dt;
      if (r.vy >= -40) { burst(r.x, r.y, r.color); return false; }
      streak(r, 0.05, 3, 0.9); return true;
    });
    const drag = Math.exp(-1.7 * dt);
    sparks = sparks.filter((s) => {
      s.age += dt; if (s.age >= s.life) return false;
      s.vx *= drag; s.vy = s.vy * drag + GRAVITY * dt; s.x += s.vx * dt; s.y += s.vy * dt;
      const left = 1 - s.age / s.life;
      streak(s, 0.07, s.size * (0.5 + left / 2), Math.min(1, left * 1.6)); return true;
    });
    ctx.globalAlpha = 1;
    // Rien à dessiner entre deux fusées : on arrête la boucle pour économiser la batterie
    raf = rockets.length || sparks.length ? requestAnimationFrame(frame) : 0;
  }

  function schedule(delay) {
    clearTimeout(timer);
    timer = setTimeout(() => {
      if (!running || document.hidden) return;
      // L'écran d'intro FAB recouvre la page : on attend qu'il soit parti
      if (document.body.classList.contains('splash-on')) return schedule(300);
      if (openingUntil === -1) openingUntil = performance.now() + OPENING_MS;
      const opening = performance.now() < openingUntil;
      launch();
      schedule(opening ? rand(450, 900) : rand(6000, 10000));
    }, delay);
  }

  function pause() { clearTimeout(timer); cancelAnimationFrame(raf); raf = 0; }
  function resume() { if (!running) return; if (rockets.length || sparks.length) { last = 0; raf = requestAnimationFrame(frame); } schedule(800); }

  function on(opening) {
    if (running) return;
    running = true;
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.className = 'fab-feux';
      canvas.style.cssText = 'position:fixed;inset:0;pointer-events:none;z-index:60;';
      ctx = canvas.getContext('2d');
      addEventListener('resize', () => running && resize());
      document.addEventListener('visibilitychange', () => (document.hidden ? pause() : resume()));
    }
    document.body.appendChild(canvas);
    resize();
    openingUntil = opening ? -1 : 0; // -1 : le bouquet démarre à la première fusée
    schedule(opening ? 300 : 2500);
  }
  function off() { running = false; pause(); rockets = []; sparks = []; canvas.remove(); }

  function button() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'fab-feux';
    // Boutique : juste au-dessus du bouton des flocons (snow.js). Gestion : en bas à droite.
    const place = RIGHT ? 'right:14px;bottom:14px;' : 'left:14px;bottom:' + (innerWidth < 768 ? 132 : 66) + 'px;';
    btn.style.cssText = 'position:fixed;' + place + 'z-index:61;width:40px;height:40px;border-radius:999px;border:1px solid #FDE3B5;background:rgba(255,255,255,.92);box-shadow:0 4px 14px rgba(251,169,43,.3);font-size:19px;line-height:1;cursor:pointer;display:grid;place-items:center;';
    btn.textContent = '🎆';
    const paint = () => {
      const isOff = store.get();
      btn.style.filter = isOff ? 'grayscale(1)' : 'none';
      btn.style.opacity = isOff ? '.6' : '1';
      btn.title = isOff ? "Afficher les feux d'artifice" : "Masquer les feux d'artifice";
      btn.setAttribute('aria-label', btn.title);
    };
    btn.addEventListener('click', () => { const nowOff = !store.get(); store.set(nowOff); nowOff ? off() : on(true); paint(); });
    paint();
    document.body.appendChild(btn);
  }

  if (!season() || reduced()) return;
  button();
  if (!store.get()) on(firstShow());
})();
