/* STACKUP — новорічний шар для головної сторінки.
   Що робить: сніг з наших форм (кристал, 4-кінцева іскра, квадратна крапка, скляна кулька)
   у пастельних кольорах бренду; курсор розганяє сніг вітром, клік/тап — «струсити кулю»,
   скрол — сніг пливе з контентом; сніг налипає кучугурою на великий STACKUP у футері
   (курсором можна «малювати» по кучугурі); шапка Діда Мороза на лого; снігові шапки на
   картках героя; сани з оленем раз на ~16 с пролітають по пунктирній траєкторії героя
   і сиплють іскри. Пігулка «SNOW» внизу ліворуч вимикає/вмикає сніг (запам'ятовується).

   ЯК ВИМКНУТИ ПІСЛЯ СЕЗОНУ: поставити on:false нижче (або прибрати два рядки season.* з
   index.html). Після дати until шар сам нічого не показує. */
(function () {
  'use strict';
  var SEASON = { on: true, until: '2027-01-15' }; // 14 січня — Старий Новий рік, з 15-го сніг сам зникає
  if (!SEASON.on || new Date() >= new Date(SEASON.until + 'T00:00:00')) return;

  var doc = document, root = doc.documentElement;
  var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var T = (window.STACKUP_I18N && window.STACKUP_I18N.t) || function (s) { return s; };
  var KEY = 'stackup-snow';
  var css = doc.createElement('link'); // стилі підключені в index.html; це запасний варіант
  if (!doc.querySelector('link[href^="season.css"]')) { css.rel = 'stylesheet'; css.href = 'season.css'; doc.head.appendChild(css); }

  var INK = '#181917';
  var CAP_PATH = 'M0 20 Q4 9 14 11 Q22 2 34 8 Q44 1 56 7 Q68 0 80 7 Q92 1 104 8 Q116 2 128 7 Q140 0 152 8 Q164 3 174 9 Q186 2 194 10 Q200 12 200 20 L200 24 L0 24Z';
  var capSvg = '<svg viewBox="0 0 200 24" preserveAspectRatio="none" aria-hidden="true"><path d="' + CAP_PATH + '" fill="#fff"/><path d="' + CAP_PATH.split(' L200 24')[0] + '" fill="none" stroke="#d9d2ed" stroke-width="1.2" vector-effect="non-scaling-stroke"/></svg>';
  var flakeIcon = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M12 2v20M3.3 7l17.4 10M3.3 17L20.7 7"/><path d="M9.5 3.8L12 6l2.5-2.2M9.5 20.2L12 18l2.5 2.2M3.6 10.4l3.2-.9-.7-3.2M20.4 13.6l-3.2.9.7 3.2M3.6 13.6l3.2.9-.7 3.2M20.4 10.4l-3.2-.9.7-3.2"/></svg>';

  /* ---------- статичні прикраси (працюють і з reduced motion) ---------- */
  function decorate() {
    var brand = doc.querySelector('.header .brand');
    if (brand && !brand.querySelector('.ss-hat')) {
      brand.classList.add('ss-brand');
      brand.insertAdjacentHTML('afterbegin', '<svg class="ss-hat" viewBox="0 0 40 32" aria-hidden="true"><path d="M5 25 C8 13 15 5 27 5 C33 5 37 9 35 17 L31 15 C27 12 23 16 21 25Z" fill="#f2705f" stroke="' + INK + '" stroke-width="1.4" stroke-linejoin="round"/><path d="M14 9 C18 6 22 6 25 7" stroke="#ffb3a6" stroke-width="2" fill="none" stroke-linecap="round"/><rect x="1.5" y="21.5" width="24" height="7.5" rx="3.7" fill="#fff" stroke="' + INK + '" stroke-width="1.4"/><circle cx="34" cy="19" r="4.2" fill="#fff" stroke="' + INK + '" stroke-width="1.4"/></svg>');
    }
    var caps = doc.querySelectorAll('.hero .float-card');
    Array.prototype.forEach.call(caps, function (el, i) {
      if (el.querySelector('.ss-cap')) return;
      el.insertAdjacentHTML('beforeend', '<span class="ss-cap" style="animation-delay:' + (1.2 + i * .7) + 's">' + capSvg + '</span>');
    });
    var btn = doc.querySelector('.hero-actions .button.primary');
    if (btn && !btn.querySelector('.ss-cap')) btn.insertAdjacentHTML('beforeend', '<span class="ss-cap btn" style="animation-delay:3.4s">' + capSvg + '</span>');
  }

  /* ---------- перемикач ---------- */
  var enabled = true;
  try { var saved = localStorage.getItem(KEY); if (saved) enabled = saved === 'on'; else if (reduce) enabled = false; } catch (e) { if (reduce) enabled = false; }
  var toggle = doc.createElement('button');
  toggle.type = 'button'; toggle.className = 'ss-toggle';
  function paintToggle() {
    toggle.setAttribute('aria-pressed', String(enabled));
    toggle.setAttribute('aria-label', T(enabled ? 'Turn the snow off' : 'Turn the snow on'));
    toggle.innerHTML = flakeIcon + '<span>' + T(enabled ? 'SNOW: ON' : 'SNOW: OFF') + '</span>';
  }
  toggle.addEventListener('click', function (e) {
    e.stopPropagation();
    enabled = !enabled; paintToggle();
    try { localStorage.setItem(KEY, enabled ? 'on' : 'off'); } catch (er) {}
    if (enabled) start(); else stop();
  });

  /* ---------- сніг на canvas ---------- */
  var cv = doc.createElement('canvas'); cv.className = 'ss-canvas'; cv.setAttribute('aria-hidden', 'true');
  var ctx = cv.getContext('2d');
  var W = 0, H = 0, DPR = 1, flakes = [], glitter = [], running = false, raf = 0, last = 0;
  /* Якість під пристрій: сніг м'який, тож canvas малюємо в 1× (а не 1.5–3× ретини) — це в 2–4 рази
     менше пікселів на кадр. Якщо кадри все одно не встигають, LEVEL автоматично знижується:
     0 — повна якість, 1 — менше сніжинок і 30 кадр/с, 2 — ще менше, без іскор; 3 — сніг пауза. */
  var LEVEL = 0, FPS_CAP = [0, 33, 33], DENSITY = [1, .6, .35], slowT = 0, goodSince = 0, lastDraw = 0;
  var COLORS = ['#c4b8ef', '#9fcbe6', '#8fd4ac', '#ffb38a', '#ffffff', '#ffffff', '#e3dcff'];
  var TYPES = ['crystal', 'crystal', 'spark', 'dot', 'orb', 'orb'];
  var sprites = {};

  function sprite(type, color) {
    var k = type + color; if (sprites[k]) return sprites[k];
    var S = 64, c = doc.createElement('canvas'); c.width = c.height = S;
    var g = c.getContext('2d'); g.translate(S / 2, S / 2);
    var white = color === '#ffffff';
    g.shadowColor = white ? 'rgba(60,52,110,.35)' : 'rgba(60,52,110,.18)'; g.shadowBlur = white ? 5 : 3;
    g.strokeStyle = color; g.fillStyle = color; g.lineCap = 'round';
    if (type === 'crystal') {
      g.lineWidth = 3.4;
      for (var i = 0; i < 6; i++) {
        g.save(); g.rotate(i * Math.PI / 3);
        g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -24);
        g.moveTo(0, -11); g.lineTo(-7, -17); g.moveTo(0, -11); g.lineTo(7, -17);
        g.moveTo(0, -18); g.lineTo(-4.5, -22); g.moveTo(0, -18); g.lineTo(4.5, -22);
        g.stroke(); g.restore();
      }
    } else if (type === 'spark') {
      g.beginPath(); g.moveTo(0, -26); g.quadraticCurveTo(3, -3, 26, 0); g.quadraticCurveTo(3, 3, 0, 26);
      g.quadraticCurveTo(-3, 3, -26, 0); g.quadraticCurveTo(-3, -3, 0, -26); g.fill();
    } else if (type === 'dot') {
      g.fillRect(-9, -9, 18, 18);
    } else {
      var gr = g.createRadialGradient(-6, -7, 2, 0, 0, 20);
      gr.addColorStop(0, '#ffffff'); gr.addColorStop(.55, color); gr.addColorStop(1, color);
      g.fillStyle = gr; g.globalAlpha = .92; g.beginPath(); g.arc(0, 0, 18, 0, 7); g.fill();
      g.shadowBlur = 0; g.globalAlpha = .9; g.strokeStyle = '#ffffff'; g.lineWidth = 2;
      g.beginPath(); g.arc(0, 0, 17, Math.PI * 1.05, Math.PI * 1.45); g.stroke();
    }
    return (sprites[k] = c);
  }

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function makeFlake(top) {
    var d = Math.random(); // глибина: 0 — далеко, 1 — близько
    var type = TYPES[(Math.random() * TYPES.length) | 0];
    var size = (type === 'dot' ? 4 : type === 'orb' ? 5 : 9) + d * (type === 'dot' ? 4 : type === 'orb' ? 7 : 12);
    return { x: rnd(-20, W + 20), y: top ? rnd(-H * .15, -10) : rnd(-20, H), vx: 0, vy: 0, d: d, size: size, type: type,
      color: COLORS[(Math.random() * COLORS.length) | 0], rot: rnd(0, 6.3), vr: rnd(-.6, .6), ph: rnd(0, 6.3),
      fall: 22 + d * 46, a: .55 + d * .45 };
  }
  function count() { var n = Math.round(W * H / 20000); return Math.round(Math.max(20, Math.min(W < 760 ? 32 : 70, n)) * DENSITY[Math.min(LEVEL, 2)]); }

  function resize() {
    DPR = 1;
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    var n = count();
    while (flakes.length < n) flakes.push(makeFlake(false));
    flakes.length = n;
    geoDirty = true;
  }

  /* курсор / тап */
  var px = -999, py = -999, pvx = 0, pvy = 0, plast = 0;
  addEventListener('pointermove', function (e) {
    var now = performance.now(), dt = Math.max(16, now - plast); plast = now;
    if (px > -999) { pvx = (e.clientX - px) / dt * 16; pvy = (e.clientY - py) / dt * 16; }
    px = e.clientX; py = e.clientY;
    carve(px, py);
  }, { passive: true });
  addEventListener('pointerleave', function () { px = py = -999; });
  addEventListener('pointerdown', function (e) { if (running) shake(e.clientX, e.clientY); }, { passive: true });

  function shake(x, y) { // «струсити снігову кулю»
    flakes.forEach(function (f) {
      var dx = f.x - x, dy = f.y - y, dist = Math.sqrt(dx * dx + dy * dy) || 1;
      if (dist < 260) { var k = (1 - dist / 260) * 9 * (.6 + f.d); f.vx += dx / dist * k; f.vy += dy / dist * k - 2; f.vr += rnd(-3, 3); }
    });
    for (var i = 0; i < 14; i++) spawnGlitter(x, y, rnd(-6, 6), rnd(-7, 1), 1);
  }

  /* скрол — сніг трохи пливе з контентом */
  var sy = scrollY;
  addEventListener('scroll', function () {
    var dy = scrollY - sy; sy = scrollY;
    geoDirty = true; heroDirty = true;
    if (!running) return;
    dy = Math.max(-120, Math.min(120, dy));
    for (var i = 0; i < flakes.length; i++) { var f = flakes[i]; f.y -= dy * (.15 + f.d * .35); f.vx += rnd(-1, 1) * Math.min(1.5, Math.abs(dy) / 40); }
  }, { passive: true });

  /* кучугура на великому STACKUP у футері: сніг лягає саме на верх літер */
  var pileSvg = null, pile = null, prof = null, PCOLS = 250, PMAX = 30, CW = 1000 / 250;
  function initPile() {
    pileSvg = doc.querySelector('footer .footer-word svg');
    var tx = pileSvg && pileSvg.querySelector('text');
    if (!tx) { pileSvg = null; return; }
    pile = new Float32Array(PCOLS); prof = new Float32Array(PCOLS).fill(-1);
    var build = function () {
      // кожну літеру малюємо рівно там, де її поставив SVG (textLength розтягує і зсуває літери)
      var cs = getComputedStyle(tx), c = doc.createElement('canvas'); c.width = 1000; c.height = 200;
      var g = c.getContext('2d'), txt = tx.textContent;
      g.font = cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
      // ширина літер — одна для всього слова (з кернінгом), позиція — з SVG, бо textLength зсуває літери
      var ls = parseFloat(cs.letterSpacing) || 0, n = txt.length, a0, a1;
      try { a0 = tx.getExtentOfChar(0); a1 = tx.getExtentOfChar(n - 1); } catch (e) { return; }
      var k = (a1.x + a1.width - a0.x) / ((g.measureText(txt).width + ls * n) || 1);
      for (var i = 0; i < n; i++) {
        if (txt[i] === ' ') continue;
        g.save(); g.translate(tx.getExtentOfChar(i).x, 0); g.scale(k, 1); g.fillText(txt[i], 0, 166); g.restore();
      }
      var data = g.getImageData(0, 0, 1000, 200).data;
      for (var col = 0; col < PCOLS; col++) {
        var px0 = Math.min(999, Math.round((col + .5) * CW)), top = -1;
        for (var y = 0; y < 200; y++) if (data[(y * 1000 + px0) * 4 + 3] > 120) { top = y; break; }
        prof[col] = top;
      }
      // сніг тримається лише на пологих верхівках, не на стрімких боках літер
      var flat = new Float32Array(prof);
      for (col = 0; col < PCOLS; col++) {
        var l = col > 0 ? prof[col - 1] : -1, r = col < PCOLS - 1 ? prof[col + 1] : -1;
        if (prof[col] >= 0 && ((l >= 0 && Math.abs(prof[col] - l) > 6) || (r >= 0 && Math.abs(prof[col] - r) > 6))) flat[col] = -1;
      }
      prof.set(flat);
      for (col = 0; col < PCOLS; col++) if (prof[col] >= 0 && pile[col] === 0) pile[col] = 5 + Math.random() * 3;
    };
    build();
    if (doc.fonts && doc.fonts.ready) doc.fonts.ready.then(build);
  }
  // перетворення координат SVG → екран; рахуємо лише після скролу/ресайзу, а не щокадру
  var geoDirty = true, geoM = null;
  function pileGeo() {
    if (!pileSvg) return null;
    if (geoDirty) {
      geoDirty = false;
      var m = pileSvg.getScreenCTM(), r = pileSvg.getBoundingClientRect();
      geoM = m && r.bottom > 0 && r.top < H + 40 ? { a: m.a, d: m.d, e: m.e, f: m.f } : null;
    }
    return geoM;
  }
  function colAt(m, x) { var c = Math.floor((x - m.e) / m.a / CW); return c >= 0 && c < PCOLS && prof[c] >= 0 ? c : -1; }
  function surfaceY(m, c) { return m.f + m.d * prof[c] - pile[c]; }
  function addSnow(col, amt) {
    for (var k = -3; k <= 3; k++) { var c = col + k; if (c < 0 || c >= PCOLS || prof[c] < 0) continue; pile[c] = Math.min(PMAX, pile[c] + amt * (1 - Math.abs(k) / 4)); }
  }
  function carve(x, y) {
    if (!pile || !running || LEVEL > 1) return;
    var m = pileGeo(); if (!m) return;
    var col = colAt(m, x); if (col < 0) return;
    var surface = surfaceY(m, col);
    if (Math.abs(y - surface) > 24) return;
    var moved = 0;
    for (var k = -4; k <= 4; k++) { var c = col + k; if (c < 0 || c >= PCOLS || prof[c] < 0) continue; var take = Math.min(pile[c] - .5, 3 * (1 - Math.abs(k) / 5)); if (take > 0) { pile[c] -= take; moved += take; } }
    if (moved > 1) for (var i = 0; i < 3; i++) spawnGlitter(x, surface, pvx * .4 + rnd(-2, 2), rnd(-5, -2), 0);
  }

  /* іскри (з саней, від струшування, з кучугури) */
  function spawnGlitter(x, y, vx, vy, kind) {
    if (glitter.length > (LEVEL ? 40 : 120) || LEVEL > 1) return;
    glitter.push({ x: x, y: y, vx: vx, vy: vy, life: 1, size: kind ? rnd(5, 11) : rnd(3, 6), type: kind ? (Math.random() < .5 ? 'spark' : 'crystal') : 'orb',
      color: kind ? COLORS[(Math.random() * 4) | 0] : '#ffffff', rot: rnd(0, 6), vr: rnd(-4, 4) });
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    var gap = now - (lastDraw || now);
    if (FPS_CAP[LEVEL] && gap < 1000 / FPS_CAP[LEVEL] - 2) return; // знижена якість — 30 кадр/с
    lastDraw = now;
    if (gap) govern(now, gap);
    if (!running) return;
    var dt = Math.min(.05, (now - (last || now)) / 1000); last = now;
    if (now - geoT > 600) { geoT = now; geoDirty = heroDirty = true; } // страховка: макет міг зсунутися без скролу
    var t = now / 1000;
    var wind = Math.sin(t * .23) * 14 + Math.sin(t * .071) * 10;
    pvx *= .9; pvy *= .9;
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, W, H);
    var pm = pile ? pileGeo() : null;

    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i];
      // курсор: відштовхує і несе за собою вітром
      if (px > -999) {
        var dx = f.x - px, dy = f.y - py, d2 = dx * dx + dy * dy;
        if (d2 < 22500) { var dist = Math.sqrt(d2) || 1, k = 1 - dist / 150; f.vx += (dx / dist * 1.6 + pvx * .22) * k; f.vy += (dy / dist * 1.2 + pvy * .18) * k; f.vr += pvx * .01 * k; }
      }
      f.vx *= .95; f.vy *= .95; f.vr += (Math.sign(f.vr || 1) * .4 - f.vr) * .02;
      f.x += (wind * (.4 + f.d) + Math.sin(t * 1.1 + f.ph) * 9 + f.vx * 60) * dt;
      f.y += (f.fall + f.vy * 60) * dt;
      f.rot += f.vr * dt;
      if (pm && f.d > .25) {
        var col = colAt(pm, f.x);
        if (col >= 0) { var sy0 = surfaceY(pm, col); if (f.y >= sy0 && f.y < sy0 + 18) { addSnow(col, f.size * .14); flakes[i] = makeFlake(true); continue; } }
      }
      if (f.y > H + 30 || f.x < -60 || f.x > W + 60 || f.y < -H * .5) { flakes[i] = makeFlake(true); if (f.x < -60) flakes[i].x = W + 20; else if (f.x > W + 60) flakes[i].x = -20; continue; }
      var s = f.size, img = sprite(f.type, f.color);
      ctx.globalAlpha = f.a;
      ctx.setTransform(DPR, 0, 0, DPR, f.x * DPR, f.y * DPR); ctx.rotate(f.rot);
      ctx.drawImage(img, -s, -s, s * 2, s * 2);
    }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    for (var j = glitter.length - 1; j >= 0; j--) {
      var g = glitter[j];
      g.vy += 9 * dt; g.vx *= .98; g.x += g.vx * 60 * dt; g.y += g.vy * 60 * dt; g.rot += g.vr * dt; g.life -= dt * .7;
      if (g.life <= 0) { glitter.splice(j, 1); continue; }
      ctx.globalAlpha = Math.min(1, g.life * 1.6);
      ctx.setTransform(DPR, 0, 0, DPR, g.x * DPR, g.y * DPR); ctx.rotate(g.rot);
      ctx.drawImage(sprite(g.type, g.color), -g.size, -g.size, g.size * 2, g.size * 2);
    }
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);

    if (pm) drawPile(pm);
    sleighStep(now);
    ctx.globalAlpha = 1;
  }

  function drawPile(m) {
    for (var i = 1; i < PCOLS - 1; i++) { // сніг осідає і трохи розповзається
      if (prof[i] < 0) continue;
      var l = prof[i - 1] >= 0 ? pile[i - 1] : pile[i], rr = prof[i + 1] >= 0 ? pile[i + 1] : pile[i], avg = (l + rr) / 2;
      if (pile[i] - avg > 1.5) pile[i] -= .05 * (pile[i] - avg);
    }
    // без shadowBlur (він розмивав увесь шар щокадру — найдорожча операція); тінь — тонкий контур
    var gr = ctx.createLinearGradient(0, m.f + m.d * 20 - PMAX, 0, m.f + m.d * 60);
    gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#e3dcfb');
    ctx.globalAlpha = 1; ctx.fillStyle = gr; ctx.strokeStyle = 'rgba(40,34,80,.28)'; ctx.lineWidth = 1.2;
    ctx.beginPath();
    var c = 0;
    while (c < PCOLS) {
      if (prof[c] < 0) { c++; continue; }
      var s0 = c; while (c < PCOLS && prof[c] >= 0) c++;
      var e0 = c - 1, x = function (k) { return m.e + m.a * k * CW; };
      ctx.moveTo(x(s0), m.f + m.d * prof[s0] + 3);
      for (var k = s0; k <= e0; k++) ctx.lineTo(x(k + .5), surfaceY(m, k) + 1);
      ctx.lineTo(x(e0 + 1), m.f + m.d * prof[e0] + 3);
      for (k = e0; k >= s0; k--) ctx.lineTo(x(k + .5), m.f + m.d * prof[k] + 4);
      ctx.closePath();
    }
    ctx.fill(); ctx.stroke();
  }

  /* автоматична якість: якщо ~1.5 с поспіль кадри повільніші за ~40 кадр/с — знижуємо рівень */
  function govern(now, gap) {
    if (now - startedAt < 2500) return; // перші секунди сторінка ще вантажиться
    if (gap > (FPS_CAP[LEVEL] ? 60 : 26)) { slowT += gap; goodSince = 0; } else { slowT = Math.max(0, slowT - gap * .5); }
    if (slowT > 1500) {
      slowT = 0; LEVEL++;
      if (LEVEL >= 3) { enabled = false; paintToggle(); stop(); return; } // пристрій не тягне — пауза, без запису в налаштування
      glitter.length = 0; resize();
    }
  }

  /* ---------- сани Діда Мороза ---------- */
  var sleigh = null, heroEl = null, flight = null, nextFlight = 0, heroVisible = true, heroDirty = true, heroR = null, sw = 0, sh = 0;
  function heroRect() { if (heroDirty || !heroR) { heroDirty = false; heroR = heroEl.getBoundingClientRect(); } return heroR; }
  function buildSleigh() {
    heroEl = doc.querySelector('.hero');
    if (!heroEl) return;
    sleigh = doc.createElement('div'); sleigh.className = 'ss-sleigh'; sleigh.setAttribute('aria-hidden', 'true');
    var s = 'stroke="' + INK + '" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round"';
    sleigh.innerHTML = '<svg viewBox="0 0 220 90">' +
      // віжки
      '<path d="M100 46 Q150 58 186 47" fill="none" stroke="' + INK + '" stroke-width="1.1"/>' +
      // олень
      '<g class="deer">' +
        '<g class="legs-b"><path d="M160 56 L148 66 M165 57 L156 71" ' + s + ' fill="none"/></g>' +
        '<g class="legs-a"><path d="M186 55 L200 63 M182 57 L193 71" ' + s + ' fill="none"/></g>' +
        '<ellipse cx="173" cy="50" rx="21" ry="10" fill="#d8b48f" ' + s + '/>' +
        '<path d="M152 46 q-7 -4 -9 2" fill="none" ' + s + '/>' +
        '<path d="M188 45 L197 30 L205 34 L194 50Z" fill="#d8b48f" ' + s + '/>' +
        '<ellipse cx="204" cy="28" rx="9.5" ry="6" fill="#d8b48f" ' + s + ' transform="rotate(12 204 28)"/>' +
        '<circle cx="213.5" cy="31" r="3.2" fill="#f2705f" ' + s + '/>' +
        '<circle cx="203" cy="26" r="1.2" fill="' + INK + '"/>' +
        '<path d="M199 22 L194 10 M196 15 L190 13 M195 12 L197 6 M203 21 L206 9 M205 14 L211 12 M206 10 L204 5" fill="none" ' + s + '/>' +
        '<path d="M190 46 Q186 50 190 52" fill="none" stroke="#f2705f" stroke-width="3"/>' +
      '</g>' +
      // мішок і Дід Мороз
      '<circle cx="34" cy="33" r="13" fill="#d9d2ed" ' + s + '/><path d="M30 21 l4 4 l4 -4" fill="none" ' + s + '/>' +
      '<circle cx="62" cy="36" r="14" fill="#f2705f" ' + s + '/>' +
      '<g class="wave"><path d="M69 31 L82 19" stroke="#f2705f" stroke-width="6" stroke-linecap="round"/><path d="M69 31 L82 19" stroke="' + INK + '" stroke-width="1.3" fill="none" opacity=".0"/><circle cx="83" cy="18" r="3.6" fill="#99daaf" ' + s + '/></g>' +
      '<circle cx="62" cy="19" r="8" fill="#f6d8c2" ' + s + '/>' +
      '<path d="M54 20 Q55 32 62 33 Q69 32 70 20 Q66 24 62 23 Q58 24 54 20Z" fill="#fff" ' + s + '/>' +
      '<path d="M54 15 Q58 3 71 6 Q76 8 76 13 L72 12 Q69 10 70 15Z" fill="#f2705f" ' + s + '/>' +
      '<rect x="52.5" y="12.5" width="19" height="5" rx="2.5" fill="#fff" ' + s + '/><circle cx="76" cy="14" r="3" fill="#fff" ' + s + '/>' +
      // сани
      '<path d="M18 40 H96 Q110 40 107 54 Q105 66 90 66 H32 Q18 66 18 54Z" fill="#ffb990" ' + s + '/>' +
      '<path d="M26 47 H96" stroke="#fff" stroke-width="2" opacity=".7"/>' +
      '<path d="M34 66 V76 M86 66 V76" ' + s + '/>' +
      '<path d="M6 70 Q4 77 14 77 H98 Q114 77 115 66" fill="none" stroke="' + INK + '" stroke-width="2.6" stroke-linecap="round"/>' +
      '</svg>';
    doc.body.appendChild(sleigh);
    nextFlight = performance.now() + 2200;
    if ('IntersectionObserver' in window) new IntersectionObserver(function (es) { heroVisible = es[0].isIntersecting; }).observe(heroEl);
  }
  // дуга над заголовком героя: з-за лівого краю, вгору, і за правий край
  function arc(p, r) {
    var x0 = r.left - r.width * .12, y0 = r.top + r.height * .36, cx = r.left + r.width * .5, cy = r.top - r.height * .02, x1 = r.right + r.width * .12, y1 = r.top + r.height * .18, q = 1 - p;
    return { x: q * q * x0 + 2 * q * p * cx + p * p * x1, y: q * q * y0 + 2 * q * p * cy + p * p * y1,
      dx: 2 * q * (cx - x0) + 2 * p * (x1 - cx), dy: 2 * q * (cy - y0) + 2 * p * (y1 - cy) };
  }
  function sleighStep(now) {
    if (!sleigh) return;
    if (!flight) {
      if (now > nextFlight && heroVisible && LEVEL < 2) {
        flight = { t0: now, dur: W < 760 ? 6000 : 8000 };
        sleigh.classList.add('fly'); sw = sleigh.offsetWidth; sh = sleigh.offsetHeight; // розмір читаємо раз на політ
      }
      return;
    }
    var p = (now - flight.t0) / flight.dur;
    if (p >= 1 || !heroVisible) { flight = null; sleigh.classList.remove('fly'); nextFlight = now + 16000; return; }
    var a = arc(p, heroRect());
    var ang = Math.max(-16, Math.min(16, Math.atan2(a.dy, a.dx) * 180 / Math.PI));
    var bob = Math.sin(now / 260) * 3;
    sleigh.style.transform = 'translate3d(' + a.x + 'px,' + (a.y + bob) + 'px,0) rotate(' + ang + 'deg)';
    if (Math.random() < .55) spawnGlitter(a.x - sw * .42, a.y + sh * .2, rnd(-1.6, -.4), rnd(-1.2, .4), 1);
  }

  var startedAt = 0, geoT = 0;
  function start() {
    if (running) return;
    running = true; cv.style.display = ''; last = 0; lastDraw = 0; startedAt = performance.now();
    if (LEVEL >= 3) { LEVEL = 2; resize(); } // увімкнули вручну після автопаузи — найлегший режим
    if (!flakes.length) resize();
    raf = requestAnimationFrame(frame);
  }
  function stop() {
    running = false; cancelAnimationFrame(raf);
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, cv.width, cv.height); cv.style.display = 'none';
    if (sleigh) sleigh.classList.remove('fly'); flight = null;
  }

  function init() {
    decorate();
    doc.body.appendChild(cv); doc.body.appendChild(toggle); paintToggle();
    resize(); initPile();
    if (!reduce) buildSleigh();
    addEventListener('resize', function () { resize(); heroDirty = true; });
    doc.addEventListener('visibilitychange', function () { if (doc.hidden) { cancelAnimationFrame(raf); } else if (running) { last = 0; lastDraw = 0; startedAt = performance.now(); raf = requestAnimationFrame(frame); } });
    if (enabled) start(); else stop();
  }
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', init); else init();
})();
