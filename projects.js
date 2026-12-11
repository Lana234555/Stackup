/* STACKUP. — «Проєкти»: поточні роботи (English курс, Lina’s Studio, T-card…).
   Кожен проєкт: короткий опис, статус, наступний крок, ціна і матеріали —
   звіти, презентація, ціна/КП, дизайн, інше (посилання або файл на Google Drive).
   Зберігається само (як розсилки): аркуш «Проєкти» в Apps Script.
   Поки сервер на старому коді — зберігаємо на цьому пристрої і переносимо на сервер, щойно він оновиться. */
(() => {
'use strict';
const C = window.StackupCRM, H = window.StackupHub;
if (!C || !H) return;
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const head = (title, sub, tools = '') => `<header class="hub-top"><div class="top-title"><h1>${title}</h1>${sub ? `<span class="mono">${sub}</span>` : ''}</div><div class="hub-tools">${tools}</div></header>`;
const fmt = (iso, o) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('uk-UA', o || { day: 'numeric', month: 'short' }); };
const safeUrl = u => /^https:\/\/[^\s<>"']+$/i.test(String(u || '').trim()) ? String(u).trim() : '';
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (e) { return ''; } };
const plural = (n, a, b, c) => n % 10 === 1 && n % 100 !== 11 ? a : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 10 || n % 100 >= 20) ? b : c;
const MAX_FILE = 25 * 1024 * 1024;

const STATUS = { active: ['В роботі', 'peach', '◷'], pitch: ['Продаю', 'lav', '$'], paused: ['На паузі', 'line', '•'], done: ['Завершено', 'mint', '✓'] };
const KINDS = [
  ['report', 'Звіти', 'Звіти клієнту про виконане: що зроблено за тиждень чи місяць, цифри, скріни.'],
  ['presentation', 'Презентація', 'Презентація проєкту: для клієнта, для продажу або для портфоліо.'],
  ['price', 'Ціна і КП', 'Комерційна пропозиція, кошторис, рахунки, договір.'],
  ['design', 'Дизайн і сайт', 'Figma, живий сайт, тестова версія, макети.'],
  ['other', 'Інше', 'Бриф, тексти, фото, доступи, усе інше.']
];
const KIND_ICO = { report: 'chart', presentation: 'layers', price: 'money', design: 'edit', other: 'library' };
const ico = n => (window.StackupIcons && window.StackupIcons.svg(n)) || '';
const COLORS = ['peach', 'mint', 'blue', 'lav', 'rose', 'stone'];
const LOCAL = 'stackup-projects-local', DEMO = 'stackup-demo-projects';

let list = null, seed = null, mode = 'server', loading = false, filter = store.get('stackup-pj-filter', 'all');
let open = null, ed = null, saved = '', saveT = null, saving = null, addKind = null, upBusy = false;

/* ---------- дані ---------- */
async function getSeed() {
  if (seed) return seed;
  try { const r = await fetch('content/projects.json?t=' + Date.now(), { cache: 'no-store', credentials: 'omit' }); seed = r.ok ? (await r.json()).items || [] : []; } catch (e) { seed = []; }
  return seed;
}
const localId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const withIds = l => l.map((x, k) => ({ sort: k + 1, ...x, id: x.id || localId(), materials: (x.materials || []).map(m => ({ added: new Date().toISOString(), ...m, id: m.id || 'm' + Math.random().toString(36).slice(2, 10) })), created: x.created || new Date().toISOString(), updated: x.updated || new Date().toISOString() }));
async function load() {
  if (loading) return; loading = true;
  try {
    if (C.demo) { mode = 'demo'; list = store.get(DEMO, null) || withIds(await getSeed()); store.set(DEMO, list); return; }
    let r;
    try { r = await C.call({ action: 'projects' }); }
    catch (e) {
      if (e.message === 'unauthorized') throw e;
      // сервер ще без «Проєктів»: працюємо на цьому пристрої
      mode = 'local'; list = store.get(LOCAL, null) || withIds(await getSeed()); store.set(LOCAL, list); return;
    }
    mode = 'server';
    if (!r.seeded && !r.items.length) {
      const local = store.get(LOCAL, null), first = local && local.length ? local : await getSeed();
      r = await C.call({ action: 'projectImport', items: first.map(({ id, created, updated, ...x }) => x) });
      if (local) store.set(LOCAL, null);
    }
    list = r.items || [];
  } finally { loading = false; }
}
const byId = id => (list || []).find(x => x.id === id);
const order = l => l.slice().sort((a, b) => Object.keys(STATUS).indexOf(a.status) - Object.keys(STATUS).indexOf(b.status) || (a.sort || 99) - (b.sort || 99) || String(a.name).localeCompare(String(b.name)));
const ofKind = (p, k) => (p.materials || []).filter(m => m.kind === k);

