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
  if (d.type === 'push-open' && typeof d.url === 'string' && d.url.startsWith('/admin')) location.assign(d.url);
});

function init() {
  const sec = document.getElementById('secSettings');
  if (sec) { new MutationObserver(mount).observe(sec, { childList: true }); mount(); }
  bell();
  // після входу: тихо перевірити підписку (щоб 🔔 і «цей пристрій» були правдиві)
  const wait = setInterval(() => { if (C() && document.getElementById('app') && !document.getElementById('app').hidden) { clearInterval(wait); if (!loaded) load(); } }, 1500);
  // глибоке посилання на урок зі сповіщення «Домашку перевірено»
  const lesson = new URLSearchParams(location.search).get('lesson');
  if (lesson && /^a\d{3}$/.test(lesson)) { const t = setInterval(() => { if (window.StackupAcademy && document.getElementById('academy')) { clearInterval(t); try { window.StackupAcademy.open(lesson); } catch (e) {} } else { const b = document.querySelector('#secStrategy [data-stab="learn"]'); if (b) b.click(); } }, 700); setTimeout(() => clearInterval(t), 20000); }
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();

window.StackupPush = { get active() { return store.get(); }, enable, disable, test };
})();
