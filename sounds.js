/* STACKUP. — звуки адмінки. Усі звуки синтезуються тут же (Web Audio), без файлів:
   нічого не завантажується, працює офлайн і на iPhone (після першого дотику до сторінки).
   Налаштування (увімк./вимк., гучність, групи) зберігаються на цьому пристрої: Налаштування → Звуки.
   Кнопка може вибрати свій звук атрибутом data-sound="send|save|…" або вимкнути його data-sound="none". */
(() => {
'use strict';
const KEY = 'stackup-sound';
const DEF = { on: true, vol: 0.7, learn: true, ui: true, notify: true };
let cfg = DEF;
try { cfg = { ...DEF, ...(JSON.parse(localStorage.getItem(KEY)) || {}) }; } catch (e) {}
const saveCfg = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };

/* ---------- аудіо ---------- */
let ctx = null, out = null, noiseBuf = null;
function ac() {
  if (!ctx) {
    const A = window.AudioContext || window.webkitAudioContext; if (!A) return null;
    try { ctx = new A(); } catch (e) { return null; }
    const comp = ctx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    out = ctx.createGain(); out.connect(comp).connect(ctx.destination);
  }
  if (ctx.state !== 'running') ctx.resume().catch(() => {});
  out.gain.value = Math.pow(cfg.vol, 1.6) * 0.9;
  return ctx;
}
// iOS і Chrome дозволяють звук лише після дотику/кліку: «будимо» аудіо на першій взаємодії
const unlock = () => {
  const a = ac(); if (!a) return;
  const b = a.createBuffer(1, 1, 22050), s = a.createBufferSource(); s.buffer = b; s.connect(a.destination); s.start(0);
};
['pointerdown', 'touchend', 'keydown'].forEach(ev => addEventListener(ev, unlock, { capture: true, passive: true }));

function noise(a) {
  if (!noiseBuf) { noiseBuf = a.createBuffer(1, a.sampleRate * 0.5, a.sampleRate); const d = noiseBuf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const s = a.createBufferSource(); s.buffer = noiseBuf; return s;
}
function env(g, t, peak, atk, dec) { g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + atk); g.gain.exponentialRampToValueAtTime(0.0001, t + atk + dec); }
// тон: f — частота (або [від, до] для ковзання), d — затримка, len — тривалість
function tone(a, f, d, len, peak, type, dest) {
  const t = a.currentTime + d, o = a.createOscillator(), g = a.createGain();
  o.type = type || 'sine';
  if (Array.isArray(f)) { o.frequency.setValueAtTime(f[0], t); o.frequency.exponentialRampToValueAtTime(f[1], t + len); } else o.frequency.value = f;
  env(g, t, peak, 0.006, len); o.connect(g).connect(dest || out); o.start(t); o.stop(t + len + 0.05);
}
// «маримба»: основний тон + короткий обертон, мʼяко і дерев’яно
function mallet(a, f, d, len, peak) { tone(a, f, d, len || 0.45, peak || 0.16); tone(a, f * 4, d, 0.06, (peak || 0.16) * 0.35); }
// «дзвіночок»: неглибокі дзвонові обертони
function bell(a, f, d, len, peak) { const p = peak || 0.12; tone(a, f, d, len || 0.9, p); tone(a, f * 2.76, d, (len || 0.9) * 0.45, p * 0.28); tone(a, f * 5.4, d, (len || 0.9) * 0.2, p * 0.12); }
// шурхіт: фільтрований шум (сторінка, відправка, олівець)
function swish(a, d, len, from, to, peak, q) {
  const t = a.currentTime + d, s = noise(a), f = a.createBiquadFilter(), g = a.createGain();
  f.type = 'bandpass'; f.Q.value = q || 1.2; f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + len);
  env(g, t, peak, len * 0.35, len * 0.65); s.connect(f).connect(g).connect(out); s.start(t); s.stop(t + len + 0.05);
}
// невелике «повітря» навколо святкових звуків
function echo(a) {
  const dl = a.createDelay(), fb = a.createGain(), lp = a.createBiquadFilter(), wet = a.createGain();
  dl.delayTime.value = 0.13; fb.gain.value = 0.32; lp.type = 'lowpass'; lp.frequency.value = 3200; wet.gain.value = 0.5;
  dl.connect(lp).connect(fb).connect(dl); lp.connect(wet).connect(out);
  const inp = a.createGain(); inp.connect(out); inp.connect(dl); return inp;
}

