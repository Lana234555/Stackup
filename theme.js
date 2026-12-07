/* STACKUP — тема адмінки: світла вдень, темна ввечері й уночі (сама перемикається),
   або завжди світла / завжди темна. Підключено в <head> без defer, щоб не блимало. */
(() => {
'use strict';
const KEY = 'stackup-theme', DEF = { mode: 'auto', from: 7, to: 19 };
const MODES = [['auto', 'Авто', 'Світла вдень, темна ввечері'], ['light', 'Світла', 'Завжди світла'], ['dark', 'Темна', 'Завжди темна']];
const load = () => { try { return Object.assign({}, DEF, JSON.parse(localStorage.getItem(KEY) || '{}')); } catch (e) { return { ...DEF }; } };
let cfg = load();
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(cfg)); } catch (e) {} };
const isDay = d => { const h = d.getHours() + d.getMinutes() / 60; return h >= cfg.from && h < cfg.to; };
const wantLight = () => cfg.mode === 'light' || (cfg.mode === 'auto' && isDay(new Date()));
function apply() {
  const light = wantLight(), root = document.documentElement;
  if (root.classList.contains('light') !== light) {
    root.classList.add('theme-fade'); root.classList.toggle('light', light);
    setTimeout(() => root.classList.remove('theme-fade'), 450);
  }
  const m = document.querySelector('meta[name="theme-color"]'); if (m) m.content = light ? '#f4f3ec' : '#0f100e';
  const b = document.getElementById('themeBtn'); if (b) { const t = 'Тема: ' + MODES.find(x => x[0] === cfg.mode)[1].toLowerCase() + (cfg.mode === 'auto' ? (light ? ' (зараз світла)' : ' (зараз темна)') : ''); b.title = t; b.setAttribute('aria-label', t); b.dataset.mode = cfg.mode; b.innerHTML = icon(light); }
}
// перша відмальовка — без анімації
document.documentElement.classList.toggle('light', wantLight());
const icon = light => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${light ? '<circle cx="12" cy="12" r="3.8"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>' : '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>'}${cfg.mode === 'auto' ? '<circle cx="19.5" cy="4.5" r="2.2" fill="currentColor" stroke="none"/>' : ''}</svg>`;
const hh = n => String(n).padStart(2, '0') + ':00';
function panel() {
  return `<div class="panel-h"><h2>Тема</h2><span class="pill ${wantLight() ? 'peach' : 'line'}">${wantLight() ? 'ЗАРАЗ СВІТЛА' : 'ЗАРАЗ ТЕМНА'}</span></div>
    <p class="lib-note">В «Авто» адмінка сама стає світлою вдень і темною ввечері та вночі. Налаштування діють на цьому пристрої.</p>
    <div class="th-modes" role="radiogroup" aria-label="Тема">${MODES.map(([k, l, d]) => `<button type="button" role="radio" aria-checked="${cfg.mode === k}" data-thmode="${k}" class="th-${k}"><span class="th-sw"><i></i><i></i></span><b>${l}</b><small>${d}</small></button>`).join('')}</div>
    ${cfg.mode === 'auto' ? `<div class="th-hours"><label class="v-label mono">СВІТЛА З<select data-thfrom>${Array.from({ length: 12 }, (_, i) => i + 4).map(h => `<option value="${h}"${h === cfg.from ? ' selected' : ''}>${hh(h)}</option>`).join('')}</select></label><label class="v-label mono">ТЕМНА З<select data-thto>${Array.from({ length: 10 }, (_, i) => i + 15).map(h => `<option value="${h}"${h === cfg.to ? ' selected' : ''}>${hh(h)}</option>`).join('')}</select></label></div>` : ''}`;
}
function mountPanel() {
  const sec = document.getElementById('secSettings'); if (!sec) return;
  const grid = sec.querySelector('.set-grid'); if (!grid || grid.querySelector('#themePanel')) return;
  const p = document.createElement('section'); p.className = 'panel'; p.id = 'themePanel'; p.innerHTML = panel();
  grid.insertBefore(p, grid.firstChild);
}
const redraw = () => { const p = document.getElementById('themePanel'); if (p) p.innerHTML = panel(); };
function set(patch) { Object.assign(cfg, patch); save(); apply(); redraw(); }
document.addEventListener('click', e => {
  const m = e.target.closest('[data-thmode]'); if (m) { set({ mode: m.dataset.thmode }); return; }
  // кнопка в меню: Авто → Світла → Темна → Авто
  if (e.target.closest('#themeBtn')) { const i = MODES.findIndex(x => x[0] === cfg.mode); set({ mode: MODES[(i + 1) % MODES.length][0] }); }
});
document.addEventListener('change', e => {
  if (e.target.matches && e.target.matches('[data-thfrom]')) set({ from: +e.target.value });
  if (e.target.matches && e.target.matches('[data-thto]')) set({ to: +e.target.value });
});
addEventListener('storage', e => { if (e.key === KEY) { cfg = load(); apply(); redraw(); } });
function init() {
  const top = document.querySelector('.side-top');
  if (top && !document.getElementById('themeBtn')) { const b = document.createElement('button'); b.type = 'button'; b.id = 'themeBtn'; b.className = 'theme-btn'; top.appendChild(b); }
  apply();
  const sec = document.getElementById('secSettings');
  if (sec) { new MutationObserver(mountPanel).observe(sec, { childList: true }); mountPanel(); }
  setInterval(apply, 60000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) apply(); });
}
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
window.StackupTheme = { get settings() { return { ...cfg }; }, set, get light() { return wantLight(); } };
})();
