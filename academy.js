/* STACKUP. — Академія: щоденні уроки рівня бізнес-школи (Стратегія → Навчання).
   Дані: content/academy/curriculum.json (програма), index.json (опубліковані уроки), lessons/<id>.json.
   Новий урок щодня додає Claude (запланована задача), прогрес і домашка зберігаються на цьому пристрої. */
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
let exam = null;
let view = store.get('stackup-ac-view', 'lessons'), q = '';
let open = null, step = 'slides', sl = 0, revealed = {};
const prog = () => store.get('stackup-ac-progress', {});
const setProg = (id, patch) => { const p = prog(); p[id] = { ...(p[id] || {}), ...patch }; store.set('stackup-ac-progress', p); };
const isDone = id => !!(prog()[id] || {}).done;
const track = id => ((cur && cur.tracks) || []).find(t => t.id === id) || { name: '', tone: 'stone' };
const tone = id => TONE[track(id).tone] || TONE.stone;
const fmtDay = d => { const x = new Date(d + 'T12:00:00'); return isNaN(x) ? '' : x.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short' }); };

async function get(u) { const r = await fetch(BASE + u + '?t=' + Date.now(), { cache: 'no-store', credentials: 'omit' }); if (!r.ok) throw new Error('http ' + r.status); return r.json(); }
function load() {
  if (!loading) loading = Promise.all([get('curriculum.json').catch(() => null), get('index.json').catch(() => null)]).then(([c, i]) => {
    cur = c; index = i && Array.isArray(i.lessons) ? { ...i, lessons: i.lessons.filter(l => validId(l.id)).sort((a, b) => a.n - b.n) } : { lessons: [] };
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
  el.innerHTML = '<p class="empty big">Завантажую Академію…</p>';
  load().then(render);
}
function render() {
  if (!host || !host.isConnected) return;
  const L = index.lessons, P = prog(), done = L.filter(l => (P[l.id] || {}).done).length, total = cur ? cur.plan.length : L.length;
  const next = L.find(l => !(P[l.id] || {}).done) || L[L.length - 1];
  const mins = L.filter(l => (P[l.id] || {}).done).reduce((s, l) => s + (+l.minutes || 0), 0);
  const tabs = [['lessons', 'Уроки'], ['program', 'Програма'], ['glossary', 'Словник']].map(([k, l]) => `<button type="button" data-acview="${k}" aria-pressed="${view === k}">${l}</button>`).join('');
  let body = '';
  if (!cur && !L.length) body = '<p class="empty big">Перший урок Академії зʼявиться тут найближчим часом.</p>';
  else if (view === 'program') body = renderProgram();
  else if (view === 'glossary') { body = '<div id="acGloss"><p class="empty">Збираю словник…</p></div>'; }
  else body = (next ? hero(next) : '') + `<div class="ac-grid">${L.map(card).join('')}</div>` + examsPanel();
  host.innerHTML = `<section class="panel ac-head"><div class="panel-h"><h2>${esc((cur && cur.title) || 'Академія')}</h2><span class="mono">${done} / ${total} ПРОЙДЕНО</span></div>
    ${cur && cur.intro ? `<p class="lib-note">${text(cur.intro)}</p>` : ''}
    <div class="ac-stats"><div><b>${L.length}</b><span>уроків відкрито</span></div><div><b>${done}</b><span>пройдено</span></div><div><b>${streak()}</b><span>днів поспіль</span></div><div><b>${mins}</b><span>хвилин навчання</span></div></div>
    <div class="lr-bar"><i style="width:${total ? Math.round(done / total * 100) : 0}%"></i></div>
    <div class="ac-tabs" role="tablist">${tabs}</div></section>${body}`;
  if (view === 'glossary') glossary();
}
function streak() {
  const days = new Set(Object.values(prog()).filter(p => p.done).map(p => String(p.done).slice(0, 10)));
  let n = 0, d = new Date();
  const key = x => x.toISOString().slice(0, 10);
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
  open = l; sl = 0; revealed = {}; exam = null;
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
function closeLesson() { stopRec(); const b = $('#acBox'); if (b) { b.hidden = true; b.innerHTML = ''; } open = null; exam = null; document.documentElement.classList.remove('noscroll'); if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); render(); }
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
// поле відповіді: текст або голос (розпізнавання мовлення браузера, українська)
function field(id, attr, val) {
  return `<div class="ac-field${rec && rec.target === id ? ' rec' : ''}"><textarea id="${id}" ${attr} rows="4" placeholder="Напиши або надиктуй відповідь (зберігається автоматично)">${esc(val || '')}</textarea><button type="button" class="ac-mic${rec && rec.target === id ? ' rec' : ''}" data-acmic="${id}" title="Відповісти голосом"><i></i><span>${rec && rec.target === id ? 'Готово' : 'Голосом'}</span></button></div>`;
}
function fbBlock(f) {
  if (!f) return '';
  return `<div class="ac-fb"><span class="mono">ВІДГУК ВИКЛАДАЧА${f.grade ? ' · ' + esc(String(f.grade).toUpperCase()) : ''}${f.date ? ' · ' + esc(fmtDay(f.date).toUpperCase()) : ''}</span>${(f.items || []).map(x => `<div><b>${esc(x.title)}</b><p>${text(x.text)}</p></div>`).join('')}${f.next ? `<p class="tr-use"><span class="mono">НАСТУПНИЙ КРОК</span>${text(f.next)}</p>` : ''}</div>`;
}

/* ---------- голос ----------
   Розпізнавання мовлення браузера (українська). Поки говориш:
   · під полем горить панель запису: таймер і жива лінія голосу;
   · слова з’являються одразу (сірим — те, що ще уточнюється, звичайним — уже розпізнане);
   · якщо браузер сам обірвав розпізнавання (пауза, хвилина тиші), запис тихо продовжується, доки не натиснеш «Готово».
   Текст збирається з усіх результатів заново на кожну подію — так не губляться й не дублюються слова (Safari, Android). */
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let rec = null;
function micState() {
  document.querySelectorAll('[data-acmic]').forEach(b => { const on = rec && rec.target === b.dataset.acmic; b.classList.toggle('rec', !!on); b.querySelector('span').textContent = on ? 'Готово' : 'Голосом'; b.title = on ? 'Завершити запис' : 'Відповісти голосом'; });
  document.querySelectorAll('.ac-field').forEach(f => { const ta = f.querySelector('textarea'); const on = !!(rec && ta && rec.target === ta.id); f.classList.toggle('rec', on); if (!on) { const p = f.nextElementSibling; if (p && p.classList.contains('ac-live')) p.remove(); } });
  if (rec) livePanel();
}
function livePanel() {
  const ta = document.getElementById(rec.target); if (!ta) return null;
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
  const tail = (fin + ' ' + interim).trim(), t = p.querySelector('.ac-live-t');
  if (!tail) return;
  // показуємо останні ~220 символів сказаного: тверде — звичайним, ще не остаточне — сірим
  const cut = Math.max(0, fin.length - Math.max(0, 220 - interim.length));
  t.innerHTML = (cut ? '…' : '') + esc(fin.slice(cut)) + (interim ? ' <i>' + esc(interim) + '</i>' : '');
}
function liveStatus(txt) { const p = rec && livePanel(); if (p) p.querySelector('.ac-live-st').textContent = txt; }

// збирає текст із усіх результатів сесії; ловить дубль Android («привіт» → «привіт як справи» як окремий підсумок)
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

/* жива лінія голосу: справжній рівень з мікрофона; на iPhone — від подій розпізнавання
   (Safari не дає одночасно слухати мікрофон і розпізнавати, тож лінію не чіпаємо мікрофоном) */
async function waveStart(s) {
  s.level = 0; s.pulse = 0;
  if (!IOS && navigator.mediaDevices && navigator.mediaDevices.getUserMedia && (window.AudioContext || window.webkitAudioContext)) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (rec !== s) { stream.getTracks().forEach(t => t.stop()); return; }
      const ac = new (window.AudioContext || window.webkitAudioContext)(), an = ac.createAnalyser();
      an.fftSize = 1024; ac.createMediaStreamSource(stream).connect(an);
      s.audio = { stream, ac, an, buf: new Uint8Array(an.fftSize) };
    } catch (e) { /* без доступу — лінія від подій розпізнавання */ }
  }
  const t0 = Date.now();
  const draw = () => {
    if (rec !== s) return;
    const p = livePanel(); const cv = p && p.querySelector('.ac-wave');
    if (cv) {
      const w = cv.clientWidth, h = cv.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1);
      if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
      const g = cv.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, w, h);
      let pts = [];
      if (s.audio) {
        s.audio.an.getByteTimeDomainData(s.audio.buf);
        const b = s.audio.buf, step = b.length / 96; let peak = 0;
        for (let i = 0; i < 96; i++) { const v = (b[Math.floor(i * step)] - 128) / 128; peak = Math.max(peak, Math.abs(v)); pts.push(v); }
        s.level = s.level * .7 + Math.min(1, peak * 3) * .3;
        pts = pts.map(v => v * 2.6);
      } else {
        s.pulse *= .93; s.level = s.level * .85 + s.pulse * .15;
        const tt = Date.now() / 160, a = .08 + s.level * .9;
        for (let i = 0; i < 96; i++) { const x = i / 95; pts.push(Math.sin(x * 14 + tt) * Math.sin(x * Math.PI) * a * (0.6 + 0.4 * Math.sin(x * 37 - tt * 1.7))); }
      }
      g.lineWidth = 2; g.lineJoin = g.lineCap = 'round';
      g.strokeStyle = getComputedStyle(cv).color || '#ff8a7a';
      g.beginPath(); pts.forEach((v, i) => { const x = i / (pts.length - 1) * w, y = h / 2 + Math.max(-1, Math.min(1, v)) * (h / 2 - 2); i ? g.lineTo(x, y) : g.moveTo(x, y); }); g.stroke();
      const tm = p.querySelector('.ac-time'), sec = Math.floor((Date.now() - t0) / 1000); tm.textContent = Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0');
      p.style.setProperty('--lvl', s.level.toFixed(2));
    }
    s.raf = requestAnimationFrame(draw);
  };
  s.raf = requestAnimationFrame(draw);
}
function waveStop(s) {
  cancelAnimationFrame(s.raf);
  if (s.audio) { try { s.audio.stream.getTracks().forEach(t => t.stop()); s.audio.ac.close(); } catch (e) {} s.audio = null; }
}