/* ---------- список ---------- */
function render() {
  const el = $('#secProjects'); if (!el) return;
  if (!list) {
    el.innerHTML = head('Проєкти', 'ЗАВАНТАЖУЄМО…') + `<div class="pj-list">${[0, 1, 2].map(i => `<div class="pj-card sk" style="--i:${i}"></div>`).join('')}</div>`;
    load().then(() => { if (H.sec() === 'projects') render(); }).catch(() => { el.innerHTML = head('Проєкти', '') + '<p class="empty big">Не вдалося завантажити проєкти. Онови сторінку.</p>'; });
    return;
  }
  if (open) return renderEditor(el);
  const all = order(list), n = k => all.filter(p => p.status === k).length;
  const shown = filter === 'all' ? all : all.filter(p => p.status === filter);
  el.innerHTML = head('Проєкти', `${n('active')} В РОБОТІ · ${n('pitch')} ПРОДАЮ`, `<button type="button" class="button primary" data-pjnew><b>Новий проєкт</b><span>＋</span></button>`) +
    banner() +
    `<p class="pj-intro">Твої поточні роботи. У кожному проєкті: короткий опис, ціна, наступний крок і всі матеріали в одному місці — звіти, презентація, КП, дизайн.</p>
    <div class="ch-filters" role="group" aria-label="Фільтр">${[['all', 'Усі', all.length]].concat(Object.entries(STATUS).map(([k, [l]]) => [k, l, n(k)])).map(([k, l, c]) => `<button type="button" class="ch-f${filter === k ? ' on' : ''}" data-pjfilter="${k}" aria-pressed="${filter === k}">${l}<em>${c || ''}</em></button>`).join('')}</div>
    ${shown.length ? `<ol class="pj-list">${shown.map(card).join('')}</ol>` : `<div class="ch-none"><span class="ch-none-i" aria-hidden="true">◆</span><p><b>${all.length ? 'Тут порожньо.' : 'Проєктів ще немає.'}</b><br>${all.length ? 'Зміни фільтр.' : 'Додай перший кнопкою «Новий проєкт».'}</p></div>`}`;
  H.subnav();
}
function banner() {
  if (mode === 'local') return '<div class="banner"><span class="mono">ЗБЕРІГАЄТЬСЯ НА ЦЬОМУ ПРИСТРОЇ</span><b>Сервер ще на старому коді. Встав новий Code.gs у Google Apps Script і створи нову версію розгортання: проєкти перенесуться на сервер самі, і з’явиться завантаження файлів.</b></div>';
  if (mode === 'demo') return '<div class="banner"><span class="mono">ДЕМО</span><b>Зміни зберігаються лише в цьому браузері.</b></div>';
  return '';
}
function card(p, i) {
  const [sl, st] = STATUS[p.status] || STATUS.active;
  const mat = KINDS.slice(0, 3).map(([k, l]) => { const c = ofKind(p, k).length; return `<span class="pj-m${c ? ' has' : ''}">${l}${c ? ' · ' + c : ' · немає'}</span>`; }).join('');
  return `<li><button type="button" class="pj-card c-${esc(COLORS.includes(p.color) ? p.color : 'peach')}" data-pjopen="${esc(p.id)}" style="--i:${Math.min(i, 10)}">
    <span class="pj-top"><span class="pill ${st}">${esc(sl.toUpperCase())}</span>${p.deadline ? `<span class="mono pj-due">ДО ${esc(fmt(p.deadline + 'T12:00:00').toUpperCase())}</span>` : ''}${p.price ? `<span class="pj-price">${esc(p.price)}</span>` : ''}</span>
    <b class="pj-name">${esc(p.name || 'Без назви')}</b>${p.client ? `<span class="pj-client">${esc(p.client)}</span>` : ''}
    ${p.summary ? `<span class="pj-sum">${esc(p.summary)}</span>` : ''}
    ${p.next ? `<span class="pj-next"><i>→</i>${esc(p.next)}</span>` : ''}
    <span class="pj-mats mono">${mat}</span></button></li>`;
}
function subnav() {
  const all = list ? order(list) : [], n = k => all.filter(p => p.status === k).length;
  const f = (k, i, l, c) => `<button type="button" data-pjfilter="${k}" aria-pressed="${!open && filter === k}"><span class="ico">${i}</span>${l}<em>${c || ''}</em></button>`;
  return `<div class="sn-h">Проєкти</div><div class="sn-g mono">СТАТУС</div>${f('all', '◆', 'Усі проєкти', all.length)}${Object.entries(STATUS).map(([k, [l, , i]]) => f(k, i, l, n(k))).join('')}
    ${all.length ? `<div class="sn-g mono">ПРОЄКТИ</div>${all.map(p => `<button type="button" data-pjopen="${esc(p.id)}" aria-pressed="${open === p.id}"><span class="ico">•</span>${esc(p.name || 'Без назви')}</button>`).join('')}` : ''}
    <div class="sn-g mono">ДІЇ</div><button type="button" data-pjnew><span class="ico">＋</span>Новий проєкт</button>`;
}

