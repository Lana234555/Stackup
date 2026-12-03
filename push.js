/* Push-сповіщення адмінки на телефоні й комп’ютері (як в Instagram).
   - iPhone: працює в адмінці, доданій на екран «Додому» (iOS 16.4+). Mac/Windows: Chrome, Edge, Safari, Firefox.
   - Вмикається на кожному пристрої окремо: Налаштування → Сповіщення (або кнопка 🔔 зверху).
   - Сервер (Apps Script) надсилає те саме, що йде в Telegram: нові заявки, повідомлення клієнтів,
     нове на затвердження, публікації, перевірена домашка і нові уроки, ранковий дайджест.
   - Що саме надсилати — перемикачі нижче (спільні для всіх пристроїв). */
(() => {
'use strict';
const C = () => window.StackupCRM;
const LS = 'stackup-push-on';
const KINDS = [
  ['leads', 'Нові заявки', 'Форма на сайті і брифи'],
  ['chat', 'Повідомлення клієнтів', 'Telegram, Instagram Direct, кодові слова'],
  ['academy', 'Академія', 'Домашку перевірено, нові уроки'],
  ['published', 'Публікації', 'Пост чи сторіс опубліковано або помилка'],
  ['content', 'Контент на затвердження', 'Нові пости і готові варіанти візуалу'],
  ['digest', 'Ранковий дайджест', 'О 9:00: що сьогодні важливо'],
  ['system', 'Безпека і система', 'Спроби входу, токени, підключення']
];
const supported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
let state = null, sub = null, busy = false, loaded = false, msg = '';
const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const store = { get: () => { try { return localStorage.getItem(LS) === '1'; } catch (e) { return false; } }, set: v => { try { v ? localStorage.setItem(LS, '1') : localStorage.removeItem(LS); } catch (e) {} } };

function keyBytes(b64) {
  const s = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  return Uint8Array.from(atob(s), c => c.charCodeAt(0));
}
async function reg() {
  let r = await navigator.serviceWorker.getRegistration('/admin');
  if (!r) r = await navigator.serviceWorker.register('/crm-sw.js', { scope: '/admin' });
  return navigator.serviceWorker.ready.then(() => r);
}
async function load() {
  if (!C() || C().demo) return;
  try {
    if (supported) { const r = await navigator.serviceWorker.getRegistration('/admin'); sub = r ? await r.pushManager.getSubscription() : null; }
    await myId();
    state = await C().call({ action: 'pushState' });
    // пристрій підписаний, а сервер його не знає (наприклад, його видалили) — нагадаємо серверу
    if (sub && !state.devices.some(isMine)) state = await C().call({ action: 'pushSubscribe', sub: sub.toJSON() });
    store.set(!!sub && Notification.permission === 'granted');
  } catch (e) { if (e.message === 'unknown action') msg = 'Спершу встав новий Code.gs і опублікуй нову версію скрипта (backend/README.md → «Push-сповіщення»).'; }
  loaded = true; redraw(); bell();
}
async function enable() {
  if (busy) return;
  if (!supported) { msg = ios && !standalone ? 'На iPhone: відкрий stackup.studio/admin.html у Safari → Поділитися → «На екран Додому», зайди з іконки і ввімкни тут.' : 'Цей браузер не підтримує push-сповіщення. Спробуй Chrome, Edge або Safari.'; redraw(); return; }
  busy = true; msg = ''; redraw();
  try {
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') throw new Error(perm === 'denied' ? 'denied' : 'dismissed');
    if (!state || !state.publicKey) state = await C().call({ action: 'pushState' });
    const r = await reg();
    sub = await r.pushManager.getSubscription();
    if (!sub) sub = await r.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(state.publicKey) });
    await myId();
    state = await C().call({ action: 'pushSubscribe', sub: sub.toJSON() });
    store.set(true);
    const t = await C().call({ action: 'pushTest', endpoint: sub.endpoint });
    msg = t.sent ? 'Готово! Тестове сповіщення вже летить.' : 'Підписку збережено, але тест не дійшов. Спробуй «Надіслати тест» ще раз.';
  } catch (e) {
    msg = e.message === 'denied' ? (ios ? 'Сповіщення заборонені. iPhone: Параметри → Сповіщення → Stackup → Дозволити.' : 'Сповіщення заборонені в браузері. Натисни на замок біля адреси → Сповіщення → Дозволити.')
      : e.message === 'dismissed' ? 'Дозвіл не надано. Натисни «Увімкнути» ще раз і обери «Дозволити».'
      : e.message === 'unknown action' ? 'Сервер працює на старому коді: онови ІСНУЮЧЕ розгортання (Deploy → Manage deployments → олівець → New version), не «New deployment».'
      : 'Не вдалося ввімкнути: ' + e.message;
  }
  busy = false; redraw(); bell();
}
async function disable() {
  busy = true; redraw();
  try {
    if (sub) { const ep = sub.endpoint; await sub.unsubscribe().catch(() => {}); state = await C().call({ action: 'pushUnsubscribe', endpoint: ep }); }
    sub = null; store.set(false); msg = 'На цьому пристрої вимкнено.';
  } catch (e) { msg = 'Не вдалося вимкнути. Спробуй ще раз.'; }
  busy = false; redraw(); bell();
}
async function test() {
  busy = true; redraw();
  try { const t = await C().call({ action: 'pushTest', endpoint: sub ? sub.endpoint : '' }); msg = t.sent ? 'Надіслано. Має прийти за кілька секунд.' : 'Не дійшло. Вимкни й увімкни сповіщення ще раз.'; }
  catch (e) { msg = 'Не вдалося надіслати.'; }
  busy = false; redraw();
}
async function setKind(k) {
  const prefs = Object.assign({}, state.prefs); prefs[k] = !prefs[k];
  state.prefs = prefs; redraw();
  try { state = await C().call({ action: 'pushPrefs', prefs }); } catch (e) { msg = 'Не вдалося зберегти.'; }
  redraw();
}

