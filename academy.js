/* STACKUP. — Академія: щоденні уроки рівня бізнес-школи (Стратегія → Навчання).
   Дані: content/academy/curriculum.json (програма), index.json (опубліковані уроки), lessons/<id>.json.
   Новий урок щодня додає Claude (запланована задача).
   Прогрес, хвилини, дні, тести й домашка зберігаються на пристрої І на сервері (Apps Script: acGet / acSave),
   тож телефон, iPhone-застосунок і компʼютер бачать одне й те саме. */
(() => {
'use strict';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));
const text = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>');
const store = { get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }, set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} } };
const BASE = 'content/academy/';
const safeUrl = u => /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}(\/[^\s"'<>`]*)?$/i.test(String(u || '')) ? u : '';
const validId = id => /^[a-z0-9-]{1,40}$/.test(String(id || ''));
const DAY = 864e5;
const TONE = { blue: '#acd2eb', peach: '#ffc29f', rose: '#f6c6cf', mint: '#99daaf', lav: '#d0c6e8', stone: '#e2e1d6', sky: '#b9e3f0' };
const KIND = { watch: ['▶', 'Подивитись'], read: ['❏', 'Прочитати'], listen: ['◖', 'Послухати'] };
const STEPS = [['prep', 'Підготовка'], ['slides', 'Презентація'], ['summary', 'Конспект'], ['words', 'Словник'], ['quiz', 'Тест'], ['hw', 'Домашка']];

let cur = null, index = null, lessons = {}, feedback = {}, loading = null, host = null, ctx = {};
let exam = null, fbIndex = [], hwAll = false;
let view = store.get('stackup-ac-view', 'lessons'), q = '';
let open = null, step = 'slides', sl = 0, revealed = {};
const prog = () => store.get('stackup-ac-progress', {});
const setProg = (id, patch) => { const p = prog(); p[id] = { ...(p[id] || {}), ...patch }; store.set('stackup-ac-progress', p); dirty(id); };
const isDone = id => !!(prog()[id] || {}).done;
const dayKey = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');

/* ---------- синхронізація з сервером ----------
   Локально: stackup-ac-progress {id: {prep, slides, summary, words, quiz, hw, done, sec}}, stackup-ac-hw-<id>, stackup-ac-quiz-<id>,
   stackup-ac-exam, stackup-ac-days (дні, коли вчилася), stackup-ac-t {id: час останньої зміни відповідей}.
   Прогрес зливається (пройдене ніколи не губиться), відповіді — бере новіші. */
let api = null, sync = { state: 'local', pulled: null, at: 0, queue: new Set(), timer: 0 };
const PKEYS = ['prep', 'slides', 'summary', 'words', 'hw', 'quiz', 'done', 'sec'];
function mergeP(a, b) {
  a = a || {}; b = b || {}; const o = {};
  PKEYS.forEach(k => {
    const x = a[k], y = b[k];
    if (k === 'done') { const v = [x, y].filter(v => typeof v === 'string' && v).sort()[0]; if (v) o.done = v; else if (x || y) o.done = new Date().toISOString(); }
    else if (k === 'quiz') { if (x != null || y != null) o.quiz = Math.max(+x || 0, +y || 0); }
    else if (k === 'sec') { const v = Math.max(+x || 0, +y || 0); if (v) o.sec = Math.round(v); }
    else if (x || y) o[k] = true;
  });
  return o;
}
const stamps = () => store.get('stackup-ac-t', {});
function touch(id) { const t = stamps(); t[id] = Date.now(); store.set('stackup-ac-t', t); dirty(id); }
function dirty(id) {
  if (!validId(id) && id !== '_meta') return;
  sync.queue.add(id); clearTimeout(sync.timer); sync.timer = setTimeout(flush, 1800);
}
function studied() { const d = store.get('stackup-ac-days', []), k = dayKey(); if (!d.includes(k)) { d.push(k); store.set('stackup-ac-days', d.slice(-400)); dirty('_meta'); } }
function record(id) { return { id, p: prog()[id] || {}, hw: store.get('stackup-ac-hw-' + id, {}), q: store.get('stackup-ac-quiz-' + id, {}), t: stamps()[id] || 0 }; }
async function flush() {
  clearTimeout(sync.timer);
  if (!api || sync.state === 'off' || !sync.queue.size) return;
  const ids = [...sync.queue]; sync.queue.clear();
  const items = ids.filter(id => id !== '_meta').map(record);
  const body = { action: 'acSave', items };
  if (ids.includes('_meta')) body.meta = { exam: store.get('stackup-ac-exam', {}), days: store.get('stackup-ac-days', []), learn: store.get('stackup-learn-done', {}), growth: store.get('stackup-growth-done', {}), mt: store.get('stackup-ac-mt', 0) };
  try { await api(body); if (sync.state !== 'ok') { sync.state = 'ok'; badge(); } }
  catch (e) {
    if (/unknown action/.test(e.message)) { sync.state = 'off'; badge(); return; }
    ids.forEach(id => sync.queue.add(id)); sync.state = 'retry'; badge();
    sync.timer = setTimeout(flush, 15000);
  }
}
// підтягнути з сервера й злити з локальним; повертає true, якщо щось змінилося
async function pull(call) {
  if (call) api = call;
  if (!api) return false;
  if (sync.pulled && Date.now() - sync.at < 60000) return sync.pulled;
  sync.at = Date.now();
  sync.pulled = (async () => {
    let j;
    try { j = await api({ action: 'acGet' }); }
    catch (e) { sync.state = /unknown action/.test(e.message) ? 'off' : 'retry'; sync.pulled = null; badge(); return false; }
    let changed = false;
    const P = prog(), T = stamps(), S = (j && j.lessons) || {};
    const localHw = []; try { for (let i = 0; i < localStorage.length; i++) { const m = /^stackup-ac-(?:hw|quiz)-([a-z0-9-]{1,40})$/.exec(localStorage.key(i) || ''); if (m) localHw.push(m[1]); } } catch (e) {}
    new Set([...Object.keys(P), ...Object.keys(S), ...localHw]).forEach(id => {
      if (!validId(id)) return;
      const srv = S[id] || {}, m = mergeP(P[id], srv.p);
      if (JSON.stringify(m) !== JSON.stringify(P[id] || {})) { P[id] = m; changed = true; }
      if (!Object.keys(m).length) delete P[id];
      if ((+srv.t || 0) > (T[id] || 0)) { // на сервері новіші відповіді
        if (srv.hw && typeof srv.hw === 'object') store.set('stackup-ac-hw-' + id, srv.hw);
        if (srv.q && typeof srv.q === 'object') store.set('stackup-ac-quiz-' + id, srv.q);
        T[id] = +srv.t; changed = true;
      } else if (!(+srv.t) && localHw.includes(id)) { if (!T[id]) T[id] = 1; } // відповіді, написані до синхронізації

      if (JSON.stringify(m) !== JSON.stringify(srv.p || {}) || (T[id] || 0) > (+srv.t || 0)) sync.queue.add(id); // на сервері чогось бракує
    });
    store.set('stackup-ac-progress', P); store.set('stackup-ac-t', T);
    const meta = (j && j.meta) || {}, ex = store.get('stackup-ac-exam', {}), days = store.get('stackup-ac-days', []);
    Object.entries(meta.exam || {}).forEach(([k, v]) => { if (v && (!ex[k] || (+v.best || 0) > (+ex[k].best || 0))) { ex[k] = v; changed = true; } });
    const allDays = [...new Set([...days, ...(Array.isArray(meta.days) ? meta.days : [])])].sort();
    if (allDays.length !== days.length) changed = true;
    store.set('stackup-ac-exam', ex); store.set('stackup-ac-days', allDays.slice(-400));
    // базові уроки й ідеї «Маркетинг 0 $»: бере новіший список (щоб і зняті позначки не верталися)
    const mt = store.get('stackup-ac-mt', 0);
    if ((+meta.mt || 0) > mt) { if (meta.learn && typeof meta.learn === 'object') store.set('stackup-learn-done', meta.learn); if (meta.growth && typeof meta.growth === 'object') store.set('stackup-growth-done', meta.growth); store.set('stackup-ac-mt', +meta.mt); changed = true; }
    else if (mt > (+meta.mt || 0)) sync.queue.add('_meta');
    if (allDays.length !== (meta.days || []).length || Object.keys(ex).length !== Object.keys(meta.exam || {}).length) sync.queue.add('_meta');
    sync.state = 'ok';
    if (sync.queue.size) flush();
    return changed;
  })();
  return sync.pulled;
}
function badge() { const b = $('#acSync'); if (b) b.outerHTML = syncBadge(); }
function syncBadge() {
  const m = { ok: ['ok', 'ЗБЕРЕЖЕНО НА ВСІХ ПРИСТРОЯХ'], retry: ['wait', 'НЕМАЄ ЗВʼЯЗКУ · ЗБЕРЕЖУ ПІЗНІШЕ'], off: ['off', 'ЛИШЕ НА ЦЬОМУ ПРИСТРОЇ · ОНОВИ CODE.GS'], local: ['wait', 'СИНХРОНІЗУЮ…'] }[sync.state] || ['', ''];
  return api ? `<span id="acSync" class="mono ac-sync ${m[0]}" title="Прогрес Академії">${m[1]}</span>` : '<span id="acSync" hidden></span>';
}
// домашку перевірено (є відгук викладача) — урок точно пройдено
function fromFeedback(items) {
  const P = prog(); let changed = false;
  (items || []).forEach(x => { const id = x && x.lesson; if (!validId(id)) return; const p = P[id] || {}; if (!p.done || !p.hw) { P[id] = mergeP(p, { done: (x.date ? x.date + 'T12:00:00.000Z' : new Date().toISOString()), hw: true, prep: true, slides: true }); sync.queue.add(id); changed = true; } });
  if (changed) { store.set('stackup-ac-progress', P); dirty(''); flush(); }
  return changed;
}
// урок вважається пройденим, коли на всі завдання домашки є відповіді
function autoDone(l) {
  if (!l || isDone(l.id)) return;
  const T = (l.homework && l.homework.tasks) || [], a = store.get('stackup-ac-hw-' + l.id, {});
  if (T.length && T.every((_, i) => String(a[i] || '').trim().length >= 3)) setProg(l.id, { hw: true, done: new Date().toISOString() });
}
/* час у уроці: рахуємо лише поки урок відкритий і вкладка на екрані */
let tick = 0, tickAt = 0;
function timeStart() { timeStop(); tickAt = Date.now(); tick = setInterval(timeSave, 30000); }
function timeSave() {
  if (!open || !tickAt) return;
  const now = Date.now(), add = Math.min(120, (now - tickAt) / 1000); tickAt = now;
  if (document.hidden || add <= 0) return;
  const p = prog()[open.id] || {}; setProg(open.id, { sec: Math.round((+p.sec || 0) + add) }); studied();
}
function timeStop() { if (tick) { timeSave(); clearInterval(tick); } tick = 0; tickAt = 0; }
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { if (open) timeSave(); flush(); return; }
  if (open) tickAt = Date.now();
  if (api) pull().then(ch => { if (ch && host && !open && !exam) render(); }); // повернулась з іншого пристрою — підтягуємо свіже
});
window.addEventListener('pagehide', () => { if (open) timeSave(); flush(); });
const track = id => ((cur && cur.tracks) || []).find(t => t.id === id) || { name: '', tone: 'stone' };
const tone = id => TONE[track(id).tone] || TONE.stone;
const fmtDay = d => { const x = new Date(d + 'T12:00:00'); return isNaN(x) ? '' : x.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }); };