const C5 = 523.25, E5 = 659.25, G5 = 783.99, A5 = 880, C6 = 1046.5, D6 = 1174.66, E6 = 1318.5, G6 = 1568;
/* група: learn — навчання, ui — кнопки й дії, notify — сповіщення */
const SOUNDS = {
  // кнопки й дії
  tap:    { g: 'ui', name: 'Натискання', p: a => { tone(a, [1500, 900], 0, 0.03, 0.06, 'triangle'); } },
  nav:    { g: 'ui', name: 'Перехід між розділами', p: a => { tone(a, [700, 980], 0, 0.06, 0.07, 'sine'); swish(a, 0, 0.07, 3000, 6000, 0.02, 2); } },
  toggle: { g: 'ui', name: 'Перемикач', p: a => { tone(a, 1200, 0, 0.03, 0.06, 'triangle'); tone(a, 1600, 0.05, 0.03, 0.05, 'triangle'); } },
  open:   { g: 'ui', name: 'Відкрити картку', p: a => { tone(a, [420, 760], 0, 0.11, 0.08); swish(a, 0, 0.12, 800, 2400, 0.025); } },
  close:  { g: 'ui', name: 'Закрити', p: a => { tone(a, [760, 420], 0, 0.1, 0.07); } },
  send:   { g: 'ui', name: 'Відправка', p: a => { swish(a, 0, 0.28, 500, 5200, 0.09, 0.9); tone(a, [520, 1250], 0.02, 0.22, 0.07); tone(a, 1568, 0.22, 0.12, 0.05); } },
  save:   { g: 'ui', name: 'Збережено', p: a => { mallet(a, G5, 0, 0.3, 0.12); mallet(a, D6, 0.085, 0.45, 0.12); } },
  edit:   { g: 'ui', name: 'Редагування', p: a => { swish(a, 0, 0.05, 2600, 3400, 0.05, 4); swish(a, 0.07, 0.06, 3000, 2200, 0.045, 4); tone(a, 980, 0.02, 0.04, 0.03, 'triangle'); } },
  del:    { g: 'ui', name: 'Видалення / в архів', p: a => { tone(a, [560, 180], 0, 0.22, 0.09, 'triangle'); swish(a, 0, 0.18, 1600, 300, 0.03); } },
  copy:   { g: 'ui', name: 'Скопійовано', p: a => { tone(a, 1900, 0, 0.035, 0.05, 'triangle'); tone(a, 2400, 0.06, 0.05, 0.05, 'triangle'); } },
  approve:{ g: 'ui', name: 'Затвердити', p: a => { mallet(a, E5, 0, 0.3, 0.12); mallet(a, A5, 0.08, 0.3, 0.12); mallet(a, E6, 0.16, 0.5, 0.1); } },
  error:  { g: 'ui', name: 'Помилка', p: a => { tone(a, 330, 0, 0.16, 0.09, 'triangle'); tone(a, 247, 0.13, 0.26, 0.09, 'triangle'); } },
  // навчання
  lessonStart: { g: 'learn', name: 'Почати урок', p: a => { const e = echo(a); [C5, E5, G5, C6].forEach((f, i) => { tone(a, f, i * 0.075, 0.5, 0.11, 'sine', e); tone(a, f * 4, i * 0.075, 0.05, 0.035, 'sine', e); }); } },
  slide:   { g: 'learn', name: 'Наступний слайд', p: a => { swish(a, 0, 0.16, 900, 4200, 0.07, 0.7); tone(a, [300, 220], 0.01, 0.08, 0.03, 'sine'); } },
  step:    { g: 'learn', name: 'Наступний етап уроку', p: a => { mallet(a, G5, 0, 0.3, 0.1); mallet(a, C6, 0.07, 0.4, 0.1); } },
  reveal:  { g: 'learn', name: 'Показати відповідь', p: a => { [G6, E6, C6 * 2, G6 * 1.5].forEach((f, i) => tone(a, f, i * 0.04, 0.25, 0.035)); } },
  right:   { g: 'learn', name: 'Правильна відповідь', p: a => { bell(a, A5, 0, 0.5, 0.11); bell(a, E6, 0.09, 0.8, 0.11); } },
  wrong:   { g: 'learn', name: 'Неправильна відповідь', p: a => { tone(a, [300, 270], 0, 0.14, 0.09, 'triangle'); tone(a, [240, 200], 0.12, 0.24, 0.09, 'triangle'); } },
  quizDone:{ g: 'learn', name: 'Тест завершено', p: a => { const e = echo(a); [E5, G5, C6, E6].forEach((f, i) => tone(a, f, i * 0.06, 0.6, 0.08, 'triangle', e)); } },
  homework:{ g: 'learn', name: 'Домашнє завдання', p: a => { swish(a, 0, 0.1, 2400, 3600, 0.04, 3); swish(a, 0.12, 0.12, 3200, 2200, 0.04, 3); mallet(a, E5, 0.26, 0.35, 0.1); mallet(a, A5, 0.34, 0.5, 0.1); } },
  lessonDone: { g: 'learn', name: 'Урок пройдено', p: a => { const e = echo(a); [C5, E5, G5].forEach(f => tone(a, f, 0, 1.3, 0.07, 'triangle', e)); [C6, E6, G6, C6 * 2].forEach((f, i) => bell(a, f, 0.12 + i * 0.09, 0.9, 0.06)); tone(a, C5 / 2, 0, 1.1, 0.08, 'sine', e); } },
  // сповіщення
  message: { g: 'notify', name: 'Нове повідомлення', p: a => { tone(a, [880, 1320], 0, 0.07, 0.1); tone(a, [990, 1480], 0.11, 0.09, 0.1); } },
  lead:    { g: 'notify', name: 'Нова заявка', p: a => { bell(a, G5, 0, 0.7, 0.12); bell(a, D6, 0.16, 0.7, 0.12); bell(a, G6, 0.32, 0.9, 0.1); } },
  notify:  { g: 'notify', name: 'Сповіщення', p: a => { bell(a, E6, 0, 0.6, 0.08); bell(a, A5, 0.1, 0.7, 0.07); } },
};
const GROUPS = [['learn', 'Навчання', 'урок, слайди, тест, домашка'], ['ui', 'Кнопки й дії', 'відправка, збереження, редагування'], ['notify', 'Сповіщення', 'нові заявки й повідомлення']];