/* ---------- редактор проєкту ---------- */
const sig = () => JSON.stringify(ed);
function startEdit(id) {
  const p = id ? byId(id) : null;
  open = id || 'new'; addKind = null;
  ed = p ? JSON.parse(JSON.stringify(p)) : { id: '', name: '', client: '', status: filter in STATUS ? filter : 'active', color: COLORS[(list || []).length % COLORS.length], summary: '', next: '', deadline: '', price: '', priceNote: '', site: '', notes: '', materials: [] };
  saved = sig(); render(); scrollTo({ top: 0, behavior: 'smooth' });
  if (!p) setTimeout(() => { const n = $('#pjName'); n && n.focus(); }, 60);
}
function field(id, label, val, o = {}) {
  const a = `id="${id}" maxlength="${o.max || 200}"${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}`;
  return `<label class="v-label mono" for="${id}">${label}</label>${o.rows ? `<textarea ${a} rows="${o.rows}">${esc(val)}</textarea>` : `<input type="${o.type || 'text'}" ${a} value="${esc(val)}"${o.type === 'url' ? ' inputmode="url"' : ''}>`}`;
}
function matRow(m) {
  const u = safeUrl(m.url);
  return `<li class="pj-mat"><a href="${esc(u)}" target="_blank" rel="noopener noreferrer"><span class="pj-mat-i" aria-hidden="true">${m.file ? '⇩' : '↗'}</span><span><b>${esc(m.name)}</b><small class="mono">${esc((m.file ? 'ФАЙЛ НА DRIVE' : host(u)).toUpperCase())}${m.added ? ' · ' + esc(fmt(m.added).toUpperCase()) : ''}</small></span></a>
    <button type="button" class="link mono" data-pjmdel="${esc(m.id)}" aria-label="Прибрати ${esc(m.name)}">ПРИБРАТИ</button></li>`;
}
function matBox([k, l, hint]) {
  const ms = ofKind(ed, k), files = mode === 'server';
  return `<section class="panel pj-box k-${k}" id="pjk-${k}"><div class="panel-h"><h2><span class="pj-box-i" aria-hidden="true">${ico(KIND_ICO[k])}</span>${l}</h2><span class="mono">${ms.length || ''}</span></div>
    ${ms.length ? `<ul class="pj-mats-l">${ms.map(matRow).join('')}</ul>` : `<p class="lib-note">${esc(hint)}</p>`}
    ${addKind === k ? `<div class="pj-add"><input type="text" id="pjAddName" maxlength="160" placeholder="Назва, наприклад: Звіт за грудень"><input type="url" id="pjAddUrl" inputmode="url" maxlength="1000" placeholder="https://… (Google Drive, Figma, Canva, сайт)">
      <div class="set-acts"><button type="button" class="button primary sm" data-pjaddok="${k}"><b>Додати</b><span>✓</span></button><button type="button" class="button ghost sm" data-pjaddno><b>Скасувати</b><span>×</span></button></div></div>`
    : `<div class="pj-box-acts"><button type="button" class="link mono" data-pjadd="${k}">＋ ПОСИЛАННЯ</button>${files ? `<label class="link mono pj-up">⇧ ФАЙЛ<input type="file" data-pjfile="${k}" multiple hidden></label>` : ''}</div>`}</section>`;
}
function renderEditor(el) {
  const p = ed, isNew = !p.id;
  el.innerHTML = `<button type="button" class="link mono cp-back" data-pjback>← УСІ ПРОЄКТИ</button>` +
    head(esc(p.name || 'Новий проєкт'), isNew ? 'НОВИЙ · ЗБЕРЕЖЕТЬСЯ, ЩОЙНО ДОДАСИ НАЗВУ' : 'ЗМІНИ ЗБЕРІГАЮТЬСЯ САМІ' + (p.updated ? ' · ' + esc(fmt(p.updated, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).toUpperCase()) : ''), `<span class="mono cp-save" id="pjSave"></span>`) + banner() +
  `<div class="pj-wrap c-${esc(p.color)}">
    <section class="panel pj-about"><div class="panel-h"><h2>Про проєкт</h2></div>
      ${field('pjName', 'НАЗВА', p.name, { max: 120, ph: 'Наприклад: English курс' })}
      ${field('pjClient', 'КЛІЄНТ', p.client, { max: 120, ph: 'Хто замовник (або «свій продукт»)' })}
      <span class="v-label mono">СТАТУС</span><div class="chips pj-st" role="radiogroup" aria-label="Статус">${Object.entries(STATUS).map(([k, [l]]) => `<button type="button" role="radio" data-pjst="${k}" aria-checked="${p.status === k}" aria-pressed="${p.status === k}">${l}</button>`).join('')}</div>
      ${field('pjSummary', 'КОРОТКИЙ ОПИС', p.summary, { rows: 4, max: 3000, ph: 'Що це за проєкт, що ми робимо, для кого' })}
      ${field('pjNext', 'НАСТУПНИЙ КРОК', p.next, { max: 500, ph: 'Що зробити далі' })}
      <div class="tk-row">${`<label class="v-label mono">ТЕРМІН<input type="date" id="pjDeadline" value="${esc(p.deadline || '')}"></label>`}<label class="v-label mono">САЙТ<input type="url" id="pjSite" inputmode="url" maxlength="500" placeholder="https://…" value="${esc(p.site || '')}"></label></div>
      ${p.site && safeUrl(p.site) ? `<a class="link mono pj-site" href="${esc(safeUrl(p.site))}" target="_blank" rel="noopener noreferrer">↗ ВІДКРИТИ ${esc(host(p.site).toUpperCase())}</a>` : ''}
      <span class="v-label mono">КОЛІР КАРТКИ</span><div class="pj-colors" role="radiogroup" aria-label="Колір">${COLORS.map(c => `<button type="button" class="pj-sw c-${c}" role="radio" data-pjcolor="${c}" aria-checked="${p.color === c}" aria-label="${c}"></button>`).join('')}</div>
      ${field('pjNotes', 'НОТАТКИ', p.notes, { rows: 4, max: 5000, ph: 'Доступи, домовленості, ідеї (бачиш лише ти)' })}
      ${isNew ? '' : '<div class="cp-acts"><button type="button" class="link mono del" data-pjdel>ВИДАЛИТИ ПРОЄКТ</button></div>'}
    </section>
    <div class="pj-side">
      <section class="panel pj-pricebox"><div class="panel-h"><h2>Ціна</h2>${p.price ? `<span class="pj-price big">${esc(p.price)}</span>` : ''}</div>
        <div class="tk-row"><label class="v-label mono">СУМА<input type="text" id="pjPrice" maxlength="80" placeholder="$1 200" value="${esc(p.price || '')}"></label></div>
        ${field('pjPriceNote', 'ЩО ВХОДИТЬ / ОПЛАТА', p.priceNote, { rows: 2, max: 500, ph: 'Наприклад: дизайн + верстка, 50% передоплата отримано' })}
        <p class="mono v-hint">КП І РАХУНКИ ДОДАВАЙ НИЖЧЕ, У «ЦІНА І КП»</p></section>
      ${KINDS.map(matBox).join('')}
      ${mode === 'server' ? '<p class="mono v-hint">ФАЙЛИ ДО 25 МБ ЛЯГАЮТЬ У GOOGLE DRIVE: ПАПКА КАБІНЕТУ → ПРОЄКТИ → НАЗВА ПРОЄКТУ</p>' : ''}
    </div>
  </div>`;
  H.subnav();
}
function saveState(t) { const s = $('#pjSave'); if (s) { s.textContent = t; s.classList.remove('pop'); void s.offsetWidth; s.classList.add('pop'); } }
function later() { clearTimeout(saveT); saveState('•'); saveT = setTimeout(persist, 900); }