async function get(u) { const r = await fetch(BASE + u + '?t=' + Date.now(), { cache: 'no-store', credentials: 'omit' }); if (!r.ok) throw new Error('http ' + r.status); return r.json(); }
function load() {
  if (!loading) loading = Promise.all([get('curriculum.json').catch(() => null), get('index.json').catch(() => null), get('feedback/index.json').catch(() => null)]).then(([c, i, f]) => {
    cur = c; index = i && Array.isArray(i.lessons) ? { ...i, lessons: i.lessons.filter(l => validId(l.id)).sort((a, b) => a.n - b.n) } : { lessons: [] };
    fbIndex = (f && Array.isArray(f.items)) ? f.items : [];
    fromFeedback(fbIndex);
  });
  return loading;
}
async function lesson(id) {
  if (!validId(id)) return null;
  if (!lessons[id]) lessons[id] = await get('lessons/' + id + '.json').catch(() => null);
  return lessons[id];
}

/* ---------- сторінка ---------- */
function mount(el, c) {
  host = el; ctx = c || {};
  if (ctx.call && !ctx.demo) api = ctx.call;
  el.innerHTML = '<p class="empty big">Завантажую Академію…</p>';
  load().then(render);
  if (api) pull().then(ch => { if (ch || sync.state !== 'local') render(); });
}
function render() {
  if (!host || !host.isConnected || !index) return;
  const L = index.lessons, P = prog(), done = L.filter(l => (P[l.id] || {}).done).length, total = cur ? cur.plan.length : L.length;
  const next = L.find(l => !(P[l.id] || {}).done) || L[L.length - 1];
  // хвилини: пройдений урок — щонайменше його тривалість, непройдений — скільки реально провела в ньому
  const mins = Math.round(L.reduce((s, l) => { const p = P[l.id] || {}, real = (+p.sec || 0) / 60; return s + (p.done ? Math.max(+l.minutes || 0, real) : real); }, 0));
  const tabs = [['lessons', 'Уроки'], ['homework', 'Домашки'], ['program', 'Програма'], ['glossary', 'Словник']].map(([k, l]) => `<button type="button" data-acview="${k}" aria-pressed="${view === k}">${l}</button>`).join('');
  let body = '';
  if (!cur && !L.length) body = '<p class="empty big">Перший урок Академії зʼявиться тут найближчим часом.</p>';
  else if (view === 'program') body = renderProgram();
  else if (view === 'glossary') { body = '<div id="acGloss"><p class="empty">Збираю словник…</p></div>'; }
  else if (view === 'homework') { body = '<div id="acHw"><p class="empty">Збираю домашки…</p></div>'; }
  else body = (next ? hero(next) : '') + `<div class="ac-grid">${L.map(card).join('')}</div>` + examsPanel();
  host.innerHTML = `<section class="panel ac-head"><div class="panel-h"><h2>${esc((cur && cur.title) || 'Академія')}</h2><span class="mono">${done} / ${total} ПРОЙДЕНО</span></div>${syncBadge()}
    ${cur && cur.intro ? `<p class="lib-note">${text(cur.intro)}</p>` : ''}
    <div class="ac-stats"><div><b>${L.length}</b><span>уроків відкрито</span></div><div><b>${done}</b><span>пройдено</span></div><div><b>${streak()}</b><span>днів поспіль</span></div><div><b>${mins}</b><span>хвилин навчання</span></div></div>
    <div class="lr-bar"><i style="width:${total ? Math.round(done / total * 100) : 0}%"></i></div>
    <div class="ac-tabs" role="tablist">${tabs}</div></section>${body}`;
  if (view === 'glossary') glossary();
  if (view === 'homework') homeworks();
}
/* ---------- усі домашки: завдання, мої відповіді, відгук викладача ---------- */
const hwAnswers = id => { const a = store.get('stackup-ac-hw-' + id, {}); return Object.keys(a).filter(k => String(a[k] || '').trim()).length; };
async function homeworks() {
  const fbIds = new Set(fbIndex.map(x => x.lesson));
  const L = index.lessons.filter(l => hwAll || hwAnswers(l.id) || fbIds.has(l.id) || isDone(l.id));
  const [ls] = await Promise.all([Promise.all(L.map(l => lesson(l.id))), Promise.all(L.filter(l => fbIds.has(l.id) && !(l.id in feedback)).map(async l => { feedback[l.id] = await get('feedback/' + l.id + '.json').catch(() => null); }))]);
  const box = $('#acHw'); if (!box) return;
  const checked = L.filter(l => feedback[l.id]).length, answered = L.filter(l => hwAnswers(l.id) || (feedback[l.id] && feedback[l.id].answers)).length;
  const rows = L.map((l, k) => {
    const full = ls[k] || l, T = (full.homework && full.homework.tasks) || [], f = feedback[l.id];
    let a = store.get('stackup-ac-hw-' + l.id, {});
    if (!Object.values(a).some(v => String(v || '').trim()) && f && f.answers) a = f.answers;
    const n = T.filter((_, i) => String(a[i] || '').trim()).length;
    const st = f ? `<i class="pill mint">ПЕРЕВІРЕНО${f.grade ? ' · ' + esc(String(f.grade).toUpperCase()) : ''}</i>` : n && n >= T.length ? '<i class="pill lav">ЧЕКАЄ ПЕРЕВІРКИ</i>' : n ? `<i class="pill peach">${n} З ${T.length} ВІДПОВІДЕЙ</i>` : '<i class="pill line">НЕ РОЗПОЧАТО</i>';
    return `<details class="panel ac-hwl" style="--tc:${tone(l.track)}"><summary><span class="mono">${esc(String(l.n).padStart(3, '0'))} · ${esc(track(l.track).name.toUpperCase())}${f && f.date ? ' · ' + esc(fmtDay(f.date).toUpperCase()) : ''}</span><b>${esc(l.title)}</b>${st}</summary>
      ${T.map((t, i) => `<div class="ac-hwi"><span class="mono">ЗАВДАННЯ ${i + 1}</span><b>${esc(t.title)}</b><p class="ac-q-t">${text(t.text)}</p><div class="ac-ans${String(a[i] || '').trim() ? '' : ' none'}"><span class="mono">МОЯ ВІДПОВІДЬ</span><p>${String(a[i] || '').trim() ? text(a[i]) : 'Ще немає відповіді.'}</p></div></div>`).join('')}
      ${fbBlock(f)}
      <div class="ac-next"><button type="button" class="button ${n < T.length ? 'primary' : 'ghost'} sm" data-achwopen="${esc(l.id)}"><b>${n < T.length ? 'Відповісти' : 'Відкрити домашку'}</b><span>→</span></button></div></details>`;
  }).join('');
  box.innerHTML = `<section class="panel"><div class="panel-h"><h2>Домашки</h2><span class="mono">${answered} З ВІДПОВІДЯМИ · ${checked} ПЕРЕВІРЕНО</span></div>
    <p class="lib-note">Усі домашні завдання з твоїми відповідями і відгуками викладача. Натисни на урок, щоб розгорнути.</p>
    <div class="ac-tabs"><button type="button" data-achwall="0" aria-pressed="${!hwAll}">Мої</button><button type="button" data-achwall="1" aria-pressed="${hwAll}">Усі уроки</button></div></section>
    ${rows || '<p class="empty big">Ще немає домашок з відповідями. Пройди урок — і його домашка зʼявиться тут.</p>'}`;
}
// дні поспіль: будь-який день, коли вчилася (відкривала урок) або пройшла урок
function streak() {
  const days = new Set(store.get('stackup-ac-days', []));
  Object.values(prog()).forEach(p => { if (p.done) { const d = new Date(p.done); if (!isNaN(d)) days.add(dayKey(d)); } });
  let n = 0, d = new Date();
  const key = x => dayKey(x);
  if (!days.has(key(d))) d = new Date(d.getTime() - DAY);
  while (days.has(key(d))) { n++; d = new Date(d.getTime() - DAY); }
  return n;
}
function hero(l) {
  const p = prog()[l.id] || {}, t = track(l.track);
  const parts = STEPS.filter(([k]) => p[k]).length;
  return `<button type="button" class="ac-hero" data-aclesson="${esc(l.id)}" style="--tc:${tone(l.track)}">
    <span class="mono">${p.done ? 'ОСТАННІЙ УРОК' : parts ? 'ПРОДОВЖИТИ' : 'УРОК ДНЯ'} · ${esc(String(l.n).padStart(3, '0'))} · ${esc(t.name.toUpperCase())}</span>
    <b>${esc(l.title)}</b>${l.subtitle ? `<p>${text(l.subtitle)}</p>` : ''}
    <span class="ac-hero-f"><i class="mono">${esc(l.minutes || 20)} ХВ · ${esc(String(l.level || '').toUpperCase())}</i><span class="ac-steps">${STEPS.map(([k, n]) => `<em class="${p[k] ? 'on' : ''}" title="${n}"></em>`).join('')}</span><span class="ac-go">${p.done ? 'Повторити' : parts ? 'Продовжити' : 'Почати урок'} →</span></span></button>`;
}
function card(l) {
  const done = isDone(l.id);
  return `<button type="button" class="ac-card${done ? ' done' : ''}" data-aclesson="${esc(l.id)}" style="--tc:${tone(l.track)}"><span class="mono">${esc(String(l.n).padStart(3, '0'))} · ${esc(track(l.track).name.toUpperCase())}</span><b>${esc(l.title)}</b><span class="mono ac-meta">${esc(fmtDay(l.date))} · ${esc(l.minutes || 20)} ХВ${done ? ' · ✓ ПРОЙДЕНО' : ''}</span></button>`;
}
function renderProgram() {
  const pub = Object.fromEntries(index.lessons.map(l => [l.topic, l]));
  return `<div class="ac-prog">${cur.tracks.map(t => {
    const items = cur.plan.filter(p => p.track === t.id); const d = items.filter(p => pub[p.topic] && isDone(pub[p.topic].id)).length;
    return `<section class="panel ac-track" style="--tc:${TONE[t.tone] || TONE.stone}"><div class="panel-h"><h2>${esc(t.name)}</h2><span class="mono">${d} / ${items.length}</span></div><p class="ac-about">${text(t.about)}</p>${examBtn(t.id)}
      <ol>${items.map(p => { const l = pub[p.topic]; return l ? `<li class="pub${isDone(l.id) ? ' done' : ''}"><button type="button" data-aclesson="${esc(l.id)}"><b>${esc(p.title)}</b><small>${esc(p.focus)}</small></button><span class="mono">${isDone(l.id) ? '✓' : 'ВІДКРИТО'}</span></li>` : `<li><div><b>${esc(p.title)}</b><small>${esc(p.focus)}</small></div><span class="mono">ГОТУЄТЬСЯ</span></li>`; }).join('')}</ol></section>`;
  }).join('')}</div>`;
}
async function glossary() {
  const all = await Promise.all(index.lessons.map(l => lesson(l.id)));
  const box = $('#acGloss'); if (!box) return;
  const words = [];
  all.forEach(l => l && (l.glossary || []).forEach(w => words.push({ ...w, lesson: l })));
  words.sort((a, b) => String(a.term).localeCompare(String(b.term), 'uk'));
  box.innerHTML = `<section class="panel"><div class="panel-h"><h2>Словник</h2><span class="mono">${words.length} ТЕРМІНІВ</span></div><input class="ac-search" id="acQ" type="search" placeholder="Знайти термін: KPI, деплой, BATNA…" value="${esc(q)}" autocomplete="off"><dl class="ac-dict" id="acDict">${dict(words)}</dl></section>`;
  box._words = words;
}
function dict(words) {
  const s = q.trim().toLowerCase();
  const l = s ? words.filter(w => (w.term + ' ' + (w.en || '') + ' ' + w.meaning).toLowerCase().includes(s)) : words;
  return l.length ? l.map(w => `<div><dt><b>${esc(w.term)}</b>${w.en ? `<i>${esc(w.en)}</i>` : ''}</dt><dd>${text(w.meaning)}${w.example ? `<small>${text(w.example)}</small>` : ''}<button type="button" class="link mono" data-aclesson="${esc(w.lesson.id)}">УРОК ${esc(String(w.lesson.n).padStart(3, '0'))}</button></dd></div>`).join('') : '<p class="empty">Нічого не знайдено.</p>';
}