let last = 0, lastName = '';
function play(name, force) {
  const s = SOUNDS[name]; if (!s) return;
  if (!force && (!cfg.on || !cfg[s.g])) return;
  const now = performance.now();
  if (!force && now - last < 60 && s.g === 'ui') return;          // не «кулемет» при швидких кліках
  if (!force && name === lastName && now - last < 120) return;
  last = now; lastName = name;
  const a = ac(); if (!a || a.state === 'closed') return;
  try { s.p(a); } catch (e) {}
}

/* ---------- що звучить при кліку ---------- */
const RX = [
  [/надісл|відправ|підтверджую|^send/i, 'send'],
  [/затверд|схвал|опублікув/i, 'approve'],
  [/зберег|готово|^save/i, 'save'],
  [/редаг|змінити|правк|✎|перейменув/i, 'edit'],
  [/видал|в архів|архівув|кошик|прибрати/i, 'del'],
  [/копіюв|скопіюв|⧉/i, 'copy'],
];
function classify(el) {
  const ds = el.dataset || {};
  if (ds.sound) return ds.sound === 'none' ? null : ds.sound;
  // Академія
  if (ds.aclesson != null) return 'lessonStart';
  if (ds.acdone != null) return 'lessonDone';
  if (ds.acslide != null || ds.acgo != null) return 'slide';
  if (ds.acreveal != null) return 'reveal';
  if (ds.acfinish === 'quiz' || ds.acstep === 'hw') return 'homework';
  if (ds.acfinish != null || ds.acstep != null) return 'step';
  if (ds.acclose != null) return 'close';
  if (ds.acq != null) return '';                                    // звук після перевірки відповіді
  if (ds.actask != null) return 'tap';                                // «Додано» прозвучить, коли задача збережеться
  if (ds.accopy != null) return 'copy';
  if (ds.acview != null) return 'toggle';
  // загальні
  if (ds.sec != null) return 'nav';
  if (el.classList.contains('x') || /закрити/i.test(el.getAttribute('aria-label') || '')) return 'close';
  if (el.getAttribute('aria-pressed') != null || el.getAttribute('role') === 'tab' || el.getAttribute('role') === 'switch') return 'toggle';
  const label = ((el.getAttribute('aria-label') || '') + ' ' + (el.textContent || '')).trim().slice(0, 80);
  for (const [r, n] of RX) if (r.test(label)) return n;
  if (ds.open != null || ds.chat != null || ds.lead != null || el.classList.contains('cv')) return 'open';
  return 'tap';
}
addEventListener('click', e => {
  if (!e.isTrusted) return;
  const el = e.target.closest && e.target.closest('button, a[href], [role="button"], summary, .ac-card, .ac-hero');
  if (!el || el.disabled || el.getAttribute('aria-disabled') === 'true' || el.closest('#sndPanel')) return;
  const n = classify(el);
  if (n) play(n);
  if (el.dataset && el.dataset.acq != null) {
    const k = el.dataset.acq;
    setTimeout(() => {
      const b = document.querySelector(`[data-acq="${k}"]`); if (!b) return;
      play(b.classList.contains('right') ? 'right' : 'wrong');
      const opts = [...document.querySelectorAll('.ac-q')];
      if (opts.length && opts.every(x => x.querySelector('.ac-opt.right, .ac-opt.wrong, .ac-opt[disabled]'))) setTimeout(() => play('quizDone'), 650);
    }, 0);
  }
}, true);
addEventListener('change', e => {
  const t = e.target; if (!e.isTrusted || !t || t.closest('#sndPanel')) return;
  if (t.type === 'checkbox' || t.type === 'radio') play('toggle');
}, true);