function devName(d) { return esc(d.ua || 'Пристрій') + (sub && isMine(d) ? ' · <b>цей</b>' : ''); }
let mineId = '';
function isMine(d) { return d.id === mineId; }
function panel() {
  const on = !!sub && Notification.permission === 'granted';
  const sw = (k, v) => `<button type="button" class="snd-sw" role="switch" aria-checked="${v}" data-pushkind="${k}"><i></i></button>`;
  let body = '';
  if (C() && C().demo) body = '<p class="lib-note">У демо-режимі сповіщення не надсилаються.</p>';
  else if (!supported) body = `<p class="lib-note">${ios && !standalone ? 'На iPhone сповіщення працюють лише в адмінці з екрана «Додому»: Safari → Поділитися → «На екран Додому», потім відкрий Stackup з іконки і ввімкни тут.' : 'Цей браузер не підтримує push-сповіщення. Спробуй Chrome, Edge або Safari.'}</p>`;
  else body = `<p class="lib-note">Як в Instagram: банер на екрані блокування і на комп’ютері, навіть коли адмінка закрита. Вмикається окремо на кожному пристрої (телефон, ноутбук).</p>
    <div class="push-act">${on ? `<button type="button" class="snd-try" data-push="test"${busy ? ' disabled' : ''}>▶ Надіслати тест</button><button type="button" class="snd-try" data-push="off"${busy ? ' disabled' : ''}>Вимкнути на цьому пристрої</button>`
      : `<button type="button" class="push-main" data-push="on"${busy || !loaded ? ' disabled' : ''}>🔔 ${busy ? 'Вмикаю…' : 'Увімкнути на цьому пристрої'}</button>`}</div>`;
  const devs = state && state.devices || [];
  return `<div class="panel-h"><h2>Сповіщення</h2><span class="pill ${sub ? 'mint' : 'line'}">${sub ? 'УВІМКНЕНО ТУТ' : 'ВИМКНЕНО ТУТ'}</span></div>${body}
    ${msg ? `<p class="push-msg">${esc(msg)}</p>` : ''}
    ${state ? KINDS.map(([k, n, d]) => `<div class="snd-row"><span><b>${n}</b><small>${d}</small></span>${sw(k, state.prefs[k] !== false)}</div>`).join('') : ''}
    ${devs.length ? `<p class="push-dev mono">ПРИСТРОЇ: ${devs.length}</p><ul class="push-devs">${devs.map(d => `<li>${devName(d)}<small>${esc(String(d.last || d.at).slice(0, 10))}</small></li>`).join('')}</ul>` : ''}`;
}
function mount() {
  const sec = document.getElementById('secSettings'); if (!sec) return;
  const grid = sec.querySelector('.set-grid'); if (!grid || grid.querySelector('#pushPanel')) return;
  const p = document.createElement('section'); p.className = 'panel'; p.id = 'pushPanel'; p.innerHTML = panel();
  grid.insertBefore(p, grid.firstChild);
  if (!loaded) load();
}
function redraw() { const p = document.getElementById('pushPanel'); if (p) p.innerHTML = panel(); }
function bell() {
  const b = document.getElementById('bellBtn'); if (!b || !supported) return;
  b.hidden = false; b.textContent = sub ? '🔔 СПОВІЩЕННЯ УВІМК.' : '🔔 УВІМКНУТИ СПОВІЩЕННЯ';
}
async function myId() { // id пристрою, як його рахує сервер (sha від endpoint) — лише щоб позначити «цей»
  try { if (!sub) return; const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode('push|' + sub.endpoint)); mineId = btoa(String.fromCharCode(...new Uint8Array(d))).replace(/[^A-Za-z0-9]/g, '').slice(0, 12); } catch (e) {}
}