/* ---------- урок ---------- */
async function openLesson(id, startStep) {
  const l = await lesson(id); if (!l) { ctx.toast && ctx.toast('<span class="mono">АКАДЕМІЯ</span> <b>Урок не знайдено.</b>'); return; }
  if (!(id in feedback)) feedback[id] = await get('feedback/' + id + '.json').catch(() => null);
  open = l; sl = 0; revealed = {}; exam = null; studied(); timeStart();
  if (feedback[id]) fromFeedback([{ lesson: id, date: feedback[id].date }]);
  const fbk = feedback[id], saved = store.get('stackup-ac-hw-' + id, {});
  if (fbk && fbk.answers && typeof fbk.answers === 'object' && !Object.values(saved).some(v => String(v || '').trim())) store.set('stackup-ac-hw-' + id, Object.assign({}, fbk.answers));
  const p = prog()[id] || {};
  step = p.prep ? (p.slides ? (p.quiz != null ? 'hw' : 'quiz') : 'slides') : 'prep';
  if (startStep && STEPS.some(([k]) => k === startStep)) step = startStep; // зі сповіщення «Домашку перевірено» → одразу відгук
  let box = $('#acBox');
  if (!box) { box = document.createElement('div'); box.id = 'acBox'; box.className = 'ac-box'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); document.body.appendChild(box); }
  box.hidden = false; document.documentElement.classList.add('noscroll');
  drawLesson();
  if (startStep === 'hw') setTimeout(() => { const f = box.querySelector('.ac-fb'); if (f) f.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 250);
}
function closeLesson() { stopRec(); timeStop(); autoDone(open); flush(); const b = $('#acBox'); if (b) { b.hidden = true; b.innerHTML = ''; } open = null; exam = null; document.documentElement.classList.remove('noscroll'); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); render(); }
function drawLesson() {
  const l = open, box = $('#acBox'); if (!l || !box) return;
  const p = prog()[l.id] || {};
  const nav = STEPS.map(([k, n], i) => `<button type="button" data-acstep="${k}" aria-selected="${step === k}" class="${p[k] != null && p[k] !== false ? 'ok' : ''}"><i>${p[k] != null && p[k] !== false ? '✓' : i + 1}</i>${n}</button>`).join('');
  box.style.setProperty('--tc', tone(l.track));
  box.innerHTML = `<div class="ac-wrap"><header class="ac-top"><div><span class="mono">УРОК ${esc(String(l.n).padStart(3, '0'))} · ${esc(track(l.track).name.toUpperCase())} · ${esc(l.minutes || 20)} ХВ</span><h2>${esc(l.title)}</h2></div><button type="button" class="ac-x" data-acclose aria-label="Закрити">✕</button></header>
    <nav class="ac-nav" role="tablist">${nav}</nav><div class="ac-body">${stepBody(l, p)}</div></div>`;
  box.scrollTop = 0;
}
function nextStep(cur) { const i = STEPS.findIndex(([k]) => k === cur); return STEPS[i + 1] ? STEPS[i + 1][0] : null; }
function nextBtn(k, label) { const n = nextStep(k); return n ? `<div class="ac-next"><button type="button" class="button primary sm" data-acfinish="${k}"><b>${label || 'Далі: ' + STEPS.find(s => s[0] === n)[1]}</b><span>→</span></button></div>` : ''; }
function stepBody(l, p) {
  if (step === 'prep') {
    const P = l.prep || { items: [] };
    return `<section class="ac-sec"><h3>Перед уроком <span class="mono">${esc(P.minutes || '')} ХВ</span></h3>${(l.goals || []).length ? `<div class="ac-goals"><span class="mono">ПІСЛЯ УРОКУ ТИ ЗМОЖЕШ</span><ul>${l.goals.map(g => `<li>${text(g)}</li>`).join('')}</ul></div>` : ''}
      <div class="ac-prep">${(P.items || []).map(it => { const [i, n] = KIND[it.kind] || KIND.read; const u = safeUrl(it.url); return `<a class="ac-res" ${u ? `href="${esc(u)}" target="_blank" rel="noopener noreferrer"` : ''}><span class="ac-ic">${i}</span><span><span class="mono">${n.toUpperCase()} · ${esc(it.minutes || '')} ХВ · ${esc(it.source || '')}</span><b>${esc(it.title)}</b>${it.why ? `<small>${text(it.why)}</small>` : ''}</span><em>↗</em></a>`; }).join('')}</div>
      ${nextBtn('prep', 'Підготувалась, до презентації')}</section>`;
  }
  if (step === 'slides') return slides(l);
  if (step === 'summary') return `<section class="ac-sec"><h3>Конспект</h3><ol class="ac-sum">${(l.summary || []).map(s => `<li><span>${text(s)}</span></li>`).join('')}</ol>${nextBtn('summary')}</section>`;
  if (step === 'words') return `<section class="ac-sec"><h3>Нові слова уроку</h3><dl class="ac-dict">${(l.glossary || []).map(w => `<div><dt><b>${esc(w.term)}</b>${w.en ? `<i>${esc(w.en)}</i>` : ''}</dt><dd>${text(w.meaning)}${w.example ? `<small>${text(w.example)}</small>` : ''}</dd></div>`).join('')}</dl>${nextBtn('words', 'Далі: Тест')}</section>`;
  if (step === 'quiz') return quiz(l, p);
  return homework(l, p);
}
function slides(l) {
  const S = l.slides || [], s = S[sl] || {};
  return `<section class="ac-deck"><div class="ac-stage" id="acStage"><div class="ac-slide t-${esc(String(s.type || 'idea').replace(/[^a-z]/g, ''))}" data-n="${sl + 1} / ${S.length}">${slide(s, sl)}</div>
    <button type="button" class="ac-fs" data-acfs title="На весь екран">⤢</button></div>
    <div class="ac-ctl"><button type="button" class="ac-arr" data-acslide="-1" ${sl ? '' : 'disabled'} aria-label="Назад">←</button><div class="ac-dots">${S.map((_, k) => `<button type="button" data-acgo="${k}" aria-current="${k === sl}" aria-label="Слайд ${k + 1}"></button>`).join('')}</div>
    ${sl < S.length - 1 ? '<button type="button" class="ac-arr" data-acslide="1" aria-label="Далі">→</button>' : `<button type="button" class="button primary sm" data-acfinish="slides"><b>Далі: Конспект</b><span>→</span></button>`}</div></section>`;
}
const pct = (v, m) => Math.max(4, Math.min(100, Math.round((+v || 0) / (m || 1) * 100)));
function slide(s, k) {
  const h = s.title ? `<h4>${text(s.title)}</h4>` : '';
  switch (s.type) {
    case 'cover': return `<div class="sc-cover"><span class="mono">${esc(s.kicker || '')}</span><h3>${text(s.title)}</h3>${s.text ? `<p>${text(s.text)}</p>` : ''}</div>`;
    case 'case': return `${h}<div class="sc-case"><span class="pill">${esc(s.company || 'Кейс')}</span><p>${text(s.text)}</p>${s.question ? `<p class="sc-q"><span class="mono">ТВОЄ РІШЕННЯ?</span>${text(s.question)}</p>` : ''}${s.reveal ? (revealed[k] ? `<p class="sc-rev"><span class="mono">ЩО СТАЛОСЯ НАСПРАВДІ</span>${text(s.reveal)}</p>` : `<button type="button" class="button ghost sm" data-acreveal="${k}"><b>Подумала. Показати, що зробили</b><span>↓</span></button>`) : ''}</div>`;
    case 'idea': return `<div class="sc-idea">${s.title ? `<span class="mono">${esc(s.title)}</span>` : ''}<p>${text(s.text)}</p></div>`;
    case 'compare': return `${h}<div class="sc-cmp">${['left', 'right'].map((c, i) => `<div class="${i ? 'hi' : ''}"><span class="mono">${esc((s[c] || {}).title || '')}</span><ul>${((s[c] || {}).items || []).map(x => `<li>${text(x)}</li>`).join('')}</ul></div>`).join('<i>VS</i>')}</div>`;
    case 'list': return `${h}<ol class="sc-list">${(s.items || []).map(x => `<li><span>${text(x)}</span></li>`).join('')}</ol>`;
    case 'steps': return `${h}<ol class="sc-steps">${(s.items || []).map(x => `<li><span>${text(x)}</span></li>`).join('')}</ol>`;
    case 'quote': return `<figure class="sc-quote"><blockquote>${text(s.text)}</blockquote>${s.translation ? `<p>${text(s.translation)}</p>` : ''}<figcaption class="mono">— ${esc(s.author || '')}</figcaption></figure>`;
    case 'stat': return `<div class="sc-stat"><b>${esc(s.value)}</b><span>${text(s.label)}</span>${s.note ? `<p>${text(s.note)}</p>` : ''}</div>`;
    case 'bars': { const m = Math.max(...(s.data || []).map(d => +d.value || 0), 1); return `${h}<div class="sc-bars">${(s.data || []).map(d => `<div><span>${esc(d.label)}</span><i style="--w:${pct(d.value, m)}%"><em>${esc(d.value)}${esc(s.suffix || '')}</em></i></div>`).join('')}</div>${s.unit ? `<small class="mono">${esc(s.unit)}</small>` : ''}${s.note ? `<p class="sc-note">${text(s.note)}</p>` : ''}`; }
    case 'matrix': return `${h}<div class="sc-mx"><span class="mono sc-y">${esc(s.y || '')}</span><div class="sc-cells">${(s.cells || []).slice(0, 4).map((c, i) => `<div class="c${i}"><b>${esc(c.title)}</b><p>${text(c.text)}</p></div>`).join('')}</div><span class="mono sc-x">${esc(s.x || '')}</span></div>`;
    case 'cycle': { const n = (s.steps || []).length || 1; return `${h}<div class="sc-cyc"><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="38" /></svg>${s.center ? `<b class="sc-c">${esc(s.center)}</b>` : ''}${(s.steps || []).map((x, i) => { const a = -Math.PI / 2 + i * 2 * Math.PI / n; return `<span style="left:${(50 + 38 * Math.cos(a)).toFixed(1)}%;top:${(50 + 38 * Math.sin(a)).toFixed(1)}%">${text(x)}</span>`; }).join('')}</div>${s.note ? `<p class="sc-note">${text(s.note)}</p>` : ''}`; }
    case 'funnel': { const n = (s.steps || []).length || 1; return `${h}<div class="sc-fun">${(s.steps || []).map((x, i) => `<div style="--w:${100 - i * (55 / n)}%"><b>${esc(x.label)}</b>${x.value != null ? `<em>${esc(x.value)}</em>` : ''}${x.note ? `<small>${text(x.note)}</small>` : ''}</div>`).join('')}</div>`; }
    case 'pyramid': { const n = (s.levels || []).length || 1; return `${h}<div class="sc-pyr">${(s.levels || []).map((x, i) => `<div style="--w:${30 + i * (70 / n)}%"><b>${esc(x.label || x)}</b>${x.note ? `<small>${text(x.note)}</small>` : ''}</div>`).join('')}</div>`; }
    case 'timeline': return `${h}<ol class="sc-tl">${(s.steps || []).map(x => `<li><span class="mono">${esc(x.when)}</span><b>${text(x.what)}</b></li>`).join('')}</ol>`;
    case 'equation': return `${h}<div class="sc-eq">${(s.parts || []).map(x => /^[=+×÷−\-*/<>]$/.test(x) ? `<i>${esc(x)}</i>` : `<span>${text(x)}</span>`).join('')}</div>${s.note ? `<p class="sc-note">${text(s.note)}</p>` : ''}`;
    case 'dialog': return `${h}<div class="sc-dlg">${(s.lines || []).map(x => `<p class="${esc(String(x.who).replace(/[^a-z]/g, ''))}"><span class="mono">${esc({ client: 'КЛІЄНТ', bad: '✕ ТАК НЕ ВАРТО', good: '✓ КРАЩЕ ТАК', you: 'ТИ' }[x.who] || x.who)}</span>${text(x.text)}</p>`).join('')}</div>`;
    case 'term': return `<div class="sc-term"><b>${esc(s.term)}</b>${s.en ? `<i>${esc(s.en)}</i>` : ''}<p>${text(s.meaning)}</p>${s.example ? `<small>${text(s.example)}</small>` : ''}</div>`;
    case 'question': return `<div class="sc-ques"><span class="sc-qm">?</span>${s.title ? `<span class="mono">${esc(s.title)}</span>` : ''}<p>${text(s.text)}</p></div>`;
    default: return `${h}${s.text ? `<p>${text(s.text)}</p>` : ''}`;
  }
}
function quiz(l, p) {
  const ans = store.get('stackup-ac-quiz-' + l.id, {}), Q = l.quiz || [];
  const right = Q.filter((x, i) => ans[i] === x.answer).length, all = Q.every((_, i) => ans[i] != null);
  return `<section class="ac-sec"><h3>Тест <span class="mono">${right} / ${Q.length}</span></h3>${Q.map((x, i) => `<div class="ac-q"><b>${i + 1}. ${text(x.q)}</b><div>${x.options.map((o, j) => { const a = ans[i]; const cls = a == null ? '' : j === x.answer ? ' right' : j === a ? ' wrong' : ' dim'; return `<button type="button" class="ac-opt${cls}" data-acq="${i}:${j}" ${a != null ? 'disabled' : ''}>${text(o)}</button>`; }).join('')}</div>${ans[i] != null ? `<p class="ac-why">${ans[i] === x.answer ? '✓ Правильно. ' : '✕ Не зовсім. '}${text(x.why)}</p>` : ''}</div>`).join('')}
    ${all ? `<div class="ac-next"><button type="button" class="button ghost sm" data-acretry><b>Пройти ще раз</b><span>↺</span></button><button type="button" class="button primary sm" data-acfinish="quiz"><b>Далі: Домашка</b><span>→</span></button></div>` : ''}</section>`;
}
function homework(l, p) {
  const H = l.homework || { tasks: [] }, ans = store.get('stackup-ac-hw-' + l.id, {});
  return `<section class="ac-sec"><h3>Домашнє завдання <span class="mono">${esc(H.minutes || '')} ХВ</span></h3>${(H.tasks || []).map((t, i) => `<div class="ac-hw"><span class="mono">ЗАВДАННЯ ${i + 1}${t.deliverable ? ' · РЕЗУЛЬТАТ: ' + esc(t.deliverable.toUpperCase()) : ''}</span><b>${esc(t.title)}</b><p>${text(t.text)}</p>${field('achw-' + i, 'data-achw="' + i + '"', ans[i])}</div>`).join('')}
    ${H.review ? `<p class="lib-note">${text(H.review)}</p>` : ''}${fbBlock(feedback[l.id])}
    <div class="ac-next"><button type="button" class="button ghost sm" data-accopy><b>Скопіювати відповіді для Claude</b><span>⧉</span></button>${ctx.saveTask ? '<button type="button" class="button ghost sm" data-actask><b>Домашку в задачі</b><span>＋</span></button>' : ''}<button type="button" class="button primary sm" data-acdone><b>${p.done ? 'Пройдено ✓' : 'Урок пройдено'}</b><span>✓</span></button></div>
    ${(l.sources || []).length ? `<p class="mono v-hint">ДЖЕРЕЛА: ${l.sources.map(s => { const u = safeUrl(s.url); return u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(s.title)}</a>` : esc(s.title); }).join(' · ')}</p>` : ''}</section>`;
}
function fbBlock(f) {
  if (!f) return '';
  return `<div class="ac-fb"><span class="mono">ВІДГУК ВИКЛАДАЧА${f.grade ? ' · ' + esc(String(f.grade).toUpperCase()) : ''}${f.date ? ' · ' + esc(fmtDay(f.date).toUpperCase()) : ''}</span>${(f.items || []).map(x => `<div><b>${esc(x.title)}</b><p>${text(x.text)}</p></div>`).join('')}${f.next ? `<p class="tr-use"><span class="mono">НАСТУПНИЙ КРОК</span>${text(f.next)}</p>` : ''}</div>`;
}

/* ---------- голос ----------
   Три способи, від найнадійнішого:
   1) ЗАПИС + РОЗШИФРОВКА НА СЕРВЕРІ (Apps Script → Gemini, якщо в Script properties є GEMINI_KEY).
      Один дозвіл на мікрофон, жодних перезапусків — однаково працює на iPhone (і в застосунку з головного екрана), Android, компʼютері.
   2) Розпізнавання браузера (Chrome, Edge, Safari) — слова наживо. На iPhone без автоперезапусків
      (саме вони вішали сторінку: Safari щоразу заново вмикав мікрофон).
   3) Застосунок з головного екрана iPhone без сервера: Apple там вимикає розпізнавання для сайтів,
      тож відкриваємо клавіатуру й підказуємо натиснути 🎙 — диктування iPhone працює українською.
   Під полем — панель запису: таймер, жива лінія голосу, текст. Запис обмежено 5 хвилинами. */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const STANDALONE = (window.matchMedia && matchMedia('(display-mode: standalone)').matches) || navigator.standalone === true;
const CAN_REC = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);
const MAX_SEC = 300;
let rec = null, voiceSrv = null;
function voiceServer() { // чи вміє сервер розшифровувати (раз за сесію)
  if (!api || !CAN_REC) return Promise.resolve(false);
  if (!voiceSrv) voiceSrv = api({ action: 'voice' }).then(j => !!(j && j.server)).catch(() => false);
  return voiceSrv;
}
function field(id, attr, val) {
  const on = rec && rec.target === id;
  return `<div class="ac-field${on ? ' rec' : ''}"><textarea id="${id}" ${attr} rows="4" placeholder="Напиши або надиктуй відповідь (зберігається автоматично)">${esc(val || '')}</textarea><button type="button" class="ac-mic${on ? ' rec' : ''}" data-acmic="${id}" title="Відповісти голосом"><i></i><span>${on ? 'Готово' : 'Голосом'}</span></button></div>`;
}
function micState() {
  document.querySelectorAll('[data-acmic]').forEach(b => { const on = rec && rec.target === b.dataset.acmic; b.classList.toggle('rec', !!on); b.classList.toggle('wait', !!(on && rec.busy)); b.querySelector('span').textContent = on ? (rec.busy ? 'Розшифровую…' : 'Готово') : 'Голосом'; b.title = on ? 'Завершити запис' : 'Відповісти голосом'; });
  document.querySelectorAll('.ac-field').forEach(f => { const ta = f.querySelector('textarea'); const on = !!(rec && ta && rec.target === ta.id); f.classList.toggle('rec', on); if (!on) { const p = f.nextElementSibling; if (p && p.classList.contains('ac-live') && !p.classList.contains('keep')) p.remove(); } });
  if (rec) livePanel();
}
function livePanel(id) {
  const ta = document.getElementById(id || (rec && rec.target)); if (!ta) return null;
  const f = ta.closest('.ac-field'); let p = f.nextElementSibling; if (p && !p.classList.contains('ac-live')) p = null;
  if (!p) {
    p = document.createElement('div'); p.className = 'ac-live'; p.setAttribute('aria-live', 'polite');
    p.innerHTML = '<div class="ac-live-top"><i class="ac-dot"></i><span class="mono ac-live-st">СЛУХАЮ</span><canvas class="ac-wave" aria-hidden="true"></canvas><span class="mono ac-time">0:00</span></div><p class="ac-live-t"><em>Говори — слова з’являться тут і в полі вище.</em></p>';
    f.after(p);
  }
  return p;
}
function liveText(fin, interim) {
  const p = rec && livePanel(); if (!p) return;
  const t = p.querySelector('.ac-live-t'); if (!(fin + interim).trim()) return;
  const cut = Math.max(0, fin.length - Math.max(0, 220 - interim.length));
  t.innerHTML = (cut ? '…' : '') + esc(fin.slice(cut)) + (interim ? ' <i>' + esc(interim) + '</i>' : '');
}
function liveStatus(txt, html) { const p = rec && livePanel(); if (!p) return; p.querySelector('.ac-live-st').textContent = txt; if (html != null) p.querySelector('.ac-live-t').innerHTML = html; }
// підказка під полем, коли голос через клавіатуру (або помилка)
function hint(id, html) {
  const ta = document.getElementById(id); if (!ta) return;
  const f = ta.closest('.ac-field'); let p = f.nextElementSibling; if (p && p.classList.contains('ac-live')) p.remove();
  p = document.createElement('div'); p.className = 'ac-live keep ac-hint'; p.innerHTML = '<p class="ac-live-t">' + html + '</p>'; f.after(p);
  setTimeout(() => p.remove(), 14000);
}
function collect(results) {
  const fins = []; let interim = '';
  for (let i = 0; i < results.length; i++) {
    const t = String(results[i][0].transcript || '').trim(); if (!t) continue;
    if (results[i].isFinal) { const prev = fins[fins.length - 1]; if (prev && t.toLowerCase().startsWith(prev.toLowerCase())) fins[fins.length - 1] = t; else if (prev !== t) fins.push(t); }
    else interim += (interim ? ' ' : '') + t;
  }
  return { fin: fins.join(' '), interim };
}
function writeField(id, text) {
  const el = document.getElementById(id); if (!el) return;
  el.value = text; el.dispatchEvent(new Event('input', { bubbles: true }));
  el.style.height = ''; if (el.scrollHeight > el.clientHeight) el.style.height = Math.min(el.scrollHeight + 2, 460) + 'px';
}
// жива лінія: справжній рівень, якщо мікрофон уже відкритий (запис), інакше — від подій розпізнавання
function waveStart(s) {
  s.level = 0; s.pulse = 0; s.t0 = Date.now();
  const cv0 = (livePanel() || document).querySelector('.ac-wave'), color = cv0 ? getComputedStyle(cv0).color || '#ff8a7a' : '#ff8a7a';
  let last = 0;
  const draw = now => {
    if (rec !== s) return;
    s.raf = requestAnimationFrame(draw);
    if (now - last < 33) return; last = now; // ~30 кадрів/с вистачає, і телефон не гріється
    const p = livePanel(); const cv = p && p.querySelector('.ac-wave'); if (!cv) return;
    const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
    if (!w || !h) return;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
    let pts = [];
    if (s.an) {
      s.an.getByteTimeDomainData(s.buf);
      const b = s.buf, st = b.length / 96; let peak = 0;
      for (let i = 0; i < 96; i++) { const v = (b[Math.floor(i * st)] - 128) / 128; peak = Math.max(peak, Math.abs(v)); pts.push(v * 2.6); }
      s.level = s.level * .7 + Math.min(1, peak * 3) * .3;
    } else {
      s.pulse *= .93; s.level = s.level * .85 + s.pulse * .15;
      const tt = now / 160, a = .08 + s.level * .9;
      for (let i = 0; i < 96; i++) { const x = i / 95; pts.push(Math.sin(x * 14 + tt) * Math.sin(x * Math.PI) * a * (0.6 + 0.4 * Math.sin(x * 37 - tt * 1.7))); }
    }
    g.lineWidth = 2; g.lineJoin = g.lineCap = 'round'; g.strokeStyle = color;
    g.beginPath(); pts.forEach((v, i) => { const x = i / (pts.length - 1) * w, y = h / 2 + Math.max(-1, Math.min(1, v)) * (h / 2 - 2); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
    const sec = Math.floor((Date.now() - s.t0) / 1000); p.querySelector('.ac-time').textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
    p.style.setProperty('--lvl', s.level.toFixed(2));
    if (sec >= MAX_SEC && !s.stopping) { ctx.toast && ctx.toast('<span class="mono">ГОЛОС</span> <b>Максимум 5 хвилин — запис завершено.</b>'); stopRec(); }
  };
  s.raf = requestAnimationFrame(draw);
}
function release(s) {
  cancelAnimationFrame(s.raf); clearTimeout(s.guard);
  if (s.stream) { try { s.stream.getTracks().forEach(t => t.stop()); } catch (e) {} s.stream = null; }
  if (s.ac) { try { s.ac.close(); } catch (e) {} s.ac = null; s.an = null; }
}
function stopRec() {
  const s = rec; if (!s || s.stopping) return;
  s.stopping = true; liveStatus(s.mode === 'server' ? 'РОЗШИФРОВУЮ…' : 'ЗБЕРІГАЮ…');
  if (s.mode === 'server') { try { s.mr.state !== 'inactive' ? s.mr.stop() : finish(s); } catch (e) { finish(s); } return; }
  try { s.r.stop(); } catch (e) { finish(s); }
  s.guard = setTimeout(() => { if (rec === s) { try { s.r.abort(); } catch (e) {} finish(s); } }, 1500); // Safari інколи не надсилає onend
}
function finish(s, msg) {
  if (rec !== s) return;
  if (s.mode === 'speech') writeField(s.target, (s.base + ' ' + s.done + ' ' + s.cur).replace(/\s+/g, ' ').trim());
  release(s); rec = null; micState();
  if (msg) hint(s.target, esc(msg));
}
const VOICE_ERR = {
  'not-allowed': 'Дозволь доступ до мікрофона для цього сайту в налаштуваннях браузера.',
  'service-not-allowed': IOS ? 'iPhone не дає сайту розпізнавати мовлення. Натисни 🎙 на клавіатурі — диктування iPhone працює українською.' : 'Браузер заборонив розпізнавання мовлення. Відкрий кабінет у Chrome або Safari.',
  'audio-capture': 'Не бачу мікрофона. Перевір, що він підключений і не зайнятий іншою програмою.',
  'network': 'Розпізнаванню потрібен інтернет. Перевір зв’язок і спробуй ще раз.',
  'language-not-supported': 'Цей браузер не розпізнає українську. Спробуй Chrome або Safari.'
};
function keyboardVoice(id) {
  const ta = document.getElementById(id); if (!ta) return;
  ta.focus(); try { ta.setSelectionRange(ta.value.length, ta.value.length); } catch (e) {}
  hint(id, '<b>Натисни 🎙 на клавіатурі</b> (знизу, біля пробілу) і говори — текст одразу зʼявиться в полі. Якщо мікрофона немає: Параметри → Загальні → Клавіатура → «Увімкнути диктування».');
}
async function startRec(id) {
  const ta = document.getElementById(id); if (!ta) return;
  if (rec) { const prev = rec; stopRec(); if (rec === prev) finish(prev); }
  const s = { target: id, base: ta.value.trim(), done: '', cur: '', restarts: 0, stopping: false, mode: '', lesson: open && open.id, t0: Date.now() };
  rec = s; micState(); liveStatus('ВМИКАЮ МІКРОФОН…');
  const server = await voiceServer();
  if (rec !== s) return;
  if (server) return recordServer(s);
  if (SR && !(IOS && STANDALONE)) return listen(s);
  rec = null; micState();
  keyboardVoice(id);
}
// 1) запис цілим шматком → сервер розшифровує
async function recordServer(s) {
  s.mode = 'server';
  try { s.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { const id = s.target; release(s); rec = null; micState(); if (e && e.name === 'NotAllowedError') hint(id, esc(VOICE_ERR['not-allowed'])); else keyboardVoice(id); return; }
  if (rec !== s) { release(s); return; }
  const type = ['audio/mp4', 'audio/webm;codecs=opus', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/aac'].find(m => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
  try { s.mr = new MediaRecorder(s.stream, type ? { mimeType: type, audioBitsPerSecond: 32000 } : undefined); } catch (e) { s.mr = new MediaRecorder(s.stream); }
  const chunks = [];
  s.mr.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  s.mr.onstop = async () => {
    const blob = new Blob(chunks, { type: s.mr.mimeType || type || 'audio/mp4' }), long = Date.now() - s.t0;
    cancelAnimationFrame(s.raf); if (s.stream) { s.stream.getTracks().forEach(t => t.stop()); s.stream = null; }
    if (long < 800 || !blob.size) return finish(s, 'Не почула слів. Натисни «Голосом» і говори трохи довше.');
    s.busy = true; micState(); liveStatus('РОЗШИФРОВУЮ…', '<em>Секунду — перетворюю голос на текст…</em>');
    try {
      const audio = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(blob); });
      const q = (open && open.homework && (open.homework.tasks || [])[+String(s.target).replace(/\D/g, '')] || {}).title || '';
      const j = await api({ action: 'transcribe', audio, mime: blob.type, lang: 'ua', question: q });
      const txt = String((j && j.text) || '').trim();
      if (!txt) return finish(s, 'Не почула слів. Спробуй ще раз ближче до мікрофона.');
      const full = (s.base + ' ' + txt).trim();
      if (document.getElementById(s.target)) writeField(s.target, full);
      else if (s.lesson && /^achw-\d+$/.test(s.target)) { const a = store.get('stackup-ac-hw-' + s.lesson, {}); a[s.target.slice(5)] = full; store.set('stackup-ac-hw-' + s.lesson, a); touch(s.lesson); } // урок уже закрили — все одно зберігаємо
      finish(s);
    } catch (e) { finish(s, 'Не вдалося розшифрувати (' + (e.message || 'помилка') + '). Спробуй ще раз або натисни 🎙 на клавіатурі.'); }
  };
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    s.ac = new AC(); s.an = s.ac.createAnalyser(); s.an.fftSize = 1024; s.buf = new Uint8Array(s.an.fftSize);
    s.ac.createMediaStreamSource(s.stream).connect(s.an);
  } catch (e) { s.ac = null; s.an = null; }
  s.mr.start(1000);
  micState(); liveStatus('ЗАПИСУЮ', '<em>Говори спокійно, скільки треба. Натисни «Готово» — і текст зʼявиться в полі.</em>'); waveStart(s);
}
// 2) розпізнавання браузера
function listen(s) {
  s.mode = 'speech';
  const session = () => {
    const r = new SR(); r.lang = 'uk-UA'; r.continuous = !IOS; r.interimResults = true; r.maxAlternatives = 1;
    s.r = r; s.began = Date.now();
    let pending = 0;
    r.onresult = e => {
      if (rec !== s || s.r !== r) return;
      const { fin, interim } = collect(e.results);
      s.cur = (fin + ' ' + interim).trim(); s.pulse = 1; s.heard = true;
      if (pending) return; // оновлюємо поле не частіше за кадр — інакше довгий текст гальмує телефон
      pending = requestAnimationFrame(() => {
        pending = 0; if (rec !== s) return;
        const { fin: f2, interim: i2 } = collect(e.results), said = (s.done + ' ' + f2).trim();
        writeField(s.target, (s.base + ' ' + said + ' ' + i2).replace(/\s+/g, ' ').trim());
        liveText(said, i2); liveStatus('СЛУХАЮ');
      });
    };
    r.onspeechstart = () => { s.pulse = 1; };
    r.onsoundstart = () => { s.pulse = Math.max(s.pulse, .5); };
    r.onerror = e => { if (rec !== s) return; if (VOICE_ERR[e.error]) s.fatal = VOICE_ERR[e.error]; };
    r.onend = () => {
      if (rec !== s || s.r !== r) return;
      s.done = (s.done + ' ' + s.cur).trim(); s.cur = '';
      if (s.fatal) { const id = s.target, m = s.fatal, ios = IOS && /iPhone/.test(m); finish(s); if (ios) keyboardVoice(id); else hint(id, esc(m)); return; }
      // iPhone: без перезапусків (вони й вішали сторінку). Компʼютер: продовжуємо після паузи, але не по колу
      const quick = Date.now() - s.began < 1500;
      s.restarts = quick ? s.restarts + 1 : 0;
      if (s.stopping || IOS || s.restarts > 3 || Date.now() - s.t0 > MAX_SEC * 1000) return finish(s, IOS && !s.stopping ? 'Пауза — запис зупинився. Натисни «Голосом», щоб додати ще.' : '');
      liveStatus('СЛУХАЮ ДАЛІ');
      setTimeout(() => { if (rec === s && !s.stopping) { try { session(); } catch (err) { finish(s); } } }, 250 * (s.restarts + 1));
    };
    r.start();
  };
  try { session(); } catch (e) { const id = s.target; rec = null; micState(); keyboardVoice(id); return; }
  micState(); liveStatus('СЛУХАЮ'); waveStart(s);
}

/* ---------- міні-екзамени по напрямах ---------- */
const examBest = () => store.get('stackup-ac-exam', {});
const trackLessons = id => index.lessons.filter(l => l.track === id);
function examBtn(id) {
  const n = trackLessons(id).length, b = examBest()[id];
  if (n < 2) return `<p class="ac-exam-off mono">МІНІ-ЕКЗАМЕН ВІДКРИЄТЬСЯ ПІСЛЯ 2 УРОКІВ НАПРЯМУ</p>`;
  return `<button type="button" class="ac-exam-b" data-acexam="${esc(id)}"><b>Міні-екзамен</b><span class="mono">${b ? 'НАЙКРАЩЕ ' + b.best + '%' + (b.best >= 80 ? ' · СКЛАДЕНО ✓' : '') : n + ' УРОКИ · ~10 ХВ'}</span><em>→</em></button>`;
}
function examsPanel() {
  const t = ((cur && cur.tracks) || []).filter(x => trackLessons(x.id).length);
  if (!t.length) return '';
  return `<section class="panel ac-exams"><div class="panel-h"><h2>Міні-екзамени</h2><span class="mono">ЗАКРІПИТИ ЗНАННЯ ПО НАПРЯМУ</span></div><div class="ac-exam-g">${t.map(x => `<div style="--tc:${TONE[x.tone] || TONE.stone}"><span class="mono">${esc(x.name.toUpperCase())} · ${trackLessons(x.id).length} УР.</span>${examBtn(x.id)}</div>`).join('')}</div></section>`;
}
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
async function openExam(id) {
  const L = trackLessons(id); if (L.length < 2) return;
  const [file, ...ls] = await Promise.all([get('exams/' + id + '.json').catch(() => null), ...L.map(l => lesson(l.id))]);
  let qs = [];
  ls.forEach(l => l && (l.quiz || []).forEach(q => qs.push({ ...q, from: l.title })));
  qs = shuffle(qs).slice(0, file && (file.questions || []).length ? 6 : 12);
  if (file) qs = shuffle((file.questions || []).map(q => ({ ...q, from: 'Екзамен' })).concat(qs)).slice(0, 15);
  qs = qs.filter(q => Array.isArray(q.options) && q.options[q.answer] != null);
  exam = { track: id, qs, ans: {}, kase: file && file.case };
  open = null;
  let box = $('#acBox');
  if (!box) { box = document.createElement('div'); box.id = 'acBox'; box.className = 'ac-box'; box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); document.body.appendChild(box); }
  box.hidden = false; document.documentElement.classList.add('noscroll');
  drawExam();
}
function drawExam() {
  const box = $('#acBox'); if (!exam || !box) return;
  const t = track(exam.track), Q = exam.qs, a = exam.ans, all = Q.every((_, i) => a[i] != null), right = Q.filter((q, i) => a[i] === q.answer).length, pctv = Q.length ? Math.round(right / Q.length * 100) : 0;
  box.style.setProperty('--tc', tone(exam.track));
  const kv = store.get('stackup-ac-excase-' + exam.track, '');
  box.innerHTML = `<div class="ac-wrap"><header class="ac-top"><div><span class="mono">МІНІ-ЕКЗАМЕН · ${esc(t.name.toUpperCase())} · ${Q.length} ПИТАНЬ</span><h2>Перевір себе: ${esc(t.name)}</h2></div><button type="button" class="ac-x" data-acclose aria-label="Закрити">✕</button></header>
    <div class="ac-exbar"><i style="width:${Math.round(Object.keys(a).length / (Q.length || 1) * 100)}%"></i></div>
    <section class="ac-sec">${Q.map((x, i) => `<div class="ac-q"><span class="mono ac-from">${esc(x.from || '')}</span><b>${i + 1}. ${text(x.q)}</b><div>${x.options.map((o, j) => { const v = a[i]; const cls = v == null ? '' : j === x.answer ? ' right' : j === v ? ' wrong' : ' dim'; return `<button type="button" class="ac-opt${cls}" data-acexq="${i}:${j}" ${v != null ? 'disabled' : ''}>${text(o)}</button>`; }).join('')}</div>${a[i] != null ? `<p class="ac-why">${a[i] === x.answer ? '✓ Правильно. ' : '✕ Не зовсім. '}${text(x.why || '')}</p>` : ''}</div>`).join('')}
    ${exam.kase ? `<div class="ac-hw"><span class="mono">КЕЙС-ЗАВДАННЯ</span><b>${esc(exam.kase.title || 'Кейс')}</b><p>${text(exam.kase.text || '')}</p>${exam.kase.question ? `<p><b>${text(exam.kase.question)}</b></p>` : ''}${field('acexcase', 'data-acexcase', kv)}</div>` : ''}
    ${all ? `<div class="ac-result ${pctv >= 80 ? 'ok' : ''}"><b>${pctv}%</b><span>${pctv >= 80 ? 'Екзамен складено. Знання закріплені.' : 'Ще трохи. Переглянь уроки з помилками і перескладай.'}</span><small class="mono">${right} З ${Q.length} · ПРОХІДНИЙ БАЛ 80%</small></div>
    <div class="ac-next">${exam.kase ? '<button type="button" class="button ghost sm" data-acexcopy><b>Скопіювати кейс для Claude</b><span>⧉</span></button>' : ''}<button type="button" class="button ghost sm" data-acexam="${esc(exam.track)}"><b>Перескласти</b><span>↺</span></button><button type="button" class="button primary sm" data-acclose><b>Готово</b><span>✓</span></button></div>` : ''}</section></div>`;
}
function examAnswer(i, j) {
  exam.ans[i] = j;
  const Q = exam.qs;
  if (Q.every((_, k) => exam.ans[k] != null)) { const p = Math.round(Q.filter((q, k) => exam.ans[k] === q.answer).length / Q.length * 100); const b = examBest(); const o = b[exam.track] || {}; b[exam.track] = { best: Math.max(o.best || 0, p), last: p, date: new Date().toISOString() }; store.set('stackup-ac-exam', b); studied(); dirty('_meta'); }
  const y = $('#acBox').scrollTop; drawExam(); $('#acBox').scrollTop = y;
}

function copyHw() {
  const l = open, ans = store.get('stackup-ac-hw-' + l.id, {});
  const t = `Домашка до уроку ${l.n} «${l.title}» (Академія Stackup):\n\n` + (l.homework.tasks || []).map((x, i) => `${i + 1}. ${x.title}\n${(ans[i] || '— ще не відповіла').trim()}`).join('\n\n') + '\n\nДай, будь ласка, зворотний звʼязок як викладач.';
  if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => ctx.toast && ctx.toast('<span class="mono">СКОПІЙОВАНО</span> <b>Встав у чат з Claude.</b>'));
}

/* ---------- події ---------- */
document.addEventListener('click', e => {
  const t = e.target;
  const v = t.closest('[data-acview]'); if (v) { view = v.dataset.acview; store.set('stackup-ac-view', view); render(); return; }
  const ol = t.closest('[data-aclesson]'); if (ol) { openLesson(ol.dataset.aclesson); return; }
  const ho = t.closest('[data-achwopen]'); if (ho) { openLesson(ho.dataset.achwopen, 'hw'); return; }
  const ha = t.closest('[data-achwall]'); if (ha) { hwAll = ha.dataset.achwall === '1'; render(); return; }
  const ex = t.closest('[data-acexam]'); if (ex) { openExam(ex.dataset.acexam); return; }
  const mic = t.closest('[data-acmic]'); if (mic) { if (rec && rec.target === mic.dataset.acmic) stopRec(); else startRec(mic.dataset.acmic); return; }
  if (exam) {
    if (t.closest('[data-acclose]') || t.id === 'acBox') { closeLesson(); return; }
    const q = t.closest('[data-acexq]'); if (q) { const [i, j] = q.dataset.acexq.split(':').map(Number); examAnswer(i, j); return; }
    if (t.closest('[data-acexcopy]')) { const k = exam.kase || {}; const v = store.get('stackup-ac-excase-' + exam.track, ''); navigator.clipboard && navigator.clipboard.writeText(`Кейс міні-екзамену «${track(exam.track).name}» (Академія Stackup):\n${k.title || ''}\n${k.question || ''}\n\nМоя відповідь:\n${v || '—'}\n\nДай, будь ласка, зворотний звʼязок як викладач.`).then(() => ctx.toast && ctx.toast('<span class="mono">СКОПІЙОВАНО</span> <b>Встав у чат з Claude.</b>')); return; }
    return;
  }
  if (!open) return;
  if (t.closest('[data-acclose]') || t.id === 'acBox') { closeLesson(); return; }
  const st = t.closest('[data-acstep]'); if (st) { stopRec(); step = st.dataset.acstep; drawLesson(); return; }
  const fin = t.closest('[data-acfinish]'); if (fin) { const k = fin.dataset.acfinish; if (k !== 'quiz') setProg(open.id, { [k]: true }); step = nextStep(k) || k; drawLesson(); return; }
  const sd = t.closest('[data-acslide]'); if (sd) { go(sl + +sd.dataset.acslide); return; }
  const dg = t.closest('[data-acgo]'); if (dg) { go(+dg.dataset.acgo); return; }
  const rv = t.closest('[data-acreveal]'); if (rv) { revealed[+rv.dataset.acreveal] = true; redrawSlides(); return; }
  if (t.closest('[data-acfs]')) { const s = $('#acStage'); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else if (s && s.requestFullscreen) s.requestFullscreen().catch(() => {}); return; }
  const qa = t.closest('[data-acq]'); if (qa) { const [i, j] = qa.dataset.acq.split(':').map(Number); const a = store.get('stackup-ac-quiz-' + open.id, {}); a[i] = j; store.set('stackup-ac-quiz-' + open.id, a); touch(open.id); const Q = open.quiz || []; if (Q.every((_, k) => a[k] != null)) setProg(open.id, { quiz: Q.filter((x, k) => a[k] === x.answer).length }); drawLesson(); return; }
  if (t.closest('[data-acretry]')) { store.set('stackup-ac-quiz-' + open.id, {}); touch(open.id); drawLesson(); return; }
  if (t.closest('[data-accopy]')) { copyHw(); return; }
  if (t.closest('[data-actask]')) { const l = open; ctx.saveTask({ title: ('Домашка: ' + l.title).slice(0, 200), priority: 'normal', status: 'open', due: new Date(Date.now() + DAY).toISOString().slice(0, 10), lead: '', note: 'Академія, урок ' + l.n + '. ' + (l.homework.tasks || []).map(x => x.title).join('; ') }).then(x => x && ctx.toast && ctx.toast('<span class="mono">ЗАДАЧІ</span> <b>Додано.</b>')); return; }
  if (t.closest('[data-acdone]')) { const p = prog()[open.id] || {}; setProg(open.id, { hw: true, done: p.done || new Date().toISOString() }); ctx.toast && ctx.toast('<span class="mono">АКАДЕМІЯ</span> <b>Урок пройдено. Завтра буде новий.</b>'); closeLesson(); return; }
});
document.addEventListener('input', e => {
  if (e.target.matches('[data-acexcase]') && exam) { store.set('stackup-ac-excase-' + exam.track, e.target.value); return; }
  const h = e.target.closest('[data-achw]'); if (h && open) { const a = store.get('stackup-ac-hw-' + open.id, {}); a[h.dataset.achw] = h.value; store.set('stackup-ac-hw-' + open.id, a); touch(open.id); return; }
  if (e.target.id === 'acQ') { q = e.target.value; const box = $('#acGloss'), d = $('#acDict'); if (box && d && box._words) d.innerHTML = dict(box._words); }
});
document.addEventListener('keydown', e => {
  if (exam && e.key === 'Escape') { closeLesson(); return; }
  if (!open) return;
  if (e.key === 'Escape' && !document.fullscreenElement) { closeLesson(); return; }
  if (step !== 'slides' || /INPUT|TEXTAREA/.test(e.target.tagName)) return;
  if (e.key === 'ArrowRight' || e.key === ' ') { e.preventDefault(); go(sl + 1); }
  if (e.key === 'ArrowLeft') { e.preventDefault(); go(sl - 1); }
});
let tx = null;
document.addEventListener('touchstart', e => { if (open && step === 'slides' && e.target.closest('#acStage')) tx = e.touches[0].clientX; }, { passive: true });
document.addEventListener('touchend', e => { if (tx == null) return; const d = e.changedTouches[0].clientX - tx; tx = null; if (Math.abs(d) > 50) go(sl + (d < 0 ? 1 : -1)); }, { passive: true });
function go(n) { const S = (open && open.slides) || []; if (n < 0 || n >= S.length) return; sl = n; if (sl === S.length - 1) setProg(open.id, { slides: true }); redrawSlides(); }
function redrawSlides() {
  const fs = document.fullscreenElement && document.fullscreenElement.id === 'acStage';
  if (fs) { const s = open.slides[sl]; const el = $('#acStage .ac-slide'); el.className = 'ac-slide t-' + String(s.type || 'idea').replace(/[^a-z]/g, ''); el.dataset.n = (sl + 1) + ' / ' + open.slides.length; el.innerHTML = slide(s, sl); const b = $('.ac-body'); const tmp = document.createElement('div'); tmp.innerHTML = slides(open); b.querySelector('.ac-ctl').replaceWith(tmp.querySelector('.ac-ctl')); return; }
  const b = $('.ac-body'); if (b) b.innerHTML = slides(open);
}

// інші позначки в адмінці (базові уроки, ідеї росту) — теж на сервер
function metaChanged() { store.set('stackup-ac-mt', Date.now()); dirty('_meta'); }
window.StackupAcademy = { mount, open: openLesson, pull, isDone, metaChanged };
})();