// слайди гортаються ще й стрілками та свайпом: звучить, якщо номер слайда змінився
const slideNo = () => { const s = document.querySelector('#acStage .ac-slide'); return s ? s.dataset.n : null; };
let before = null;
const markSlide = () => { before = slideNo(); };
const checkSlide = () => { const was = before; before = null; if (was == null) return; setTimeout(() => { const now = slideNo(); if (now && now !== was) play('slide'); }, 0); };
addEventListener('keydown', e => { if (/^(ArrowRight|ArrowLeft| )$/.test(e.key) && !/INPUT|TEXTAREA/.test(e.target.tagName)) markSlide(); }, true);
addEventListener('keyup', e => { if (before != null) checkSlide(); }, true);
addEventListener('touchstart', e => { if (e.target.closest && e.target.closest('#acStage')) markSlide(); }, { capture: true, passive: true });
addEventListener('touchend', () => { if (before != null) setTimeout(checkSlide, 0); }, { capture: true, passive: true });

/* ---------- сповіщення: спливаюче повідомлення внизу ---------- */
function watchToast() {
  const t = document.getElementById('toast'); if (!t) return;
  let shown = !t.hidden, html = t.innerHTML;
  new MutationObserver(() => {
    const vis = !t.hidden, h = t.innerHTML;
    if (vis && (!shown || h !== html)) {
      const s = t.textContent || '';
      if (/НОВА ЗАЯВКА/.test(s)) { /* звучить через chime() в admin.js */ }
      else if (t.querySelector('[data-chat]')) play('message');
      else if (/ПОМИЛКА|не вдалося|помилк/i.test(s)) play('error');
      else if (/СКОПІЙОВАНО/.test(s)) play('copy');
      else if (/ЗАДАЧІ|ЗБЕРЕЖЕНО|НАДІСЛАНО|ЗАТВЕРДЖЕНО|ГОТОВО|ДОДАНО/i.test(s) && performance.now() - last > 350) play('save');
      else if (!/АКАДЕМІЯ/.test(s) && performance.now() - last > 350) play('notify');
    }
    shown = vis; html = h;
  }).observe(t, { attributes: true, attributeFilter: ['hidden'], childList: true, subtree: true, characterData: true });
}

