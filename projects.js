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
  ['link', 'Посилання', 'Живий сайт, адмінка, CRM, тестова версія: усе, що відкривається за адресою.'],
  ['report', 'Звіти', 'Звіти клієнту про виконане: що зроблено за тиждень чи місяць, цифри, скріни.'],
  ['kpi', 'KPI і цифри', 'Показники проєкту: заявки, продажі, відвідуваність, швидкість сайту.'],
  ['presentation', 'Презентація', 'Презентація проєкту: для клієнта, для продажу або для портфоліо.'],
  ['price', 'Ціна і КП', 'Комерційна пропозиція, кошторис, рахунки.'],
  ['docs', 'Документи', 'Договір, ТЗ, бриф, акти, доступи.'],
  ['design', 'Дизайн', 'Figma, макети, брендбук.'],
  ['other', 'Інше', 'Тексти, фото, усе інше.']
];
const KIND_ICO = { link: 'globe', report: 'list', kpi: 'chart', presentation: 'layers', price: 'money', docs: 'book', design: 'edit', other: 'library' };
const ico = n => (window.StackupIcons && window.StackupIcons.svg(n)) || '';
const WORK = { todo: ['Не зроблено', '○'], doing: ['Робимо', '◐'], done: ['Готово', '●'] };
// чия черга в задачі: '' — робимо ми, me — потрібна дія Лани (доступи, рішення), client — чекаємо клієнта
const WHO = { '': ['·', 'Чия черга: натисни, щоб позначити «твоя дія» або «чекає клієнта»'], me: ['ТВОЯ ДІЯ', 'Потрібна твоя дія'], client: ['ЧЕКАЄ КЛІЄНТА', 'Чекаємо відповідь або рішення клієнта'] };
const WF = [['all', 'Усі'], ['doing', 'Робимо'], ['todo', 'Не зроблено'], ['done', 'Готово'], ['me', 'Твоя дія'], ['client', 'Чекає клієнта']];
let wf = store.get('stackup-pj-wf', 'all');
const wMatch = (w, f) => f === 'all' ? true : f === 'me' || f === 'client' ? w.who === f && w.state !== 'done' : w.state === f;
const pct = w => w.length ? Math.round(w.reduce((a, x) => a + (x.state === 'done' ? 1 : x.state === 'doing' ? .5 : 0), 0) / w.length * 100) : null;
const EX0 = () => ({ stage: '', work: [], log: [], pay: [], applied: [] });
const money = n => '$' + Math.round(n).toLocaleString('uk-UA').replace(/\u00a0/g, ' ');
const earned = p => exOf(p).pay.reduce((a, x) => a + (Number(x.amount) || 0), 0);
const DAY = 864e5;
const dueInfo = d => { if (!d) return null; const n = Math.round((new Date(d + 'T12:00:00') - new Date(today() + 'T12:00:00')) / DAY); return { n, tone: n < 0 ? 'late' : n <= 7 ? 'soon' : 'ok', text: n < 0 ? `прострочено ${-n} дн.` : n === 0 ? 'сьогодні' : n === 1 ? 'завтра' : `через ${n} дн.` }; };
let ptab = store.get('stackup-pj-tab', 'overview');
const exOf = p => ({ ...EX0(), ...(p.extra || {}) });
const today = () => { const d = new Date(), z = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`; };
const progress = p => pct(exOf(p).work);
const COLORS = ['peach', 'mint', 'blue', 'lav', 'rose', 'stone'];
const LOCAL = 'stackup-projects-local', DEMO = 'stackup-demo-projects';

let list = null, seed = null, mode = 'server', loading = false, filter = store.get('stackup-pj-filter', 'all');
let open = null, ed = null, saved = '', saveT = null, saving = null, addKind = null, upBusy = false;

/* ---------- дані ---------- */
async function getSeed() {
  if (seed) return seed;
  try { const r = await fetch('content/projects.json?t=' + Date.now(), { cache: 'no-store', credentials: 'omit' }); if (r.ok) seed = (await r.json()).items || []; } catch (e) { /* спробуємо наступного разу */ }
  return seed || [];
}
const localId = () => 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const withIds = l => l.map((x, k) => ({ sort: k + 1, ...x, id: x.id || localId(), materials: (x.materials || []).map(m => ({ added: new Date().toISOString(), ...m, id: m.id || 'm' + Math.random().toString(36).slice(2, 10) })), created: x.created || new Date().toISOString(), updated: x.updated || new Date().toISOString() }));
let loadP = null; // одне завантаження на всіх: головна і розділ чекають те саме
function load() { return loadP || (loadP = load0().finally(() => { loadP = null; })); }
async function load0() {
  loading = true;
  try {
    if (C.demo) { mode = 'demo'; list = store.get(DEMO, null) || withIds(await getSeed()); store.set(DEMO, list); loading = false; await applyPatches().catch(() => {}); return; }
    let r;
    try { r = await C.call({ action: 'projects' }); }
    catch (e) {
      if (e.message === 'unauthorized') throw e;
      // сервер ще без «Проєктів»: працюємо на цьому пристрої
      mode = 'local'; list = store.get(LOCAL, null) || withIds(await getSeed()); store.set(LOCAL, list); loading = false; await applyPatches().catch(() => {}); return;
    }
    mode = 'server';
    if (!r.seeded && !r.items.length) {
      const local = store.get(LOCAL, null), first = local && local.length ? local : await getSeed();
      if (first.length) r = await C.call({ action: 'projectImport', items: first.map(({ id, created, updated, ...x }) => x) });
      if (local) store.set(LOCAL, null);
    }
    list = r.items || [];
  } finally { loading = false; }
  await applyPatches().catch(() => {});
}
// Правки від Claude (content/projects-patch.json): кожна застосовується до проєкту один раз (extra.applied),
// поля з «was» міняємо лише якщо там досі заготовка — твоє власне не перезаписуємо; names {url: назва} перейменовує матеріал
async function saveItem(body) {
  if (mode === 'server') return (await C.call({ action: 'projectSave', ...body })).item;
  const item = { ...body, id: body.id || localId(), created: body.created || new Date().toISOString(), updated: new Date().toISOString() };
  const all = (list || []).filter(x => x.id !== item.id).concat(item); store.set(mode === 'demo' ? DEMO : LOCAL, all);
  return item;
}
async function applyPatches() {
  if (!list || !list.length) return;
  if (mode === 'server' && !('extra' in list[0])) return; // сервер ще без «extra»: зачекаємо оновлення
  let P = [];
  try { const r = await fetch('content/projects-patch.json?t=' + Date.now(), { cache: 'no-store', credentials: 'omit' }); if (r.ok) P = (await r.json()).patches || []; } catch (e) { return; }
  for (const pt of P) {
    const p = list.find(x => String(x.name || '').toLowerCase().includes(String(pt.match || '').toLowerCase()));
    if (!p || !pt.id || exOf(p).applied.includes(pt.id) || (open && open === p.id)) continue;
    // задачі з групами: сервер на старому коді їх обрізав би, тож чекаємо оновлення
    const w0 = exOf(p).work[0]; if (mode === 'server' && (pt.work || []).some(w => w.group) && w0 && !('group' in w0)) continue;
    const n = JSON.parse(JSON.stringify(p)), ex = n.extra = exOf(n), was = pt.was || {};
    Object.entries(pt.set || {}).forEach(([k, v]) => { if (!(k in was) || !n[k] || n[k] === was[k]) n[k] = v; });
    if (pt.stage && (!ex.stage || ex.stage === was.stage)) ex.stage = pt.stage;
    (pt.work || []).forEach(w => { const cur = ex.work.find(x => x.title.toLowerCase() === w.title.toLowerCase()); if (cur) { cur.state = w.state || cur.state; ['group', 'note', 'who'].forEach(k => { if (w[k] && !cur[k]) cur[k] = w[k]; }); } else ex.work.push({ id: 'w' + Math.random().toString(36).slice(2, 9), state: 'todo', date: '', ...w }); });
    if (pt.order && pt.work) { const at = t => { const i = pt.work.findIndex(w => w.title.toLowerCase() === String(t).toLowerCase()); return i < 0 ? 1e9 : i; }; ex.work.sort((a, b) => at(a.title) - at(b.title)); }
    (pt.pay || []).forEach(x => { if (!ex.pay.some(y => y.amount === x.amount && y.note === x.note)) ex.pay.push({ id: '$' + Math.random().toString(36).slice(2, 9), date: '', note: '', ...x }); });
    (pt.log || []).forEach(l => { if (!ex.log.some(x => x.text === l.text)) ex.log.push(l); });
    (pt.materials || []).forEach(m => { if (!(n.materials || []).some(x => x.url === m.url)) n.materials = (n.materials || []).concat({ id: 'm' + Math.random().toString(36).slice(2, 10), note: '', added: new Date().toISOString(), file: false, ...m }); });
    Object.entries(pt.kinds || {}).forEach(([u, k]) => (n.materials || []).forEach(m => { if (m.url === u && KINDS.some(x => x[0] === k)) m.kind = k; }));
    Object.entries(pt.names || {}).forEach(([u, t]) => (n.materials || []).forEach(m => { if (m.url === u && t) m.name = String(t).slice(0, 160); }));
    ex.applied = ex.applied.concat(pt.id);
    try { const item = await saveItem(n); const i = list.findIndex(x => x.id === item.id); if (i >= 0) list[i] = item; } catch (e) { /* наступного разу */ }
  }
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
    `    <div class="ch-filters" role="group" aria-label="Фільтр">${[['all', 'Усі', all.length]].concat(Object.entries(STATUS).map(([k, [l]]) => [k, l, n(k)])).map(([k, l, c]) => `<button type="button" class="ch-f${filter === k ? ' on' : ''}" data-pjfilter="${k}" aria-pressed="${filter === k}">${l}<em>${c || ''}</em></button>`).join('')}</div>
    ${shown.length ? `<ol class="pj-list">${shown.map(card).join('')}</ol>` : `<div class="ch-none"><span class="ch-none-i" aria-hidden="true">◆</span><p><b>${all.length ? 'Тут порожньо.' : 'Проєктів ще немає.'}</b><br>${all.length ? 'Зміни фільтр.' : 'Додай перший кнопкою «Новий проєкт».'}</p></div>`}`;
  H.subnav();
}
function banner() {
  if (mode === 'local') return '<div class="banner"><span class="mono">ЗБЕРІГАЄТЬСЯ НА ЦЬОМУ ПРИСТРОЇ</span><b>Сервер ще на старому коді. Встав новий Code.gs у Google Apps Script і створи нову версію розгортання: проєкти перенесуться на сервер самі, і з’явиться завантаження файлів.</b></div>';
  if (mode === 'demo') return '<div class="banner"><span class="mono">ДЕМО</span><b>Зміни зберігаються лише в цьому браузері.</b></div>';
  return '';
}
function card(p, i) {
  const [sl, st] = STATUS[p.status] || STATUS.active, ex = exOf(p), pr = progress(p), du = dueInfo(p.deadline), got = earned(p);
  const links = ofKind(p, 'link').concat(p.site && !ofKind(p, 'link').some(m => m.url === p.site) ? [{ name: host(p.site), url: p.site }] : []).filter(m => safeUrl(m.url)).slice(0, 3);
  return `<li><article tabindex="0" class="pj-card c-${esc(COLORS.includes(p.color) ? p.color : 'peach')}" data-pjopen="${esc(p.id)}" style="--i:${Math.min(i, 10)}">
    <span class="pj-top"><span class="pill ${st}">${esc(sl.toUpperCase())}</span>${du ? `<span class="pj-due t-${du.tone}">◷ ${esc(fmt(p.deadline + 'T12:00:00').toUpperCase())} · ${esc(du.text)}</span>` : '<span class="pj-due t-none">◷ ТЕРМІН НЕ ЗАДАНО</span>'}</span>
    <b class="pj-name">${esc(p.name || 'Без назви')}</b>${p.client ? `<span class="pj-client">${esc(p.client)}</span>` : ''}
    <span class="pj-kpis"><span><small class="mono">ЗАРОБЛЕНО</small><b>${got ? money(got) : '—'}</b></span><span><small class="mono">ЗАРАЗ</small><b>${esc(p.price || '—')}</b></span><span><small class="mono">ПРОГРЕС</small><b>${pr != null ? pr + '%' : '—'}</b></span></span>
    ${pr != null ? `<span class="pj-prog"><i style="width:${pr}%"></i></span>` : ''}
    ${ex.stage ? `<span class="pj-stage"><small class="mono">ЕТАП</small>${esc(ex.stage)}</span>` : ''}
    ${p.next ? `<span class="pj-next"><small class="mono">НАСТУПНИЙ КРОК</small><span>${esc(p.next)}</span></span>` : ''}
    <span class="pj-foot">${links.length ? `<span class="pj-links">${links.map(m => `<a href="${esc(safeUrl(m.url))}" target="_blank" rel="noopener noreferrer">↗ ${esc(m.name || host(m.url))}</a>`).join('')}</span>` : '<span></span>'}<button type="button" class="pj-edit mono" data-pjopen="${esc(p.id)}">ВІДКРИТИ →</button></span></article></li>`;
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
  open = id || 'new'; addKind = null; if (id) ptab = 'overview';
  ed = p ? JSON.parse(JSON.stringify(p)) : { id: '', name: '', client: '', status: filter in STATUS ? filter : 'active', color: COLORS[(list || []).length % COLORS.length], summary: '', next: '', deadline: '', price: '', priceNote: '', site: '', notes: '', materials: [], extra: EX0() };
  ed.extra = exOf(ed);
  saved = sig(); render(); scrollTo({ top: 0, behavior: 'smooth' });
  if (!p) setTimeout(() => { const n = $('#pjName'); n && n.focus(); }, 60);
}
function field(id, label, val, o = {}) {
  const a = `id="${id}" maxlength="${o.max || 200}"${o.ph ? ` placeholder="${esc(o.ph)}"` : ''}`;
  return `<div class="pj-f"><label class="v-label mono" for="${id}">${label}</label>${o.rows ? `<textarea ${a} rows="${o.rows}">${esc(val)}</textarea>` : `<input type="${o.type || 'text'}" ${a} value="${esc(val)}"${o.type === 'url' ? ' inputmode="url"' : ''}>`}</div>`;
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
    ${addKind === k ? addForm(k)
    : `<div class="pj-box-acts"><button type="button" class="link mono" data-pjadd="${k}">＋ ПОСИЛАННЯ</button>${files ? `<label class="link mono pj-up">⇧ ФАЙЛ<input type="file" data-pjfile="${k}" multiple hidden></label>` : ''}</div>`}</section>`;
}
const PTABS = [['overview', 'Огляд'], ['tasks', 'Задачі'], ['files', 'Матеріали'], ['settings', 'Налаштування']];
function renderEditor(el) {
  const p = ed, isNew = !p.id, ex = p.extra, [sl, st] = STATUS[p.status] || STATUS.active;
  const tab = isNew ? 'settings' : PTABS.some(x => x[0] === ptab) ? ptab : 'overview';
  const nFiles = (p.materials || []).length, nOpen = exOf(p).work.filter(w => w.state !== 'done').length;
  el.innerHTML = `<button type="button" class="link mono cp-back" data-pjback>← УСІ ПРОЄКТИ</button>` +
    `<header class="hub-top pj-head c-${esc(p.color)}"><div class="top-title"><h1>${esc(p.name || 'Новий проєкт')}</h1><span class="pill ${st}">${esc(sl.toUpperCase())}</span>${p.client ? `<span class="mono">${esc(p.client.toUpperCase())}</span>` : ''}</div><div class="hub-tools"><span class="mono cp-save" id="pjSave">${isNew ? 'ЗБЕРЕЖЕТЬСЯ, ЩОЙНО ДОДАСИ НАЗВУ' : 'ЗМІНИ ЗБЕРІГАЮТЬСЯ САМІ'}</span></div></header>` + banner() +
    `<div class="pj-tabs" role="tablist">${PTABS.map(([k, l]) => `<button type="button" role="tab" data-pjtab="${k}" aria-selected="${tab === k}"${isNew && k !== 'settings' ? ' disabled' : ''}>${l}${k === 'files' && nFiles ? ` <sup>${nFiles}</sup>` : ''}${k === 'tasks' && nOpen ? ` <sup>${nOpen}</sup>` : ''}</button>`).join('')}</div>
    <div class="pj-body c-${esc(p.color)}">${tab === 'overview' ? overview() : tab === 'tasks' ? tasks() : tab === 'files' ? files() : settings(isNew)}</div>`;
  H.subnav();
}
function overview() {
  const p = ed, ex = p.extra, du = dueInfo(p.deadline), pr = progress(p), got = earned(p), done = ex.work.filter(w => w.state === 'done').length;
  return `<div class="pj-stats">
    <label class="pj-stat s-next"><small class="mono">НАСТУПНИЙ КРОК</small><input type="text" id="pjNext" maxlength="500" placeholder="Що робимо далі?" value="${esc(p.next || '')}"></label>
    <label class="pj-stat s-due t-${du ? du.tone : 'none'}"><small class="mono">ТЕРМІН</small><input type="date" id="pjDeadline" required value="${esc(p.deadline || '')}" aria-label="Термін"><em>${du ? esc(du.text) : 'натисни, щоб задати'}</em></label>
    <label class="pj-stat"><small class="mono">ЕТАП</small><input type="text" id="pjStage" maxlength="200" placeholder="Наприклад: CRM" value="${esc(ex.stage || '')}"></label>
    <div class="pj-stat"><small class="mono">ЗАРОБЛЕНО</small><b>${got ? money(got) : '$0'}</b><em>${ex.pay.length ? ex.pay.length + ' ' + plural(ex.pay.length, 'оплата', 'оплати', 'оплат') : 'оплат ще немає'}</em></div>
    <label class="pj-stat s-wide"><small class="mono">ПОТОЧНА РОБОТА</small><input type="text" id="pjPrice" maxlength="80" placeholder="$500–700" value="${esc(p.price || '')}"><input type="text" id="pjPriceNote" class="pj-sub" maxlength="500" placeholder="за що: наприклад, CRM" value="${esc(p.priceNote || '')}"></label>
    <div class="pj-stat"><small class="mono">ПРОГРЕС</small><b>${pr != null ? pr + '%' : '—'}</b>${pr != null ? `<span class="pj-prog"><i style="width:${pr}%"></i></span><em>${done} з ${ex.work.length} готово</em>` : '<em>додай пункти в «Що робимо»</em>'}</div>
  </div>
  <div class="pj-grid">
    <div class="pj-col">${workPanel()}${logPanel()}</div>
    <div class="pj-col">${payPanel()}${linksPanel()}</div>
  </div>`;
}
function payPanel() {
  const L = ed.extra.pay.map((x, k) => ({ ...x, k })).sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.k - a.k), got = earned(ed);
  return `<section class="panel pj-pay"><div class="panel-h"><h2>Оплати</h2><span class="mono">${got ? 'РАЗОМ ' + money(got) : ''}</span></div>
    ${L.length ? `<ul class="pj-pl">${L.map(x => `<li><b>${money(x.amount)}</b><span>${esc(x.note || 'Оплата')}</span><small class="mono">${x.date ? esc(fmt(x.date + 'T12:00:00', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase()) : 'РАНІШЕ'}</small><button type="button" class="link mono" data-pjpdel="${x.k}" aria-label="Видалити оплату">×</button></li>`).join('')}</ul>` : '<p class="lib-note">Записуй кожну оплату, і сума «Зароблено» порахується сама.</p>'}
    <div class="pj-padd"><input type="number" id="pjPayAmt" min="1" step="1" inputmode="decimal" placeholder="Сума, $" aria-label="Сума в доларах"><input type="text" id="pjPayNote" maxlength="200" placeholder="За що" aria-label="За що"><input type="date" id="pjPayDate" value="${today()}" aria-label="Дата"><button type="button" class="button primary sm" data-pjpadd><b>Додати</b><span>＋</span></button></div></section>`;
}
function linksPanel() {
  const L = ofKind(ed, 'link');
  return `<section class="panel pj-lk"><div class="panel-h"><h2>Посилання</h2><button type="button" class="link mono" data-pjtab="files">УСІ МАТЕРІАЛИ →</button></div>
    ${L.length ? `<ul class="pj-mats-l">${L.map(matRow).join('')}</ul>` : '<p class="lib-note">Сайт, адмінка, CRM, тестова версія.</p>'}
    ${addKind === 'link' ? addForm('link') : `<div class="pj-box-acts"><button type="button" class="link mono" data-pjadd="link">＋ ДОДАТИ ПОСИЛАННЯ</button></div>`}</section>`;
}
function addForm(k) {
  return `<div class="pj-add"><input type="text" id="pjAddName" maxlength="160" placeholder="Назва, наприклад: Адмінка сайту"><input type="url" id="pjAddUrl" inputmode="url" maxlength="1000" placeholder="https://…">
    <div class="pj-add-acts"><button type="button" class="button primary sm" data-pjaddok="${k}"><b>Додати</b><span>✓</span></button><button type="button" class="button ghost sm" data-pjaddno><b>Скасувати</b><span>×</span></button></div></div>`;
}
function files() {
  return `<p class="pj-intro">Документи, презентації, KPI, звіти: посилання або файл (лягає в Google Drive).</p><div class="pj-files">${KINDS.map(matBox).join('')}</div>`;
}
function settings(isNew) {
  const p = ed;
  return `<section class="panel pj-set"><div class="pj-form">
      ${field('pjName', 'НАЗВА', p.name, { max: 120, ph: 'Наприклад: English курс' })}
      ${field('pjClient', 'КЛІЄНТ', p.client, { max: 120, ph: 'Хто замовник або «Свій проєкт»' })}
      <div class="pj-f"><span class="v-label mono">СТАТУС</span><div class="chips pj-st" role="radiogroup" aria-label="Статус">${Object.entries(STATUS).map(([k, [l]]) => `<button type="button" role="radio" data-pjst="${k}" aria-checked="${p.status === k}" aria-pressed="${p.status === k}">${l}</button>`).join('')}</div></div>
      <div class="pj-f"><span class="v-label mono">КОЛІР</span><div class="pj-colors" role="radiogroup" aria-label="Колір">${COLORS.map(c => `<button type="button" class="pj-sw c-${c}" role="radio" data-pjcolor="${c}" aria-checked="${p.color === c}" aria-label="${c}"></button>`).join('')}</div></div>
      ${field('pjSite', 'ГОЛОВНИЙ САЙТ', p.site, { max: 500, type: 'url', ph: 'https://…' })}
      ${field('pjSummary', 'ОПИС (НЕОБОВ’ЯЗКОВО)', p.summary, { rows: 3, max: 3000, ph: 'Для себе: що це за проєкт' })}
      ${field('pjNotes', 'НОТАТКИ', p.notes, { rows: 4, max: 5000, ph: 'Доступи, домовленості, ідеї' })}
    </div>${isNew ? '' : '<div class="pj-danger"><button type="button" class="dm-del" data-pjdel>Видалити проєкт</button></div>'}</section>`;
}
function taskLi(x, full) {
  const who = WHO[x.who || ''] || WHO[''];
  return `<li class="w-${x.state}${x.who ? ' who-' + x.who : ''}"><button type="button" class="pj-ws" data-pjws="${esc(x.id)}" title="${esc(WORK[x.state][0])} — натисни, щоб змінити" aria-label="${esc(x.title)}: ${esc(WORK[x.state][0])}"><i aria-hidden="true"></i></button>
    <div class="pj-wtx"><div class="pj-wtt" contenteditable="plaintext-only" role="textbox" spellcheck="false" data-pjwt="${esc(x.id)}" aria-label="Задача">${esc(x.title)}</div>${full ? `<input type="text" class="pj-wn" data-pjwn="${esc(x.id)}" maxlength="300" value="${esc(x.note || '')}" placeholder="примітка" aria-label="Примітка до задачі">` : x.note ? `<small>${esc(x.note)}</small>` : ''}</div>
    ${full || x.who ? `<button type="button" class="pj-who mono" data-pjwho="${esc(x.id)}" title="${esc(who[1])}">${esc(who[0])}</button>` : ''}<span class="mono pj-wst">${esc(WORK[x.state][0].toUpperCase())}</span>${full ? `<button type="button" class="link mono" data-pjwdel="${esc(x.id)}" aria-label="Прибрати ${esc(x.title)}">×</button>` : ''}</li>`;
}
// «Огляд»: коротко — скільки готово, що робимо зараз, що чекає на Лану; усе інше на вкладці «Задачі»
function workPanel() {
  const w = ed.extra.work, pr = progress(ed), done = w.filter(x => x.state === 'done').length, doing = w.filter(x => x.state === 'doing'),
    left = w.filter(x => x.state === 'todo').length, mine = w.filter(x => x.who === 'me' && x.state !== 'done');
  return `<section class="panel pj-work"><div class="panel-h"><h2>Задачі</h2>${pr != null ? `<span class="mono">${done}/${w.length} ГОТОВО · ${pr}%</span>` : ''}</div>
    ${pr != null ? `<span class="pj-prog big"><i style="width:${pr}%"></i></span>
    <div class="pj-tsum"><button type="button" data-pjtab="tasks" data-pjwf="done"><b>${done}</b>готово</button><button type="button" data-pjtab="tasks" data-pjwf="doing"><b>${doing.length}</b>робимо</button><button type="button" data-pjtab="tasks" data-pjwf="todo"><b>${left}</b>не зроблено</button>${mine.length ? `<button type="button" class="me" data-pjtab="tasks" data-pjwf="me"><b>${mine.length}</b>твоя дія</button>` : ''}</div>
    ${doing.length ? `<h3 class="mono pj-wh">ЗАРАЗ РОБИМО</h3><ul class="pj-wl">${doing.map(x => taskLi(x)).join('')}</ul>` : ''}` : '<p class="lib-note">Усі задачі проєкту в одному місці: що готово, що робимо, що лишилось. Додавай їх на вкладці «Задачі».</p>'}
    <button type="button" class="button sm pj-tall" data-pjtab="tasks" data-pjwf="all"><b>${w.length ? 'Усі задачі' : 'Додати задачі'}</b><span>→</span></button></section>`;
}
// «Задачі»: повний список по групах (Сайт, Адмінка, Безпека, CRM…), фільтр за станом і чиєю чергою
function tasks() {
  const w = ed.extra.work, pr = progress(ed), groups = [];
  w.forEach(x => { const k = x.group || ''; if (!groups.includes(k)) groups.push(k); });
  const sec = groups.map(g => {
    const all = w.filter(x => (x.group || '') === g), vis = all.filter(x => wMatch(x, wf)); if (!vis.length) return '';
    const d = all.filter(x => x.state === 'done').length, gp = pct(all);
    return `<section class="panel pj-tg"><div class="panel-h"><h2>${esc(g || (groups.length > 1 ? 'Інше' : 'Усі задачі'))}</h2><span class="mono">${d}/${all.length} ГОТОВО</span></div><span class="pj-prog"><i style="width:${gp}%"></i></span><ul class="pj-wl">${vis.map(x => taskLi(x, true)).join('')}</ul></section>`;
  }).join('');
  return `<div class="pj-tasks"><div class="pj-tbar"><div class="chips" role="radiogroup" aria-label="Показати">${WF.map(([k, l]) => { const n = w.filter(x => wMatch(x, k)).length; return k === 'all' || n || wf === k ? `<button type="button" role="radio" data-pjwf="${k}" aria-checked="${wf === k}" aria-pressed="${wf === k}">${l} <sup>${n}</sup></button>` : ''; }).join('')}</div>${pr != null ? `<span class="mono">${pr}% ВИКОНАНО</span>` : ''}</div>
    ${pr != null ? `<span class="pj-prog big"><i style="width:${pr}%"></i></span>` : ''}
    ${sec ? `<div class="pj-tgrid">${sec}</div>` : `<p class="lib-note">${w.length ? 'Тут нічого немає з цим фільтром.' : 'Задач ще немає. Додай першу нижче.'}</p>`}
    <section class="panel pj-tadd"><div class="panel-h"><h2>Нова задача</h2></div><div class="pj-wadd"><input type="text" id="pjWorkNew" maxlength="200" placeholder="Що треба зробити"><input type="text" id="pjWorkGroup" list="pjGroups" maxlength="60" placeholder="Група, наприклад CRM" value="${esc(store.get('stackup-pj-wg', '') || '')}"><datalist id="pjGroups">${groups.filter(Boolean).map(g => `<option value="${esc(g)}">`).join('')}</datalist><button type="button" class="button primary sm" data-pjwadd><b>Додати</b><span>＋</span></button></div>
    <p class="lib-note">Кружечок змінює стан: не зроблено → робимо → готово. Мітка праворуч показує, чия черга: «твоя дія» чи «чекає клієнта».</p></section></div>`;
}
function logPanel() {
  const L = ed.extra.log.map((l, k) => ({ ...l, k })).sort((a, b) => String(b.date).localeCompare(String(a.date)) || b.k - a.k);
  return `<section class="panel pj-log"><div class="panel-h"><h2>Хід роботи</h2><span class="mono">${L.length || ''}</span></div>
    <div class="pj-ladd"><input type="date" id="pjLogDate" value="${today()}" aria-label="Дата"><textarea id="pjLogText" rows="2" maxlength="600" placeholder="Що змінилось або що зробили"></textarea><button type="button" class="button primary sm" data-pjladd><b>Записати</b><span>＋</span></button></div>
    ${L.length ? `<ol class="pj-ll">${L.map(l => `<li><span class="mono">${esc(l.date ? fmt(l.date + 'T12:00:00', { day: 'numeric', month: 'short', year: 'numeric' }).toUpperCase() : 'БЕЗ ДАТИ')}</span><p>${esc(l.text)}</p><button type="button" class="link mono" data-pjldel="${l.k}" aria-label="Видалити запис">×</button></li>`).join('')}</ol>` : '<p class="lib-note">Тут видно, як рухається проєкт: що зробили і коли.</p>'}</section>`;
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
    const item = await saveItem(body);
    const i = list.findIndex(x => x.id === item.id); if (i >= 0) list[i] = item; else list.push(item);
    if (ed && (ed.id === item.id || !ed.id)) {
      const wasNew = !ed.id, typed = sig() !== snap, srv = { id: item.id, updated: item.updated, created: item.created, materials: item.materials };
      Object.assign(ed, srv); if (!typed && item.extra) ed.extra = JSON.parse(JSON.stringify(item.extra));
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
  if (t.closest('.pj-card a')) return;
  const o = t.closest('[data-pjopen]'); if (o) { (ed ? persist() : Promise.resolve()).then(() => startEdit(o.dataset.pjopen)); return; }
  const f = t.closest('[data-pjfilter]'); if (f) { filter = f.dataset.pjfilter; store.set('stackup-pj-filter', filter); if (ed) close(); else render(); return; }
  if (t.closest('[data-pjback]')) { close(); return; }
  if (!ed) return;
  const s = t.closest('[data-pjst]'); if (s) { ed.status = s.dataset.pjst; render(); later(); return; }
  const c = t.closest('[data-pjcolor]'); if (c) { ed.color = c.dataset.pjcolor; render(); later(); return; }
  const tb = t.closest('[data-pjtab]'); if (tb && !tb.disabled) { ptab = tb.dataset.pjtab; store.set('stackup-pj-tab', ptab); if (tb.dataset.pjwf) { wf = tb.dataset.pjwf; store.set('stackup-pj-wf', wf); } addKind = null; render(); return; }
  const wfb = t.closest('[data-pjwf]'); if (wfb) { wf = wfb.dataset.pjwf; store.set('stackup-pj-wf', wf); render(); return; }
  const wh = t.closest('[data-pjwho]'); if (wh) { const w = ed.extra.work.find(x => x.id === wh.dataset.pjwho); if (w) { w.who = { '': 'me', me: 'client', client: '' }[w.who || '']; render(); later(); } return; }
  if (t.closest('[data-pjpadd]')) { addPay(); return; }
  const pd = t.closest('[data-pjpdel]'); if (pd) { const x = ed.extra.pay[+pd.dataset.pjpdel]; if (!x || !confirm(`Видалити оплату ${money(x.amount)}?`)) return; ed.extra.pay.splice(+pd.dataset.pjpdel, 1); render(); later(); return; }
  const ws = t.closest('[data-pjws]'); if (ws) { const w = ed.extra.work.find(x => x.id === ws.dataset.pjws); if (w) { w.state = { todo: 'doing', doing: 'done', done: 'todo' }[w.state]; if (w.state === 'done') w.date = today(); render(); later(); } return; }
  const wd = t.closest('[data-pjwdel]'); if (wd) { ed.extra.work = ed.extra.work.filter(x => x.id !== wd.dataset.pjwdel); render(); later(); return; }
  if (t.closest('[data-pjwadd]')) { addWork(); return; }
  if (t.closest('[data-pjladd]')) { addLog(); return; }
  const ld = t.closest('[data-pjldel]'); if (ld) { if (!confirm('Видалити цей запис?')) return; ed.extra.log.splice(+ld.dataset.pjldel, 1); render(); later(); return; }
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
function addPay() {
  const a = $('#pjPayAmt'), v = parseFloat(String(a && a.value || '').replace(',', '.'));
  if (!(v > 0)) { a && a.focus(); return; }
  ed.extra.pay.push({ id: '$' + Date.now().toString(36), amount: v, note: ($('#pjPayNote') || {}).value.trim(), date: ($('#pjPayDate') || {}).value || today() });
  render(); later();
}
function addWork() {
  const i = $('#pjWorkNew'), v = i ? i.value.trim() : ''; if (!v) { i && i.focus(); return; }
  const g = (($('#pjWorkGroup') || {}).value || '').trim().slice(0, 60); store.set('stackup-pj-wg', g);
  ed.extra.work.push({ id: 'w' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), title: v, state: 'todo', date: '', group: g, note: '', who: '' });
  if (!wMatch({ state: 'todo', who: '' }, wf)) { wf = 'all'; store.set('stackup-pj-wf', wf); }
  render(); later(); const n = $('#pjWorkNew'); n && n.focus();
}
function addLog() {
  const t = $('#pjLogText'), v = t ? t.value.trim() : ''; if (!v) { t && t.focus(); return; }
  ed.extra.log.push({ date: ($('#pjLogDate') || {}).value || today(), text: v }); render(); later();
}
function addLink(kind) {
  const name = ($('#pjAddName') || {}).value || '', url = safeUrl(($('#pjAddUrl') || {}).value);
  if (!url) { C.toast('<b>Встав посилання, що починається з https://</b>'); const u = $('#pjAddUrl'); u && u.focus(); return; }
  ed.materials = (ed.materials || []).concat({ id: 'm' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6), kind, name: name.trim() || host(url) || 'Посилання', url, note: '', added: new Date().toISOString(), file: false });
  addKind = null; render(); persist();
}
const FIELDS = { pjName: 'name', pjClient: 'client', pjSummary: 'summary', pjNext: 'next', pjDeadline: 'deadline', pjSite: 'site', pjNotes: 'notes', pjPrice: 'price', pjPriceNote: 'priceNote' };
document.addEventListener('input', e => {
  if (!ed) return;
  if (e.target.id === 'pjStage') { ed.extra.stage = e.target.value; later(); return; }
  const wt = e.target.dataset && e.target.dataset.pjwt; if (wt) { const w = ed.extra.work.find(x => x.id === wt); if (w) { w.title = e.target.textContent.replace(/\s+/g, ' ').trim().slice(0, 200); later(); } return; }
  const wn = e.target.dataset && e.target.dataset.pjwn; if (wn) { const w = ed.extra.work.find(x => x.id === wn); if (w) { w.note = e.target.value; later(); } return; }
  const k = FIELDS[e.target.id]; if (!k) return;
  ed[k] = e.target.value;
  if (k === 'name') { const h = $('#secProjects .hub-top h1'); if (h) h.textContent = ed.name || 'Новий проєкт'; }
  later();
});
document.addEventListener('keydown', e => {
  if (e.key === 'Enter' && ['pjPayAmt', 'pjPayNote'].includes(e.target.id)) { e.preventDefault(); addPay(); return; }
  if (e.key === 'Enter' && e.target.dataset && e.target.dataset.pjwt) { e.preventDefault(); e.target.blur(); return; }
  if (e.key === 'Enter' && (e.target.id === 'pjWorkNew' || e.target.id === 'pjWorkGroup')) { e.preventDefault(); addWork(); return; }
  if (e.key === 'Enter' && !e.shiftKey && e.target.id === 'pjLogText') { e.preventDefault(); addLog(); return; }
  if (e.key === 'Enter' && e.target.matches && e.target.matches('article.pj-card')) { startEdit(e.target.dataset.pjopen); return; }
  if (e.key === 'Enter' && (e.target.id === 'pjAddUrl' || e.target.id === 'pjAddName') && addKind) { e.preventDefault(); addLink(addKind); } });
document.addEventListener('change', e => { if (ed && e.target.id === 'pjDeadline') { ed.deadline = e.target.value; render(); persist(); return; } const f = e.target.closest && e.target.closest('[data-pjfile]'); if (f && f.files && f.files.length) { upload(f.dataset.pjfile, f.files); f.value = ''; } });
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