/* ---------- збереження ---------- */
async function persist() {
  clearTimeout(saveT);
  if (saving) { await saving.catch(() => {}); }
  if (!ed || sig() === saved) return true;
  if (!String(ed.name || '').trim()) { saveState('ДОДАЙ НАЗВУ, ЩОБ ЗБЕРЕГТИ'); return false; }
  const snap = sig(), body = JSON.parse(snap);
  saveState('ЗБЕРІГАЮ…');
  saving = (async () => {
    let item;
    if (mode === 'server') item = (await C.call({ action: 'projectSave', ...body })).item;
    else {
      item = { ...body, id: body.id || localId(), created: body.created || new Date().toISOString(), updated: new Date().toISOString() };
      const all = (list || []).filter(x => x.id !== item.id).concat(item); store.set(mode === 'demo' ? DEMO : LOCAL, all);
    }
    const i = list.findIndex(x => x.id === item.id); if (i >= 0) list[i] = item; else list.push(item);
    if (ed && (ed.id === item.id || !ed.id)) {
      const wasNew = !ed.id, typed = sig() !== snap, srv = { id: item.id, updated: item.updated, created: item.created, materials: item.materials };
      Object.assign(ed, srv);
      if (open === 'new') open = item.id;
      saved = typed ? JSON.stringify({ ...JSON.parse(snap), ...srv }) : sig(); // набране під час збереження збережеться наступним разом
      if (wasNew) { const sub = $('#secProjects .hub-top .mono'); if (sub) sub.textContent = 'ЗМІНИ ЗБЕРІГАЮТЬСЯ САМІ'; }
    }
    saveState('✓ ЗБЕРЕЖЕНО'); H.subnav();
    if (ed && sig() !== saved) later();
    return item;
  })();
  try { await saving; return true; }
  catch (e) { saveState('НЕ ЗБЕРЕЖЕНО'); C.toast('<span class="mono">ПОМИЛКА</span> <b>' + (e.message === 'bad date' ? 'Перевір дату.' : 'Не вдалося зберегти проєкт. Спробую ще раз за хвилину.') + '</b>', 5000); clearTimeout(saveT); saveT = setTimeout(persist, 60000); return false; }
  finally { saving = null; }
}
async function upload(kind, files) {
  if (upBusy || !ed) return;
  if (mode !== 'server') { C.toast('<b>Файли завантажуються, коли сервер оновлено. Поки додай посилання.</b>'); return; }
  const big = [...files].filter(f => f.size > MAX_FILE), ok = [...files].filter(f => f.size <= MAX_FILE && f.size > 0);
  if (big.length) C.toast(`<b>${esc(big.map(f => f.name).join(', '))}: більше 25 МБ. Поклади на Google Drive і додай посиланням.</b>`, 6000);
  if (!ok.length) return;
  if (!(await persist()) || !ed.id) return;
  upBusy = true;
  try {
    for (const [k, f] of ok.entries()) {
      C.toast(`<span class="mono">ЗАВАНТАЖУЮ ${k + 1}/${ok.length}</span> <b>${esc(f.name)}</b>`, 60000);
      const data = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1] || ''); r.onerror = rej; r.readAsDataURL(f); });
      const item = (await C.call({ action: 'projectFile', id: ed.id, kind, name: f.name, type: f.type, data })).item;
      const i = list.findIndex(x => x.id === item.id); if (i >= 0) list[i] = item;
      if (ed && ed.id === item.id) { ed.materials = item.materials; saved = JSON.stringify({ ...JSON.parse(saved), materials: item.materials }); }
    }
    C.toast(`<span class="mono">ГОТОВО</span> <b>${ok.length} ${plural(ok.length, 'файл додано', 'файли додано', 'файлів додано')}.</b>`);
  } catch (e) { C.toast('<span class="mono">ПОМИЛКА</span> <b>' + (e.message === 'file too large' ? 'Файл завеликий (до 25 МБ).' : 'Не вдалося завантажити файл.') + '</b>', 6000); }
  finally { upBusy = false; if (H.sec() === 'projects' && ed) render(); }
}
function close() { const p = persist(); open = null; ed = null; addKind = null; render(); return p; }