/* ---------- Налаштування → Звуки ---------- */
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function panel() {
  const sw = (k, on) => `<button type="button" class="snd-sw" role="switch" aria-checked="${on}" data-sndset="${k}"><i></i></button>`;
  return `<div class="panel-h"><h2>Звуки</h2><span class="pill ${cfg.on ? 'mint' : 'line'}">${cfg.on ? 'УВІМКНЕНО' : 'ВИМКНЕНО'}</span></div>
    <p class="lib-note">Короткі звуки на кнопках, у навчанні і для сповіщень. Налаштування діють на цьому пристрої. На iPhone звуку немає, коли ввімкнено беззвучний режим.</p>
    <div class="snd-row main"><b>Звуки в адмінці</b>${sw('on', cfg.on)}</div>
    <div class="snd-row"><b>Гучність</b><input type="range" min="0.1" max="1" step="0.05" value="${cfg.vol}" data-sndvol aria-label="Гучність"></div>
    ${GROUPS.map(([k, n, d]) => `<div class="snd-row${cfg.on ? '' : ' off'}"><span><b>${n}</b><small>${d}</small></span>${sw(k, cfg[k])}</div>`).join('')}
    <details class="snd-list"><summary class="mono">ПРОСЛУХАТИ ВСІ ЗВУКИ</summary>${GROUPS.map(([g, n]) => `<p class="mono">${n.toUpperCase()}</p><div>${Object.entries(SOUNDS).filter(([, s]) => s.g === g).map(([k, s]) => `<button type="button" class="snd-try" data-sndtry="${k}">▶ ${esc(s.name)}</button>`).join('')}</div>`).join('')}</details>`;
}
function mountPanel() {
  const sec = document.getElementById('secSettings'); if (!sec) return;
  const grid = sec.querySelector('.set-grid'); if (!grid || grid.querySelector('#sndPanel')) return;
  const p = document.createElement('section'); p.className = 'panel'; p.id = 'sndPanel'; p.innerHTML = panel();
  grid.insertBefore(p, grid.firstChild);
}
function redraw() { const p = document.getElementById('sndPanel'); if (p) { const o = p.querySelector('details'); const was = o && o.open; p.innerHTML = panel(); if (was) p.querySelector('details').open = true; } }
document.addEventListener('click', e => {
  const s = e.target.closest('[data-sndset]');
  if (s) { const k = s.dataset.sndset; cfg[k] = !cfg[k]; saveCfg(); redraw(); if (cfg[k]) play(k === 'on' ? 'toggle' : ({ learn: 'right', ui: 'save', notify: 'message' })[k], true); return; }
  const tr = e.target.closest('[data-sndtry]'); if (tr) play(tr.dataset.sndtry, true);
});
document.addEventListener('change', e => { if (e.target.matches && e.target.matches('[data-sndvol]')) { cfg.vol = +e.target.value; saveCfg(); play('save', true); } });

function init() {
  watchToast();
  const sec = document.getElementById('secSettings');
  if (sec) { new MutationObserver(mountPanel).observe(sec, { childList: true }); mountPanel(); }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

window.StackupSound = { play, list: () => Object.keys(SOUNDS), get settings() { return { ...cfg }; }, get last() { return lastName; }, setVolume(v) { cfg.vol = Math.max(0.05, Math.min(1, +v || 0)); saveCfg(); } };
})();
