/* STACKUP. — система керування: огляд, контент Instagram, матеріали, налаштування.
   Заявки живуть в admin.js; тут усе інше. Контент готує Claude у /content/manifest.json,
   стан (затверджено, час, правки, опубліковано) зберігає Apps Script. */
(() => {
'use strict';
const C = window.StackupCRM;
if (!C) return;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => String(s ?? '').replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const BASE = 'content/';
const localFrames = {}; // щойно відредаговані кадри: показуємо з пам'яті, поки сайт оновлюється (~1 хв)
const path = p => localFrames[p] || (/^[a-z0-9][a-z0-9\/._-]{0,200}$/i.test(String(p || '')) && !String(p).includes('..') ? BASE + p : '');
const framesOf = s => { try { const f = JSON.parse((s && s.frames) || '{}'); return f && typeof f === 'object' && !Array.isArray(f) ? f : {}; } catch (e) { return {}; } };
const link = p => /^\/[a-z0-9\/._?=&-]*$/i.test(String(p || '')) ? p : '';
const safeHttp = u => /^https:\/\/(www\.)?instagram\.com\//.test(String(u || '')) ? u : '';
const DAY = 864e5;
const fmt = (iso, o) => { const d = new Date(iso); return isNaN(d) ? '' : d.toLocaleString('uk-UA', o); };
const when = iso => fmt(iso, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const dayName = iso => fmt(iso, { weekday: 'short', day: 'numeric', month: 'long' });
const localInput = iso => { const d = new Date(iso); if (isNaN(d)) return ''; const p = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; };
const KIND = { carousel: 'Карусель', post: 'Пост', stories: 'Сторіс', reel: 'Рілс' };
const STATUS = {
  review: ['На затвердженні', 'peach'], changes: ['Правки', 'rose'], scheduled: ['Заплановано', 'blue'],
  publishing: ['Публікується', 'lav'], published: ['Опубліковано', 'mint'], failed: ['Помилка', 'err'], skipped: ['Пропущено', 'line']
};
const SECS = ['home', 'chats', 'leads', 'content', 'projects', 'tasks', 'mail', 'strategy', 'library', 'settings'];
const TITLES = { home: 'Головна', chats: 'Чати', leads: 'Заявки', content: 'Контент', projects: 'Проєкти', tasks: 'Задачі', mail: 'Розсилки', strategy: 'Стратегія', library: 'Матеріали', settings: 'Налаштування' };
const CTABS = [['fresh', '✱ Нове'], ['review', 'На затвердженні'], ['changes', 'Правки'], ['scheduled', 'Заплановано'], ['published', 'Опубліковано'], ['all', 'Усе'], ['bank', '✱ Банк постів'], ['plan', 'Календар'], ['grid', 'Сітка профілю']];

// після входу завжди Головна сторінка (Лана, 2026-12-03); інший розділ лише за посиланням ?s=…
let sec = SECS.includes(new URLSearchParams(location.search).get('s')) ? new URLSearchParams(location.search).get('s') : 'home';
let ctab = store.get('stackup-hub-ctab', 'review');
let libOnly = store.get('stackup-hub-lib', 'all');
let manifest = { items: [] }, library = null, state = {}, ig = { connected: false }, ai = { connected: false }, loaded = false, busy = false, open = null, slide = 0, month = null, pollT = null, ed = null;
let tasks = [], tasksLoaded = false, insights = null, cal = null, growth = null;
let bankData = null, bankSel = [], requests = [], github = { connected: false }, rq = null;
const RQ_CHANGES = [['copy', 'Новий текст на картинці'], ['colors', 'Інші кольори'], ['photo', 'З моїм фото'], ['nophoto', 'Без фото'], ['minimal', 'Мінімалізм'], ['bright', 'Яскравіше'], ['dark', 'Темніше'], ['stickers', 'Мої стікери'], ['type', 'Інший шрифт'], ['layout', 'Інша композиція']];

/* ---------- дані ---------- */
async function fetchJson(u) { const r = await fetch(u + (u.includes('?') ? '&' : '?') + 't=' + Date.now(), { cache: 'no-store', credentials: 'omit' }); if (!r.ok) throw new Error('http ' + r.status); return r.json(); }
const demoState = () => store.get('stackup-demo-content', {});
async function loadContent() {
  const [m, s, b] = await Promise.all([
    fetchJson(BASE + 'manifest.json').catch(() => ({ items: [] })),
    C.demo ? Promise.resolve({ ok: true, state: demoState(), ig: { connected: false, demo: true } }) : C.call({ action: 'content' }).catch(e => { if (e.message === 'unauthorized') throw e; return null; }),
    fetchJson(BASE + 'bank.json').catch(() => null)
  ]);
  manifest = { items: (m.items || []).filter(x => x && /^[a-z0-9-]{1,80}$/.test(x.id)), requests: m.requests && typeof m.requests === 'object' ? m.requests : {}, hold: m.hold && /^\d{4}-\d{2}-\d{2}$/.test(m.hold.until || '') ? m.hold : null };
  if (b && Array.isArray(b.sets)) bankData = b;
  if (s) { state = s.state || {}; ig = s.ig || { connected: false }; ai = s.ai || { connected: false }; requests = C.demo ? store.get('stackup-demo-requests', []) : s.requests || []; github = s.github || { connected: false }; loaded = true; }
  else loaded = loaded || false;
  await Promise.all([loadTasks(), loadStatic()]);
  if (s) applyHold();
}
/* пауза публікацій (manifest.hold.until): затверджене раніше цієї дати переїжджає на нову дату з маніфесту, без дати — назад на затвердження */
const holdMs = () => manifest.hold ? new Date(manifest.hold.until + 'T00:00:00').getTime() : 0;
const beforeHold = v => { const h = holdMs(), t = Date.parse(v || ''); return !!h && !isNaN(t) && t < h; };
let holdDone = false;
async function applyHold() {
  if (holdDone || !holdMs()) return; holdDone = true;
  const todo = manifest.items.filter(x => { const s = state[x.id]; return s && s.status === 'scheduled' && beforeHold(s.at); });
  if (!todo.length) return;
  let moved = 0;
  for (const x of todo) {
    const at = x.proposedAt && !beforeHold(x.proposedAt) ? new Date(x.proposedAt).toISOString() : '';
    try {
      if (C.demo) { const all = demoState(); all[x.id] = { ...all[x.id], status: at ? 'scheduled' : 'review', at, updated: new Date().toISOString() }; store.set('stackup-demo-content', all); state[x.id] = all[x.id]; }
      else state[x.id] = (await C.call(at ? { action: 'contentUpdate', id: x.id, op: 'approve', at } : { action: 'contentUpdate', id: x.id, op: 'review' })).state;
      moved++;
    } catch (e) { /* спробуємо наступного разу */ holdDone = false; }
  }
  if (moved) { C.toast('<span class="mono">ПЛАН</span> <b>' + moved + ' ' + plural(moved, ['публікацію', 'публікації', 'публікацій']) + ' перенесено з грудня на січень.</b>', 6000); renderAll(); }
}
async function loadTasks() {
  if (C.demo) { tasks = store.get('stackup-demo-tasks', null) || demoTasks(); tasksLoaded = true; return; }
  try { tasks = (await C.call({ action: 'tasks' })).items || []; tasksLoaded = true; } catch (e) { if (e.message === 'unauthorized') throw e; }
}
async function loadStatic() {
  const [a, b, g, ai2, fb, lib] = await Promise.all([fetchJson(BASE + 'insights.json').catch(() => null), fetchJson(BASE + 'calendar.json').catch(() => null), fetchJson(BASE + 'growth.json').catch(() => null),
    fetchJson(BASE + 'academy/index.json').catch(() => null), fetchJson(BASE + 'academy/feedback/index.json').catch(() => null), library ? Promise.resolve(null) : fetchJson(BASE + 'library.json').catch(() => null),
    !C.demo && window.StackupAcademy ? window.StackupAcademy.pull(C.call).catch(() => null) : null]); // прогрес Академії з сервера — для «Сьогодні» теж
  if (a) insights = a; if (b) cal = b; if (g) growth = g; if (ai2) acIdx = ai2; if (fb) acFb = fb; if (lib && !library) library = lib;
}
async function act(id, op, extra) {
  if (busy) return; busy = true;
  try {
    let st;
    if (C.demo) {
      const all = demoState(), cur = all[id] || {};
      st = { ...cur, status: { approve: 'scheduled', changes: 'changes', review: 'review', skip: 'skipped', now: 'scheduled' }[op], updated: new Date().toISOString() };
      if (op === 'edit') st.status = cur.status || 'review';
      if (extra.at) st.at = extra.at; if (extra.caption != null) st.caption = extra.caption; if (extra.comment != null) st.comment = extra.comment;
      if (extra.title != null) st.title = extra.title; if (extra.slides != null) st.slides = extra.slides; if (extra.variant != null) { st.variant = extra.variant; if (extra.slides == null) st.slides = ''; }
      if (op === 'approve') st.comment = '';
      all[id] = st; store.set('stackup-demo-content', all);
      if (op === 'now') { C.toast('<span class="mono">ДЕМО</span> <b>У демо-режимі публікації в Instagram немає.</b>'); }
    } else if (op === 'now') {
      st = (await C.call({ action: 'publishNow', id, caption: extra.caption, title: extra.title, slides: extra.slides })).state;
    } else {
      st = (await C.call({ action: 'contentUpdate', id, op, ...extra })).state;
    }
    state[id] = st;
    const msg = { edit: extra.variant != null ? 'Обрано: ' + (extra.variant ? 'варіант ' + extra.variant.slice(1) : 'оригінал') : 'Зміни збережено', approve: 'Заплановано на ' + when(st.at), changes: 'Повернуто на правки', review: 'Повернуто на затвердження', skip: 'Пропущено', now: st.status === 'published' ? 'Опубліковано в Instagram' : 'Публікується, відео ще обробляється' }[op];
    C.toast('<span class="mono">ГОТОВО</span> <b>' + esc(msg) + '</b>');
    renderAll();
  } catch (e) {
    const m = e.message || '';
    C.toast('<span class="mono">ПОМИЛКА</span> <b>' + esc(m === 'instagram not connected' ? 'Instagram ще не підключено (див. Налаштування).' : m === 'bad date' ? 'Перевірте дату і час.' : m === 'locked item' ? 'Вже опубліковано або публікується.' : /^IG: /.test(m) ? 'Instagram: ' + m.slice(4) : 'Не вдалося зберегти. Спробуйте ще раз.') + '</b>', 6000);
  } finally { busy = false; }
}

/* стан + маніфест разом */
const range = n => [...Array(n).keys()];
function slideOrder(n, slides) {
  if (!slides) return range(n);
  const seen = {}, a = String(slides).split(',').map(Number).filter(i => Number.isInteger(i) && i >= 0 && i < n && !seen[i] && (seen[i] = 1));
  return a.length ? a : range(n);
}
/* банк: id публікації bank-a1 → пост a1 */
function bankIndex() {
  const ix = {};
  ((bankData && bankData.sets) || []).forEach(set => (set.items || []).forEach(b => { if (/^[a-z][1-9]$/.test(b.id)) ix['bank-' + b.id] = { ...b, set }; }));
  return ix;
}
function bankAsItem(id, b) { return { id, kind: 'post', title: b.title, media: [b.media], thumbs: [b.thumb], caption: '', note: 'З банку постів · ' + b.set.title, series: 'Банк постів', bank: true, added: b.added || '' }; }
function allRaw() {
  const have = new Set(manifest.items.map(x => x.id)), ix = bankIndex();
  return manifest.items.concat(Object.keys(state).filter(id => !have.has(id) && ix[id]).map(id => bankAsItem(id, ix[id])));
}
function items() {
  return allRaw().map(x => {
    const s = state[x.id] || {};
    const status = s.status || 'review';
    const at = s.at && !(status !== 'scheduled' && !['publishing', 'published', 'failed'].includes(status) && beforeHold(s.at)) ? s.at : '';
    const vars = (x.variants || []).filter(v => v && /^[a-z0-9-]{1,40}$/.test(v.id) && (v.media || []).length);
    const vr = s.variant && vars.find(v => v.id === s.variant);
    const fr = framesOf(s), om = vr ? vr.media : x.media || [], ot = vr ? (vr.thumbs && vr.thumbs.length ? vr.thumbs : vr.media) : x.thumbs || om;
    const bm = om.map(p => fr[p] || p), bt = om.map((p, k) => fr[p] || ot[k] || p), ord = slideOrder(bm.length, s.slides);
    return { ...x, variants: vars, variant: vr ? vr.id : '', st: s, status, at, baseTitle: x.title || '', title: s.title || x.title || '', baseMedia: bm, baseThumbs: bt, baseOrig: om, order: ord,
      media: ord.map(i => bm[i]), thumbs: ord.map(i => bt[i] || bm[i]),
      baseCaption: x.caption || '', caption: s.caption || x.caption || '', time: at || x.proposedAt || '' };
  });
}
const byStatus = st => items().filter(x => x.status === st);
/* «Нове»: що Claude створив або оновив, а ти ще не відкривала (на цьому пристрої) */
let seen = store.get('stackup-seen', null);
if (!seen || typeof seen !== 'object') { seen = { _base: Date.now() - 2 * DAY }; store.set('stackup-seen', seen); }
const tsOf = v => { const t = Date.parse(v || ''); return isNaN(t) ? 0 : t; };
function stampOf(x) { return Math.max(tsOf(x.updated), tsOf(x.created), tsOf(x.added), ...(x.variants || []).map(v => tsOf(v && (v.updated || v.created)))); }
const isFresh = x => { const t = stampOf(x); return t > 0 && t > (seen[x.id] || seen._base || 0); };
function markSeen(ids) { const now = Date.now(); ids.forEach(id => { seen[id] = now; }); store.set('stackup-seen', seen); }
const freshItems = () => items().filter(isFresh);
const newTag = x => isFresh(x) ? '<em class="new-tag">НОВЕ</em>' : '';
const feed = x => x.kind !== 'stories';

/* ---------- розділи ---------- */
function setSec(s, tab) {
  if (!SECS.includes(s)) s = 'home';
  if (sec === 'projects' && s !== 'projects' && window.StackupProjects) window.StackupProjects.leave(); // недописане в проєкті зберігається
  sec = s; store.set('stackup-hub-sec', s);
  if (tab) { ctab = tab; store.set('stackup-hub-ctab', tab); }
  const q = new URLSearchParams(location.search); if (q.has('s')) { q.delete('s'); history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash); }
  renderAll(); window.scrollTo(0, 0);
}
function applySec() {
  $('#app').dataset.sec = sec;
  $$('.sec').forEach(el => { el.hidden = el.dataset.section !== sec; });
  const isLearn = ['learn', 'basics'].includes(stab);
  $$('[data-sec]').forEach(b => b.setAttribute('aria-pressed', String((b.dataset.sec !== 'strategy' || !b.closest('.side-nav, .tabbar, .more-nav') || (b.dataset.stab === 'learn') === isLearn) && b.dataset.sec === sec && (!b.dataset.ctab || b.dataset.ctab === ctab || (b.dataset.ctab === 'review' && !['plan', 'grid'].includes(ctab))))));
  const r = byStatus('review').length, ch = byStatus('changes').length;
  $('#cntReview').textContent = r || ''; $('#tabReview').textContent = r || '';
  const nNew = C.leads().filter(C.isUnread).length; $('#tabNew').textContent = nNew || '';
  const hot = hotTasks().length; $('#cntTasks').textContent = hot || '';
  document.title = TITLES[sec] + ' — Stackup';
  const nChat = window.StackupChat ? window.StackupChat.unread() : 0;
  $('#cntChats').textContent = nChat || ''; $('#tabChats').textContent = nChat || '';
  const nFresh = freshItems().length;
  $('#grpLeads').textContent = (nNew + nChat) || ''; $('#grpContent').textContent = (r + nFresh) || ''; $('#grpWork').textContent = hot || '';
  sideGroups();
  void ch;
}
function renderAll() {
  applySec();
  if (sec === 'home') renderHome();
  if (sec === 'chats' && window.StackupChat) window.StackupChat.render();
  if (sec === 'content') renderContent();
  if (sec === 'tasks') renderTasks();
  if (sec === 'projects' && window.StackupProjects) window.StackupProjects.render();
  if (sec === 'mail') renderMail();
  if (sec === 'strategy') renderStrategy();
  if (sec === 'library') renderLibrary();
  if (sec === 'settings') renderSettings();
  if (open) renderViewer();
  renderSubnav();
}
/* ---------- меню сторінки (друга колонка на комп’ютері) ---------- */
function renderSubnav() {
  const el = $('#subNav'); if (!el) return;
  let html = '';
  if (sec === 'leads' && C.subnav) html = C.subnav();
  if (sec === 'content') {
    const it = items(), count = t => t === 'all' ? it.length : t === 'fresh' ? it.filter(isFresh).length : it.filter(x => x.status === t).length;
    const CI = { fresh: '✱', review: '◉', changes: '✎', scheduled: '◷', published: '✓', all: '❏', plan: '▤', grid: '⊞', bank: '✦' };
    const btn = ([k, l]) => `<button type="button" data-ctab-only="${k}" aria-pressed="${ctab === k}"><span class="ico">${CI[k] || '•'}</span>${esc(l.replace('✱ ', ''))}${['plan', 'grid', 'bank'].includes(k) ? '' : `<em${(k === 'review' || k === 'fresh') && count(k) ? ' class="hot"' : ''}>${count(k) || ''}</em>`}</button>`;
    html = `<div class="sn-h">Контент</div><div class="sn-g mono">ПУБЛІКАЦІЇ</div>${CTABS.filter(([k]) => ['fresh', 'review', 'changes', 'scheduled', 'published', 'all'].includes(k)).map(btn).join('')}
      <div class="sn-g mono">ПЛАНУВАННЯ</div>${CTABS.filter(([k]) => ['plan', 'grid'].includes(k)).map(btn).join('')}
      <div class="sn-g mono">ІДЕЇ</div>${CTABS.filter(([k]) => k === 'bank').map(btn).join('')}`;
  }
  if (sec === 'library' && library) html = libSubnav();
  if (sec === 'chats' && window.StackupChat && window.StackupChat.subnav) html = window.StackupChat.subnav();
  if (sec === 'mail' && window.StackupMail && window.StackupMail.subnav) html = window.StackupMail.subnav();
  if (sec === 'tasks') html = taskSubnav();
  if (sec === 'projects' && window.StackupProjects) html = window.StackupProjects.subnav();
  if (sec === 'strategy') html = stratSubnav();
  if (sec === 'home' || sec === 'settings') html = jumpSubnav(sec === 'home' ? 'Головна сторінка' : 'Налаштування', sec === 'home' ? '#secHome' : '#secSettings');
  el.innerHTML = html; el.hidden = !html; $('#app').classList.toggle('has-sub', !!html);
}
// Задачі: фільтри + пріоритети, кнопка нової задачі
function taskSubnav() {
  const all = tasks, open = all.filter(t => t.status !== 'done');
  const b = (k, i, l, n, hot) => `<button type="button" data-tfilter="${k}" aria-pressed="${tfilter === k}"><span class="ico">${i}</span>${l}<em${hot && n ? ' class="hot"' : ''}>${n || ''}</em></button>`;
  const a = (k, i, l, n) => `<button type="button" data-tarea="${k}" aria-pressed="${tarea === k}"><span class="ico">${i}</span>${l}<em>${n || ''}</em></button>`;
  return `<div class="sn-h">Задачі</div><div class="sn-g mono">НАПРЯМИ</div>${a('all', '❏', 'Усі напрями', open.length)}${Object.entries(AREA).map(([k, [l, i]]) => a(k, i, l, open.filter(t => areaOf(t) === k).length)).join('')}
    <div class="sn-g mono">СПИСОК</div>${b('open', '☐', 'Відкриті', open.length)}${b('today', '◷', 'На сьогодні', hotTasks().length, true)}${b('done', '✓', 'Виконані', all.length - open.length)}${b('all', '≡', 'Усі', all.length)}
    <div class="sn-g mono">ДІЇ</div><button type="button" data-tnew><span class="ico">＋</span>Нова задача</button>`;
}
// Стратегія: вкладки, згруповані за змістом
function stratSubnav() {
  const I = { trends: '✷', dates: '▤', free: '$', clients: '👥', week: '◷', market: '◈', learn: '🎓', basics: '📖' }, L = Object.fromEntries(STABS);
  const b = k => `<button type="button" data-stab="${k}" aria-pressed="${stab === k}"><span class="ico">${I[k]}</span>${esc(L[k])}</button>`;
  if (['learn', 'basics'].includes(stab)) return `<div class="sn-h">Навчання</div><div class="sn-g mono">УРОКИ</div>${b('learn')}${b('basics')}`;
  const nav = stab === 'trends' && trDays().length ? `<div class="sn-tr">${trCal()}</div>` : '';
  return `<div class="sn-h">Стратегія</div><div class="sn-g mono">ЩОДНЯ</div>${b('trends')}${nav}${b('dates')}<div class="sn-g mono">РІСТ</div>${b('free')}${b('clients')}${b('week')}${b('market')}`;
}
// Огляд і Налаштування: перехід до блоків сторінки
function jumpSubnav(title, root) {
  const hs = $$(root + ' .panel-h h2'); if (!hs.length) return '';
  const name = h => [...h.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim();
  const btn = (h, k) => { const p = h.closest('.panel') || h.closest('section'); if (p && !p.id) p.id = 'snj-' + k; return `<button type="button" data-snjump="${p ? p.id : ''}"><span class="ico">${JUMP_ICO[name(h)] || '›'}</span>${esc(name(h))}</button>`; };
  // Головна: спершу огляд (сьогодні, розділи, аналітика, календар), далі деталі
  if (root === '#secHome') {
    const top = hs.filter(h => !h.closest('.hm-details')), det = hs.filter(h => h.closest('.hm-details'));
    return `<div class="sn-h">${title}</div><div class="sn-g mono">ОГЛЯД</div>${top.map(btn).join('')}${det.length ? `<div class="sn-g mono">ДЕТАЛІ</div>${det.map((h, k) => btn(h, top.length + k)).join('')}` : ''}`;
  }
  return `<div class="sn-h">${title}</div><div class="sn-g mono">НА СТОРІНЦІ</div>` + hs.map(btn).join('');
}
const JUMP_ICO = { 'Сьогодні': '☀', 'Розділи': '▧', 'Аналітика': '◔', 'Календар подій': '▤', 'Сповіщення': '🔔', 'Чекає на тебе': '◷', 'Найближчі публікації': '◷', 'Останні заявки': '▦', 'Задачі': '☐', 'Свята і можливості': '▤', 'Тренд дня': '✷', 'Claude в адмінці': '✦', 'Claude малює варіанти постів': '✎', 'Пошта і нагадування': '✉', 'Instagram': '◎', 'Посилання для клієнтів': '⧉', 'Як працює контент': '?', 'Акаунт': '⚙' };
// Матеріали: бриф, ціни й портфоліо нагорі й виділені, решта — за групами
const LIB_NAV = [['ДЛЯ КЛІЄНТІВ', null], ['БРЕНД', ['brandbook', 'logos']], ['INSTAGRAM', ['highlights', 'stories-light', 'post-variants', 'stickers']], ['ФОТО', ['photos']]];
const LIB_ICO = { brief: '✎', prices: '$', portfolio: '◫', brandbook: '◈', logos: 'S', highlights: '⊙', 'stories-light': '▣', 'post-variants': '✦', stickers: '✿', photos: '▨' };
const LIB_SHORT = { highlights: 'Хайлайти й аватар', 'stories-light': 'Сторіс, світлі', 'post-variants': 'Банк постів' };
function libSubnav() {
  const all = library.groups || [], known = LIB_NAV.flatMap(([, ids]) => ids || []);
  const btn = x => `<button type="button" data-libonly="${esc(x.id)}" aria-pressed="${libOnly === x.id}"${x.pin ? ' class="sn-pin"' : ''}><span class="ico">${LIB_ICO[x.id] || '❒'}</span>${esc(LIB_SHORT[x.id] || x.title)}<em>${x.items.length}</em></button>`;
  const grp = (label, list) => list.length ? `<div class="sn-g mono">${label}</div>${list.map(btn).join('')}` : '';
  const total = all.reduce((s, x) => s + x.items.length, 0);
  return `<div class="sn-h">Матеріали</div>
    <button type="button" data-libonly="all" aria-pressed="${libOnly === 'all' || !all.some(x => x.id === libOnly)}"><span class="ico">❒</span>Усі матеріали<em>${total}</em></button>
    ${LIB_NAV.map(([label, ids]) => grp(label, ids ? ids.map(id => all.find(x => x.id === id && !x.pin)).filter(Boolean) : all.filter(x => x.pin))).join('')}
    ${grp('ІНШЕ', all.filter(x => !x.pin && !known.includes(x.id)))}`;
}
window.StackupHub = Object.assign(window.StackupHub || {}, { subnav: renderSubnav });
// основне меню: вузька смуга з іконками (за замовчуванням) або повне з підписами
function setRail(on) { $('#app').classList.toggle('rail', on); store.set('stackup-rail', on); const b = $('#railBtn'); if (b) { const l = on ? 'Розгорнути меню' : 'Згорнути меню'; b.setAttribute('aria-label', l); b.title = l; } }
setRail(store.get('stackup-rail', true) !== false);
$$('.side-nav button[data-sec]').forEach(b => { const t = [...b.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim(); if (t) { b.title = t; b.setAttribute('aria-label', t); } });
document.addEventListener('click', e => { if (e.target.closest('#railBtn')) setRail(!$('#app').classList.contains('rail')); });
const head = (title, sub, tools = '') => `<header class="hub-top"><div class="top-title"><h1>${title}</h1>${sub ? `<span class="mono">${sub}</span>` : ''}</div><div class="hub-tools">${tools}</div></header>`;

/* ---------- огляд ---------- */
function thumbOf(x) { return path((x.thumbs || [])[0] || (x.media || [])[0]); }
function chip(st) { const [l, t] = STATUS[st] || STATUS.review; return `<span class="pill ${t}">${esc(l)}</span>`; }
function tile(x, big) {
  const n = x.kind === 'reel' ? '▶' : (x.media || []).length > 1 ? '❐ ' + x.media.length : '';
  return `<button type="button" class="ctile${big ? ' big' : ''} k-${esc(x.kind)}" data-item="${esc(x.id)}">
    <span class="ctile-img"><img src="${esc(thumbOf(x))}" alt="" loading="lazy">${n ? `<i>${n}</i>` : ''}</span>
    <span class="ctile-meta"><span class="mono">${esc(KIND[x.kind] || x.kind)}${x.time ? ' · ' + esc(when(x.time)) : ''} ${newTag(x)}</span><b>${esc(x.title)}</b>${chip(x.status)}</span>
  </button>`;
}
function igBanner() {
  if (ig.connected) return '';
  return `<button type="button" class="banner" data-sec="settings"><span class="mono">INSTAGRAM</span><b>${C.demo ? 'Демо-режим: дані не зберігаються на сервері.' : 'Instagram ще не підключено. Затверджене стане в план, а публікуватись почне після підключення.'}</b><span>Налаштування ↗</span></button>`;
}
/* ---------- головна сторінка: сьогодні → розділи → аналітика → календар → деталі ---------- */
const plural = (n, f) => { const a = Math.abs(n) % 100, b = a % 10; return f[a > 10 && a < 20 ? 2 : b === 1 ? 0 : b > 1 && b < 5 ? 1 : 2]; };
const dkey = v => { if (!v) return ''; if (/^\d{4}-\d{2}-\d{2}$/.test(v)) return v; const d = v instanceof Date ? v : new Date(v); return isNaN(d) ? '' : localInput(d.toISOString()).slice(0, 10); };
const addDays = (k, n) => { const d = new Date(k + 'T12:00:00'); d.setDate(d.getDate() + n); return dkey(d); };
let hmPeriod = [7, 30, 90].includes(store.get('stackup-hm-period', 30)) ? store.get('stackup-hm-period', 30) : 30;
let hmMonth = null, hmDay = null;
let hmTypes = Object.assign({ ev: true, post: true, task: true, lead: true }, store.get('stackup-hm-types', {}));
let hmMapOpen = store.get('stackup-hm-map', true) !== false;
let acIdx = null, acFb = null;
const HM_TYPES = { ev: ['Свята і можливості', 'peach'], post: ['Публікації', 'lav'], task: ['Задачі', 'blue'], lead: ['Заявки', 'mint'] };
const SRC = { lead: ['Сайт', 'peach'], none: ['Бриф', 'lav'], has: ['Готове ТЗ', 'blue'], chat: ['Telegram / Instagram', 'mint'] };
const inRange = (k, from, to) => k && k >= from && k <= to;

function hmLearnData() {
  const L = (acIdx && acIdx.lessons) || [], prog = store.get('stackup-ac-progress', {});
  const fbDone = new Set(((acFb && acFb.items) || []).map(x => x.lesson)); // перевірена домашка = урок пройдено
  const isD = id => !!(prog[id] || {}).done || fbDone.has(id);
  const done = L.filter(l => isD(l.id)).length, next = L.find(l => !isD(l.id));
  const fb = ((acFb && acFb.items) || []).slice().sort((a, b) => String(b.date).localeCompare(String(a.date)));
  return { L, done, next, fb, title: id => { const l = L.find(x => x.id === id); return l ? l.title : id; } };
}
function ring(pct, tone, label) {
  const r = 34, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct));
  return `<svg class="hm-ring r-${tone}" viewBox="0 0 80 80" role="img" aria-label="${esc(label)}: ${Math.round(p)}%"><circle cx="40" cy="40" r="${r}" class="bg"/>${p > 0 ? `<circle cx="40" cy="40" r="${r}" class="fg" stroke-dasharray="${(c * p / 100).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 40 40)"/>` : ''}<text x="40" y="46" text-anchor="middle">${Math.round(p)}%</text></svg>`;
}
function splitBar(parts) {
  const total = parts.reduce((s, p) => s + p.n, 0);
  if (!total) return '<div class="hm-split empty"><span></span></div>';
  return `<div class="hm-split">${parts.filter(p => p.n).map(p => `<span class="${p.tone}" style="flex:${p.n}" title="${esc(p.l)}: ${p.n}"></span>`).join('')}</div><ul class="hm-legend mono">${parts.map(p => `<li><i class="${p.tone}"></i>${esc(p.l.toUpperCase())} <b>${p.n}</b></li>`).join('')}</ul>`;
}
// стовпчики заявок: 7 і 30 днів — по днях, 90 днів — по тижнях
function leadBars(L, to) {
  const weekly = hmPeriod === 90, n = weekly ? 13 : hmPeriod, step = weekly ? 7 : 1, cols = [];
  for (let i = n - 1; i >= 0; i--) { const end = addDays(to, -i * step), start = addDays(end, -(step - 1)); cols.push({ start, end, n: L.filter(x => inRange(dkey(x.created), start, end)).length }); }
  const max = Math.max(1, ...cols.map(c => c.n)), W = 100 / cols.length;
  const lab = c => fmt(c.end + 'T12:00:00', { day: 'numeric', month: 'short' });
  return `<div class="hm-bars"><svg viewBox="0 0 100 40" preserveAspectRatio="none" aria-hidden="true">${cols.map((c, i) => `<rect x="${(i * W + W * .14).toFixed(2)}" y="${(40 - Math.max(c.n ? 3 : 1, c.n / max * 38)).toFixed(2)}" width="${(W * .72).toFixed(2)}" height="${Math.max(c.n ? 3 : 1, c.n / max * 38).toFixed(2)}" rx=".6" class="${c.n ? 'on' : ''}${c.end === today() ? ' now' : ''}"><title>${esc((weekly ? 'Тиждень до ' : '') + lab(c))}: ${c.n}</title></rect>`).join('')}</svg>
    <div class="hm-axis mono"><span>${esc(lab(cols[0]).toUpperCase())}</span><span>МАКС ${max} ${weekly ? 'ЗА ТИЖДЕНЬ' : 'ЗА ДЕНЬ'}</span><span>${esc(lab(cols[cols.length - 1]).toUpperCase())}</span></div></div>`;
}
function hmToday(L, it) {
  const nNew = L.filter(C.isUnread).length, nChat = window.StackupChat ? window.StackupChat.unread() : 0;
  const review = it.filter(x => x.status === 'review').length, changes = it.filter(x => x.status === 'changes').length;
  const late = openTasks().filter(t => t.due && t.due < today()).length, todayT = openTasks().filter(t => t.due === today() || (t.priority === 'urgent' && !(t.due && t.due < today()))).length;
  const evs = ((cal && cal.events) || []).filter(e => e.date === today());
  const pubs = it.filter(x => ['scheduled', 'publishing'].includes(x.status) && dkey(x.at) === today());
  const { next } = hmLearnData();
  const a = (attrs, ico, n, l, tone) => `<button type="button" class="hm-act ${tone || ''}" ${attrs}><span class="hm-act-i">${ico}</span><b>${n}</b><span>${esc(l)}</span><i>→</i></button>`;
  const acts = [
    nNew && a('data-sec="leads"', '▦', nNew, plural(nNew, ['нова заявка', 'нові заявки', 'нових заявок']), 'hot'),
    nChat && a('data-sec="chats"', '✺', nChat, plural(nChat, ['непрочитаний чат', 'непрочитані чати', 'непрочитаних чатів']), 'hot'),
    review && a('data-sec="content" data-ctab="review"', '✦', review, plural(review, ['пост чекає', 'пости чекають', 'постів чекають']) + ' на затвердження'),
    changes && a('data-sec="content" data-ctab="changes"', '✎', changes, 'на правках у Claude'),
    late && a('data-sec="tasks"', '⚠', late, plural(late, ['задача прострочена', 'задачі прострочені', 'задач прострочено']), 'hot'),
    todayT && a('data-sec="tasks"', '☐', todayT, plural(todayT, ['задача на сьогодні', 'задачі на сьогодні', 'задач на сьогодні'])),
    pubs.length && a('data-sec="content" data-ctab="plan"', '◷', pubs.length, plural(pubs.length, ['публікація сьогодні', 'публікації сьогодні', 'публікацій сьогодні'])),
    evs.length && a('data-sec="strategy" data-stab="dates"', '▤', evs.length, evs.map(e => e.title).join(', ').slice(0, 60)),
    next && a(`data-golesson="${esc(next.id)}"`, '🎓', String(next.minutes || 20) + ' хв', 'урок: ' + next.title, 'mint')
  ].filter(Boolean);
  return `<section class="panel hm-today"><div class="panel-h"><h2>Сьогодні</h2><span class="mono">ЩО ПОТРЕБУЄ ТЕБЕ ЗАРАЗ</span></div>
    ${acts.length ? `<div class="hm-acts">${acts.join('')}</div>` : '<p class="empty">Усе під контролем ✓ Нових заявок, постів і термінових задач немає.</p>'}</section>`;
}
function hmMap(L, it) {
  const { L: les, done } = hmLearnData();
  const nNew = L.filter(C.isUnread).length, nChat = window.StackupChat ? window.StackupChat.unread() : 0;
  const sched = it.filter(x => ['scheduled', 'publishing'].includes(x.status)).length, review = it.filter(x => x.status === 'review').length;
  const libN = library ? (library.groups || []).reduce((s, g) => s + g.items.length, 0) : 0;
  const tr = insights && (insights.trends || [])[0];
  const pj = window.StackupProjects ? window.StackupProjects.count() : null; if (!pj && window.StackupProjects) window.StackupProjects.preload();
  const M = [
    ['data-sec="leads"', '▦', 'Заявки', 'Воронка клієнтів: заявки з сайту й брифи, етапи, нотатки, архів.', nNew ? `${nNew} ${plural(nNew, ['нова', 'нові', 'нових'])}` : `${L.filter(x => x.status !== 'archive').length} активних`, nNew],
    ['data-sec="chats"', '✺', 'Чати', 'Telegram-бот, Instagram Direct і пошта в одній стрічці.', nChat ? `${nChat} непрочитаних` : 'усе прочитано', nChat],
    ['data-sec="mail"', '✉', 'Розсилки', 'Листи групам клієнтів: привітання, новини, пропозиції.', 'кампанії', 0],
    ['data-sec="content" data-ctab="review"', '✦', 'Контент', 'Пости й сторіс від Claude: затвердити, правки, банк постів.', review ? `${review} на затвердженні` : 'усе затверджено', review],
    ['data-sec="content" data-ctab="plan"', '▤', 'Календар постів', 'Коли що виходить в Instagram і сітка профілю.', `${sched} у плані`, 0],
    ['data-sec="projects"', '◆', 'Проєкти', 'Поточні роботи: опис, ціна, наступний крок, звіти, презентація, КП.', pj ? `${pj.active} в роботі · ${pj.pitch} продаю` : 'поточні роботи', 0],
    ['data-sec="tasks"', '☐', 'Задачі', 'Твої справи за напрямами, пріоритетами й термінами.', `${openTasks().length} відкритих`, hotTasks().length],
    ['data-sec="strategy" data-stab="trends"', '◎', 'Стратегія', 'Тренд дня, свята, ідеї росту, маркетинг за 0 $.', tr ? 'тренд ' + fmt(tr.date + 'T12:00:00', { day: 'numeric', month: 'short' }) : 'щодня', 0],
    ['data-sec="strategy" data-stab="learn"', '🎓', 'Навчання', 'Академія: уроки, домашки з відгуком, іспити.', les.length ? `${done} з ${les.length} уроків` : 'уроки', 0],
    ['data-sec="library"', '❒', 'Матеріали', 'Бриф, ціни, портфоліо, брендбук, логотипи, фото.', libN ? `${libN} файлів` : 'файли', 0],
    ['data-sec="settings"', '⚙', 'Налаштування', 'Instagram, сповіщення, звуки, кодові слова, акаунт.', ig.connected ? 'Instagram підключено' : 'Instagram не підключено', 0]
  ];
  return `<section class="panel hm-map${hmMapOpen ? '' : ' shut'}"><div class="panel-h"><h2>Розділи</h2><button type="button" class="link mono" data-hmmap aria-expanded="${hmMapOpen}">${hmMapOpen ? 'ЗГОРНУТИ ⌃' : 'ЩО ДЕ ЛЕЖИТЬ ⌄'}</button></div>
    ${hmMapOpen ? `<div class="hm-cards">${M.map(([at, i, t, d, s, hot]) => `<button type="button" class="hm-card" ${at}><span class="hm-card-h"><span class="hm-card-i">${i}</span><b>${esc(t)}</b></span><span class="hm-card-d">${esc(d)}</span><span class="hm-card-s mono${hot ? ' hot' : ''}">${esc(String(s).toUpperCase())}</span></button>`).join('')}</div>` : ''}</section>`;
}
function hmAnalytics(L, it) {
  const to = today(), from = addDays(to, -(hmPeriod - 1)), pTo = addDays(from, -1), pFrom = addDays(pTo, -(hmPeriod - 1));
  const per = L.filter(x => inRange(dkey(x.created), from, to)), prev = L.filter(x => inRange(dkey(x.created), pFrom, pTo)).length, diff = per.length - prev;
  const won = per.filter(x => ['work', 'done'].includes(x.status)).length;
  const stages = (C.stages ? C.stages() : []).filter(s => s.id !== 'archive');
  const act = L.filter(x => x.status !== 'archive'), smax = Math.max(1, ...stages.map(s => act.filter(x => x.status === s.id).length));
  const doneP = tasks.filter(t => t.status === 'done' && inRange(dkey(t.doneAt || t.updated), from, to)).length, op = openTasks().length;
  const late = openTasks().filter(t => t.due && t.due < to).length;
  const pubP = it.filter(x => x.status === 'published' && inRange(dkey(x.at), from, to)).length;
  const next7 = it.filter(x => ['scheduled', 'publishing'].includes(x.status) && inRange(dkey(x.at), to, addDays(to, 6))).length;
  const st = k => it.filter(x => x.status === k).length;
  const { L: les, done, next, fb, title } = hmLearnData();
  const seg = `<div class="seg mono hm-period" role="group" aria-label="Період">${[7, 30, 90].map(n => `<button type="button" data-hmperiod="${n}" aria-pressed="${hmPeriod === n}">${n} ДН</button>`).join('')}</div>`;
  const num = (n, l, tone) => `<div class="hm-num ${tone || ''}"><b>${n}</b><span class="mono">${esc(l)}</span></div>`;
  return `<section class="panel hm-an"><div class="panel-h"><h2>Аналітика</h2>${seg}</div>
    <div class="hm-an-grid">
      <article class="hm-box hm-leads"><div class="hm-box-h"><span class="mono">ЗАЯВКИ ЗА ${hmPeriod} ДНІВ</span><button type="button" class="link mono" data-sec="leads">ВОРОНКА →</button></div>
        <div class="hm-big"><b>${per.length}</b><span class="hm-delta ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? '▲ +' + diff : diff < 0 ? '▼ ' + diff : '= 0'} <em>до попередніх ${hmPeriod} дн</em></span></div>
        ${leadBars(L, to)}
        <p class="hm-sub mono">ЗВІДКИ</p>${splitBar(Object.entries(SRC).map(([k, [l, tone]]) => ({ l, tone, n: per.filter(x => (x.mode || 'lead') === k).length })))}
        <p class="hm-foot">У роботу чи завершено: <b>${won}</b> з ${per.length}${per.length ? ` · конверсія <b>${Math.round(won / per.length * 100)}%</b>` : ''}</p>
      </article>
      <article class="hm-box hm-funnel"><div class="hm-box-h"><span class="mono">ВОРОНКА ЗАРАЗ</span><span class="mono">${act.length} АКТИВНИХ</span></div>
        <ul class="hm-stages">${stages.map(s => { const n = act.filter(x => x.status === s.id).length; return `<li><button type="button" data-sec="leads"><span>${esc(s.name)}</span><span class="hm-sbar"><i class="${esc(s.tone || 'line')}" style="width:${n ? Math.max(6, n / smax * 100) : 0}%"></i></span><b>${n}</b></button></li>`; }).join('') || '<li class="empty">Етапів ще немає.</li>'}</ul>
      </article>
      <article class="hm-box"><div class="hm-box-h"><span class="mono">ЗАДАЧІ · ПРОГРЕС</span><button type="button" class="link mono" data-sec="tasks">УСІ →</button></div>
        <div class="hm-ringrow">${ring(doneP + op ? doneP / (doneP + op) * 100 : 0, 'blue', 'Виконано задач')}<div>${num(doneP, 'ВИКОНАНО ЗА ' + hmPeriod + ' ДН')}${num(op, 'ВІДКРИТО')}${num(late, 'ПРОСТРОЧЕНО', late ? 'bad' : '')}</div></div>
        <p class="hm-sub mono">ВІДКРИТІ ЗА НАПРЯМАМИ</p>${splitBar(Object.entries(AREA).map(([k, [l, , tone]]) => ({ l, tone, n: openTasks().filter(t => areaOf(t) === k).length })))}
      </article>
      <article class="hm-box"><div class="hm-box-h"><span class="mono">INSTAGRAM · КОНТЕНТ</span><button type="button" class="link mono" data-sec="content" data-ctab="review">ВІДКРИТИ →</button></div>
        <div class="hm-nums">${num(pubP, 'ОПУБЛІКОВАНО ЗА ' + hmPeriod + ' ДН')}${num(next7, 'ВИЙДЕ ЗА 7 ДН')}</div>
        <p class="hm-sub mono">УСІ ПОСТИ ЗА СТАТУСОМ</p>${splitBar([['review', 'На затвердженні', 'peach'], ['changes', 'Правки', 'rose'], ['scheduled', 'Заплановано', 'blue'], ['published', 'Опубліковано', 'mint']].map(([k, l, tone]) => ({ l, tone, n: st(k) })))}
        ${ig.connected ? '' : '<p class="hm-foot">Instagram ще не підключено, тому публікації поки рахуються лише в плані.</p>'}
      </article>
      <article class="hm-box hm-learn"><div class="hm-box-h"><span class="mono">НАВЧАННЯ · АКАДЕМІЯ</span><button type="button" class="link mono" data-golearn>УСІ УРОКИ →</button></div>
        ${!acIdx ? '<p class="empty">Завантажую…</p>' : `<div class="hm-ringrow">${ring(les.length ? done / les.length * 100 : 0, 'mint', 'Пройдено уроків')}<div>${num(done + ' / ' + les.length, 'УРОКІВ ПРОЙДЕНО')}${num(fb.length, 'ДОМАШОК ПЕРЕВІРЕНО')}</div></div>
        ${next ? `<button type="button" class="hm-next" data-golesson="${esc(next.id)}"><span class="mono">НАСТУПНИЙ УРОК · ${esc(String(next.minutes || 20))} ХВ</span><b>${esc(next.title)}</b></button>` : '<p class="empty">Усі доступні уроки пройдено ✓</p>'}
        ${fb.length ? `<p class="hm-sub mono">ПЕРЕВІРЕНІ ДОМАШКИ</p><ul class="hm-fb">${fb.slice(0, 2).map(x => `<li><button type="button" data-golesson="${esc(x.lesson)}" data-gostep="hw"><b>${esc(title(x.lesson))}</b><span class="mono">${x.grade ? esc(String(x.grade).toUpperCase()) + ' · ' : ''}ВІДГУК →</span></button></li>`).join('')}</ul>` : ''}`}
      </article>
    </div></section>`;
}
// усі події календаря: свята/можливості, публікації, терміни задач, нові заявки
function hmEvents(L, it) {
  const out = {}, add = (k, e) => { if (!k || !hmTypes[e.type]) return; (out[k] = out[k] || []).push(e); };
  ((cal && cal.events) || []).forEach(e => add(e.date, { type: 'ev', title: e.title, tone: (EVKIND[e.kind] || EVKIND.holiday)[1], tag: (EVKIND[e.kind] || EVKIND.holiday)[0], attrs: 'data-sec="strategy" data-stab="dates"' }));
  it.filter(x => ['scheduled', 'publishing', 'published', 'failed'].includes(x.status) && x.at).forEach(x => add(dkey(x.at), { type: 'post', title: x.title, tag: (STATUS[x.status] || STATUS.review)[0], time: fmt(x.at, { hour: '2-digit', minute: '2-digit' }), attrs: `data-item="${esc(x.id)}"` }));
  tasks.filter(t => t.due).forEach(t => add(t.due, { type: 'task', title: t.title, tag: t.status === 'done' ? 'Виконано' : t.due < today() ? 'Прострочено' : (PRIO[t.priority] || PRIO.normal)[0], done: t.status === 'done', attrs: 'data-sec="tasks"' }));
  L.forEach(x => add(dkey(x.created), { type: 'lead', title: x.company || x.name || 'Заявка', tag: 'Нова заявка' + (x.type ? ' · ' + x.type : ''), time: fmt(x.created, { hour: '2-digit', minute: '2-digit' }), attrs: `data-lead="${esc(x.id)}"` }));
  return out;
}
function hmHas(E) { const o = {}; Object.keys(E).forEach(k => { const m = k.slice(0, 7); o[m] = (o[m] || 0) + E[k].length; }); return o; }
function hmCalendar(L, it) {
  const t0 = today(); hmDay = hmDay || t0; hmMonth = hmMonth || hmDay.slice(0, 7);
  const E = hmEvents(L, it), [y, m] = hmMonth.split('-').map(Number), first = new Date(y, m - 1, 1), days = new Date(y, m, 0).getDate(), lead = (first.getDay() + 6) % 7;
  let cells = '';
  for (let i = 0; i < lead; i++) cells += '<span class="hm-cell pad"></span>';
  for (let d = 1; d <= days; d++) {
    const k = `${hmMonth}-${String(d).padStart(2, '0')}`, l = E[k] || [];
    const cls = ['hm-cell', k === t0 ? 'now' : '', k === hmDay ? 'sel' : '', k < t0 ? 'past' : ''].filter(Boolean).join(' ');
    cells += `<button type="button" class="${cls}" data-hmday="${k}" aria-pressed="${k === hmDay}" aria-label="${esc(dayName(k + 'T12:00:00'))}: ${l.length} ${plural(l.length, ['подія', 'події', 'подій'])}"><span class="hm-dn">${d}</span>
      <span class="hm-labels">${l.slice(0, 2).map(e => `<span class="hm-lb t-${e.type}">${esc(e.title)}</span>`).join('')}${l.length > 2 ? `<span class="hm-more mono">+${l.length - 2}</span>` : ''}</span>
      <span class="hm-dots">${Object.keys(HM_TYPES).filter(t => l.some(e => e.type === t)).map(t => `<i class="t-${t}"></i>`).join('')}</span></button>`;
  }
  const row = (e, k) => `<li><button type="button" class="hm-ev t-${e.type}${e.done ? ' done' : ''}" ${e.attrs}><i></i><span><span class="mono">${esc(HM_TYPES[e.type][0].toUpperCase())}${e.time ? ' · ' + esc(e.time) : ''}${k ? ' · ' + esc(fmt(k + 'T12:00:00', { day: 'numeric', month: 'short' }).toUpperCase()) : ''}</span><b>${esc(e.title)}</b><small>${esc(e.tag || '')}</small></span></button></li>`;
  const sel = E[hmDay] || [];
  const ahead = []; for (let i = 1; i <= 30 && ahead.length < 5; i++) { const k = addDays(hmDay, i); (E[k] || []).forEach(e => { if (ahead.length < 5) ahead.push([e, k]); }); }
  const mName = fmt(hmMonth + '-15T12:00:00', { month: 'long', year: 'numeric' });
  return `<section class="panel hm-cal"><div class="panel-h"><h2>Календар подій</h2><div class="hm-cal-nav"><button type="button" class="tr-arr" data-hmmonth="-1" aria-label="Попередній місяць">‹</button>${monthPick('hm', hmMonth, mName, hmHas(E))}<button type="button" class="tr-arr" data-hmmonth="1" aria-label="Наступний місяць">›</button>${hmMonth !== t0.slice(0, 7) || hmDay !== t0 ? '<button type="button" class="link mono" data-hmmonth="0">СЬОГОДНІ</button>' : ''}</div></div>
    <div class="hm-types">${Object.entries(HM_TYPES).map(([k, [l]]) => `<button type="button" class="hm-type t-${k}" data-hmtype="${k}" aria-pressed="${!!hmTypes[k]}"><i></i>${esc(l)}</button>`).join('')}</div>
    <div class="hm-cal-body"><div class="hm-month"><div class="hm-wd mono">${['ПН', 'ВТ', 'СР', 'ЧТ', 'ПТ', 'СБ', 'НД'].map(w => `<span>${w}</span>`).join('')}</div><div class="hm-grid">${cells}</div></div>
      <aside class="hm-agenda"><p class="mono hm-ag-h">${esc(dayName(hmDay + 'T12:00:00').toUpperCase())}${hmDay === t0 ? ' · СЬОГОДНІ' : ''}</p>
        ${sel.length ? `<ul class="hm-evs">${sel.map(e => row(e)).join('')}</ul>` : '<p class="empty">Цього дня подій немає.</p>'}
        ${ahead.length ? `<p class="mono hm-ag-h next">ДАЛІ</p><ul class="hm-evs">${ahead.map(([e, k]) => row(e, k)).join('')}</ul>` : ''}</aside></div></section>`;
}
function homeClick(t) {
  const p = t.closest('[data-hmperiod]'); if (p) { hmPeriod = +p.dataset.hmperiod; store.set('stackup-hm-period', hmPeriod); renderHome(); return true; }
  const d = t.closest('[data-hmday]'); if (d) { hmDay = d.dataset.hmday; renderHome(); if (matchMedia('(max-width:860px)').matches) { const a = $('.hm-agenda'); if (a) a.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); } return true; }
  const m = t.closest('[data-hmmonth]'); if (m) { const v = +m.dataset.hmmonth; if (!v) { hmDay = today(); hmMonth = hmDay.slice(0, 7); } else { const [y, mo] = hmMonth.split('-').map(Number), x = new Date(y, mo - 1 + v, 1); hmMonth = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}`; hmDay = hmMonth === today().slice(0, 7) ? today() : hmMonth + '-01'; } renderHome(); return true; }
  const ty = t.closest('[data-hmtype]'); if (ty) { const k = ty.dataset.hmtype; hmTypes[k] = !hmTypes[k]; if (!Object.values(hmTypes).some(Boolean)) hmTypes[k] = true; store.set('stackup-hm-types', hmTypes); renderHome(); return true; }
  if (t.closest('[data-hmmap]')) { hmMapOpen = !hmMapOpen; store.set('stackup-hm-map', hmMapOpen); renderHome(); renderSubnav(); return true; }
  return false;
}
function renderHome() {
  const L = C.leads(), it = items();
  const review = it.filter(x => x.status === 'review'), changes = it.filter(x => x.status === 'changes');
  const h = new Date().getHours(), hello = h < 5 ? 'Доброї ночі' : h < 12 ? 'Доброго ранку' : h < 18 ? 'Доброго дня' : 'Доброго вечора';
  const y = window.scrollY;
  $('#secHome').innerHTML = `<header class="hub-top hm-top"><div class="top-title"><span class="mono hm-eyebrow">ГОЛОВНА СТОРІНКА · ${esc(fmt(new Date(), { weekday: 'long', day: 'numeric', month: 'long' }).toUpperCase())}</span><h1>${esc(hello)}<span class="serif">, Лано.</span></h1></div></header>` +
    igBanner() + hmToday(L, it) + hmMap(L, it) + hmAnalytics(L, it) + hmCalendar(L, it) +
    `<div class="home-grid hm-details">
      <section class="panel wide"><div class="panel-h"><h2>Чекає на тебе</h2><button type="button" class="link mono" data-sec="content" data-ctab="review">УСІ ${review.length} →</button></div>
        ${review.length ? `<div class="strip-row">${review.slice(0, 8).map(x => tile(x)).join('')}</div>` : '<p class="empty">Усе затверджено. Нові пости з’являться тут, щойно я їх підготую.</p>'}
        ${changes.length ? `<p class="mono note-line">НА ПРАВКАХ У МЕНЕ: ${changes.length} · <button type="button" class="link mono" data-sec="content" data-ctab="changes">ПЕРЕГЛЯНУТИ</button></p>` : ''}</section>
      <section class="panel"><div class="panel-h"><h2>Останні заявки</h2><button type="button" class="link mono" data-sec="leads">ВОРОНКА →</button></div>
        ${L.length ? `<ul class="agenda leads">${L.filter(x => x.status !== 'archive').slice(0, 5).map(x => `<li><button type="button" data-lead="${esc(x.id)}"><span class="ava ${C.isUnread(x) ? 'acid' : 'line'}">${esc(String(x.company || x.name || '?').split(/\s+/).map(w => w[0]).join('').slice(0, 2).toUpperCase())}</span><span><span class="mono">${esc(when(x.created).toUpperCase())}${C.isUnread(x) ? ' · <em class="new-tag">НОВА</em>' : ''}</span><b>${esc(x.company || x.name)}</b><small>${esc(x.type || '')}</small></span></button></li>`).join('')}</ul>` : '<p class="empty">Заявок поки немає.</p>'}</section>
      <div id="homeExtra" class="home-extra"></div>
      ${homeTasks()}${homeTrend()}
    </div>`;
  if (window.StackupIcons) window.StackupIcons.apply($('#secHome'));
  if (y && sec === 'home') window.scrollTo(0, y);
}

/* ---------- контент ---------- */
function renderContent() {
  const it = items();
  const count = t => t === 'all' ? it.length : t === 'fresh' ? it.filter(isFresh).length : it.filter(x => x.status === t).length;
  const tabs = CTABS.map(([k, l]) => `<button type="button" role="tab" data-ctab-only="${k}" aria-selected="${ctab === k}">${l}${['plan', 'grid', 'bank'].includes(k) ? '' : ` <sup>${count(k)}</sup>`}</button>`).join('');
  const tools = ctab === 'fresh' && count('fresh') ? '<button type="button" class="button ghost sm" id="seenAll"><b>Позначити все переглянутим</b><span>✓</span></button>' : ctab === 'changes' && count('changes') ? '<button type="button" class="button ghost sm" id="copyChanges"><b>Скопіювати правки для Claude</b><span>⧉</span></button>' : '';
  let body;
  if (ctab === 'bank') body = bankView();
  else if (ctab === 'plan') body = calendar(it);
  else if (ctab === 'grid') body = grid(it);
  else {
    const list = ctab === 'fresh' ? it.filter(isFresh).sort((a, b) => stampOf(b) - stampOf(a)) : (ctab === 'all' ? it : it.filter(x => x.status === ctab)).sort((a, b) => (new Date(a.time || 8e15)) - (new Date(b.time || 8e15)));
    const empty = { fresh: 'Нового немає: усе нове ти вже переглянула.', review: 'Усе затверджено. Коли я підготую нове, воно з’явиться тут, а в Telegram прийде сповіщення.', changes: 'Немає публікацій на правках.', scheduled: 'Нічого не заплановано.', published: 'Ще нічого не опубліковано.', all: 'Контенту поки немає.' }[ctab] || '';
    body = list.length ? `<div class="cgrid">${list.map(x => card(x)).join('')}</div>` : `<p class="empty big">${empty}</p>`;
  }
  $('#secContent').innerHTML = head('Instagram', ig.connected ? '@' + esc(ig.username).toUpperCase() + ' · АВТОПУБЛІКАЦІЯ УВІМКНЕНА' : 'АВТОПУБЛІКАЦІЮ НЕ ПІДКЛЮЧЕНО', tools) + igBanner() +
    `<div class="ctabs" role="tablist">${tabs}</div>${body}`;
}
function card(x) {
  const thumbs = (x.thumbs || x.media || []).slice(0, x.kind === 'stories' ? 4 : 3);
  return `<article class="ccard s-${esc(x.status)}${isFresh(x) ? ' fresh' : ''}" data-item="${esc(x.id)}" tabindex="0">
    <div class="ccard-media k-${esc(x.kind)}">${thumbs.map(t => `<img src="${esc(path(t))}" alt="" loading="lazy">`).join('')}${x.kind === 'reel' ? '<i class="play">▶</i>' : ''}</div>
    <div class="ccard-body">
      <div class="ccard-top"><span class="mono">${esc(KIND[x.kind] || '')}${(x.media || []).length > 1 ? ' · ' + x.media.length : ''}${x.highlight ? ' · ХАЙЛАЙТ ' + esc(x.highlight.toUpperCase()) : ''}${(x.variants || []).length ? ' · ✱ ' + x.variants.length + ' ВАР.' : ''}${pendingFor(x.id).length ? ' · ✱ МАЛЮЮ' : ''} ${newTag(x)}</span>${chip(x.status)}</div>
      <h3>${esc(x.title)}</h3>
      <p class="ccard-when mono">${x.status === 'published' ? 'ОПУБЛІКОВАНО ' + esc(when(x.st.publishedAt).toUpperCase()) : x.at ? 'ВИЙДЕ ' + esc(when(x.at).toUpperCase()) : x.proposedAt ? 'ПРОПОНУЮ ' + esc(when(x.proposedAt).toUpperCase()) : 'БЕЗ ДАТИ'}</p>
      ${x.status === 'changes' && x.st.comment ? `<p class="ccard-comment">«${esc(x.st.comment)}»</p>` : x.status === 'failed' ? `<p class="ccard-comment err">${esc(x.st.error)}</p>` : `<p class="ccard-note">${esc(x.note || '')}</p>`}
    </div>
  </article>`;
}
function calHas(it) { const o = {}; it.filter(x => x.time && x.status !== 'skipped').forEach(x => { const d = new Date(x.status === 'published' && x.st.publishedAt ? x.st.publishedAt : x.time); const k = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); o[k] = (o[k] || 0) + 1; }); return o; }
function calendar(it) {
  const now = new Date();
  if (!month) { const first = it.filter(x => x.time).map(x => new Date(x.time)).filter(d => d >= new Date(now.getFullYear(), now.getMonth(), 1)).sort((a, b) => a - b)[0]; const b = first && first.getMonth() !== now.getMonth() && !it.some(x => x.at && new Date(x.at).getMonth() === now.getMonth()) ? first : now; month = new Date(b.getFullYear(), b.getMonth(), 1); }
  const y = month.getFullYear(), m = month.getMonth(), start = new Date(y, m, 1), shift = (start.getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
  const key = d => d.getFullYear() + '-' + d.getMonth() + '-' + d.getDate();
  const map = {};
  it.filter(x => x.time && x.status !== 'skipped').forEach(x => { const d = new Date(x.status === 'published' && x.st.publishedAt ? x.st.publishedAt : x.time); (map[key(d)] = map[key(d)] || []).push(x); });
  Object.values(map).forEach(l => l.sort((a, b) => new Date(a.time) - new Date(b.time)));
  let cells = '';
  for (let i = 0; i < shift; i++) cells += '<div class="cal-d pad"></div>';
  for (let d = 1; d <= days; d++) {
    const dt = new Date(y, m, d), list = map[key(dt)] || [], today = key(dt) === key(now);
    cells += `<div class="cal-d${today ? ' today' : ''}${list.length ? ' has' : ''}${dt < new Date(now.getFullYear(), now.getMonth(), now.getDate()) ? ' past' : ''}"><span class="cal-n">${d}<em>${esc(fmt(dt, { weekday: 'short' }))}</em></span>${list.map(x => `<button type="button" class="cal-i s-${esc(x.status)}" data-item="${esc(x.id)}" title="${esc(x.title)}"><img src="${esc(thumbOf(x))}" alt="" loading="lazy"><span><span class="mono">${esc(fmt(x.time, { hour: '2-digit', minute: '2-digit' }))} · ${esc(KIND[x.kind] || '')} ${newTag(x)}</span>${esc(x.title)}</span></button>`).join('')}</div>`;
  }
  const noDate = it.filter(x => !x.time && !['skipped', 'published'].includes(x.status));
  return `<div class="cal-bar"><button type="button" class="icon-btn" data-month="-1" aria-label="Попередній місяць">‹</button><h2>${monthPick('cal', `${y}-${String(m + 1).padStart(2, '0')}`, fmt(month, { month: 'long', year: 'numeric' }), calHas(it))}</h2><button type="button" class="icon-btn" data-month="1" aria-label="Наступний місяць">›</button>
    <span class="cal-legend mono"><i class="pill blue"></i>ЗАПЛАНОВАНО <i class="pill peach"></i>ПРОПОЗИЦІЯ, ЧЕКАЄ НА ТЕБЕ <i class="pill mint"></i>ОПУБЛІКОВАНО</span></div>
    <div class="cal"><div class="cal-h mono">ПН</div><div class="cal-h mono">ВТ</div><div class="cal-h mono">СР</div><div class="cal-h mono">ЧТ</div><div class="cal-h mono">ПТ</div><div class="cal-h mono">СБ</div><div class="cal-h mono">НД</div>${cells}</div>
    ${noDate.length ? `<h3 class="sub-h">Без дати</h3><div class="strip-row">${noDate.map(x => tile(x)).join('')}</div>` : ''}`;
}
/* вибір місяця і року для календарів: kind = 'cal' (Контент → План) або 'hm' (Головна → Календар подій) */
let mpOpen = '', mpYear = 0;
const MONTHS = ['Січ', 'Лют', 'Бер', 'Кві', 'Тра', 'Чер', 'Лип', 'Сер', 'Вер', 'Жов', 'Лис', 'Гру'];
function monthPick(kind, ym, label, has) {
  const [y] = ym.split('-').map(Number), yy = mpOpen === kind && mpYear ? mpYear : y, now = today().slice(0, 7);
  const pop = mpOpen === kind ? `<div class="mp-pop" role="dialog" aria-label="Обрати місяць і рік">
      <div class="mp-y"><button type="button" class="tr-arr" data-mpyear="-1" aria-label="Попередній рік">‹</button><b>${yy}</b><button type="button" class="tr-arr" data-mpyear="1" aria-label="Наступний рік">›</button></div>
      <div class="mp-grid">${MONTHS.map((n, i) => { const k = `${yy}-${String(i + 1).padStart(2, '0')}`, c = has[k] || 0; return `<button type="button" class="mp-m${k === ym ? ' on' : ''}${k === now ? ' now' : ''}" data-mpset="${k}" aria-pressed="${k === ym}">${n}${c ? `<i class="mono">${c}</i>` : ''}</button>`; }).join('')}</div>
      ${ym !== now ? `<button type="button" class="link mono mp-today" data-mpset="${now}">ПОТОЧНИЙ МІСЯЦЬ</button>` : ''}</div>` : '';
  return `<span class="mp"><button type="button" class="mp-btn" data-mpick="${kind}" aria-expanded="${mpOpen === kind}" aria-haspopup="dialog">${esc(label.charAt(0).toUpperCase() + label.slice(1))}<i>▾</i></button>${pop}</span>`;
}
function monthPickClick(t) {
  const o = t.closest('[data-mpick]'); if (o) { const k = o.dataset.mpick; mpOpen = mpOpen === k ? '' : k; mpYear = 0; rerenderPick(k); return true; }
  const yb = t.closest('[data-mpyear]'); if (yb && mpOpen) { const base = mpOpen === 'cal' ? month.getFullYear() : +hmMonth.slice(0, 4); mpYear = (mpYear || base) + +yb.dataset.mpyear; rerenderPick(mpOpen); return true; }
  const st = t.closest('[data-mpset]'); if (st && mpOpen) {
    const k = mpOpen, v = st.dataset.mpset, [y, m] = v.split('-').map(Number); mpOpen = ''; mpYear = 0;
    if (k === 'cal') month = new Date(y, m - 1, 1); else { hmMonth = v; hmDay = v === today().slice(0, 7) ? today() : v + '-01'; }
    rerenderPick(k); return true;
  }
  if (mpOpen && !t.closest('.mp-pop')) { const k = mpOpen; mpOpen = ''; rerenderPick(k); return false; }
  return false;
}
function rerenderPick(k) { if (k === 'cal') renderContent(); else renderHome(); }
document.addEventListener('keydown', e => { if (e.key === 'Escape' && mpOpen) { const k = mpOpen; mpOpen = ''; rerenderPick(k); } });
function grid(it) {
  const order = x => new Date(x.status === 'published' ? x.st.publishedAt : x.time || 0).getTime() || 0;
  const list = it.filter(x => feed(x) && x.time && !['skipped', 'failed'].includes(x.status)).sort((a, b) => order(b) - order(a));
  const avatar = 'content/library/highlights/t-avatar.jpg';
  return `<div class="ig-phone">
    <div class="ig-prof"><img src="${avatar}" alt=""><div><b>${esc(ig.username || 'stackup.studio')}</b><span>Веб-студія · Київ<br>Сайти, які справді працюють ✦</span></div></div>
    <p class="mono ig-hint">ТАК БУДЕ ВИГЛЯДАТИ ПРОФІЛЬ. НАПІВПРОЗОРІ ЩЕ ЧЕКАЮТЬ НА ЗАТВЕРДЖЕННЯ.</p>
    <div class="ig-grid">${list.map(x => `<button type="button" class="ig-cell s-${esc(x.status)}" data-item="${esc(x.id)}"><img src="${esc(thumbOf(x))}" alt="${esc(x.title)}" loading="lazy">${x.kind === 'reel' ? '<i>▶</i>' : (x.media || []).length > 1 ? '<i>❐</i>' : ''}${x.pin ? '<s>📌</s>' : ''}${isFresh(x) ? '<em class="new-tag">НОВЕ</em>' : ''}</button>`).join('') || '<p class="empty">Поки порожньо.</p>'}</div>
  </div>`;
}

/* ---------- банк постів: 9 стилів × 9 постів, обираєш що зробити ---------- */
const reqDone = r => !!(manifest.requests && manifest.requests[r.id]) || manifest.items.some(x => (x.variants || []).some(v => v && v.request === r.id));
const pendingFor = id => requests.filter(r => !reqDone(r) && (r.items || []).includes(id));
function bankView() {
  if (!bankData) return '<p class="empty big">Банк постів завантажується…</p>';
  const inPlan = id => state['bank-' + id] && state['bank-' + id].status && state['bank-' + id].status !== 'skipped';
  const rows = bankData.sets.map(set => `<section class="bk-set">
      <div class="bk-h"><h3>${esc(set.title)}</h3><span class="mono">${esc(String(set.style || '').toUpperCase())}</span><button type="button" class="link mono" data-bset="${esc(set.id)}">${set.items.every(b => bankSel.includes(b.id)) ? 'ЗНЯТИ ВСІ' : 'ОБРАТИ ВСІ'}</button></div>
      <div class="bk-row">${set.items.map((b, k) => `<div class="bk-cell${bankSel.includes(b.id) ? ' on' : ''}${inPlan(b.id) ? ' used' : ''}">
        <div class="bk-img"><button type="button" class="bk-pick" data-bpick="${esc(b.id)}" aria-pressed="${bankSel.includes(b.id)}" aria-label="${esc(b.title)}"><img src="${esc(path(b.thumb))}" alt="" loading="lazy"><i class="bk-n mono">${k + 1}</i><i class="bk-ok">✓</i>${inPlan(b.id) ? '<i class="bk-used mono">У ПЛАНІ</i>' : ''}</button>
        <button type="button" class="bk-zoom" data-bzoom="${esc(b.id)}" aria-label="Подивитись великим">⤢</button></div>
        <span class="bk-t">${esc(b.title)}</span></div>`).join('')}</div></section>`).join('');
  const reqs = requests.slice(0, 8);
  const ix = bankIndex(), titleOf = id => { const x = allRaw().find(a => a.id === id) || (ix[id] && bankAsItem(id, ix[id])); return x ? x.title : id; };
  const rqList = reqs.length ? `<details class="panel bk-reqs"${requests.some(r => !reqDone(r)) ? ' open' : ''}><summary><b>Мої запити до Claude</b><span class="mono">${requests.filter(r => !reqDone(r)).length} В РОБОТІ</span></summary>
    ${reqs.map(r => `<div class="bk-rq"><span class="pill ${reqDone(r) ? 'mint' : 'peach'}">${reqDone(r) ? 'Готово' : 'Малюю'}</span><div><b>${esc(r.items.map(titleOf).join(', '))}</b><small class="mono">${esc(when(r.created).toUpperCase())} · ${r.count} ВАР. · ${r.keep === 'topic' ? 'ЛИШЕ ТЕМА' : 'ТЕКСТ І ТЕМА'}${r.changes.length ? ' · ' + esc(r.changes.map(c => (RQ_CHANGES.find(x => x[0] === c) || [, c])[1]).join(', ').toUpperCase()) : ''}</small>${r.wish ? `<small>«${esc(r.wish)}»</small>` : ''}</div>${!reqDone(r) && r.gh !== 'ok' ? `<button type="button" class="link mono" data-rqcopy="${esc(r.id)}">СКОПІЮВАТИ ДЛЯ CLAUDE</button>` : ''}</div>`).join('')}</details>` : '';
  const n = bankSel.length;
  return `<p class="bk-lead">Обери пости, які відгукуються. <b>Взяти в план</b> — пост іде на затвердження як є${ai.connected ? ', підпис напише Claude' : ''}. <b>Переробити під мене</b> — зберігаю тему й текст, а Claude малює нові варіанти візуалу, з яких обереш. <b>Переписати текст</b> — та сама тема, але Claude пише новий текст на картинці.</p>
    ${rqList}${rows}
    <div class="bk-bar${n ? ' in' : ''}" aria-live="polite"><span><b>${n}</b> <span class="mono">ОБРАНО${n > 9 ? ' · МАКСИМУМ 9' : ''}</span></span>
      <button type="button" class="link mono" data-bclear>СКИНУТИ</button>
      <button type="button" class="button ghost sm" data-badopt${n && n <= 9 ? '' : ' disabled'}><b>Взяти в план як є</b><span>✓</span></button>
      <button type="button" class="button ghost sm" data-brqtext${n && n <= 9 ? '' : ' disabled'}><b>Переписати текст</b><span>✎</span></button>
      <button type="button" class="button primary sm" data-brq${n && n <= 9 ? '' : ' disabled'}><b>Переробити під мене</b><span>✱</span></button></div>`;
}
async function adoptBank() {
  const ids = bankSel.map(b => 'bank-' + b);
  if (!ids.length || busy) return;
  busy = true;
  C.toast('<span class="mono">БАНК</span> <b>Додаю в план' + (ai.connected && !C.demo ? ', Claude пише підписи…' : '…') + '</b>', 20000);
  try {
    let states;
    if (C.demo) {
      const all = demoState(); states = {};
      ids.forEach(id => { if (!all[id] || all[id].status === 'skipped') all[id] = { status: 'review', title: bankIndex()[id].title, caption: '', updated: new Date().toISOString() }; states[id] = all[id]; });
      store.set('stackup-demo-content', all);
    } else states = (await C.call({ action: 'contentAdopt', ids })).states || {};
    Object.assign(state, states);
    bankSel = []; ctab = 'review'; store.set('stackup-hub-ctab', ctab);
    C.toast('<span class="mono">ГОТОВО</span> <b>' + ids.length + ' ' + (ids.length === 1 ? 'пост чекає' : 'пости чекають') + ' на затвердження. Постав дату й затверди.</b>', 6000);
    renderAll();
  } catch (e) { C.toast('<span class="mono">ПОМИЛКА</span> <b>' + esc(e.message === 'too many requests' ? 'Забагато запитів, спробуй за годину.' : 'Не вдалося додати. Спробуй ще раз.') + '</b>', 6000); }
  finally { busy = false; }
}
/* вікно «Переробити візуал» */
function openRq(ids, opt) {
  rq = { ids, keep: 'text', changes: [], wish: '', count: 3, ...(opt || {}) };
  let box = $('#rqBox'); if (!box) { box = document.createElement('div'); box.id = 'rqBox'; box.className = 'rq-wrap'; document.body.appendChild(box); }
  renderRq(); box.hidden = false; document.documentElement.classList.add('noscroll'); setTimeout(() => { const w = $('#rqWish'); w && w.focus(); }, 50);
}
function closeRq() { rq = null; const box = $('#rqBox'); if (box) { box.hidden = true; box.innerHTML = ''; } if ($('#viewer').hidden) document.documentElement.classList.remove('noscroll'); }
function rqItem(id) { const x = items().find(a => a.id === id); if (x) return x; const b = bankIndex()[id]; return b ? { ...bankAsItem(id, b), thumbs: [b.thumb] } : null; }
function renderRq() {
  if (!rq) return;
  const its = rq.ids.map(rqItem).filter(Boolean);
  $('#rqBox').innerHTML = `<div class="rq" role="dialog" aria-modal="true" aria-labelledby="rqH">
    <div class="rq-top"><h2 id="rqH">${rq.changes.includes('copy') ? '✎ Переписати текст на картинці' : '✱ Переробити візуал'}</h2><button type="button" class="icon-btn" data-rqclose aria-label="Закрити">×</button></div>
    <div class="rq-items">${its.map(x => `<figure><img src="${esc(path((x.thumbs || x.media || [])[0]))}" alt=""><figcaption>${esc(x.title)}</figcaption></figure>`).join('')}</div>
    <p class="v-label mono">ЩО ЗБЕРЕГТИ</p>
    <div class="rq-seg" role="radiogroup">${[['text', 'Тему і текст', 'слово в слово'], ['topic', 'Лише тему', 'текст можна переписати']].map(([k, l, h]) => `<button type="button" role="radio" aria-checked="${rq.keep === k}" data-rqkeep="${k}"><b>${l}</b><small>${h}</small></button>`).join('')}</div>
    <p class="v-label mono">ЩО ЗМІНИТИ <em>МОЖНА КІЛЬКА</em></p>
    <div class="rq-chips">${RQ_CHANGES.map(([k, l]) => `<button type="button" aria-pressed="${rq.changes.includes(k)}" data-rqch="${k}">${l}</button>`).join('')}</div>
    <label class="v-label mono" for="rqWish">ПОБАЖАННЯ СВОЇМИ СЛОВАМИ</label>
    <textarea id="rqWish" rows="3" maxlength="1000" placeholder="Наприклад: як у пості «Тут народжуються сайти», але світліше і з моїм фото в парку">${esc(rq.wish)}</textarea>
    <p class="v-label mono">СКІЛЬКИ ВАРІАНТІВ НА КОЖЕН ПОСТ</p>
    <div class="rq-seg n">${[3, 6, 9].map(n => `<button type="button" role="radio" aria-checked="${rq.count === n}" data-rqn="${n}"><b>${n}</b></button>`).join('')}</div>
    <p class="rq-hint">${github.connected || C.demo ? 'Claude візьметься протягом години. Коли варіанти будуть готові, прийде сповіщення в Telegram, а у пості з’явиться вибір.' : 'Автоматичну передачу Claude ще не підключено (див. Налаштування → GitHub). Запит збережеться, і я скопіюю його тобі, щоб надіслати мені в чат.'}</p>
    <div class="v-acts"><button type="button" class="button primary" data-rqsend><b>Надіслати Claude</b><span>→</span></button><button type="button" class="button ghost" data-rqclose><b>Скасувати</b></button></div>
  </div>`;
}
function rqText(r) {
  const ix = bankIndex();
  return 'Переробити візуал постів Stackup (запит ' + r.id + '):\n' + r.items.map(id => { const x = rqItem(id) || {}; return '• ' + (x.title || id) + ' [' + id + ']' + (ix[id] ? ' — content/' + ix[id].media : ''); }).join('\n') +
    '\nЗберегти: ' + (r.keep === 'topic' ? 'лише тему' : 'тему і текст') + '\nЗмінити: ' + (r.changes.map(c => (RQ_CHANGES.find(x => x[0] === c) || [, c])[1]).join(', ') || 'на твій смак') + (r.wish ? '\nПобажання: ' + r.wish : '') + '\nВаріантів: ' + r.count;
}
async function sendRq() {
  if (!rq || busy) return;
  rq.wish = $('#rqWish').value.trim();
  busy = true;
  try {
    let r;
    if (C.demo) {
      r = { id: 'r' + new Date().toISOString().replace(/\D/g, '').slice(0, 12).replace(/(\d{8})/, '$1-') + '-demo', items: rq.ids, keep: rq.keep, changes: rq.changes, wish: rq.wish, count: rq.count, created: new Date().toISOString(), gh: 'ok' };
      requests = [r].concat(requests); store.set('stackup-demo-requests', requests.slice(0, 20));
    } else { r = (await C.call({ action: 'contentRequest', items: rq.ids, keep: rq.keep, changes: rq.changes, wish: rq.wish, count: rq.count })).request; requests = [r].concat(requests); }
    if (r.gh === 'ok') C.toast('<span class="mono">У CLAUDE</span> <b>Запит прийнято. Варіанти з’являться протягом години.</b>', 6000);
    else { navigator.clipboard && navigator.clipboard.writeText(rqText(r)).catch(() => {}); C.toast('<span class="mono">СКОПІЙОВАНО</span> <b>Запит збережено і скопійовано. Встав його в чат зі мною.</b>', 7000); }
    bankSel = []; closeRq(); renderAll(); if (open) renderViewer();
  } catch (e) { C.toast('<span class="mono">ПОМИЛКА</span> <b>' + esc(e.message === 'too many requests' ? 'Забагато запитів, спробуй за годину.' : e.message === 'bad item' ? 'Цей пост ще не опубліковано на сайті. Спробуй за кілька хвилин.' : 'Не вдалося надіслати. Спробуй ще раз.') + '</b>', 6000); }
  finally { busy = false; }
}
function bankZoom(id) {
  const b = (bankData.sets || []).flatMap(s => s.items.map(x => ({ ...x, set: s }))).find(x => x.id === id); if (!b) return;
  let z = $('#bkZoom'); if (!z) { z = document.createElement('div'); z.id = 'bkZoom'; z.className = 'bk-zoomer'; document.body.appendChild(z); }
  z.innerHTML = `<figure><img src="${esc(path(b.media))}" alt="${esc(b.title)}"><figcaption><b>${esc(b.title)}</b><span class="mono">${esc(b.set.title.toUpperCase())}</span><button type="button" class="button ${bankSel.includes(id) ? 'ghost' : 'primary'} sm" data-bpick="${esc(id)}" data-bzclose><b>${bankSel.includes(id) ? 'Зняти вибір' : 'Обрати'}</b><span>✓</span></button><button type="button" class="button ghost sm" data-bztext="${esc(id)}"><b>Переписати текст</b><span>✎</span></button></figcaption></figure>`;
  z.hidden = false;
}
const TEXT_RQ = { keep: 'topic', changes: ['copy'] };
function varTiles(x) {
  const orig = (allRaw().find(a => a.id === x.id) || x);
  return [{ id: '', label: 'Оригінал', thumb: (orig.thumbs || orig.media || [])[0], n: (orig.media || []).length }].concat((x.variants || []).map((y, k) => ({ id: y.id, label: y.label || 'Варіант ' + (k + 1), thumb: (y.thumbs && y.thumbs[0]) || y.media[0], n: y.media.length })));
}
/* попередній перегляд варіанта: нічого не зберігає, поки не натиснеш «Обрати» */
function withVariant(x, vid) {
  const raw = allRaw().find(a => a.id === x.id) || x, vr = (x.variants || []).find(v => v.id === vid);
  const fr = framesOf(x.st), om = vr ? vr.media : raw.media || [], ot = vr ? (vr.thumbs && vr.thumbs.length ? vr.thumbs : vr.media) : raw.thumbs || om;
  return { ...x, baseMedia: om.map(p => fr[p] || p), baseThumbs: om.map((p, k) => fr[p] || ot[k] || p), baseOrig: om, order: range(om.length) };
}
const previewOf = x => ed && ed.id === x.id && ed.pv != null && ed.pv !== (x.variant || '') ? ed.pv : null;
function variantsBlock(x, locked) {
  const pend = pendingFor(x.id);
  const v = x.variants || [];
  const tiles = varTiles(x), pv = previewOf(x), cur = pv != null ? pv : (x.variant || '');
  const pt = pv != null && tiles.find(t => t.id === pv);
  return `${v.length ? `<p class="v-label mono">ВАРІАНТИ ВІЗУАЛУ <em>${v.length} ВІД CLAUDE · НАТИСНИ, ЩОБ ПОДИВИТИСЬ</em></p>
    <div class="v-vars">${tiles.map(t => `<button type="button" data-variant="${esc(t.id)}" aria-pressed="${cur === t.id}"${(x.variant || '') === t.id ? ' class="chosen"' : ''}><img src="${esc(path(t.thumb))}" alt="" loading="lazy"><span>${esc(t.label)}${t.n > 1 ? ' · ' + t.n : ''}</span>${(x.variant || '') === t.id ? '<i class="mono">ОБРАНО</i>' : ''}</button>`).join('')}</div>
    ${pt ? `<div class="v-pv"><p><span class="mono">ПЕРЕГЛЯДАЄШ</span><b>${esc(pt.label)}</b>${locked ? ' Пост уже опубліковано, змінити візуал не можна.' : ' Поки що нічого не змінено.'}</p>
      ${locked ? '' : `<div class="v-acts"><button type="button" class="button primary sm" data-vpick="approve"><b>Затвердити цей варіант</b><span>✓</span></button><button type="button" class="button ghost sm" data-vpick="edit"><b>Обрати без затвердження</b><span>✎</span></button></div>`}
      <button type="button" class="link mono" data-vpick="cancel">ПОВЕРНУТИСЯ ДО ОБРАНОГО</button></div>` : ''}` : ''}
    ${pend.length ? `<p class="v-note"><span class="mono">✱ CLAUDE МАЛЮЄ НОВІ ВАРІАНТИ</span>Запит від ${esc(when(pend[0].created))}. Коли будуть готові, прийде сповіщення.</p>` : ''}
    ${locked || x.kind === 'reel' ? '' : `<button type="button" class="button ghost sm v-redo" data-rqopen="${esc(x.id)}"><b>Переробити візуал з ШІ</b><span>✱</span></button>`}`;
}

/* ---------- перегляд публікації ---------- */
function startEdit(x) { const n = x.baseMedia.length; ed = { id: x.id, order: x.order.concat(range(n).filter(i => !x.order.includes(i))), off: {} }; range(n).forEach(i => { if (!x.order.includes(i)) ed.off[i] = 1; }); }
function openItem(id) { markSeen([id]); rwUndo = null; open = id; slide = 0; ed = null; renderViewer(); $('#viewer').hidden = false; document.documentElement.classList.add('noscroll'); requestAnimationFrame(() => $('#viewer').classList.add('in')); }
function closeItem() { open = null; $('#viewer').classList.remove('in'); document.documentElement.classList.remove('noscroll'); setTimeout(() => { if (!open) { $('#viewer').hidden = true; $('#viewer').innerHTML = ''; } }, 220); renderAll(); }
function renderViewer() {
  const x = items().find(i => i.id === open); if (!x) return closeItem();
  if (!ed || ed.id !== x.id) startEdit(x);
  const locked = ['published', 'publishing'].includes(x.status);
  const pv = previewOf(x), vx = pv != null ? withVariant(x, pv) : x;
  const canOrder = pv == null && !locked && x.kind !== 'reel' && x.baseMedia.length > 1;
  const ordIdx = canOrder ? ed.order : vx.order;
  const media = ordIdx.map(i => vx.baseMedia[i]), thumbsAll = ordIdx.map(i => vx.baseThumbs[i] || vx.baseMedia[i]), n = media.length;
  slide = Math.max(0, Math.min(slide, n - 1));
  const off = canOrder && ed.off[ordIdx[slide]];
  const stage = x.kind === 'reel' && x.video
    ? `<video src="${esc(path(x.video))}" poster="${esc(path(media[0]))}" controls playsinline preload="metadata"></video>`
    : `<img src="${esc(path(media[slide]))}" alt="${esc(x.title)}, ${slide + 1} з ${n}"${off ? ' class="off"' : ''}>${off ? '<span class="v-off mono">ЦЕЙ КАДР НЕ ПУБЛІКУЄТЬСЯ</span>' : ''}`;
  const draftTitle = $('#vTitle') && $('#vTitle').dataset.id === x.id ? $('#vTitle').value : x.title;
  const draftCap = $('#vCaption') && $('#vCaption').dataset.id === x.id ? $('#vCaption').value : x.caption;
  const draftAt = $('#vAt') && $('#vAt').dataset.id === x.id ? $('#vAt').value : localInput(x.at || x.proposedAt || new Date(Date.now() + DAY).toISOString());
  const all = items(), i = all.findIndex(a => a.id === x.id);
  $('#viewer').innerHTML = `<div class="v-in" role="dialog" aria-modal="true" aria-label="${esc(x.title)}">
    <div class="v-stage k-${esc(x.kind)}">
      <div class="v-frame">${stage}${pv != null ? `<span class="v-pvtag mono">ПЕРЕГЛЯД · ${esc((varTiles(x).find(t => t.id === pv) || {}).label || '')}</span>` : ''}
        ${n > 1 && x.kind !== 'reel' ? `<button type="button" class="v-arrow l" data-slide="-1" aria-label="Назад"${slide ? '' : ' disabled'}>‹</button><button type="button" class="v-arrow r" data-slide="1" aria-label="Далі"${slide < n - 1 ? '' : ' disabled'}>›</button>` : ''}
      </div>
      ${n > 1 && x.kind !== 'reel' ? `<div class="v-dots">${media.map((_, k) => `<button type="button" data-goto="${k}" aria-label="Кадр ${k + 1}"${k === slide ? ' aria-current="true"' : ''}></button>`).join('')}</div>
      <div class="v-thumbs${canOrder ? ' edit' : ''}">${thumbsAll.map((t, k) => `<span class="v-th${canOrder && ed.off[ordIdx[k]] ? ' off' : ''}"><button type="button" data-goto="${k}"${k === slide ? ' aria-current="true"' : ''}><img src="${esc(path(t))}" alt="" loading="lazy"><em class="mono">${k + 1}</em></button>${canOrder ? `<span class="v-th-acts"><button type="button" data-move="${k}" data-dir="-1" aria-label="Перемістити кадр ${k + 1} лівіше"${k ? '' : ' disabled'}>‹</button><button type="button" data-hide="${k}" aria-label="${ed.off[ordIdx[k]] ? 'Повернути' : 'Приховати'} кадр ${k + 1}">${ed.off[ordIdx[k]] ? '＋' : '−'}</button><button type="button" data-move="${k}" data-dir="1" aria-label="Перемістити кадр ${k + 1} правіше"${k < n - 1 ? '' : ' disabled'}>›</button></span>` : ''}</span>`).join('')}</div>
      ${canOrder ? '<p class="mono v-hint center">‹ › ЗМІНИТИ ПОРЯДОК · − ПРИХОВАТИ КАДР</p>' : ''}` : ''}
      ${phEditBtn(x, vx, ordIdx[slide], locked)}
    </div>
    <div class="v-side">
      <div class="v-nav"><span class="mono">${i + 1} / ${all.length}</span><div class="pager"><button type="button" data-step="-1" aria-label="Попередня"${i > 0 ? '' : ' disabled'}>←</button><button type="button" data-step="1" aria-label="Наступна"${i < all.length - 1 ? '' : ' disabled'}>→</button></div><button type="button" class="icon-btn" id="vClose" aria-label="Закрити">×</button></div>
      <div class="v-head"><span class="mono">${esc(KIND[x.kind] || '')}${n > 1 ? ' · ' + n + ' КАДРІВ' : ''}${x.series ? ' · ' + esc(x.series.toUpperCase()) : ''}</span>${chip(x.status)}</div>
      ${locked ? `<h2>${esc(x.title)}</h2>` : `<label class="v-label mono" for="vTitle">НАЗВА (ДЛЯ ТЕБЕ, В INSTAGRAM НЕ ПОТРАПЛЯЄ)</label><input type="text" id="vTitle" class="v-title" data-id="${esc(x.id)}" maxlength="120" value="${esc(draftTitle)}">`}
      ${x.note ? `<p class="v-note"><span class="mono">ВІД CLAUDE</span>${esc(x.note)}</p>` : ''}
      ${variantsBlock(x, locked)}
      ${x.status === 'changes' && x.st.comment ? `<p class="v-note rose"><span class="mono">ТВОЇ ПРАВКИ</span>${esc(x.st.comment)}</p>` : ''}
      ${x.status === 'failed' ? `<p class="v-note err"><span class="mono">ПОМИЛКА ПУБЛІКАЦІЇ</span>${esc(x.st.error)}</p>` : ''}
      ${x.status === 'published' ? `<p class="v-note mint"><span class="mono">ОПУБЛІКОВАНО ${esc(when(x.st.publishedAt).toUpperCase())}</span>${safeHttp(x.st.permalink) ? `<a href="${esc(x.st.permalink)}" target="_blank" rel="noopener noreferrer">Відкрити в Instagram ↗</a>` : 'Готово.'}${x.highlight ? ` Додай ці сторіс у хайлайт «${esc(x.highlight)}» у застосунку Instagram.` : ''}</p>` : ''}
      ${x.kind !== 'stories' ? `<label class="v-label mono" for="vCaption">ПІДПИС <em id="capLen">${draftCap.length} / 2200</em></label>
      <textarea id="vCaption" data-id="${esc(x.id)}" rows="9" maxlength="2200"${locked ? ' readonly' : ''}>${esc(draftCap)}</textarea>
      ${locked ? '' : `<div class="v-rw"><span class="mono">✱ ПЕРЕПИСАТИ З CLAUDE</span>${RW_MODES.map(([k, l]) => `<button type="button" data-rw="${k}">${l}</button>`).join('')}${rwUndo && rwUndo.id === x.id ? '<button type="button" class="link mono" data-rwundo>↶ ПОВЕРНУТИ ПОПЕРЕДНІЙ</button>' : ''}</div>`}
      <button type="button" class="link mono" id="copyCap">КОПІЮВАТИ ПІДПИС</button>` : `<p class="v-label mono">СТОРІС ВИЙДУТЬ ПО ЧЕРЗІ, КАДР ЗА КАДРОМ</p>`}
      ${locked ? '' : `<label class="v-label mono" for="vAt">ДАТА І ЧАС ПУБЛІКАЦІЇ ${x.proposedAt && !x.at ? '<em>ПРОПОНУЮ ' + esc(when(x.proposedAt).toUpperCase()) + '</em>' : ''}</label>
      <input type="datetime-local" id="vAt" data-id="${esc(x.id)}" value="${esc(draftAt)}">
      <div class="v-acts">
        <button type="button" class="button primary" data-op="approve"><b>${x.status === 'scheduled' ? 'Зберегти зміни' : x.status === 'failed' ? 'Спробувати знову' : 'Затвердити і запланувати'}</b><span>✓</span></button>
        <button type="button" class="button ghost" data-op="now"><b>Опублікувати зараз</b><span>↗︎</span></button>
        ${x.status !== 'scheduled' ? '<button type="button" class="button ghost" data-op="edit"><b>Зберегти правки без затвердження</b><span>✎</span></button>' : ''}
      </div>
      <details class="v-changes"${x.status === 'changes' ? ' open' : ''}><summary class="mono">ПОВЕРНУТИ НА ПРАВКИ</summary>
        <textarea id="vComment" rows="3" maxlength="2000" placeholder="Що змінити? Наприклад: темніший фон на 2 слайді, коротший підпис"></textarea>
        <button type="button" class="button ghost sm" data-op="changes"><b>Надіслати правки</b><span>→</span></button></details>
      <div class="v-more">${x.status === 'scheduled' ? '<button type="button" class="link mono" data-op="review">ЗНЯТИ З ПЛАНУ</button>' : ''}${x.status !== 'skipped' ? '<button type="button" class="link mono" data-op="skip">НЕ ПУБЛІКУВАТИ</button>' : '<button type="button" class="link mono" data-op="review">ПОВЕРНУТИ НА ЗАТВЕРДЖЕННЯ</button>'}</div>`}
      ${x.pin ? '<p class="mono v-hint">📌 ПІСЛЯ ПУБЛІКАЦІЇ ЗАКРІПИ ЦЕЙ ПОСТ У ПРОФІЛІ (INSTAGRAM НЕ ДАЄ ЗРОБИТИ ЦЕ АВТОМАТИЧНО)</p>' : ''}
    </div>
  </div>`;
}
/* ---------- «Редагувати фото»: Лана сама посуває, наближує, освітлює фото під текстом ----------
   Генератор кладе поруч із кадрами edit.json (яке фото, де стоїть) і oNN.png (текст без фото).
   Тут ми малюємо фото + шар тексту на canvas і зберігаємо готовий JPEG як новий кадр. */
const editMeta = {};
function editUrlOf(src) { const m = /^ig\/([a-z0-9-]+)\/([a-z0-9]+-)?\d+\.jpg$/.exec(src || ''); return m ? 'ig/' + m[1] + '/' + (m[2] || '') + 'edit.json' : ''; }
function loadEditMeta(src) {
  const u = editUrlOf(src); if (!u) return null;
  if (!(u in editMeta)) { editMeta[u] = undefined; fetchJson(BASE + u).then(j => { editMeta[u] = j && j.frames ? j : null; if (open) renderViewer(); }).catch(() => { editMeta[u] = null; }); }
  const j = editMeta[u]; return j && j.frames[src] ? { ...j.frames[src], w: j.w, h: j.h } : null;
}
function phEditBtn(x, vx, idx, locked) {
  if (locked || x.kind === 'reel' || !vx.baseOrig) return '';
  const src = vx.baseOrig[idx], meta = loadEditMeta(src); if (!meta) return '';
  const edited = vx.baseMedia[idx] !== src;
  return `<div class="v-phed"><button type="button" class="button ghost sm" data-phedit="${esc(src)}"><b>Редагувати фото на цьому кадрі</b><span>✎</span></button>${edited ? `<span class="mono">ФОТО ВІДРЕДАГОВАНО ТОБОЮ · <button type="button" class="link mono" data-phreset="${esc(src)}">ПОВЕРНУТИ ОРИГІНАЛ</button></span>` : ''}</div>`;
}
let phe = null;
const loadImg = u => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = u; });
function posOf(pos) {
  const kw = { left: 0, top: 0, center: .5, right: 1, bottom: 1 }, a = String(pos || 'center').trim().split(/\s+/);
  const v = t => t in kw ? kw[t] : /%$/.test(t) ? Math.min(1, Math.max(0, parseFloat(t) / 100)) : .5;
  if (a.length === 1) { if (a[0] === 'top' || a[0] === 'bottom') return [.5, v(a[0])]; return [v(a[0]), .5]; }
  return [v(a[0]), v(a[1])];
}
async function openPhEdit(src) {
  const x = items().find(i => i.id === open), meta = loadEditMeta(src); if (!x || !meta) return;
  // без GitHub відредаговане фото нікуди не збережеться: попереджаємо ДО роботи, а не після
  if (!C.demo && !github.connected) return C.toast('<span class="mono">ФОТО НЕ ЗБЕРЕЖЕТЬСЯ</span> <b>Сервер не підключений до GitHub, тому правки фото зникали. Підключи: Налаштування → Claude малює варіанти постів (токен GH_TOKEN), потім спробуй ще раз.</b>', 12000);
  C.toast('<span class="mono">ФОТО</span> <b>Завантажую…</b>', 4000);
  let img, ov;
  try { [img, ov] = await Promise.all([loadImg(BASE + meta.photo), loadImg(BASE + meta.overlay)]); } catch (e) { return C.toast('<b>Не вдалося відкрити фото. Спробуй ще раз.</b>'); }
  const W = meta.w, H = meta.h, cover = Math.max(W / img.width, H / img.height), contain = Math.min(W / img.width, H / img.height) / cover;
  const [px, py] = posOf(meta.pos);
  phe = { id: x.id, src, img, ov, W, H, cover, contain, z: meta.fit ? contain : 1, px, py, br: 0, bw: meta.bw, start: null };
  phe.init = { z: phe.z, px, py };
  let box = $('#phEd'); if (!box) { box = document.createElement('div'); box.id = 'phEd'; box.className = 'phed-wrap'; document.body.appendChild(box); }
  box.innerHTML = `<div class="phed" role="dialog" aria-modal="true" aria-labelledby="phH">
    <div class="rq-top"><h2 id="phH">✎ Редагувати фото</h2><button type="button" class="icon-btn" data-phclose aria-label="Закрити">×</button></div>
    <div class="phed-body"><canvas id="phCv" width="${W}" height="${H}" aria-label="Кадр. Перетягни, щоб посунути фото"></canvas>
    <div class="phed-side">
      <p class="mono v-hint">ПЕРЕТЯГНИ ФОТО ПАЛЬЦЕМ АБО МИШКОЮ. ТЕКСТ ЛИШАЄТЬСЯ НА МІСЦІ.</p>
      <div class="phed-quick"><button type="button" data-phq="fit">Фото цілком</button><button type="button" data-phq="cover">На весь кадр</button><button type="button" data-phq="center">По центру</button><button type="button" data-phq="init">Як було</button></div>
      <label class="v-label mono" for="phZ">НАБЛИЗИТИ / ВІДДАЛИТИ</label><input type="range" id="phZ" min="${Math.round(contain * 80)}" max="300" value="${Math.round(phe.z * 100)}">
      <label class="v-label mono" for="phB">ЯСКРАВІСТЬ</label><input type="range" id="phB" min="-50" max="50" value="0">
      <div class="v-acts"><button type="button" class="button primary" data-phsave><b>Зберегти кадр</b><span>✓</span></button><button type="button" class="button ghost" data-phclose><b>Скасувати</b></button></div>
      <p class="rq-hint">Збережений кадр одразу піде в публікацію замість старого. Оригінал можна повернути будь-коли.</p>
    </div></div></div>`;
  box.hidden = false; document.documentElement.classList.add('noscroll');
  const cv = $('#phCv');
  cv.addEventListener('pointerdown', e => { cv.setPointerCapture(e.pointerId); phe.start = { x: e.clientX, y: e.clientY, px: phe.px, py: phe.py }; });
  cv.addEventListener('pointermove', e => { if (!phe || !phe.start) return; const k = phe.W / cv.getBoundingClientRect().width, s = phe.cover * phe.z;
    const dw = phe.img.width * s, dh = phe.img.height * s, cl = v => Math.min(1, Math.max(0, v));
    if (Math.abs(phe.W - dw) > 1) phe.px = cl(phe.start.px + (e.clientX - phe.start.x) * k / (phe.W - dw));
    if (Math.abs(phe.H - dh) > 1) phe.py = cl(phe.start.py + (e.clientY - phe.start.y) * k / (phe.H - dh));
    drawPh(); });
  const end = () => { if (phe) phe.start = null; }; cv.addEventListener('pointerup', end); cv.addEventListener('pointercancel', end);
  cv.addEventListener('wheel', e => { e.preventDefault(); setZoom(phe.z * (e.deltaY < 0 ? 1.05 : 1 / 1.05)); }, { passive: false });
  drawPh();
}
function setZoom(z) { if (!phe) return; phe.z = Math.min(3, Math.max(phe.contain * .8, z)); const r = $('#phZ'); if (r) r.value = Math.round(phe.z * 100); drawPh(); }
function drawPh() {
  const cv = $('#phCv'); if (!cv || !phe) return;
  const c = cv.getContext('2d'), { W, H, img } = phe, s = phe.cover * phe.z, dw = img.width * s, dh = img.height * s;
  c.fillStyle = '#131412'; c.fillRect(0, 0, W, H);
  if (dw < W - 1 || dh < H - 1) { // фото менше кадру: за ним те саме фото, розмите й темне
    const t = document.createElement('canvas'); t.width = 36; t.height = Math.round(36 * H / W);
    const tc = t.getContext('2d'), cs = Math.max(t.width / img.width, t.height / img.height);
    tc.drawImage(img, (t.width - img.width * cs) / 2, (t.height - img.height * cs) / 2, img.width * cs, img.height * cs);
    c.imageSmoothingQuality = 'high'; c.drawImage(t, -W * .1, -H * .1, W * 1.2, H * 1.2);
    c.fillStyle = 'rgba(19,20,18,.5)'; c.fillRect(0, 0, W, H);
  }
  if (phe.bw && 'filter' in c) c.filter = 'grayscale(1) contrast(1.08)';
  c.drawImage(img, (W - dw) * phe.px, (H - dh) * phe.py, dw, dh);
  c.filter = 'none';
  if (phe.br) { c.save(); c.beginPath(); c.rect((W - dw) * phe.px, (H - dh) * phe.py, dw, dh); c.clip(); c.fillStyle = phe.br > 0 ? `rgba(255,255,255,${phe.br / 140})` : `rgba(0,0,0,${-phe.br / 100})`; c.fillRect(0, 0, W, H); c.restore(); }
  c.drawImage(phe.ov, 0, 0, W, H);
}
function closePhEdit() { phe = null; const b = $('#phEd'); if (b) { b.hidden = true; b.innerHTML = ''; } if ($('#viewer').hidden) document.documentElement.classList.remove('noscroll'); }
async function savePhEdit() {
  if (!phe || busy) return; const cv = $('#phCv'), data = cv.toDataURL('image/jpeg', .9), b64 = data.split(',')[1], { id, src } = phe;
  busy = true; const btn = $('[data-phsave]'); if (btn) btn.disabled = true;
  try {
    let out, st;
    if (C.demo) { const all = demoState(); out = src.replace(/([^/]+)\.jpg$/, 'e-$1-' + Date.now().toString(36) + '.jpg'); const fr = framesOf(all[id]); fr[src] = out; st = { ...(all[id] || { status: 'review' }), frames: JSON.stringify(fr), updated: new Date().toISOString() }; all[id] = st; store.set('stackup-demo-content', all); }
    else { const r = await C.call({ action: 'contentFrame', id, src, image: b64 }); out = r.path; st = r.state; }
    localFrames[out] = data; state[id] = st;
    closePhEdit(); renderAll(); if (open) renderViewer();
    C.toast('<span class="mono">ГОТОВО</span> <b>Кадр збережено. Він піде в публікацію замість старого.</b>', 5000);
  } catch (e) { C.toast('<span class="mono">ПОМИЛКА</span> <b>' + esc(e.message === 'github not connected' ? 'Щоб зберігати фото, підключи GitHub (Налаштування → GitHub).' : e.message === 'locked item' ? 'Пост уже опубліковано.' : e.message === 'too many requests' ? 'Забагато збережень, спробуй за годину.' : 'Не вдалося зберегти. Спробуй ще раз.') + '</b>', 7000); if (btn) btn.disabled = false; }
  finally { busy = false; }
}
async function resetPhEdit(src) {
  const x = items().find(i => i.id === open); if (!x || busy) return; busy = true;
  try {
    let st;
    if (C.demo) { const all = demoState(), fr = framesOf(all[x.id]); delete fr[src]; st = { ...(all[x.id] || { status: 'review' }), frames: JSON.stringify(fr) }; all[x.id] = st; store.set('stackup-demo-content', all); }
    else st = (await C.call({ action: 'contentFrameReset', id: x.id, src })).state;
    state[x.id] = st; renderAll(); renderViewer(); C.toast('<span class="mono">ГОТОВО</span> <b>Повернуто оригінальний кадр.</b>');
  } catch (e) { C.toast('<b>Не вдалося. Спробуй ще раз.</b>'); }
  finally { busy = false; }
}

/* «Переписати з Claude»: текст підставляється в поле, зберігається лише коли натиснеш «Зберегти» або «Затвердити» */
const RW_MODES = [['fresh', 'Новий варіант'], ['short', 'Коротше'], ['live', 'Живіше'], ['hook', 'Сильніший гачок'], ['sell', 'Продаючий'], ['en', 'English']];
let rwUndo = null, rwBusy = false;
async function rewriteCaption(mode) {
  const x = items().find(i => i.id === open), box = $('#vCaption'); if (!x || !box || rwBusy) return;
  if (!ai.connected && !C.demo) return C.toast('<span class="mono">CLAUDE</span> <b>Claude ще не підключено (Налаштування → Claude).</b>', 6000);
  rwBusy = true; const before = box.value;
  $$('#viewer [data-rw]').forEach(b => { b.disabled = true; if (b.dataset.rw === mode) b.classList.add('busy'); });
  try {
    let cap;
    if (C.demo) { await new Promise(ok => setTimeout(ok, 700)); cap = demoRewrite(mode, before, x); }
    else cap = (await C.call({ action: 'contentRewrite', id: x.id, mode, caption: before, variant: previewOf(x) != null ? previewOf(x) : x.variant })).caption;
    if (!cap) throw new Error('empty');
    rwUndo = { id: x.id, text: before };
    box.value = cap; renderViewer();
    C.toast('<span class="mono">CLAUDE</span> <b>Новий підпис у полі. Збережи або затверди, якщо подобається.</b>', 5000);
  } catch (e) { C.toast('<span class="mono">ПОМИЛКА</span> <b>' + esc(e.message === 'too many requests' ? 'Забагато запитів до Claude, спробуй за годину.' : 'Claude не відповів. Спробуй ще раз.') + '</b>', 6000); renderViewer(); }
  finally { rwBusy = false; }
}
function demoRewrite(mode, cur, x) {
  const t = x.title || 'цей пост';
  return { fresh: 'Сайт, який працює, поки ти спиш ✨\n\n' + t + ' — про те, як дрібниці вирішують, чи напише клієнт.\n\nПишіть «САЙТ» у Direct, покажемо, що можна покращити вже цього тижня.\n\n#stackup #вебдизайн #сайтпідключ #малийбізнес',
    short: t + '. Коротко: гарний сайт = більше заявок.\nПишіть у Direct 👋\n\n#stackup #вебдизайн',
    live: 'Чесно? Ми теж колись думали, що «і так норм» 😅\n\n' + (cur || t) .split('\n')[0] + '\n\nНапиши нам, поговоримо по-людськи.\n\n#stackup #вебстудія',
    hook: 'Стоп. Твій сайт втрачає клієнтів прямо зараз.\n\n' + (cur || t).split('\n').slice(1).join('\n'),
    sell: 'Клієнти йдуть з сайту за 3 секунди? Ми це виправляємо.\n\nStackup робить сайти, які продають: швидкі, зрозумілі, з чіткою кнопкою «Замовити».\n\nНапиши «АУДИТ» у Direct, і ми безкоштовно покажемо 5 точок росту.\n\n#stackup #сайтпідключ #продажі #вебдизайн',
    en: 'Your website should work as hard as you do.\n\n' + t + ' — small details decide whether a client reaches out.\n\nDM us “SITE” and we’ll show what to fix this week.\n\n#stackup #webdesign #smallbusiness' }[mode] || cur;
}
function viewerAct(op, variant) {
  const x = items().find(i => i.id === open); if (!x) return;
  if (variant == null && previewOf(x) != null && op !== 'changes' && op !== 'skip' && op !== 'review') variant = previewOf(x); // що бачиш, те й затверджуєш
  const cap = $('#vCaption') ? $('#vCaption').value : undefined;
  const capOut = cap == null ? undefined : cap.trim() === x.baseCaption.trim() ? '' : cap; // '' = підпис від Claude
  const tv = $('#vTitle') ? $('#vTitle').value.trim() : undefined;
  const titleOut = tv == null ? undefined : !tv || tv === x.baseTitle ? '' : tv;
  let slidesOut;
  if (variant != null) slidesOut = ''; // у варіанта свої кадри, всі по порядку
  else if (ed && ed.id === x.id && x.kind !== 'reel' && x.baseMedia.length > 1) {
    const inc = ed.order.filter(i => !ed.off[i]);
    if (!inc.length) return C.toast('<b>Залиш хоча б один кадр.</b>');
    slidesOut = inc.join(',') === range(x.baseMedia.length).join(',') ? '' : inc.join(',');
  }
  const edits = { caption: capOut, title: titleOut, slides: slidesOut };
  if (variant != null) edits.variant = variant;
  if (op === 'approve') {
    const v = $('#vAt').value, d = new Date(v);
    if (!v || isNaN(d)) return C.toast('<b>Вкажіть дату і час.</b>');
    if (d < Date.now() - 5 * 60000 && !confirm('Цей час уже минув. Опублікувати при найближчій перевірці (до 10 хв)?')) return;
    return act(x.id, 'approve', { at: d.toISOString(), ...edits });
  }
  if (op === 'edit') return act(x.id, 'edit', edits);
  if (op === 'now') { if (!confirm('Опублікувати «' + x.title + '» в Instagram зараз?')) return; return act(x.id, 'now', edits); }
  if (op === 'changes') { const c = $('#vComment').value.trim(); if (!c) { $('#vComment').focus(); return; } return act(x.id, 'changes', { comment: c, ...edits }); }
  if (op === 'skip' && !confirm('Не публікувати «' + x.title + '»? Її можна буде повернути.')) return;
  act(x.id, op, {});
}
function copyChanges() {
  const list = byStatus('changes');
  const txt = 'Правки до контенту Stackup (' + new Date().toLocaleDateString('uk-UA') + '):\n\n' + list.map(x => '• ' + x.title + ' [' + x.id + ']\n  ' + x.st.comment).join('\n\n');
  navigator.clipboard && navigator.clipboard.writeText(txt).then(() => C.toast('<span class="mono">СКОПІЙОВАНО</span> <b>Встав це в чат зі мною, і я все виправлю.</b>', 5000));
}

/* ---------- матеріали ---------- */
async function renderLibrary() {
  const el = $('#secLibrary');
  if (!library) {
    el.innerHTML = head('Матеріали', 'ЗАВАНТАЖУЄМО…');
    try { library = await fetchJson(BASE + 'library.json'); } catch (e) { el.innerHTML = head('Матеріали', '') + '<p class="empty big">Не вдалося завантажити матеріали.</p>'; return; }
    if (sec !== 'library') return;
    renderSubnav();
  }
  // бриф, ціни й портфоліо (pin: true у library.json) — нагорі й виділені: це те, що надсилаємо клієнтам
  const all = library.groups || [], g = [...all.filter(x => x.pin), ...all.filter(x => !x.pin)];
  el.innerHTML = head('Матеріали', 'УСЕ, ЩО МИ СТВОРИЛИ ДЛЯ STACKUP') +
    `<nav class="lib-nav">${g.map(x => `<a href="#lib-${esc(x.id)}" data-libjump="${esc(x.id)}"${x.pin ? ' class="pin"' : ''}>${x.pin ? '★ ' : ''}${esc(x.title)} <sup>${x.items.length}</sup></a>`).join('')}</nav>` +
    g.map(x => `<section class="lib-g${x.pin ? ' pin' : ''}${libOnly !== 'all' && all.some(y => y.id === libOnly) && x.id !== libOnly ? ' sn-off' : ''}" id="lib-${esc(x.id)}"><div class="panel-h"><h2>${x.pin ? '<span class="mono lib-pin">ДЛЯ КЛІЄНТІВ</span>' : ''}${esc(x.title)}</h2><span class="mono">${x.items.length}</span></div>${x.note ? `<p class="lib-note">${esc(x.note)}</p>` : ''}
      <div class="lib-grid g-${esc(x.id)}">${x.items.map((f, k) => f.type === 'link'
        ? `<a class="lib-link" href="${esc(link(f.link))}" target="_blank" rel="noopener"><b>${esc(f.name)}</b><span class="mono">${esc(location.origin + link(f.link))}</span><button type="button" class="link mono" data-copylink="${esc(link(f.link))}">КОПІЮВАТИ</button></a>`
        : f.type === 'pdf'
          ? `<a class="lib-item pdf" href="${esc(path(f.file))}" target="_blank" rel="noopener"><span class="lib-img"><img src="${esc(path(f.thumb))}" alt="" loading="lazy"></span><b>${esc(f.name)}</b><span class="mono">PDF · ВІДКРИТИ</span></a>`
          : `<button type="button" class="lib-item" data-lib="${esc(x.id)}" data-k="${k}"><span class="lib-img${['png'].includes(f.type) ? ' check' : ''}"><img src="${esc(path(f.thumb || f.file))}" alt="" loading="lazy"></span><b>${esc(f.name)}</b></button>`).join('')}</div></section>`).join('');
}
function openLib(gid, k) {
  const g = (library.groups || []).find(x => x.id === gid); if (!g) return;
  const f = g.items[k]; if (!f) return;
  $('#viewer').innerHTML = `<div class="v-in lib-v" role="dialog" aria-modal="true" aria-label="${esc(f.name)}">
    <div class="v-stage"><div class="v-frame${f.type === 'png' ? ' check' : ''}"><img src="${esc(path(f.file))}" alt="${esc(f.name)}">
    <button type="button" class="v-arrow l" data-libgo="${k - 1}" data-libg="${esc(gid)}"${k > 0 ? '' : ' disabled'} aria-label="Назад">‹</button><button type="button" class="v-arrow r" data-libgo="${k + 1}" data-libg="${esc(gid)}"${k < g.items.length - 1 ? '' : ' disabled'} aria-label="Далі">›</button></div></div>
    <div class="v-side"><div class="v-nav"><span class="mono">${k + 1} / ${g.items.length}</span><span></span><button type="button" class="icon-btn" id="vClose" aria-label="Закрити">×</button></div>
    <span class="mono">${esc(g.title.toUpperCase())}</span><h2>${esc(f.name)}</h2>
    <div class="v-acts"><a class="button primary" href="${esc(path(f.file))}" download="${esc(f.name)}"><b>Завантажити</b><span>↓</span></a><a class="button ghost" href="${esc(path(f.file))}" target="_blank" rel="noopener"><b>Відкрити окремо</b><span>↗︎</span></a></div></div></div>`;
  open = null; $('#viewer').hidden = false; document.documentElement.classList.add('noscroll'); requestAnimationFrame(() => $('#viewer').classList.add('in'));
}

/* ---------- налаштування ---------- */
/* ---------- Кодові слова: що людина отримує і що одразу відповідає бот ---------- */
let cw = null, cwLoading = false;
const CW_DEMO = { on: false, words: [
  { word: 'АУДИТ', gives: 'Безкоштовний міні-аудит сайту: 5 пунктів за 48 годин. Максимум 5 на тиждень.', reply: 'Привіт! Надішліть посилання на сайт, і за 48 годин ми надішлемо розбір 5 пунктів. Безкоштовно.', next: 'Чекай посилання → розбір за 48 год → запропонуй дзвінок 15 хв.' },
  { word: 'ФОНД', gives: 'Фондам: безкоштовний розбір сторінки донатів. Один фонд на тиждень.', reply: 'Привіт! Надішліть посилання на сайт або сторінку донатів і назву фонду. Розбір 5 пунктів прийде за 48 годин.', next: 'Перевір фонд → черга (1 на тиждень) → розбір за 48 год.' }] };
function loadCw() {
  if (cw || cwLoading) return; cwLoading = true;
  (C.demo ? Promise.resolve({ codewords: store.get('stackup-demo-cw', CW_DEMO) }) : C.call({ action: 'codewords' }))
    .then(r => { cw = r.codewords; if (sec === 'settings') renderSettings(); }).catch(() => {}).finally(() => { cwLoading = false; });
}
function cwPanel() {
  loadCw();
  if (!cw) return '<section class="panel cw-panel"><div class="panel-h"><h2>Кодові слова</h2></div><p class="lib-note">Завантажую…</p></section>';
  return `<section class="panel cw-panel"><div class="panel-h"><h2>Кодові слова і бот</h2><button type="button" class="pill ${cw.on ? 'mint' : 'line'} cw-on" data-cwon aria-pressed="${cw.on}">${cw.on ? 'БОТ ВІДПОВІДАЄ' : 'БОТ ВИМКНЕНО'}</button></div>
    <p class="lib-note">Людина пише слово з посту (наприклад «ФОНД») у Direct або Telegram-боту. Бот <b>одразу</b> відповідає текстом нижче, один раз на людину, а тобі в Telegram приходить сповіщення з наступним кроком. Розмова з’являється в «Чатах».</p>
    ${cw.words.map((w, k) => `<div class="cw-item" data-cwi="${k}">
      <div class="cw-top"><input type="text" class="cw-word" data-cwf="word" value="${esc(w.word)}" maxlength="30" aria-label="Слово"><button type="button" class="link mono" data-cwdel="${k}">ВИДАЛИТИ</button></div>
      <label class="v-label mono">ЩО ЛЮДИНА ОТРИМУЄ</label><textarea rows="2" data-cwf="gives" maxlength="400">${esc(w.gives)}</textarea>
      <label class="v-label mono">БОТ ВІДПОВІДАЄ</label><textarea rows="5" data-cwf="reply" maxlength="1000">${esc(w.reply)}</textarea>
      <label class="v-label mono">ТВІЙ НАСТУПНИЙ КРОК</label><textarea rows="2" data-cwf="next" maxlength="300">${esc(w.next)}</textarea></div>`).join('')}
    <div class="set-acts"><button type="button" class="button primary sm" data-cwsave><b>Зберегти</b><span>✓</span></button><button type="button" class="button ghost sm" data-cwadd><b>Додати слово</b><span>＋</span></button></div></section>`;
}
function cwRead() {
  return { on: cw.on, words: [...document.querySelectorAll('.cw-item')].map(el => { const o = {}; el.querySelectorAll('[data-cwf]').forEach(f => { o[f.dataset.cwf] = f.value.trim(); }); o.word = (o.word || '').toUpperCase(); return o; }) };
}
async function cwSave(next) {
  const c = next || cwRead();
  try {
    if (C.demo) { store.set('stackup-demo-cw', c); cw = c; } else cw = (await C.call({ action: 'codewordsSave', codewords: c })).codewords;
    renderSettings(); C.toast('<span class="mono">ЗБЕРЕЖЕНО</span> <b>' + (cw.on ? 'Бот відповідає на кодові слова.' : 'Тексти збережено. Бот поки вимкнений.') + '</b>');
  } catch (e) { C.toast('<b>Не вдалося зберегти. Спробуй ще раз.</b>'); }
}
/* ---------- безпека: входи, пристрої, резервні копії ---------- */
let secSt = null, secLoading = false, secBusy = false;
const SEC_EV = { login: ['Вхід', 'mint'], 'bad-code': ['Неправильний код', 'peach'], 'bad-otp': ['Неправильний код з листа', 'peach'], locked: ['Вхід заблоковано', 'err'], 'logout-all': ['Вихід на всіх пристроях', 'line'], 'code-set': ['Код змінено', 'line'], unlock: ['Розблоковано вручну', 'line'], backup: ['Резервна копія', 'line'] };
function loadSec(force) {
  if ((secSt && !force) || secLoading) return; secLoading = true;
  (C.demo ? Promise.resolve({ security: { backupAt: Date.now() - 2 * 864e5, backupEveryDays: 7, backupKeep: 12, sessions: 1, trusted: [{ ua: 'iPhone · Safari', at: '2026-12-01 10:00:00', exp: Date.now() + 20 * 864e5 }], twoFactor: true, lockedUntil: 0, events: [{ at: '2026-12-12 09:10:00', event: 'login', detail: '2FA ✓ · Mac · Chrome' }] } }) : C.call({ action: 'security' }))
    .then(r => { secSt = r.security; if (sec === 'settings') renderSettings(); }).catch(() => {}).finally(() => { secLoading = false; });
}
function secPanel() {
  loadSec();
  if (!secSt) return '<section class="panel sec-panel"><div class="panel-h"><h2>Безпека</h2></div><p class="lib-note">Завантажую…</p></section>';
  const s = secSt, old = !s.backupAt || Date.now() - s.backupAt > (s.backupEveryDays + 1) * 864e5;
  return `<section class="panel sec-panel"><div class="panel-h"><h2>Безпека</h2>${s.lockedUntil ? '<span class="pill err">ВХІД ЗАБЛОКОВАНО</span>' : s.twoFactor ? '<span class="pill mint">ЗАХИЩЕНО</span>' : '<span class="pill peach">2FA ВИМКНЕНО</span>'}</div>
    <p class="lib-note">Вхід = твій код + одноразовий код з пошти. Після 5 помилок вхід блокується для всіх, крім твоїх довірених пристроїв (з ними пускає й під час блокування, якщо код правильний).</p>
    <dl class="kv"><dt>Резервна копія</dt><dd>${s.backupAt ? esc(when(new Date(s.backupAt))) : 'ще не було'}${old ? ' <span class="pill peach">ПОТРІБНА</span>' : ''}<br><span class="mono" style="font-size:11px;color:var(--muted)">САМА РАЗ НА ${s.backupEveryDays} ДН · ОСТАННІ ${s.backupKeep} · GOOGLE DRIVE → «STACKUP — РЕЗЕРВНІ КОПІЇ»</span></dd>
      <dt>Відкриті входи</dt><dd>${s.sessions}</dd>
      <dt>Довірені пристрої</dt><dd>${s.trusted.length ? s.trusted.map(x => `${esc(x.ua || 'пристрій')} <span class="mono" style="font-size:11px;color:var(--muted)">ДО ${esc(fmt(x.exp, { day: 'numeric', month: 'short' }).toUpperCase())}</span>`).join('<br>') : 'немає'}</dd>
      ${s.lockedUntil ? `<dt>Блокування</dt><dd>до ${esc(when(new Date(s.lockedUntil)))}</dd>` : ''}</dl>
    ${s.events.length ? `<p class="v-label mono">ОСТАННІ ПОДІЇ</p><ul class="sec-ev">${s.events.map(e => { const m = SEC_EV[e.event] || [e.event, 'line']; return `<li><span class="pill ${m[1]}">${esc(m[0])}</span> <span class="mono">${esc(/T/.test(e.at) ? when(e.at) : String(e.at).slice(0, 16))}</span> <em>${esc(e.detail)}</em></li>`; }).join('')}</ul>` : ''}
    <div class="set-acts"><button type="button" class="button ghost sm" data-secbackup${secBusy ? ' disabled' : ''}><b>${secBusy ? 'Копіюю…' : 'Зробити копію зараз'}</b><span>⧉</span></button><button type="button" class="button ghost sm" data-proxy="logoutAllBtn"><b>Вийти на всіх пристроях</b><span>⏻</span></button></div>
    <p class="lib-note">Якщо бачиш вхід або неправильні коди, яких ти не робила: натисни «Вийти на всіх пристроях» і напиши мені, змінимо код.</p></section>`;
}
async function secBackup() {
  if (secBusy) return; secBusy = true; renderSettings();
  try {
    if (C.demo) secSt = { ...secSt, backupAt: Date.now() }; else secSt = (await C.call({ action: 'backupNow' })).security;
    C.toast('<span class="mono">ГОТОВО</span> <b>Копію збережено на Google Drive.</b>');
  } catch (e) { C.toast('<b>Не вдалося зробити копію: ' + esc(e.message) + '</b>'); }
  secBusy = false; renderSettings();
}
function renderSettings() {
  if (cw && document.querySelector('.cw-item')) { const on = cw.on; cw = cwRead(); cw.on = on; } // не губити набране при автооновленні
  const exp = ig.tokenExp ? new Date(ig.tokenExp) : null;
  $('#secSettings').innerHTML = head('Налаштування', '') + `<nav class="more-nav">${[['projects', '◆', 'Проєкти', 'Поточні роботи і матеріали'], ['tasks', '☐', 'Задачі', 'Що зробити і коли'], ['strategy', '◎', 'Стратегія', 'Тренди, ринок, клієнти'], ['learn', '✎', 'Навчання', 'Урок щодня'], ['mail', '✉', 'Розсилки', 'Листи клієнтам'], ['library', '❒', 'Матеріали', 'Бренд, логотипи, фото']].map(([k, i, l, d]) => `<button type="button" ${k === 'learn' ? 'data-sec="strategy" data-stab="learn"' : `data-sec="${k}"`}><span>${i}</span><b>${l}</b><small>${d}</small></button>`).join('')}</nav><div class="set-grid">
    <section class="panel"><div class="panel-h"><h2>Claude в адмінці</h2>${ai.connected ? '<span class="pill mint">ПІДКЛЮЧЕНО</span>' : C.demo ? '<span class="pill line">ДЕМО</span>' : '<span class="pill peach">ПОТРІБЕН КЛЮЧ</span>'}</div>
      <p class="lib-note">Аналіз заявок, чернетки відповідей і нагадувань. Claude нічого не надсилає сам: чернетка з’являється в полі листа, а надсилаєш ти після підтвердження.</p>
      ${ai.connected ? '' : `<ol class="steps"><li>Зайди на console.anthropic.com, увійди і поповни баланс (вистачить $5–10 на місяці).</li><li>API keys → Create key, скопіюй ключ (починається з sk-ant-).</li><li>Google Apps Script → Project Settings → Script properties: <code>ANTHROPIC_KEY</code> = ключ.</li><li>Онови сторінку. Ключ не потрапляє в адмінку і в браузер.</li></ol>`}</section>
    ${cwPanel()}
    <section class="panel"><div class="panel-h"><h2>Claude малює варіанти постів</h2>${github.connected ? '<span class="pill mint">ПІДКЛЮЧЕНО</span>' : C.demo ? '<span class="pill line">ДЕМО</span>' : '<span class="pill peach">ПОТРІБЕН КЛЮЧ</span>'}</div>
      <p class="lib-note">Кнопка «Переробити візуал» передає запит Claude через репозиторій сайту. Щогодини з 9:00 до 22:00 Claude малює варіанти, і вони з’являються в пості для вибору.</p>
      ${github.connected ? '' : `<ol class="steps"><li>GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token.</li><li>Repository access: лише <code>Stackup</code>. Permissions → Contents: <b>Read and write</b>. Більше нічого.</li><li>Google Apps Script → Script properties: <code>GH_TOKEN</code> = токен. Запусти <code>connectGitHub</code> для перевірки.</li><li>Без ключа запит теж зберігається: адмінка скопіює його, і ти надішлеш мені в чат.</li></ol>`}</section>
    <section class="panel"><div class="panel-h"><h2>Пошта і нагадування</h2></div>
      <p class="lib-note">Листи клієнтам ідуть з твоєї Gmail лише після кнопки «Підтверджую, надіслати». Кожен лист записується в аркуш «Листування».</p>
      <p class="lib-note">Щоранку о 9:00 у Telegram приходить дайджест: що сьогодні виходить, що чекає затвердження, задачі, нові заявки, свята тижня. У понеділок нагадування про розбір стратегії.</p></section>
    <section class="panel"><div class="panel-h"><h2>Instagram</h2>${ig.connected ? '<span class="pill mint">ПІДКЛЮЧЕНО</span>' : '<span class="pill peach">НЕ ПІДКЛЮЧЕНО</span>'}</div>
      ${ig.connected ? `<dl class="kv"><dt>Акаунт</dt><dd>@${esc(ig.username)}</dd><dt>Ключ доступу</dt><dd>оновлюється сам${exp ? ', зараз діє до ' + esc(fmt(exp, { day: 'numeric', month: 'long' })) : ''}</dd><dt>Планувальник</dt><dd>${ig.lastTick ? 'остання перевірка ' + esc(when(new Date(ig.lastTick))) : 'ще не запускався'}</dd></dl>
      <p class="lib-note">Затверджені пости, каруселі, сторіс і рілс публікуються самі в указаний час (перевірка кожні 10 хвилин). Про кожну публікацію приходить повідомлення в Telegram.</p>`
      : `<p class="lib-note">Щоб пости публікувалися самі, потрібен ключ доступу від Meta. Це роблять один раз, приблизно 10 хвилин. Я надішлю покрокову інструкцію в чат.</p>
      <ol class="steps"><li>Instagram Stackup має бути професійним акаунтом (Бізнес або Автор).</li><li>На developers.facebook.com створюємо застосунок з продуктом «Instagram» і отримуємо ключ.</li><li>У Google Apps Script додаємо властивість <code>IG_TOKEN</code> і запускаємо <code>connectInstagram</code>.</li></ol>
      <p class="lib-note">${ig.scheduler ? 'Планувальник уже працює: остання перевірка ' + esc(when(new Date(ig.lastTick))) + '.' : 'Ще потрібно один раз запустити <code>setupContent</code> у Google Apps Script.'}</p>`}
    </section>
    <section class="panel"><div class="panel-h"><h2>Посилання для клієнтів</h2></div>
      <button type="button" class="lib-link" data-copylink="/brief.html?mode=has"><b>Клієнт має ТЗ</b><span class="mono">КОПІЮВАТИ ПОСИЛАННЯ</span></button>
      <button type="button" class="lib-link" data-copylink="/brief.html?mode=none"><b>Створити ТЗ з нами</b><span class="mono">КОПІЮВАТИ ПОСИЛАННЯ</span></button></section>
    <section class="panel"><div class="panel-h"><h2>Як працює контент</h2></div>
      <ol class="steps"><li>Я готую пости, каруселі, сторіс і рілс та пропоную дату.</li><li>Вони з’являються в «На затвердженні», а в Telegram приходить сповіщення.</li><li>Ти затверджуєш (можна змінити підпис і час) або повертаєш на правки з коментарем.</li><li>Затверджене публікується саме. Правки копіюєш кнопкою і надсилаєш мені в чат.</li></ol></section>
    ${secPanel()}
    <section class="panel"><div class="panel-h"><h2>Акаунт</h2></div>
      <div class="set-acts"><button type="button" class="button ghost" data-proxy="bellBtn"><b>Сповіщення на цьому пристрої</b><span>🔔</span></button>
      <button type="button" class="button ghost" data-proxy="logoutBtn"><b>Вийти</b><span>→</span></button></div></section>
  </div>`;
}

/* ---------- задачі ---------- */
const PRIO = { urgent: ['Терміново', 'err'], high: ['Високий', 'peach'], normal: ['Звичайний', 'blue'], low: ['Низький', 'line'] };
// напрями задач: соцмережі, заявки, розвиток, інше (старі задачі без напряму розкладаємо за змістом)
const AREA = { social: ['Соцмережі', '◎', 'lav', 'Instagram, пости, сторіс, Direct'], leads: ['Заявки й клієнти', '▦', 'peach', 'Відповіді, КП, брифи, дзвінки'], growth: ['Розвиток', '↗', 'mint', 'Сайт, ціни, процеси, навчання'], other: ['Інше', '•', 'line', 'Усе, що не підходить вище'] };
const AREA_RX = { social: /instagram|інстаграм|пост|сторіс|рілс|\breels?\b|карусел|хайлайт|соцмереж|direct|директ|tiktok|threads|допис|підпис|контент/i, leads: /заявк|клієнт|(^|[\s(])кп([\s,.)]|$)|комерційн|бриф|дзвін|лід|відповісти|договір|рахун|оплат|аудит/i };
function areaOf(t) {
  if (AREA[t.area]) return t.area;
  if (t.lead) return 'leads';
  const s = (t.title || '') + ' ' + (t.note || '');
  if (/урок|навчан/i.test(s)) return 'growth';
  return AREA_RX.leads.test(t.title || '') ? 'leads' : AREA_RX.social.test(s) ? 'social' : AREA_RX.leads.test(s) ? 'leads' : 'growth';
}
let tarea = store.get('stackup-hub-tarea', 'all');
const today = () => localInput(new Date().toISOString()).slice(0, 10);
const openTasks = () => tasks.filter(t => t.status !== 'done');
const hotTasks = () => openTasks().filter(t => t.priority === 'urgent' || (t.due && t.due <= today()));
const prioRank = t => Object.keys(PRIO).indexOf(t.priority);
const sortTasks = l => l.slice().sort((a, b) => prioRank(a) - prioRank(b) || (a.due || '9') .localeCompare(b.due || '9') || String(a.created).localeCompare(String(b.created)));
let tfilter = store.get('stackup-hub-tfilter', 'open'), tedit = null, taskBusy = false;
function demoTasks() {
  const d = n => localInput(new Date(Date.now() + n * DAY).toISOString()).slice(0, 10), c = new Date().toISOString();
  return [
    { id: 'tdemo01', title: 'Відповісти Coffee Lab на бриф', priority: 'urgent', status: 'open', due: d(0), lead: '261101-A7F2', note: 'Уточнити, чи потрібен онлайн-магазин.', created: c },
    { id: 'tdemo02', title: 'Затвердити перші 3 каруселі для Instagram', priority: 'high', status: 'open', due: d(1), lead: '', note: '', created: c },
    { id: 'tdemo03', title: 'Надіслати КП Savchuk Dental', priority: 'high', status: 'open', due: d(2), lead: '261029-W2HC', note: '', created: c },
    { id: 'tdemo04', title: 'Урок 1: хто мій клієнт', priority: 'normal', status: 'open', due: d(3), lead: '', note: 'Розділ «Стратегія» → Навчання', created: c },
    { id: 'tdemo05', title: 'Оновити кейс Reelly на сайті', priority: 'low', status: 'open', due: '', lead: '', note: '', created: c }
  ];
}
async function saveTask(t) {
  if (taskBusy) return; taskBusy = true;
  try {
    let item;
    if (C.demo) { item = { ...t, id: t.id || 'tdemo' + Date.now().toString(36), created: t.created || new Date().toISOString(), updated: new Date().toISOString() }; }
    else item = (await C.call({ action: 'taskSave', ...t })).item;
    const i = tasks.findIndex(x => x.id === item.id);
    if (i >= 0) tasks[i] = item; else tasks.push(item);
    if (C.demo) store.set('stackup-demo-tasks', tasks);
    renderAll(); return item;
  } catch (e) { C.toast('<span class="mono">ПОМИЛКА</span> <b>Не вдалося зберегти задачу.</b>', 5000); }
  finally { taskBusy = false; }
}
async function deleteTask(id) {
  try {
    if (!C.demo) await C.call({ action: 'taskDelete', id });
    tasks = tasks.filter(x => x.id !== id); if (C.demo) store.set('stackup-demo-tasks', tasks);
    if (tedit === id) tedit = null; renderAll();
  } catch (e) { C.toast('<span class="mono">ПОМИЛКА</span> <b>Не вдалося видалити.</b>'); }
}
const leadName = id => { const l = C.leads().find(x => x.id === id); return l ? l.company || l.name : ''; };
function dueChip(t) {
  if (!t.due) return '';
  const late = t.status !== 'done' && t.due < today(), now = t.due === today();
  return `<span class="due mono${late ? ' late' : now ? ' now' : ''}">${late ? 'ПРОСТРОЧЕНО · ' : now ? 'СЬОГОДНІ · ' : ''}${esc(fmt(t.due + 'T12:00:00', { day: 'numeric', month: 'short' }).toUpperCase())}</span>`;
}
function taskRow(t, compact) {
  const [pl, pt] = PRIO[t.priority] || PRIO.normal;
  return `<li class="task p-${esc(t.priority)}${t.status === 'done' ? ' done' : ''}">
    <button type="button" class="tk-check" data-tdone="${esc(t.id)}" aria-label="${t.status === 'done' ? 'Повернути в роботу' : 'Позначити виконаною'}" aria-pressed="${t.status === 'done'}">${t.status === 'done' ? '✓' : ''}</button>
    <div class="tk-body"><b>${esc(t.title)}</b>
      <span class="tk-meta">${compact ? `<span class="tk-area mono">${AREA[areaOf(t)][1]} ${esc(AREA[areaOf(t)][0].toUpperCase())}</span>` : ''}<span class="pill ${pt}">${esc(pl)}</span>${dueChip(t)}${trSrcDate(t) ? `<button type="button" class="link mono tk-src" data-trday="${esc(trSrcDate(t))}" title="Відкрити тренд дня">✺ ТРЕНД ${esc(fmt(trSrcDate(t) + 'T12:00:00', { day: 'numeric', month: 'short' }).toUpperCase())}</button>` : ''}${t.lead && leadName(t.lead) ? `<button type="button" class="link mono" data-lead="${esc(t.lead)}">↗ ${esc(leadName(t.lead).toUpperCase())}</button>` : ''}</span>
      ${!compact && t.note ? `<small>${esc(t.note)}</small>` : ''}</div>
    ${compact ? '' : `<div class="tk-acts"><button type="button" class="link mono" data-tedit="${esc(t.id)}">ЗМІНИТИ</button><button type="button" class="link mono" data-tdel="${esc(t.id)}">ВИДАЛИТИ</button></div>`}
  </li>`;
}
function taskForm() {
  const t = tasks.find(x => x.id === tedit) || { priority: 'normal', area: AREA[tarea] ? tarea : 'growth' };
  const ta = tedit ? areaOf(t) : t.area;
  const L = C.leads().filter(x => x.status !== 'archive');
  return `<form class="panel tk-form" id="taskForm"><div class="panel-h"><h2>${tedit ? 'Змінити задачу' : 'Нова задача'}</h2>${tedit ? '<button type="button" class="link mono" id="tCancel">СКАСУВАТИ</button>' : ''}</div>
    <input type="text" id="tTitle" maxlength="200" placeholder="Що зробити? Наприклад: надіслати КП Coffee Lab" value="${esc(t.title || '')}" required>
    <div class="tk-prio" role="radiogroup" aria-label="Пріоритет">${Object.entries(PRIO).map(([k, [l, tone]]) => `<label class="pr-${tone}"><input type="radio" name="tPrio" value="${k}"${(t.priority || 'normal') === k ? ' checked' : ''}><span>${l}</span></label>`).join('')}</div>
    <div class="tk-areas" role="radiogroup" aria-label="Напрям">${Object.entries(AREA).map(([k, [l, i]]) => `<label><input type="radio" name="tArea" value="${k}"${ta === k ? ' checked' : ''}><span><i>${i}</i>${esc(l)}</span></label>`).join('')}</div>
    <div class="tk-row"><label class="v-label mono">ТЕРМІН<input type="date" id="tDue" value="${esc(t.due || '')}"></label>
      <label class="v-label mono">ЗАЯВКА<select id="tLead"><option value="">Без заявки</option>${L.map(l => `<option value="${esc(l.id)}"${t.lead === l.id ? ' selected' : ''}>${esc(l.company || l.name)}</option>`).join('')}</select></label></div>
    <textarea id="tNote" rows="2" maxlength="2000" placeholder="Нотатка (не обов’язково)">${esc(t.note || '')}</textarea>
    <button type="submit" class="button primary"><b>${tedit ? 'Зберегти' : 'Додати задачу'}</b><span>＋</span></button></form>`;
}
function renderTasks() {
  const all = sortTasks(tasks), open = all.filter(t => t.status !== 'done');
  const base = { open, today: open.filter(t => t.priority === 'urgent' || (t.due && t.due <= today())), done: all.filter(t => t.status === 'done').reverse(), all }[tfilter] || open;
  const list = AREA[tarea] ? base.filter(t => areaOf(t) === tarea) : base;
  const F = [['open', 'Відкриті', open.length], ['today', 'На сьогодні', hotTasks().length], ['done', 'Виконані', all.length - open.length], ['all', 'Усі', all.length]];
  const A = [['all', 'Усі напрями', open.length]].concat(Object.entries(AREA).map(([k, [l]]) => [k, l, open.filter(t => areaOf(t) === k).length]));
  const ul = l => `<ul class="tasks">${l.map(t => taskRow(t)).join('')}</ul>`;
  let body;
  if (!tasksLoaded && !C.demo) body = '<p class="empty big">Задачі ще не підключено. Запусти <code>setupContent</code> у Google Apps Script після оновлення коду.</p>';
  else if (!list.length) body = `<p class="empty big">${tfilter === 'done' ? 'Виконаних поки немає.' : AREA[tarea] ? 'У цьому напрямі відкритих задач немає.' : 'Усе зроблено. Додай нову задачу праворуч.'}</p>`;
  else if (AREA[tarea]) body = (tfilter === 'done' || tfilter === 'all' ? [['', list]] : Object.keys(PRIO).map(k => [k, list.filter(t => t.priority === k)]).filter(g => g[1].length))
    .map(([k, l]) => `${k ? `<h3 class="sub-h tk-h"><i class="pill ${PRIO[k][1]}"></i>${PRIO[k][0]} · ${l.length}</h3>` : ''}${ul(l)}`).join('');
  else body = Object.entries(AREA).map(([k, [l, i, tone, hint]]) => { const g = list.filter(t => areaOf(t) === k); if (!g.length) return ''; const hot = g.filter(t => t.status !== 'done' && (t.priority === 'urgent' || (t.due && t.due <= today()))).length;
    return `<section class="tk-area-g a-${k}"><div class="tk-ah"><span class="tk-ai ${tone}">${i}</span><div><h3>${esc(l)}</h3><small>${esc(hint)}</small></div><span class="mono">${g.length}${hot ? ` · <b>${hot} НА СЬОГОДНІ</b>` : ''}</span><button type="button" class="link mono" data-tarea="${k}">ЛИШЕ ЦЕ →</button></div>${ul(g)}</section>`; }).join('');
  $('#secTasks').innerHTML = head('Задачі', `${open.length} ВІДКРИТИХ · ${hotTasks().length} НА СЬОГОДНІ`) +
    `<div class="tk-wrap"><div><div class="ctabs" role="tablist">${F.map(([k, l, n]) => `<button type="button" role="tab" data-tfilter="${k}" aria-selected="${tfilter === k}">${l} <sup>${n}</sup></button>`).join('')}</div>
    <div class="ctabs tk-achips" role="tablist" aria-label="Напрями">${A.map(([k, l, n]) => `<button type="button" role="tab" data-tarea="${k}" aria-selected="${tarea === k}">${AREA[k] ? `<i>${AREA[k][1]}</i>` : ''}${esc(l)} <sup>${n}</sup></button>`).join('')}</div>
    ${body}</div>
    ${taskForm()}</div>`;
}

/* ---------- розсилки: див. mail.js (кампанії, аудиторії, хто вже отримав) ---------- */
const validEmail = e => /^[^\s@<>"'(),;:\\]+@[^\s@<>"'(),;:\\]+\.[a-z]{2,}$/i.test(String(e || '').trim());
function renderMail() { if (window.StackupMail) window.StackupMail.render(); }

/* ---------- стратегія ---------- */
const STABS = [['trends', 'Тренди дня'], ['free', 'Маркетинг 0 $'], ['clients', 'Пошук клієнтів'], ['week', 'Стратегія тижня'], ['market', 'Ринок і конкуренти'], ['learn', 'Академія'], ['basics', 'Базові уроки'], ['dates', 'Свята і можливості']];
let stab = store.get('stackup-hub-stab', 'trends');
const learnDone = () => store.get('stackup-learn-done', {});
const text = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
const ul = l => (l || []).length ? `<ul class="bul">${l.map(x => `<li>${text(x)}</li>`).join('')}</ul>` : '';
const EVKIND = { holiday: ['Свято', 'peach'], sale: ['Знижки', 'rose'], opportunity: ['Можливість', 'mint'], industry: ['Індустрія', 'blue'], content: ['Контент', 'lav'] };
function upcoming(days) { const t0 = new Date(today() + 'T00:00:00').getTime(); return ((cal && cal.events) || []).filter(e => { const t = new Date(e.date + 'T12:00:00').getTime(); return t >= t0 && t - t0 < days * DAY; }).sort((a, b) => a.date.localeCompare(b.date)); }
function evRow(e) { const [l, t] = EVKIND[e.kind] || EVKIND.holiday; return `<li class="ev"><span class="ev-d"><b>${esc(e.date.slice(8, 10))}</b><span class="mono">${esc(fmt(e.date + 'T12:00:00', { month: 'short' }).toUpperCase())}</span></span><div><span class="pill ${t}">${l}</span><b>${esc(e.title)}</b>${e.idea ? `<p>${text(e.idea)}</p>` : ''}${e.prep ? `<small class="mono">ГОТУВАТИ: ${esc(e.prep)}</small>` : ''}${evExamples(e)}</div></li>`; }
// готові приклади сторіс/постів до події (id з manifest.json), клік відкриває перегляд і затвердження
function evExamples(e) {
  const l = (e.example || []).map(id => manifest.items.find(x => x.id === id)).filter(Boolean);
  return l.length ? `<div class="ev-ex"><span class="mono">ГОТОВИЙ ПРИКЛАД</span><div>${l.map(x => `<button type="button" data-item="${esc(x.id)}" title="${esc(x.title)}"><img src="${esc(thumbOf(x))}" alt="" loading="lazy"><span>${esc(KIND[x.kind] || '')}${(x.media || []).length > 1 ? ' · ' + x.media.length : ''}</span></button>`).join('')}</div></div>` : '';
}
const trKey = (d, k, j) => d.date + ':' + k + ':' + j;
/* ---------- тренди: один день за раз, календар і список назв, автозадачі ---------- */
let trDay = '', trMonth = '', trImportOff = false;
const trDays = () => ((insights && insights.trends) || []).filter(d => d && /^\d{4}-\d{2}-\d{2}$/.test(d.date));
const trSeen = () => store.get('stackup-tr-seen', {});
const trSrc = (d, k) => 'tr-' + d.date.replace(/-/g, '') + '-' + k;
const trSrcDate = t => { const m = /^tr-(\d{4})(\d{2})(\d{2})-\d+$/.exec(t.src || ''); return m ? m[1] + '-' + m[2] + '-' + m[3] : ''; };
const trTaskOf = (d, k) => tasks.find(t => t.src === trSrc(d, k));
function trDue(d, t) { const x = new Date(d.date + 'T12:00:00'); x.setDate(x.getDate() + Math.max(0, Math.min(30, parseInt(t.days, 10) || 2))); return localInput(x.toISOString()).slice(0, 10); }
function trTaskData(d, k) { const t = d.tasks[k]; return { src: trSrc(d, k), title: String(t.title || '').replace(/\*\*/g, '').slice(0, 200), area: AREA[t.area] ? t.area : 'growth', priority: PRIO[t.priority] ? t.priority : 'normal', due: trDue(d, t), note: ('Тренд дня ' + d.date.slice(8, 10) + '.' + d.date.slice(5, 7) + ': ' + String(t.why || d.title || '')).replace(/\*\*/g, '').slice(0, 2000) }; }
function curTrend() { const l = trDays(); return l.find(d => d.date === trDay) || l[0]; }
// нові задачі з трендів останніх 7 днів створюються самі; сервер пам’ятає, що вже створював (видалені не повертаються)
async function autoTrendTasks() {
  if (trImportOff || !tasksLoaded) return;
  const min = localInput(new Date(Date.now() - 7 * DAY).toISOString()).slice(0, 10), asked = store.get('stackup-tr-asked', {});
  const list = []; trDays().filter(d => d.date >= min && Array.isArray(d.tasks)).forEach(d => d.tasks.forEach((t, k) => { if (t && t.title && !trTaskOf(d, k) && !asked[trSrc(d, k)]) list.push(trTaskData(d, k)); }));
  if (!list.length) return;
  try {
    let made;
    if (C.demo) { const c = new Date().toISOString(); made = list.map((x, i) => ({ ...x, id: 'tdemo' + Date.now().toString(36) + i, status: 'open', lead: '', created: c, updated: c })); }
    else made = (await C.call({ action: 'taskImport', items: list })).items || [];
    made.forEach(x => { if (!tasks.some(t => t.id === x.id)) tasks.push(x); });
    if (C.demo) store.set('stackup-demo-tasks', tasks);
    list.forEach(x => { asked[x.src] = 1; }); store.set('stackup-tr-asked', asked);
    if (made.length) { C.toast('<span class="mono">✺ ТРЕНД ДНЯ</span> <b>Нових задач: ' + made.length + '. Вони вже в розділі «Задачі».</b>', 5000); renderAll(); }
  } catch (e) { if (e.message === 'unauthorized') throw e; trImportOff = true; }
}
function trCal() {
  const l = trDays(); if (!l.length) return '';
  const by = Object.fromEntries(l.map(d => [d.date, d])), seen = trSeen(), cur = curTrend();
  const ym = trMonth || cur.date.slice(0, 7), [y, m] = ym.split('-').map(Number), first = new Date(y, m - 1, 1), n = new Date(y, m, 0).getDate(), pad = (first.getDay() + 6) % 7;
  const oldest = l[l.length - 1].date.slice(0, 7), newest = l[0].date.slice(0, 7);
  let cells = '<i></i>'.repeat(pad);
  for (let i = 1; i <= n; i++) { const ds = ym + '-' + String(i).padStart(2, '0'), d = by[ds];
    cells += d ? `<button type="button" data-trday="${ds}" aria-pressed="${ds === cur.date}" title="${esc(d.title)}"${ds === today() ? ' class="now"' : ''}>${i}${seen[ds] ? '' : '<s></s>'}</button>` : `<span${ds === today() ? ' class="now"' : ''}>${i}</span>`; }
  let lastM = '';
  return `<div class="tr-cal"><div class="tr-cal-h"><button type="button" data-trmonth="-1" aria-label="Попередній місяць"${ym <= oldest ? ' disabled' : ''}>‹</button><b>${esc(fmt(ym + '-15T12:00:00', { month: 'long' }))} ${y}</b><button type="button" data-trmonth="1" aria-label="Наступний місяць"${ym >= newest ? ' disabled' : ''}>›</button></div>
    <div class="tr-cal-g"><em>пн</em><em>вт</em><em>ср</em><em>чт</em><em>пт</em><em>сб</em><em>нд</em>${cells}</div></div>
    <ol class="tr-list">${l.map(d => `${d.date.slice(0, 7) !== lastM ? `<li class="tr-lm mono">${esc(fmt((lastM = d.date.slice(0, 7)) + '-15T12:00:00', { month: 'long' }).toUpperCase())}</li>` : ''}<li><button type="button" data-trday="${d.date}" aria-pressed="${d.date === cur.date}"><span class="mono">${esc(fmt(d.date + 'T12:00:00', { day: 'numeric', month: 'short' }).toUpperCase())}${seen[d.date] ? '' : ' · <b>НОВЕ</b>'}</span><span class="tr-lt">${esc(d.title)}</span></button></li>`).join('')}</ol>`;
}
function renderTrend() {
  const l = trDays(); if (!l.length) return '<p class="empty big">Трендів поки немає.</p>';
  const d = curTrend(), i = l.indexOf(d), newer = l[i - 1], older = l[i + 1];
  const seen = trSeen(); if (!seen[d.date]) { seen[d.date] = 1; store.set('stackup-tr-seen', seen); }
  const tk = (d.tasks || []).map((t, k) => { const x = trTaskOf(d, k), a = AREA[t.area] || AREA.growth;
    return `<li class="${x && x.status === 'done' ? 'done' : ''}"><span class="tk-ai ${a[2]}" title="${esc(a[0])}">${a[1]}</span><div><b>${text(t.title)}</b><small class="mono">${esc(a[0].toUpperCase())} · ДО ${esc(fmt(trDue(d, t) + 'T12:00:00', { day: 'numeric', month: 'short' }).toUpperCase())}</small></div>${x ? `<button type="button" class="link mono" data-sec="tasks">${x.status === 'done' ? '✓ ВИКОНАНО' : '✓ У ЗАДАЧАХ'}</button>` : `<button type="button" class="link mono" data-tradd="${d.date}:${k}">＋ ДОДАТИ</button>`}</li>`; }).join('');
  return `<details class="tr-mnav panel"><summary><span class="mono">УСІ ДНІ · ${l.length}</span><b>${esc(fmt(d.date + 'T12:00:00', { day: 'numeric', month: 'long' }))}</b><i>▾</i></summary>${trCal()}</details>
    <section class="panel tr-day${i ? '' : ' fresh'}"><div class="tr-dh"><button type="button" class="tr-arr" ${older ? `data-trday="${older.date}"` : 'disabled'} aria-label="Попередній день">‹</button><div><span class="mono">${esc(dayName(d.date + 'T12:00:00').toUpperCase())}${i ? '' : ' · НАЙСВІЖІШИЙ'}</span><h2>${esc(d.title)}</h2></div><button type="button" class="tr-arr" ${newer ? `data-trday="${newer.date}"` : 'disabled'} aria-label="Наступний день">›</button></div>
      ${d.summary ? `<p class="lib-note">${text(d.summary)}</p>` : ''}
      ${tk ? `<div class="tr-tasks"><div class="panel-h"><h3>Задачі з цього тренду</h3><span class="mono">ДОДАЮТЬСЯ САМІ</span></div><ul>${tk}</ul></div>` : ''}
      ${d.focus ? `<div class="tr-focus"><span class="mono">ГОЛОВНЕ НА СЬОГОДНІ</span><b>${text(d.focus.title)}</b>${d.focus.why ? `<p>${text(d.focus.why)}</p>` : ''}${ul(d.focus.steps)}</div>` : ''}
      <div class="tr-grid">${(d.items || []).map((t, k) => `<article class="tr"><span class="mono">${esc(t.tag || 'ТРЕНД')}</span><h3>${esc(t.title)}</h3><p>${text(t.what)}</p>${t.plus ? `<p class="tr-plus"><span class="mono">ЩО ЦЕ ДАЄ НАМ</span>${text(t.plus)}</p>` : ''}<p class="tr-use"><span class="mono">ЯК НАМ ВИКОРИСТАТИ</span>${text(t.use)}</p>${(t.actions || []).length ? `<ul class="tr-acts">${t.actions.map((a, j) => `<li><span>${text(a)}</span><button type="button" class="link mono" data-trtask="${esc(trKey(d, k, j))}" title="Додати в задачі">＋ ЗАДАЧА</button></li>`).join('')}</ul>` : ''}${t.source ? `<small class="mono">ДЖЕРЕЛО: ${esc(t.source)}</small>` : ''}</article>`).join('')}</div>
      ${d.idea ? `<div class="tr-idea"><span class="mono">ІДЕЯ ДЛЯ РОЗВИТКУ STACKUP</span><b>${text(d.idea.title)}</b>${d.idea.text ? `<p>${text(d.idea.text)}</p>` : ''}</div>` : ''}</section>`;
}
function trAction(d, k, j) { const t = (d.items || [])[k]; return t && (t.actions || [])[j]; }
function renderClients(I) {
  const c = I.clients;
  if (!c) return '<p class="empty big">План пошуку клієнтів ще готується.</p>';
  const P = c.positioning || {};
  return `<section class="panel"><div class="panel-h"><h2>Як знайти перших клієнтів</h2><span class="mono">ОНОВЛЕНО ${esc(String(c.updated || '').toUpperCase())}</span></div>${c.summary ? `<p class="lib-note">${text(c.summary)}</p>` : ''}
    ${(c.metrics || []).length ? `<div class="mk-facts">${c.metrics.map(m => `<div><b>${esc(m.target)}</b><span>${esc(m.name)}</span></div>`).join('')}</div>` : ''}</section>
    ${P.text ? `<section class="panel acid-p"><div class="panel-h"><h2>${esc(P.title || 'Наше позиціювання')}</h2></div><p class="big-quote">${text(P.text)}</p>${ul(P.proofs)}${c.aiAnswer ? `<p class="tr-use"><span class="mono">ЯКЩО КЛІЄНТ ПИТАЄ «ВИ Ж ТЕЖ РОБИТЕ ЧЕРЕЗ AI?»</span>${text(c.aiAnswer)}</p>` : ''}</section>` : ''}
    <h3 class="sub-h">Де шукаємо клієнтів</h3><div class="mk-grid">${(c.channels || []).map(ch => `<article class="panel mk"><span class="mono">${esc(['', 'ПРІОРИТЕТ 1 · ПОЧАТИ ЗАРАЗ', 'ПРІОРИТЕТ 2 · З 2-ГО ТИЖНЯ', 'ПРІОРИТЕТ 3 · ФОНОМ'][ch.priority] || 'КАНАЛ')}</span><h3>${esc(ch.name)}</h3>${ch.why ? `<p>${text(ch.why)}</p>` : ''}<p class="mono">ЯК</p>${ul(ch.how)}${ch.firstStep ? `<p class="tr-use"><span class="mono">ПЕРШИЙ КРОК СЬОГОДНІ</span>${text(ch.firstStep)}</p>` : ''}${ch.effort ? `<small class="mono">ЧАС: ${esc(ch.effort)}</small>` : ''}</article>`).join('')}</div>
    <h3 class="sub-h">Що ми пропонуємо</h3><div class="mk-grid">${(c.offers || []).map(o => `<article class="panel mk"><span class="mono">${esc(String(o.kind || '').toUpperCase())}</span><h3>${esc(o.name)}</h3><p>${text(o.what)}</p>${o.why ? `<p class="tr-use"><span class="mono">НАВІЩО НАМ</span>${text(o.why)}</p>` : ''}${o.cta ? `<small class="mono">ЗАКЛИК: ${esc(o.cta)}</small>` : ''}</article>`).join('')}</div>
    ${(c.plan || []).length ? `<section class="panel"><div class="panel-h"><h2>План на перші 30 днів</h2></div><ol class="wk-plan">${c.plan.map(p => `<li><span class="mono">${esc(p.week)}</span><b>${esc(p.goal)}</b>${ul(p.actions)}${p.target ? `<small>Мета: ${esc(p.target)}</small>` : ''}</li>`).join('')}</ol></section>` : ''}
    ${(c.scripts || []).length ? `<h3 class="sub-h">Готові повідомлення</h3>${c.scripts.map((x, k) => `<details class="panel wk-old"><summary><b>${esc(x.title)}</b><span class="mono">${esc(x.when || '')}</span></summary><p class="cl-script">${text(x.text)}</p><div class="v-acts"><button type="button" class="button ghost sm" data-clscript="${k}"><b>Скопіювати</b><span>⧉</span></button></div></details>`).join('')}` : ''}
    ${(c.avoid || []).length ? `<section class="panel minus"><div class="panel-h"><h2>Чого не робимо</h2></div>${ul(c.avoid)}</section>` : ''}`;
}
/* Маркетинг 0 $: банк безкоштовних ідей з content/growth.json, сортування за «результат / зусилля» */
const MKT = [['all', 'Усі ринки'], ['ua', 'Україна'], ['eu', 'Європа'], ['us', 'США']];
const MKT_FLAG = { ua: 'UA', eu: 'EU', us: 'US' };
const LVL = ['', 'мало', 'середньо', 'багато'];
const PHASE = { now: ['ЗАРАЗ, У ГРУДНІ', 'mint'], launch: ['ПІСЛЯ ЗАПУСКУ', 'peach'], always: ['ЩОТИЖНЯ', 'blue'], later: ['КОЛИ БУДЕ ЧАС', 'lav'] };
let gMkt = store.get('stackup-growth-mkt', 'all');
const gDone = () => store.get('stackup-growth-done', {});
const gScore = x => (x.impact || 1) * 2 - (x.effort || 1);
const gFresh = x => x.added && Date.now() - new Date(x.added + 'T12:00:00').getTime() < 8 * DAY;
function gCard(x) {
  const done = gDone()[x.id], ph = PHASE[x.phase];
  const dots = (n, cls) => `<i class="g-dots ${cls}">${[1, 2, 3].map(k => `<b${k <= n ? ' class="on"' : ''}></b>`).join('')}</i>`;
  return `<details class="panel g-card${done ? ' done' : ''}" id="g-${esc(x.id)}"${gOpen.has('g-' + x.id) ? ' open' : ''}><summary>
    <div class="g-top"><span class="mono">${esc(String(x.channel || '').toUpperCase())}</span>${(x.market || []).map(m => `<em class="g-flag mono">${MKT_FLAG[m] || esc(m)}</em>`).join('')}${gFresh(x) ? '<i class="pill acid g-new">НОВЕ</i>' : ''}${done ? '<i class="pill mint">ЗРОБЛЕНО</i>' : ''}</div>
    <h3>${esc(x.title)}</h3>
    <div class="g-meta"><span>Результат ${dots(x.impact, 'imp')}</span><span>Зусилля ${dots(x.effort, 'eff')}</span>${x.time ? `<span class="mono">⏱ ${esc(x.time)}</span>` : ''}</div></summary>
    ${x.why ? `<p>${text(x.why)}</p>` : ''}
    ${(x.steps || []).length ? `<p class="mono g-l">ЯК ЗРОБИТИ</p><ol class="g-steps">${x.steps.map(s => `<li>${text(s)}</li>`).join('')}</ol>` : ''}
    ${x.metric ? `<p class="tr-use"><span class="mono">ЯК ЗРОЗУМІТИ, ЩО СПРАЦЮВАЛО</span>${text(x.metric)}</p>` : ''}
    ${x.script ? `<p class="mono g-l">ГОТОВИЙ ТЕКСТ</p><p class="cl-script">${text(x.script)}</p>` : ''}
    ${ph ? `<small class="mono g-ph">КОЛИ: ${ph[0]}</small>` : ''}
    <div class="v-acts">${done ? '' : `<button type="button" class="button primary sm" data-gtask="${esc(x.id)}"><b>＋ Задача</b><span>☐</span></button>`}${x.script ? `<button type="button" class="button ghost sm" data-gscript="${esc(x.id)}"><b>Скопіювати текст</b><span>⧉</span></button>` : ''}<button type="button" class="button ghost sm" data-gdone="${esc(x.id)}"><b>${done ? 'Повернути' : 'Зроблено'}</b><span>✓</span></button></div></details>`;
}
const gOpen = new Set();
document.addEventListener('toggle', e => { const d = e.target; if (d.classList && d.classList.contains('g-card')) { if (d.open) gOpen.add(d.id); else gOpen.delete(d.id); } }, true);
function gRerender() { renderStrategy(); renderSubnav(); }
function renderGrowth() {
  const G = growth;
  if (!G) return '<p class="empty big">Банк ідей ще завантажується.</p>';
  const all = (G.ideas || []).filter(x => gMkt === 'all' || (x.market || []).includes(gMkt)).sort((a, b) => gScore(b) - gScore(a) || (a.effort || 1) - (b.effort || 1));
  const done = gDone(), left = all.filter(x => !done[x.id]);
  const quick = left.filter(x => (x.effort || 1) === 1 && (x.impact || 1) >= 2), big = left.filter(x => (x.effort || 1) >= 2 && (x.impact || 1) === 3), rest = left.filter(x => !quick.includes(x) && !big.includes(x)), fin = all.filter(x => done[x.id]);
  const F = G.focus || {}, fl = (F.ids || []).map(id => (G.ideas || []).find(x => x.id === id)).filter(Boolean);
  const grp = (t, sub, l) => l.length ? `<h3 class="sub-h">${t} <sup class="mono">${l.length}</sup></h3>${sub ? `<p class="g-sub">${sub}</p>` : ''}<div class="g-grid">${l.map(gCard).join('')}</div>` : '';
  const fresh = (G.ideas || []).filter(gFresh).length;
  return `<section class="panel acid-p"><div class="panel-h"><h2>Маркетинг 0 $</h2><span class="mono">ОНОВЛЕНО ${esc(String(G.updated || '').toUpperCase())}${fresh ? ` · НОВИХ ІДЕЙ: ${fresh}` : ''}</span></div>${G.intro ? `<p class="lib-note">${text(G.intro)}</p>` : ''}
      <div class="mk-facts g-facts"><div><b>${(G.ideas || []).length}</b><span>ідей у банку</span></div><div><b>${Object.keys(done).length}</b><span>зроблено</span></div><div><b>${quick.length}</b><span>швидких перемог</span></div></div></section>
    ${F.title ? `<section class="panel"><div class="panel-h"><h2>Головне зараз</h2></div><div class="tr-focus"><span class="mono">ФОКУС</span><b>${text(F.title)}</b>${F.why ? `<p>${text(F.why)}</p>` : ''}</div>${fl.length ? `<ol class="g-focus">${fl.map(x => `<li${done[x.id] ? ' class="done"' : ''} data-gjump="${esc(x.id)}" role="link" tabindex="0"><span class="g-fl">${esc(x.title)}</span>${done[x.id] ? ' <i class="pill mint">✓</i>' : ''}</li>`).join('')}</ol>` : ''}</section>` : ''}
    <div class="chips g-mkt" role="group" aria-label="Ринок">${MKT.map(([k, l]) => `<button type="button" data-gmkt="${k}" aria-pressed="${gMkt === k}">${l}</button>`).join('')}</div>
    ${grp('Швидкі перемоги', 'Мало часу, помітний результат. Почни з них.', quick)}
    ${grp('Великі ставки', 'Більше часу, але саме вони можуть принести постійний потік заявок.', big)}
    ${grp('Фоном і на потім', '', rest)}
    ${grp('Зроблено', '', fin)}
    ${(G.principles || []).length ? `<section class="panel plus"><div class="panel-h"><h2>Правила безкоштовного маркетингу</h2></div>${ul(G.principles)}</section>` : ''}
    ${(G.avoid || []).length ? `<section class="panel minus"><div class="panel-h"><h2>Чого не робимо</h2></div>${ul(G.avoid)}</section>` : ''}
    <p class="mono v-hint">НОВІ ІДЕЇ З’ЯВЛЯЮТЬСЯ З ПОЗНАЧКОЮ «НОВЕ»</p>`;
}
function renderStrategy() {
  const I = insights || {};
  const tabs = STABS.map(([k, l]) => `<button type="button" role="tab" data-stab="${k}" aria-selected="${stab === k}">${l}</button>`).join('');
  let body = '';
  if (stab === 'learn') body = '<div id="academy"></div>';
  else if (stab === 'free') body = renderGrowth();
  else if (!insights && stab !== 'dates') body = '<p class="empty big">Звіти ще готуються. Перший з’явиться тут найближчим часом.</p>';
  else if (stab === 'trends') {
    body = renderTrend();
  } else if (stab === 'clients') {
    body = renderClients(I);
  } else if (stab === 'week') {
    const w = (I.weekly || [])[0];
    body = w ? `<section class="panel"><div class="panel-h"><h2>${esc(w.title)}</h2><span class="mono">${esc(w.range || '')}</span></div>${w.summary ? `<p class="lib-note">${text(w.summary)}</p>` : ''}
      <div class="wk-grid">${(w.blocks || []).map(b => `<div class="wk"><span class="mono">${esc(b.title.toUpperCase())}</span>${ul(b.items)}</div>`).join('')}</div>
      ${(w.plan || []).length ? `<h3 class="sub-h">План публікацій</h3><ol class="wk-plan">${w.plan.map(p => `<li><span class="mono">${esc(p.day)}</span><b>${esc(p.what)}</b>${p.why ? `<small>${esc(p.why)}</small>` : ''}</li>`).join('')}</ol>` : ''}
      ${(w.questions || []).length ? `<h3 class="sub-h">Обговоримо в чаті</h3>${ul(w.questions)}` : ''}</section>
      ${(I.weekly || []).slice(1, 5).map(o => `<details class="panel wk-old"><summary><b>${esc(o.title)}</b><span class="mono">${esc(o.range || '')}</span></summary>${o.summary ? `<p class="lib-note">${text(o.summary)}</p>` : ''}${(o.blocks || []).map(b => `<p class="mono">${esc(b.title.toUpperCase())}</p>${ul(b.items)}`).join('')}</details>`).join('')}` : '<p class="empty big">Перший розбір тижня буде в понеділок.</p>';
  } else if (stab === 'market') {
    const m = I.market || {};
    body = `<section class="panel"><div class="panel-h"><h2>Ринок розробки сайтів</h2><span class="mono">ОНОВЛЕНО ${esc(String(m.updated || '').toUpperCase())}</span></div>${m.summary ? `<p class="lib-note">${text(m.summary)}</p>` : ''}
      ${(m.facts || []).length ? `<div class="mk-facts">${m.facts.map(f => `<div><b>${esc(f.value)}</b><span>${esc(f.label)}</span></div>`).join('')}</div>` : ''}</section>
      <div class="mk-two"><section class="panel plus"><div class="panel-h"><h2>Наші плюси</h2></div>${ul(m.ourPluses)}</section><section class="panel minus"><div class="panel-h"><h2>Наші слабкі місця</h2></div>${ul(m.ourMinuses)}</section></div>
      <h3 class="sub-h">Конкуренти</h3><div class="mk-grid">${(m.competitors || []).map(c => `<article class="panel mk"><span class="mono">${esc(c.type)}</span><h3>${esc(c.name)}</h3>${c.price ? `<p class="mono mk-price">${esc(c.price)}</p>` : ''}<p class="mono">СИЛЬНІ</p>${ul(c.pluses)}<p class="mono">СЛАБКІ</p>${ul(c.minuses)}${c.takeaway ? `<p class="tr-use"><span class="mono">ЩО ЦЕ ДАЄ НАМ</span>${text(c.takeaway)}</p>` : ''}</article>`).join('')}</div>
      ${(m.gaps || []).length ? `<section class="panel"><div class="panel-h"><h2>Де ми можемо виграти</h2></div>${ul(m.gaps)}</section>` : ''}
      ${m.positioning ? `<section class="panel acid-p"><div class="panel-h"><h2>Наше позиціювання</h2></div><p class="big-quote">${text(m.positioning)}</p></section>` : ''}
      ${(m.sources || []).length ? `<p class="mono v-hint">ДЖЕРЕЛА: ${m.sources.map(esc).join(' · ')}</p>` : ''}`;
  } else if (stab === 'basics') {
    const L = I.lessons || [], done = learnDone(), n = L.filter(l => done[l.id]).length;
    body = `<section class="panel"><div class="panel-h"><h2>Бізнес і маркетинг без болю</h2><span class="mono">${n} / ${L.length} ПРОЙДЕНО</span></div><p class="lib-note">${text(I.learnIntro || 'Короткі уроки по 5–10 хвилин. Кожен закінчується однією дією для Stackup.')}</p><div class="lr-bar"><i style="width:${L.length ? Math.round(n / L.length * 100) : 0}%"></i></div></section>
      ${L.map((l, k) => `<details class="panel lesson${done[l.id] ? ' done' : ''}"${!done[l.id] && L.findIndex(x => !done[x.id]) === k ? ' open' : ''}><summary><span class="mono">${String(k + 1).padStart(2, '0')} · ${esc(String(l.module || '').toUpperCase())} · ${esc(l.minutes || 5)} ХВ</span><b>${esc(l.title)}</b>${done[l.id] ? '<i class="pill mint">ПРОЙДЕНО</i>' : ''}</summary>
        ${(l.body || []).map(p => `<p>${text(p)}</p>`).join('')}${l.task ? `<p class="tr-use"><span class="mono">ДІЯ ДЛЯ STACKUP</span>${text(l.task)}</p>` : ''}
        <div class="v-acts"><button type="button" class="button ${done[l.id] ? 'ghost' : 'primary'} sm" data-learn="${esc(l.id)}"><b>${done[l.id] ? 'Повернути в непройдені' : 'Пройдено'}</b><span>✓</span></button>${l.task && !done[l.id] ? `<button type="button" class="button ghost sm" data-learntask="${esc(l.id)}"><b>Додати дію в задачі</b><span>＋</span></button>` : ''}</div></details>`).join('')}`;
  } else {
    const list = upcoming(400);
    const byMonth = {}; list.forEach(e => { const k = e.date.slice(0, 7); (byMonth[k] = byMonth[k] || []).push(e); });
    body = list.length ? Object.entries(byMonth).map(([k, l]) => `<section class="panel"><div class="panel-h"><h2>${esc(fmt(k + '-15T12:00:00', { month: 'long', year: 'numeric' }))}</h2><span class="mono">${l.length}</span></div><ul class="evs">${l.map(evRow).join('')}</ul></section>`).join('') : '<p class="empty big">Календар свят ще не завантажено.</p>';
  }
  $('#secStrategy').innerHTML = head(['learn', 'basics'].includes(stab) ? 'Навчання' : 'Стратегія', insights && insights.updated ? 'ОНОВЛЕНО ' + esc(when(insights.updated).toUpperCase()) : 'ГОТУЄ CLAUDE') + `<div class="ctabs" role="tablist">${tabs}</div>${body}`;
  const ac = $('#academy'); if (ac && window.StackupAcademy) window.StackupAcademy.mount(ac, { toast: C.toast, saveTask, call: C.call, demo: C.demo });
}

/* ---------- огляд: задачі, свята, тренд ---------- */
function homeTasks() {
  const l = sortTasks(openTasks()).slice(0, 5);
  return `<section class="panel"><div class="panel-h"><h2>Задачі</h2><button type="button" class="link mono" data-sec="tasks">УСІ ${openTasks().length} →</button></div>${l.length ? `<ul class="tasks compact">${l.map(t => taskRow(t, true)).join('')}</ul>` : '<p class="empty">Відкритих задач немає.</p>'}</section>`;
}
function homeDates() {
  const l = upcoming(21).slice(0, 4);
  return `<section class="panel"><div class="panel-h"><h2>Свята і можливості</h2><button type="button" class="link mono" data-sec="strategy" data-stab="dates">КАЛЕНДАР →</button></div>${l.length ? `<ul class="evs compact">${l.map(evRow).join('')}</ul>` : '<p class="empty">Найближчі 3 тижні без особливих дат.</p>'}</section>`;
}
function homeTrend() {
  const d = insights && (insights.trends || [])[0];
  const nt = d ? (d.tasks || []).length : 0;
  return `<section class="panel"><div class="panel-h"><h2>Тренд дня</h2>${d ? `<button type="button" class="link mono" data-trday="${esc(d.date)}">ВІДКРИТИ →</button>` : ''}</div>${d ? `<p class="mono">${esc(dayName(d.date + 'T12:00:00').toUpperCase())}</p>${nt ? `<button type="button" class="link mono tr-hometk" data-sec="tasks">✺ ${nt} ${nt === 1 ? 'ЗАДАЧА' : nt < 5 ? 'ЗАДАЧІ' : 'ЗАДАЧ'} З ЦЬОГО ТРЕНДУ →</button>` : ''}${d.focus ? `<div class="tr-focus mini"><span class="mono">ГОЛОВНЕ НА СЬОГОДНІ</span><b>${text(d.focus.title)}</b></div>` : ''}${(d.items || []).slice(0, 2).map(t => `<div class="tr mini"><h3>${esc(t.title)}</h3><p class="tr-use">${text(t.use)}</p></div>`).join('')}` : '<p class="empty">Перший звіт трендів скоро буде.</p>'}</section>`;
}

/* ---------- бокове меню: секції згортаються, відкрита та, де ти зараз ---------- */
const GROUP_OF = { chats: 'leads', leads: 'leads', mail: 'leads', content: 'content', projects: 'work', tasks: 'work', strategy: 'work', library: 'company', settings: 'company' };
function sideGroups() {
  const closed = store.get('stackup-side-closed', {}), active = GROUP_OF[sec];
  $$('.side-sec').forEach(g => { const open = g.dataset.group === active || !closed[g.dataset.group]; g.querySelector('.side-group').setAttribute('aria-expanded', String(open)); });
}
document.addEventListener('click', e => {
  const b = e.target.closest('.side-group'); if (!b) return;
  const g = b.closest('.side-sec').dataset.group, open = b.getAttribute('aria-expanded') === 'true';
  const closed = store.get('stackup-side-closed', {});
  closed[g] = open ? 1 : 0;
  store.set('stackup-side-closed', closed); b.setAttribute('aria-expanded', String(!open));
});

/* ---------- події ---------- */
document.addEventListener('click', e => {
  if ($('#app').hidden) return;
  const t = e.target;
  if (t.closest('#detail')) { detailClick(t); return; }
  if (monthPickClick(t)) return;
  if (t.closest('#secHome') && homeClick(t)) return;
  const s = t.closest('button[data-sec], a[data-sec]'); if (s) { e.preventDefault(); if (s.dataset.sec === 'content' && s.dataset.ctab) month = null; if (s.dataset.stab) { stab = s.dataset.stab; store.set('stackup-hub-stab', stab); } else if (s.dataset.sec === 'strategy' && ['learn', 'basics'].includes(stab)) { stab = 'trends'; store.set('stackup-hub-stab', stab); } setSec(s.dataset.sec, s.dataset.ctab); return; }
  if (t.closest('.side-nav [data-view], .side-nav [data-quick], .kpis:not(.hub-kpis) [data-quick], #newBadge')) { if (sec !== 'leads') { sec = 'leads'; store.set('stackup-hub-sec', sec); applySec(); } return; }
  if (t.closest('#seenAll')) { markSeen(freshItems().map(x => x.id)); renderAll(); return; }
  const ct = t.closest('[data-ctab-only]'); if (ct) { ctab = ct.dataset.ctabOnly; store.set('stackup-hub-ctab', ctab); renderAll(); return; }
  const it = t.closest('[data-item]'); if (it && !t.closest('#viewer')) { openItem(it.dataset.item); return; }
  const ld = t.closest('[data-lead]'); if (ld) { C.open(ld.dataset.lead); return; }
  const mo = t.closest('[data-month]'); if (mo) { month = new Date(month.getFullYear(), month.getMonth() + +mo.dataset.month, 1); renderContent(); return; }
  if (t.closest('#copyChanges')) { copyChanges(); return; }
  const ta = t.closest('[data-tarea]'); if (ta) { tarea = ta.dataset.tarea; store.set('stackup-hub-tarea', tarea); renderTasks(); renderSubnav(); window.scrollTo(0, 0); return; }
  const tdy = t.closest('[data-trday]'); if (tdy) { trDay = tdy.dataset.trday; trMonth = trDay.slice(0, 7); stab = 'trends'; store.set('stackup-hub-stab', stab); const nv = t.closest('.tr-mnav'); if (nv) nv.open = false; if (sec !== 'strategy') setSec('strategy'); else { renderStrategy(); renderSubnav(); window.scrollTo(0, 0); } return; }
  const tmo = t.closest('[data-trmonth]'); if (tmo) { const [y, m] = (trMonth || curTrend().date.slice(0, 7)).split('-').map(Number), d = new Date(y, m - 1 + +tmo.dataset.trmonth, 1); trMonth = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); renderStrategy(); renderSubnav(); return; }
  const tadd = t.closest('[data-tradd]'); if (tadd) { const [dt, k] = tadd.dataset.tradd.split(':'); const d = trDays().find(x => x.date === dt); if (d && d.tasks && d.tasks[+k]) saveTask({ ...trTaskData(d, +k), status: 'open', lead: '' }).then(x => x && C.toast('<span class="mono">ЗАДАЧІ</span> <b>Додано.</b>')); return; }
  const tf = t.closest('[data-tfilter]'); if (tf) { tfilter = tf.dataset.tfilter; store.set('stackup-hub-tfilter', tfilter); renderTasks(); renderSubnav(); return; }
  const td = t.closest('[data-tdone]'); if (td) { const x = tasks.find(k => k.id === td.dataset.tdone); if (x) saveTask({ ...x, status: x.status === 'done' ? 'open' : 'done' }); return; }
  const te = t.closest('[data-tedit]'); if (te) { tedit = te.dataset.tedit; renderTasks(); const f = $('#tTitle'); f && f.focus(); return; }
  const tx = t.closest('[data-tdel]'); if (tx) { const x = tasks.find(k => k.id === tx.dataset.tdel); if (x && confirm('Видалити задачу «' + x.title + '»?')) deleteTask(x.id); return; }
  if (t.closest('#tCancel')) { tedit = null; renderTasks(); return; }
  const sb = t.closest('[data-stab]'); if (sb) { stab = sb.dataset.stab; store.set('stackup-hub-stab', stab); renderStrategy(); renderSubnav(); return; }
  const lr = t.closest('[data-learn]'); if (lr) { const d = learnDone(); if (d[lr.dataset.learn]) delete d[lr.dataset.learn]; else d[lr.dataset.learn] = new Date().toISOString(); store.set('stackup-learn-done', d); window.StackupAcademy && window.StackupAcademy.metaChanged(); renderStrategy(); return; }
  const gm = t.closest('[data-gmkt]'); if (gm) { gMkt = gm.dataset.gmkt; store.set('stackup-growth-mkt', gMkt); gRerender(); return; }
  const gj = t.closest('[data-gjump]'); if (gj) { const p = document.getElementById('g-' + gj.dataset.gjump); if (p) { p.open = true; p.scrollIntoView({ behavior: 'smooth', block: 'start' }); p.classList.remove('sn-flash'); void p.offsetWidth; p.classList.add('sn-flash'); } return; }
  const gd = t.closest('[data-gdone]'); if (gd) { const d = gDone(); if (d[gd.dataset.gdone]) delete d[gd.dataset.gdone]; else d[gd.dataset.gdone] = new Date().toISOString(); store.set('stackup-growth-done', d); window.StackupAcademy && window.StackupAcademy.metaChanged(); gRerender(); return; }
  const gs = t.closest('[data-gscript]'); if (gs) { const x = ((growth && growth.ideas) || []).find(k => k.id === gs.dataset.gscript); if (x && navigator.clipboard) navigator.clipboard.writeText(x.script.replace(/\*\*/g, '')).then(() => C.toast('<span class="mono">СКОПІЙОВАНО</span> <b>Підстав імʼя і деталі перед відправкою.</b>')); return; }
  const gt = t.closest('[data-gtask]'); if (gt) { const x = ((growth && growth.ideas) || []).find(k => k.id === gt.dataset.gtask); if (x) saveTask({ title: x.title.slice(0, 200), priority: x.impact === 3 && x.effort === 1 ? 'high' : 'normal', status: 'open', due: localInput(new Date(Date.now() + (x.effort || 1) * 2 * DAY).toISOString()).slice(0, 10), lead: '', note: 'Маркетинг 0 $ · ' + (x.time || '') + '\n' + (x.steps || []).map((s, k) => (k + 1) + '. ' + s.replace(/\*\*/g, '')).join('\n') + (x.metric ? '\nМета: ' + x.metric : '') }).then(r => r && C.toast('<span class="mono">ЗАДАЧІ</span> <b>Додано з кроками.</b>')); return; }
  const tt = t.closest('[data-trtask]'); if (tt) { const [dt, k, j] = tt.dataset.trtask.split(':'); const d = ((insights && insights.trends) || []).find(x => x.date === dt); const a = d && trAction(d, +k, +j); if (a) saveTask({ title: a.replace(/\*\*/g, '').slice(0, 200), priority: 'normal', status: 'open', due: localInput(new Date(Date.now() + 2 * DAY).toISOString()).slice(0, 10), lead: '', note: 'Тренд дня: ' + ((d.items[+k] || {}).title || ''), area: areaOf({ title: a, note: (d.items[+k] || {}).tag || '' }) }).then(x => x && C.toast('<span class="mono">ЗАДАЧІ</span> <b>Додано.</b>')); return; }
  const cs = t.closest('[data-clscript]'); if (cs) { const x = ((insights && insights.clients && insights.clients.scripts) || [])[+cs.dataset.clscript]; if (x && navigator.clipboard) navigator.clipboard.writeText(x.text.replace(/\*\*/g, '')).then(() => C.toast('<span class="mono">СКОПІЙОВАНО</span> <b>Підстав імʼя і деталі перед відправкою.</b>')); return; }
  const lt = t.closest('[data-learntask]'); if (lt) { const l = ((insights && insights.lessons) || []).find(x => x.id === lt.dataset.learntask); if (l) saveTask({ title: l.task.replace(/\*\*/g, '').slice(0, 200), priority: 'normal', status: 'open', due: localInput(new Date(Date.now() + 3 * DAY).toISOString()).slice(0, 10), lead: '', note: 'Урок: ' + l.title }).then(x => x && C.toast('<span class="mono">ЗАДАЧІ</span> <b>Додано.</b>')); return; }
  const lib = t.closest('[data-lib]'); if (lib) { openLib(lib.dataset.lib, +lib.dataset.k); return; }
  const lg = t.closest('[data-libgo]'); if (lg) { openLib(lg.dataset.libg, +lg.dataset.libgo); return; }
  const sj = t.closest('[data-snjump]'); if (sj) { const p = document.getElementById(sj.dataset.snjump); if (p) { p.scrollIntoView({ behavior: 'smooth', block: 'start' }); p.classList.remove('sn-flash'); void p.offsetWidth; p.classList.add('sn-flash'); } return; }
  if (t.closest('[data-tnew]')) { tedit = null; renderTasks(); renderSubnav(); const f = $('#taskForm'); if (f) { f.scrollIntoView({ behavior: 'smooth', block: 'center' }); const i = f.querySelector('input, textarea'); if (i) i.focus({ preventScroll: true }); } return; }
  const lo = t.closest('[data-libonly]'); if (lo) { libOnly = lo.dataset.libonly; store.set('stackup-hub-lib', libOnly); renderLibrary(); renderSubnav(); window.scrollTo(0, 0); return; }
  const lj = t.closest('[data-libjump]'); if (lj) { e.preventDefault(); const target = document.getElementById('lib-' + lj.dataset.libjump); if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
  const cl = t.closest('[data-copylink]'); if (cl) { e.preventDefault(); const u = location.origin + cl.dataset.copylink; navigator.clipboard && navigator.clipboard.writeText(u).then(() => C.toast('<span class="mono">СКОПІЙОВАНО</span> <b>' + esc(u) + '</b>')); return; }
  const px = t.closest('[data-proxy]'); if (px) { const b = document.getElementById(px.dataset.proxy); if (b) b.click(); return; }
  const bzt = t.closest('[data-bztext]'); if (bzt) { $('#bkZoom').hidden = true; openRq(['bank-' + bzt.dataset.bztext], TEXT_RQ); return; }
  if (t.closest('#bkZoom')) { const p = t.closest('[data-bpick]'); if (p) { const id = p.dataset.bpick; bankSel = bankSel.includes(id) ? bankSel.filter(x => x !== id) : bankSel.concat(id); renderContent(); } $('#bkZoom').hidden = true; return; }
  if (t.closest('[data-cwon]') && cw) { const c = cwRead(); c.on = !cw.on; cwSave(c); return; }
  if (t.closest('[data-cwsave]') && cw) { cwSave(); return; }
  if (t.closest('[data-secbackup]')) { secBackup(); return; }
  if (t.closest('[data-cwadd]') && cw) { cw = cwRead(); cw.words.push({ word: '', gives: '', reply: '', next: '' }); renderSettings(); return; }
  const cwd = t.closest('[data-cwdel]'); if (cwd && cw) { cw = cwRead(); cw.words.splice(+cwd.dataset.cwdel, 1); renderSettings(); return; }
  if (t.closest('#phEd')) {
    if (t.closest('[data-phclose]') || t.id === 'phEd') { closePhEdit(); return; }
    if (t.closest('[data-phsave]')) { savePhEdit(); return; }
    const q = t.closest('[data-phq]'); if (q && phe) { const k = q.dataset.phq;
      if (k === 'fit') { phe.px = .5; phe.py = .5; setZoom(phe.contain); } else if (k === 'cover') setZoom(1); else if (k === 'center') { phe.px = .5; phe.py = .5; drawPh(); } else { phe.px = phe.init.px; phe.py = phe.init.py; setZoom(phe.init.z); } }
    return;
  }
  if (t.closest('#rqBox')) {
    if (t.closest('[data-rqclose]') || t.id === 'rqBox') { closeRq(); return; }
    const k = t.closest('[data-rqkeep]'); if (k && rq) { rq.wish = $('#rqWish').value; rq.keep = k.dataset.rqkeep; renderRq(); return; }
    const c = t.closest('[data-rqch]'); if (c && rq) { rq.wish = $('#rqWish').value; const v = c.dataset.rqch; rq.changes = rq.changes.includes(v) ? rq.changes.filter(x => x !== v) : rq.changes.concat(v); renderRq(); return; }
    const n = t.closest('[data-rqn]'); if (n && rq) { rq.wish = $('#rqWish').value; rq.count = +n.dataset.rqn; renderRq(); return; }
    if (t.closest('[data-rqsend]')) { sendRq(); return; }
    return;
  }
  const bp = t.closest('[data-bpick]'); if (bp) { const id = bp.dataset.bpick; bankSel = bankSel.includes(id) ? bankSel.filter(x => x !== id) : bankSel.concat(id); renderContent(); return; }
  const bz = t.closest('[data-bzoom]'); if (bz) { bankZoom(bz.dataset.bzoom); return; }
  const bs = t.closest('[data-bset]'); if (bs) { const set = bankData.sets.find(x => x.id === bs.dataset.bset); const ids = set.items.map(b => b.id); const all = ids.every(i => bankSel.includes(i)); bankSel = all ? bankSel.filter(i => !ids.includes(i)) : bankSel.concat(ids.filter(i => !bankSel.includes(i))); renderContent(); return; }
  if (t.closest('[data-bclear]')) { bankSel = []; renderContent(); return; }
  if (t.closest('[data-badopt]')) { adoptBank(); return; }
  if (t.closest('[data-brq]')) { openRq(bankSel.map(b => 'bank-' + b)); return; }
  if (t.closest('[data-brqtext]')) { openRq(bankSel.map(b => 'bank-' + b), TEXT_RQ); return; }
  const rc = t.closest('[data-rqcopy]'); if (rc) { const r = requests.find(x => x.id === rc.dataset.rqcopy); if (r && navigator.clipboard) navigator.clipboard.writeText(rqText(r)).then(() => C.toast('<span class="mono">СКОПІЙОВАНО</span> <b>Встав це в чат зі мною.</b>')); return; }
  if (t.closest('#viewer')) {
    const ro = t.closest('[data-rqopen]'); if (ro) { openRq([ro.dataset.rqopen]); return; }
    const pe = t.closest('[data-phedit]'); if (pe) { openPhEdit(pe.dataset.phedit); return; }
    const pr = t.closest('[data-phreset]'); if (pr) { resetPhEdit(pr.dataset.phreset); return; }
    const va = t.closest('[data-variant]'); if (va) { const x = items().find(i => i.id === open); if (x) { if (!ed || ed.id !== x.id) startEdit(x); ed.pv = va.dataset.variant; slide = 0; renderViewer(); const f = $('#viewer .v-frame'); if (f && window.innerWidth < 900) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); } return; }
    const vp = t.closest('[data-vpick]'); if (vp) { const x = items().find(i => i.id === open); if (!x || !ed) return; const v = ed.pv, k = vp.dataset.vpick;
      if (k === 'cancel' || v == null) { ed.pv = null; slide = 0; renderViewer(); return; }
      const p = viewerAct(k, v); if (p && p.then) p.then(() => { ed = null; slide = 0; if (open) renderViewer(); }); return; }
    const rw = t.closest('[data-rw]'); if (rw) { rewriteCaption(rw.dataset.rw); return; }
    if (t.closest('[data-rwundo]')) { const x = items().find(i => i.id === open); if (rwUndo && x && rwUndo.id === x.id) { $('#vCaption').value = rwUndo.text; rwUndo = null; renderViewer(); } return; }
    if (t.closest('#vClose') || t === $('#viewer') || t.classList.contains('v-in')) { closeItem(); return; }
    const sl = t.closest('[data-slide]'); if (sl) { slide += +sl.dataset.slide; renderViewer(); return; }
    const go = t.closest('[data-goto]'); if (go) { slide = +go.dataset.goto; renderViewer(); return; }
    const st = t.closest('[data-step]'); if (st) { const all = items(), i = all.findIndex(a => a.id === open) + +st.dataset.step; if (all[i]) { markSeen([all[i].id]); open = all[i].id; slide = 0; ed = null; renderViewer(); } return; }
    const mv = t.closest('[data-move]'); if (mv && ed) { const k = +mv.dataset.move, j = k + +mv.dataset.dir; if (j >= 0 && j < ed.order.length) { [ed.order[k], ed.order[j]] = [ed.order[j], ed.order[k]]; slide = j; renderViewer(); } return; }
    const hd = t.closest('[data-hide]'); if (hd && ed) { const i = ed.order[+hd.dataset.hide]; if (ed.off[i]) delete ed.off[i]; else ed.off[i] = 1; slide = +hd.dataset.hide; renderViewer(); return; }
    const op = t.closest('[data-op]'); if (op) { viewerAct(op.dataset.op); return; }
    if (t.closest('#copyCap')) { navigator.clipboard && navigator.clipboard.writeText($('#vCaption').value).then(() => C.toast('<span class="mono">СКОПІЙОВАНО</span> <b>Підпис у буфері обміну.</b>')); return; }
  }
}, true);
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && $('#phEd') && !$('#phEd').hidden) { e.stopPropagation(); closePhEdit(); return; }
  if ($('#phEd') && !$('#phEd').hidden) return;
  if (e.key === 'Escape' && $('#rqBox') && !$('#rqBox').hidden) { e.stopPropagation(); closeRq(); return; }
  if (e.key === 'Escape' && $('#bkZoom') && !$('#bkZoom').hidden) { e.stopPropagation(); $('#bkZoom').hidden = true; return; }
  if ($('#viewer').hidden) { if (e.key === 'Enter' && e.target.matches && e.target.matches('.ccard[data-item]')) openItem(e.target.dataset.item); return; }
  if (e.key === 'Escape') { e.stopPropagation(); closeItem(); }
  if (e.target.matches('textarea,input')) return;
  if (e.key === 'ArrowRight') { const b = $('#viewer .v-arrow.r:not([disabled])'); if (b) b.click(); }
  if (e.key === 'ArrowLeft') { const b = $('#viewer .v-arrow.l:not([disabled])'); if (b) b.click(); }
}, true);
document.addEventListener('input', e => {
  const id = e.target.id;
  if (id === 'vCaption') $('#capLen').textContent = e.target.value.length + ' / 2200';
  if (id === 'phZ') setZoom(+e.target.value / 100);
  if (id === 'phB' && phe) { phe.br = +e.target.value; drawPh(); }
});
document.addEventListener('change', e => {
});
document.addEventListener('submit', e => {
  if (e.target.id !== 'taskForm') return;
  e.preventDefault();
  const title = $('#tTitle').value.trim(); if (!title) { $('#tTitle').focus(); return; }
  const base = tasks.find(x => x.id === tedit) || {};
  saveTask({ ...base, id: tedit || undefined, title, priority: (($('input[name=tPrio]:checked') || {}).value) || 'normal', status: base.status || 'open', due: $('#tDue').value, lead: $('#tLead').value, note: $('#tNote').value.trim(), area: (($('input[name=tArea]:checked') || {}).value) || 'growth' }).then(x => { if (x) { tedit = null; renderTasks(); C.toast('<span class="mono">ЗАДАЧІ</span> <b>Збережено.</b>'); } });
});
function detailClick() { /* картку клієнта веде chat.js */ }
/* свайп у перегляді */
(() => { let x0 = null; document.addEventListener('touchstart', e => { if (e.target.closest('.v-frame')) x0 = e.touches[0].clientX; }, { passive: true });
  document.addEventListener('touchend', e => { if (x0 == null) return; const dx = e.changedTouches[0].clientX - x0; x0 = null; if (Math.abs(dx) > 40) { const b = $('#viewer .v-arrow.' + (dx < 0 ? 'r' : 'l') + ':not([disabled])'); if (b) b.click(); } }, { passive: true }); })();

async function refresh() {
  try { await loadContent(); renderAll(); await autoTrendTasks(); } catch (e) { /* admin.js покаже вхід */ }
}
function onEnter() { applySec(); refresh(); clearInterval(pollT); pollT = setInterval(() => { if (!document.hidden && !busy && !open) refresh(); }, 60000); }
document.addEventListener('stackup:enter', onEnter);
document.addEventListener('stackup:leads', () => { applySec(); if (sec === 'home') renderHome(); });
document.addEventListener('stackup:wipe', () => { clearInterval(pollT); state = {}; tasks = []; tasksLoaded = false; manifest = { items: [] }; library = null; open = null; $$('.sec:not(#secLeads)').forEach(x => { x.innerHTML = ''; }); const v = $('#viewer'); if (v) { v.hidden = true; v.innerHTML = ''; } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('#app').hidden && !open) refresh(); });
/* міст для chat.js: Claude, задачі, розділи */
window.StackupHub = Object.assign(window.StackupHub || {}, { rerender: () => renderAll(), ai: () => ai, ig: () => ig, tasks: () => tasks, saveTask, today, PRIO, sec: () => sec, setSec, applySec, validEmail, text, when, fmt });
applySec();
if (!$('#app').hidden) onEnter(); // admin.js міг увійти раніше, ніж завантажився цей файл
})();