/* ---------- події ---------- */
document.addEventListener('click', e => {
  const t = e.target; if (!t.closest('#secProjects, #subNav')) return;
  if (t.closest('[data-pjnew]')) { (ed ? persist() : Promise.resolve()).then(() => startEdit(null)); return; }
  const o = t.closest('[data-pjopen]'); if (o) { (ed ? persist() : Promise.resolve()).then(() => startEdit(o.dataset.pjopen)); return; }
  const f = t.closest('[data-pjfilter]'); if (f) { filter = f.dataset.pjfilter; store.set('stackup-pj-filter', filter); if (ed) close(); else render(); return; }
  if (t.closest('[data-pjback]')) { close(); return; }
  if (!ed) return;
  const s = t.closest('[data-pjst]'); if (s) { ed.status = s.dataset.pjst; render(); later(); return; }
  const c = t.closest('[data-pjcolor]'); if (c) { ed.color = c.dataset.pjcolor; render(); later(); return; }
  const a = t.closest('[data-pjadd]'); if (a) { addKind = a.dataset.pjadd; render(); const n = $('#pjAddName'); n && n.focus(); return; }
  if (t.closest('[data-pjaddno]')) { addKind = null; render(); return; }
  const ok = t.closest('[data-pjaddok]'); if (ok) { addLink(ok.dataset.pjaddok); return; }
  const d = t.closest('[data-pjmdel]'); if (d) {
    const m = ed.materials.find(x => x.id === d.dataset.pjmdel); if (!m) return;
    if (!confirm(`Прибрати «${m.name}» з проєкту?${m.file ? ' Сам файл лишиться на Google Drive.' : ''}`)) return;
    ed.materials = ed.materials.filter(x => x.id !== m.id); render(); persist(); return;
  }
  if (t.closest('[data-pjdel]')) {
    if (!confirm(`Видалити проєкт «${ed.name}»? Файли на Google Drive лишаться.`)) return;
    const id = ed.id;
    (async () => {
      try { if (mode === 'server') await C.call({ action: 'projectDelete', id }); list = list.filter(x => x.id !== id); if (mode !== 'server') store.set(mode === 'demo' ? DEMO : LOCAL, list); open = null; ed = null; render(); C.toast('<b>Проєкт видалено.</b>'); }
      catch (err) { C.toast('<b>Не вдалося видалити.</b>'); }
    })();
  }
});
function addLink(kind) {
  const name = ($('#pjAddName') || {}).value || '', url = safeUrl(($('#pjAddUrl') || {}).value);
  if (!url) { C.toast('<b>Встав посилання, що починається з https://</b>'); const u = $('#pjAddUrl'); u && u.focus(); return; }
  ed.materials = (ed.materials || []).concat({ id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind, name: name.trim() || host(url) || 'Посилання', url, note: '', added: new Date().toISOString(), file: false });
  addKind = null; render(); persist();
}
const FIELDS = { pjName: 'name', pjClient: 'client', pjSummary: 'summary', pjNext: 'next', pjDeadline: 'deadline', pjSite: 'site', pjNotes: 'notes', pjPrice: 'price', pjPriceNote: 'priceNote' };
document.addEventListener('input', e => {
  const k = FIELDS[e.target.id]; if (!k || !ed) return;
  ed[k] = e.target.value;
  if (k === 'name') { const h = $('#secProjects .hub-top h1'); if (h) h.textContent = ed.name || 'Новий проєкт'; }
  later();
});
document.addEventListener('keydown', e => { if (e.key === 'Enter' && (e.target.id === 'pjAddUrl' || e.target.id === 'pjAddName') && addKind) { e.preventDefault(); addLink(addKind); } });
document.addEventListener('change', e => { const f = e.target.closest && e.target.closest('[data-pjfile]'); if (f && f.files && f.files.length) { upload(f.dataset.pjfile, f.files); f.value = ''; } });
document.addEventListener('visibilitychange', () => { if (document.hidden && ed) persist(); });
addEventListener('beforeunload', () => { if (ed && sig() !== saved) persist(); });
document.addEventListener('stackup:wipe', () => { list = null; open = null; ed = null; });

window.StackupProjects = {
  render, subnav,
  leave: () => { if (ed) { persist(); open = null; ed = null; addKind = null; } },
  count: () => list ? { all: list.length, active: list.filter(p => p.status === 'active').length, pitch: list.filter(p => p.status === 'pitch').length } : null,
  preload: () => { if (!list && !loading) load().then(() => { if (H.sec() === 'home' && H.rerender) H.rerender(); }).catch(() => {}); }
};
})();