document.addEventListener('click', e => {
  const b = e.target.closest('[data-push]');
  if (b) { const a = b.dataset.push; if (a === 'on') enable(); else if (a === 'off') disable(); else if (a === 'test') test(); return; }
  const k = e.target.closest('[data-pushkind]'); if (k && state) { setKind(k.dataset.pushkind); return; }
  // кнопка 🔔 зверху тепер вмикає справжні push, а не лише сповіщення відкритої вкладки
  if (e.target.closest('#bellBtn') && supported && C() && !C().demo) { e.stopImmediatePropagation(); if (!sub) enable(); else { const s = document.querySelector('[data-sec="settings"]'); if (s) s.click(); } }
}, true);
// натискання на сповіщення, коли адмінка вже відкрита: сервіс-воркер просить перейти за посиланням
if (supported) navigator.serviceWorker.addEventListener('message', e => {
  const d = e.data || {};
  if (d.type === 'push-new') { ncLoad(); return; }
  if (d.type === 'push-open' && typeof d.url === 'string' && d.url.startsWith('/admin')) { go(d.url); ncLoad(); }
});

function init() {
  const sec = document.getElementById('secSettings');
  if (sec) { new MutationObserver(mount).observe(sec, { childList: true }); mount(); }
  bell();
  // після входу: тихо перевірити підписку (щоб 🔔 і «цей пристрій» були правдиві)
  const wait = setInterval(() => { if (C() && document.getElementById('app') && !document.getElementById('app').hidden) { clearInterval(wait); if (!loaded) load(); } }, 1500);
  // глибоке посилання зі сповіщення («Домашку перевірено» → одразу урок)
  const lesson = new URLSearchParams(location.search).get('lesson');
  if (lesson && /^a\d{3}$/.test(lesson)) { const w = setInterval(() => { if (loggedIn()) { clearInterval(w); setTimeout(() => openLesson(lesson, new URLSearchParams(location.search).get('step') || ''), 600); } }, 500); setTimeout(() => clearInterval(w), 30000); }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();


/* ---------- Дзвіночок і сторінка «Сповіщення» (історія, як в Instagram) ---------- */
const ICON = { leads: '🔥', chat: '💬', content: '🆕', published: '📣', academy: '🎓', digest: '☀️', system: '⚙' };
const KIND_NAME = { leads: 'Заявки', chat: 'Повідомлення', content: 'Контент', published: 'Публікації', academy: 'Академія', digest: 'Дайджест', system: 'Система' };
let nc = { items: [], unread: 0, loaded: false, open: false, filter: 'all', err: '' }, ncTimer = null;
const loggedIn = () => { const a = document.getElementById('app'); return C() && a && !a.hidden; };
async function ncLoad() {
  if (!loggedIn()) return;
  if (C().demo) { nc.items = ncDemo(); nc.unread = nc.items.filter(x => !x.read).length; nc.loaded = true; ncPaint(); return; }
  try { const r = await C().call({ action: 'notifs' }); nc.items = r.items || []; nc.unread = r.unread || 0; nc.err = ''; }
  catch (e) { nc.err = e.message === 'unknown action' ? 'Встав новий Code.gs і зроби нову версію розгортання, тоді тут з’явиться історія.' : ''; }
  nc.loaded = true; ncPaint();
}
function ncDemo() {
  const h = n => new Date(Date.now() - n * 36e5).toISOString();
  return [
    { id: 'd1', at: h(0.2), kind: 'academy', title: '✅ Домашку перевірено · 8 з 10', body: 'Що таке стратегія насправді', url: '/admin.html?s=strategy&lesson=a001', read: false },
    { id: 'd2', at: h(1), kind: 'leads', title: '🔥 Нова заявка з сайту', body: '👤 Олена\n✉️ o@example.com', url: '/admin.html?s=leads', read: false },
    { id: 'd3', at: h(5), kind: 'published', title: '📣 Опубліковано в Instagram', body: 'Сторіс «Хто ми»', url: '/admin.html?s=content', read: true }
  ];
}
function ago(iso) {
  const t = new Date(iso).getTime(), m = Math.round((Date.now() - t) / 6e4);
  if (!isFinite(m)) return '';
  if (m < 1) return 'щойно'; if (m < 60) return m + ' хв'; if (m < 24 * 60) return Math.round(m / 60) + ' год';
  const d = new Date(t); return d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }) + (m < 7 * 24 * 60 ? '' : '');
}
function dayLabel(iso) {
  const d = new Date(iso), today = new Date(); today.setHours(0, 0, 0, 0);
  const diff = Math.floor((today - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 864e5);
  return diff <= 0 ? 'СЬОГОДНІ' : diff === 1 ? 'ВЧОРА' : diff < 7 ? 'ЦЬОГО ТИЖНЯ' : 'РАНІШЕ';
}
function ncBell() {
  let b = document.getElementById('ncBell');
  if (!b) {
    const top = document.querySelector('.side-top'); if (!top) return;
    b = document.createElement('button'); b.type = 'button'; b.id = 'ncBell'; b.className = 'nc-bell'; b.setAttribute('aria-label', 'Сповіщення');
    b.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/></svg><em></em>';
    const rail = top.querySelector('.rail-btn'); top.insertBefore(b, rail || null);
  }
  let nb = document.getElementById('ncNav');
  const nav = document.querySelector('.side-nav');
  if (!nb && nav) {
    nb = document.createElement('button'); nb.type = 'button'; nb.id = 'ncNav'; nb.className = 'nc-navbtn'; nb.title = 'Сповіщення';
    nb.innerHTML = '<span class="ico"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 16V11a6 6 0 1 1 12 0v5l1.5 2h-15z"/><path d="M10 20.5a2.2 2.2 0 0 0 4 0"/></svg></span>Сповіщення<em class="hot"></em>';
    const home = nav.querySelector('[data-sec="home"]'); if (home) home.after(nb); else nav.prepend(nb);
  }
  const em = b.querySelector('em'); em.textContent = nc.unread > 99 ? '99+' : nc.unread || ''; em.hidden = !nc.unread;
  const label = nc.unread ? 'Сповіщення: ' + nc.unread + ' нових' : 'Сповіщення';
  b.setAttribute('aria-label', label);
  if (nb) { nb.querySelector('em').textContent = nc.unread > 99 ? '99+' : nc.unread || ''; nb.setAttribute('aria-label', label); }
  try { if (navigator.setAppBadge) nc.unread ? navigator.setAppBadge(nc.unread) : navigator.clearAppBadge(); } catch (e) {}
}
function ncList() {
  const items = nc.items.filter(x => nc.filter === 'all' || (nc.filter === 'unread' ? !x.read : x.kind === nc.filter));
  if (!nc.loaded) return '<p class="nc-empty">Завантажую…</p>';
  if (nc.err) return `<p class="nc-empty">${esc(nc.err)}</p>`;
  if (!items.length) return `<p class="nc-empty">${nc.filter === 'unread' ? 'Усе прочитано ✓' : 'Поки що сповіщень немає. Тут з’являться нові заявки, перевірена домашка, публікації й повідомлення.'}</p>`;
  let last = '', html = '';
  items.forEach(x => {
    const d = dayLabel(x.at); if (d !== last) { html += `<p class="nc-day mono">${d}</p>`; last = d; }
    const title = String(x.title || '').replace(/^\p{Extended_Pictographic}️?\s*/u, '');
    html += `<button type="button" class="nc-item${x.read ? '' : ' unread'}" data-ncopen="${esc(x.id)}"><span class="nc-ic k-${esc(x.kind)}">${ICON[x.kind] || '•'}</span><span class="nc-tx"><b>${esc(title)}</b>${x.body ? `<small>${esc(String(x.body).split('\n').slice(0, 3).join(' · '))}</small>` : ''}<i class="mono">${esc(KIND_NAME[x.kind] || '')} · ${esc(ago(x.at))}</i></span>${x.read ? '' : '<span class="nc-dot" aria-label="нове"></span>'}</button>`;
  });
  return html;
}
function ncPanel() {
  let p = document.getElementById('ncPanel');
  if (!p) {
    p = document.createElement('div'); p.id = 'ncPanel'; p.className = 'nc-wrap'; p.hidden = true;
    p.innerHTML = '<div class="nc-back" data-ncclose></div><aside class="nc" role="dialog" aria-modal="true" aria-labelledby="ncTitle"></aside>';
    document.body.appendChild(p);
  }
  return p;
}
function ncPaint() {
  ncBell(); try { homePaint(); } catch (e) {}
  const p = document.getElementById('ncPanel'); if (!p || p.hidden) return;
  const chips = [['all', 'Усі'], ['unread', 'Нові' + (nc.unread ? ' ' + nc.unread : '')], ['academy', 'Академія'], ['leads', 'Заявки'], ['chat', 'Повідомлення'], ['published', 'Публікації'], ['content', 'Контент']];
  const scroll = p.querySelector('.nc-list') ? p.querySelector('.nc-list').scrollTop : 0;
  p.querySelector('.nc').innerHTML = `<header class="nc-h"><h2 id="ncTitle">Сповіщення</h2><div><button type="button" class="nc-link mono" data-ncall${nc.unread ? '' : ' disabled'}>ПРОЧИТАТИ ВСЕ</button><button type="button" class="nc-x" data-ncclose aria-label="Закрити">×</button></div></header>
    <nav class="nc-chips">${chips.map(([k, l]) => `<button type="button" data-ncf="${k}" aria-pressed="${nc.filter === k}">${l}</button>`).join('')}</nav>
    <div class="nc-list">${ncList()}</div>
    <footer class="nc-f">${sub ? '<span class="mono">🔔 PUSH НА ЦЬОМУ ПРИСТРОЇ УВІМКНЕНО</span>' : supported ? '<button type="button" class="nc-push" data-push="on">🔔 Отримувати push на цьому пристрої</button>' : ''}<button type="button" class="nc-link mono" data-ncsettings>НАЛАШТУВАННЯ</button></footer>`;
  const l = p.querySelector('.nc-list'); if (l) l.scrollTop = scroll;
}
function ncOpen() {
  const p = ncPanel(); p.hidden = false; nc.open = true; document.body.classList.add('nc-on');
  ncPaint(); ncLoad();
  try { if (window.StackupSound) window.StackupSound.play('open'); } catch (e) {}
}
function ncClose() { const p = document.getElementById('ncPanel'); if (p) p.hidden = true; nc.open = false; document.body.classList.remove('nc-on'); }
async function ncRead(ids, all) {
  nc.items.forEach(x => { if (all || ids.indexOf(x.id) >= 0) x.read = true; });
  nc.unread = nc.items.filter(x => !x.read).length; ncPaint();
  if (C().demo) return;
  try { const r = await C().call(all ? { action: 'notifsRead', all: true } : { action: 'notifsRead', ids }); nc.items = r.items; nc.unread = r.unread; ncPaint(); } catch (e) {}
}
/** Перейти за посиланням сповіщення всередині адмінки, без перезавантаження. */
function go(url) {
  let u; try { u = new URL(url, location.origin); } catch (e) { return; }
  if (!u.pathname.startsWith('/admin')) return;
  const s = u.searchParams.get('s'), lesson = u.searchParams.get('lesson'), lstep = u.searchParams.get('step') || '', id = u.hash.slice(1);
  const click = sel => { const b = document.querySelector(sel); if (b) b.click(); return !!b; };
  if (lesson && /^a\d{3}$/.test(lesson)) { openLesson(lesson, lstep); return; }
  if (id) { click('.side-nav [data-sec="leads"]'); setTimeout(() => { try { C().open(id); } catch (e) {} }, 150); return; }
  if (s) click(`.side-nav [data-sec="${s}"]:not([data-stab])`) || click(`[data-sec="${s}"]`);
}
function openLesson(lesson, lstep) {
  if (!document.getElementById('academy')) { const b = document.querySelector('.side-nav [data-sec="strategy"][data-stab="learn"]') || document.querySelector('[data-sec="strategy"][data-stab="learn"]'); if (b) b.click(); }
  let n = 0; const t = setInterval(() => {
    if (window.StackupAcademy && document.getElementById('academy')) { clearInterval(t); try { window.StackupAcademy.open(lesson, lstep); } catch (e) {} }
    else if (++n > 30) clearInterval(t);
  }, 300);
}

document.addEventListener('click', e => {
  if (e.target.closest('#ncBell, #ncNav')) { e.preventDefault(); ncOpen(); return; }
  if (e.target.closest('[data-ncclose]')) { ncClose(); return; }
  if (e.target.closest('[data-ncall]')) { ncRead([], true); return; }
  const f = e.target.closest('[data-ncf]'); if (f) { nc.filter = f.dataset.ncf; ncPaint(); return; }
  if (e.target.closest('[data-ncsettings]')) { ncClose(); go('/admin.html?s=settings'); setTimeout(() => { const p = document.getElementById('pushPanel'); if (p) p.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 400); return; }
  const it = e.target.closest('[data-ncopen]');
  if (it) { const x = nc.items.find(y => y.id === it.dataset.ncopen); if (!x) return; if (!x.read) ncRead([x.id]); ncClose(); go(x.url); }
});
document.addEventListener('keydown', e => { if (e.key === 'Escape' && nc.open) ncClose(); });
document.addEventListener('visibilitychange', () => { if (!document.hidden) ncLoad(); });
function ncStart() {
  if (ncTimer) return;
  ncLoad(); ncTimer = setInterval(() => { if (!document.hidden) ncLoad(); }, 60000);
}
const ncWait = setInterval(() => { if (loggedIn()) { clearInterval(ncWait); ncBell(); ncStart(); } }, 1000);


/* ---------- Огляд: коротко про сповіщення і навчання ---------- */
let acIdx = null, acFb = null, acLoading = false;
const lsGet = (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
async function acLoad() {
  if (acLoading || acIdx) return; acLoading = true;
  const j = u => fetch(u + '?t=' + Date.now(), { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null);
  [acIdx, acFb] = await Promise.all([j('/content/academy/index.json'), j('/content/academy/feedback/index.json')]);
  acLoading = false; homePaint();
}
function homeNotifs() {
  const list = nc.items.slice(0, 4);
  return `<section class="panel nc-home"><div class="panel-h"><h2>Сповіщення${nc.unread ? ` <em class="nc-count">${nc.unread}</em>` : ''}</h2><button type="button" class="link mono" data-ncopenall>УСІ →</button></div>
    ${!nc.loaded ? '<p class="empty">Завантажую…</p>' : nc.err ? `<p class="empty">${esc(nc.err)}</p>` : list.length ? `<ul class="nc-mini">${list.map(x => `<li><button type="button" data-ncopen="${esc(x.id)}" class="${x.read ? '' : 'unread'}"><span class="nc-ic k-${esc(x.kind)}">${ICON[x.kind] || '•'}</span><span><b>${esc(String(x.title || '').replace(/^\p{Extended_Pictographic}️?\s*/u, ''))}</b><small class="mono">${esc(KIND_NAME[x.kind] || '')} · ${esc(ago(x.at))}</small></span></button></li>`).join('')}</ul>` : '<p class="empty">Поки тихо. Тут будуть нові заявки, перевірена домашка, публікації.</p>'}</section>`;
}
function homeLearn() {
  const L = (acIdx && acIdx.lessons) || [], prog = lsGet('stackup-ac-progress', {});
  const done = L.filter(l => (prog[l.id] || {}).done).length;
  const next = L.find(l => !(prog[l.id] || {}).done);
  const fb = ((acFb && acFb.items) || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const title = id => { const l = L.find(x => x.id === id); return l ? l.title : id; };
  const pct = L.length ? Math.round(done / L.length * 100) : 0;
  return `<section class="panel ac-home"><div class="panel-h"><h2>Навчання</h2><button type="button" class="link mono" data-golearn>АКАДЕМІЯ →</button></div>
    ${!acIdx ? '<p class="empty">Завантажую…</p>' : `<div class="ac-home-bar"><span style="width:${pct}%"></span></div><p class="mono ac-home-n">ПРОЙДЕНО ${done} З ${L.length}</p>
    ${next ? `<button type="button" class="ac-home-next" data-golesson="${esc(next.id)}"><span class="mono">НАСТУПНИЙ УРОК · ${esc(String(next.minutes || 20))} ХВ</span><b>${esc(next.title)}</b><i>Почати →</i></button>` : '<p class="empty">Усі доступні уроки пройдено ✓</p>'}
    ${fb.length ? `<p class="mono ac-home-sub">ПЕРЕВІРЕНІ ДОМАШКИ</p><ul class="nc-mini">${fb.slice(0, 3).map(x => `<li><button type="button" data-golesson="${esc(x.lesson)}" data-gostep="hw"><span class="nc-ic k-academy">🎓</span><span><b>${esc(title(x.lesson))}</b><small class="mono">${x.grade ? esc(String(x.grade).toUpperCase()) + ' · ' : ''}ВІДГУК ВИКЛАДАЧА →</small></span></button></li>`).join('')}</ul>` : ''}`}</section>`;
}
function homePaint() {
  const sec = document.getElementById('secHome'); if (!sec || !sec.innerHTML) return;
  let box = sec.querySelector('#homeExtra');
  if (!box) { const grid = sec.querySelector('.home-grid'); if (!grid) return; box = document.createElement('div'); box.id = 'homeExtra'; box.className = 'home-extra'; grid.parentNode.insertBefore(box, grid); }
  box.innerHTML = homeNotifs() + homeLearn();
}
function homeWatch() {
  const sec = document.getElementById('secHome'); if (!sec) return;
  new MutationObserver(() => { if (!sec.querySelector('#homeExtra')) homePaint(); }).observe(sec, { childList: true });
  acLoad(); homePaint();
}
document.addEventListener('click', e => {
  if (e.target.closest('[data-ncopenall]')) { ncOpen(); return; }
  if (e.target.closest('[data-golearn]')) { const b = document.querySelector('.side-nav [data-sec="strategy"][data-stab="learn"]') || document.querySelector('[data-sec="strategy"][data-stab="learn"]'); if (b) b.click(); return; }
  const g = e.target.closest('[data-golesson]'); if (g) openLesson(g.dataset.golesson, g.dataset.gostep || '');
});
const homeWait = setInterval(() => { if (loggedIn()) { clearInterval(homeWait); homeWatch(); } }, 1000);
window.StackupNotifs = { open: ncOpen, close: ncClose, reload: ncLoad, go };
window.StackupPush = { get active() { return store.get(); }, enable, disable, test };
})();