function stopRec() {
  const s = rec; if (!s) return;
  s.stopping = true; liveStatus('ЗБЕРІГАЮ…');
  try { s.r.stop(); } catch (e) { finish(s); }
  setTimeout(() => { if (rec === s) finish(s); }, 1500); // Safari інколи не надсилає onend
}
function finish(s, msg) {
  if (rec !== s) return;
  writeField(s.target, (s.base + ' ' + s.done + ' ' + s.cur).replace(/\s+/g, ' ').trim());
  waveStop(s); rec = null; micState();
  if (msg) ctx.toast && ctx.toast('<span class="mono">ГОЛОС</span> <b>' + msg + '</b>');
}
const VOICE_ERR = {
  'not-allowed': 'Дозволь доступ до мікрофона для цього сайту в налаштуваннях браузера.',
  'service-not-allowed': IOS ? 'Увімкни диктування: Параметри → Загальні → Клавіатура → «Увімкнути диктування», і дозволь мікрофон для Safari.' : 'Браузер заборонив розпізнавання мовлення. Відкрий кабінет у Chrome або Safari.',
  'audio-capture': 'Не бачу мікрофона. Перевір, що він підключений і не зайнятий іншою програмою.',
  'network': 'Розпізнаванню потрібен інтернет. Перевір зв’язок і спробуй ще раз.',
  'language-not-supported': 'Цей браузер не розпізнає українську. Спробуй Chrome або Safari.'
};
function startRec(id) {
  const ta = document.getElementById(id); if (!ta) return;
  if (!SR) { ctx.toast && ctx.toast('<span class="mono">ГОЛОС</span> <b>Цей браузер не розпізнає мовлення. Натисни мікрофон на клавіатурі телефона або відкрий у Chrome чи Safari.</b>'); return; }
  if (rec) { const prev = rec; stopRec(); finish(prev); }
  const s = { target: id, base: ta.value.trim(), done: '', cur: '', restarts: 0, stopping: false };
  rec = s;
  const session = () => {
    const r = new SR(); r.lang = 'uk-UA'; r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
    s.r = r;
    r.onresult = e => {
      if (rec !== s || s.r !== r) return;
      const { fin, interim } = collect(e.results);
      s.cur = (fin + ' ' + interim).trim(); s.pulse = 1; s.restarts = 0;
      const said = (s.done + ' ' + fin).trim();
      writeField(id, (s.base + ' ' + said + ' ' + interim).replace(/\s+/g, ' ').trim());
      liveText(said, interim); liveStatus('СЛУХАЮ');
    };
    r.onspeechstart = () => { s.pulse = 1; };
    r.onsoundstart = () => { s.pulse = Math.max(s.pulse, .5); };
    r.onerror = e => { if (rec !== s) return; if (VOICE_ERR[e.error]) { s.fatal = VOICE_ERR[e.error]; } };
    r.onend = () => {
      if (rec !== s || s.r !== r) return;
      s.done = (s.done + ' ' + s.cur).trim(); s.cur = ''; // усе сказане (і остаточне, і ще сіре) лишається в тексті
      if (s.fatal) return finish(s, s.fatal);
      if (s.stopping || ++s.restarts > 8) return finish(s);
      liveStatus('СЛУХАЮ ДАЛІ');
      setTimeout(() => { if (rec === s && !s.stopping) { try { session(); } catch (err) { finish(s); } } }, 120);
    };
    r.start();
  };
  try { session(); } catch (e) { rec = null; ctx.toast && ctx.toast('<span class="mono">ГОЛОС</span> <b>Не вдалося увімкнути мікрофон. Спробуй ще раз.</b>'); return; }
  micState(); waveStart(s);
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
  if (Q.every((_, k) => exam.ans[k] != null)) { const p = Math.round(Q.filter((q, k) => exam.ans[k] === q.answer).length / Q.length * 100); const b = examBest(); const o = b[exam.track] || {}; b[exam.track] = { best: Math.max(o.best || 0, p), last: p, date: new Date().toISOString() }; store.set('stackup-ac-exam', b); }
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
  const qa = t.closest('[data-acq]'); if (qa) { const [i, j] = qa.dataset.acq.split(':').map(Number); const a = store.get('stackup-ac-quiz-' + open.id, {}); a[i] = j; store.set('stackup-ac-quiz-' + open.id, a); const Q = open.quiz || []; if (Q.every((_, k) => a[k] != null)) setProg(open.id, { quiz: Q.filter((x, k) => a[k] === x.answer).length }); drawLesson(); return; }
  if (t.closest('[data-acretry]')) { store.set('stackup-ac-quiz-' + open.id, {}); drawLesson(); return; }
  if (t.closest('[data-accopy]')) { copyHw(); return; }
  if (t.closest('[data-actask]')) { const l = open; ctx.saveTask({ title: ('Домашка: ' + l.title).slice(0, 200), priority: 'normal', status: 'open', due: new Date(Date.now() + DAY).toISOString().slice(0, 10), lead: '', note: 'Академія, урок ' + l.n + '. ' + (l.homework.tasks || []).map(x => x.title).join('; ') }).then(x => x && ctx.toast && ctx.toast('<span class="mono">ЗАДАЧІ</span> <b>Додано.</b>')); return; }
  if (t.closest('[data-acdone]')) { const p = prog()[open.id] || {}; setProg(open.id, { hw: true, done: p.done || new Date().toISOString() }); ctx.toast && ctx.toast('<span class="mono">АКАДЕМІЯ</span> <b>Урок пройдено. Завтра буде новий.</b>'); closeLesson(); return; }
});
document.addEventListener('input', e => {
  if (e.target.matches('[data-acexcase]') && exam) { store.set('stackup-ac-excase-' + exam.track, e.target.value); return; }
  const h = e.target.closest('[data-achw]'); if (h && open) { const a = store.get('stackup-ac-hw-' + open.id, {}); a[h.dataset.achw] = h.value; store.set('stackup-ac-hw-' + open.id, a); return; }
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

window.StackupAcademy = { mount, open: openLesson };
})();
