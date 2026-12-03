/* STACKUP. — голосові відповіді: кнопка мікрофона біля текстових полів.
   Клієнт натискає мікрофон, говорить, натискає ■ — і текст з’являється в полі
   (його можна одразу виправити).

   Як розпізнається мова:
   1) Запис + розшифровка на сервері (Apps Script → Gemini), якщо в Script
      properties є GEMINI_KEY. Працює однаково на iPhone (Safari, Chrome і
      вбудованих браузерах Instagram/Telegram), Android і комп’ютері.
   2) Інакше — вбудоване розпізнавання браузера (Chrome, Edge, Safari):
      текст з’являється наживо, поки людина говорить.
   Якщо не підходить жоден спосіб, кнопка просто не показується.

   Використання (спільний компонент, підходить і для адмінки):
     StackupVoice.init({
       root: '#stepBody',                         // де шукати поля (стежить за змінами)
       selector: 'textarea',                      // які поля отримують мікрофон
       endpoint: 'https://script.google.com/…/exec', // порожньо = лише браузерне розпізнавання
       lang: () => 'ua' | 'en',                   // мова підказок і розпізнавання
       question: el => 'текст питання'            // необов’язково: підказка для точнішої розшифровки
     });
   Після вставки тексту полю надсилається подія input (bubbles), тож звичайне
   збереження форми спрацьовує саме. */
(function () {
'use strict';

const MAX_SEC = 180;
const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
const CAN_REC = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia && window.MediaRecorder);

const TXT = {
  ua: {
    mic: 'Відповісти голосом', stop: 'Завершити запис',
    rec: 'Говоріть… натисніть ■, щоб завершити', live: 'Слухаю… натисніть ■, щоб завершити',
    busy: 'Розшифровую…', done: 'Готово, текст можна виправити',
    retry: 'Спробувати ще раз', fail: 'Не вдалося розшифрувати.',
    denied: 'Немає доступу до мікрофона. Дозвольте його в налаштуваннях браузера або відкрийте бриф у Safari чи Chrome.',
    empty: 'Не почули слів. Спробуйте ще раз ближче до мікрофона.',
    nomic: 'Цей браузер не дає записати голос. Відкрийте бриф у Safari чи Chrome.',
    limit: 'Максимум 3 хвилини, запис завершено.'
  },
  en: {
    mic: 'Answer by voice', stop: 'Stop recording',
    rec: 'Speak… tap ■ to finish', live: 'Listening… tap ■ to finish',
    busy: 'Transcribing…', done: 'Done, you can edit the text',
    retry: 'Try again', fail: 'Couldn’t transcribe.',
    denied: 'No access to the microphone. Allow it in your browser settings or open the brief in Safari or Chrome.',
    empty: 'We didn’t catch any words. Try again a bit closer to the mic.',
    nomic: 'This browser can’t record voice. Open the brief in Safari or Chrome.',
    limit: 'Maximum 3 minutes, recording finished.'
  }
};

const ICON_MIC = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11.5" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3"/></svg>';
const ICON_STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="7" y="7" width="10" height="10" rx="2"/></svg>';

let opts = null, serverOk = null, active = null;

function t(k) { const l = opts && opts.lang && opts.lang() === 'en' ? 'en' : 'ua'; return TXT[l][k]; }
function $(s, r) { return typeof s === 'string' ? (r || document).querySelector(s) : s; }

/* ---------- сервер ---------- */
async function post(body) {
  const res = await fetch(opts.endpoint, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body: JSON.stringify(body) });
  return res.json();
}
function checkServer() {
  if (!opts.endpoint || !CAN_REC) return Promise.resolve(false);
  if (!serverOk) serverOk = post({ action: 'voice' }).then(j => !!(j && j.ok && j.server)).catch(() => false);
  return serverOk;
}
function toBase64(blob) {
  return new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1] || ''); r.onerror = no; r.readAsDataURL(blob); });
}

/* ---------- поле ---------- */
function enhance(el) {
  if (el.dataset.voice === 'on' || el.dataset.voice === 'off') return;
  el.dataset.voice = 'on';
  checkServer(); // заздалегідь, щоб натискання мікрофона спрацьовувало одразу
  const wrap = document.createElement('span');
  wrap.className = 'vx' + (el.tagName === 'TEXTAREA' ? ' vx-area' : '');
  el.parentNode.insertBefore(wrap, el);
  wrap.appendChild(el);
  const btn = document.createElement('button');
  btn.type = 'button'; btn.className = 'vx-btn'; btn.innerHTML = ICON_MIC;
  btn.setAttribute('aria-label', t('mic')); btn.title = t('mic');
  const status = document.createElement('span');
  status.className = 'vx-status'; status.setAttribute('aria-live', 'polite'); status.hidden = true;
  wrap.appendChild(btn); wrap.after(status);
  btn.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); toggle(el, btn, status); });
}
function scan() {
  const root = $(opts.root); if (!root) return;
  root.querySelectorAll(opts.selector).forEach(enhance);
  // мова кнопок могла змінитися
  root.querySelectorAll('.vx-btn:not(.on)').forEach(b => { b.setAttribute('aria-label', t('mic')); b.title = t('mic'); });
}

// поле могло перемалюватися під час запису: шукаємо актуальне за name
function liveField(s) {
  if (s.el.isConnected) return s.el;
  const root = $(opts.root);
  return (s.el.name && root && root.querySelector(`[name="${CSS.escape(s.el.name)}"]`)) || s.el;
}
function liveUi(s) {
  const el = liveField(s);
  const wrap = el.closest('.vx');
  return wrap ? { el, btn: wrap.querySelector('.vx-btn'), status: wrap.nextElementSibling } : { el, btn: s.btn, status: s.status };
}
function insert(s, text, base) {
  const { el } = liveUi(s);
  const before = base != null ? base : el.value;
  const sep = before && !/\s$/.test(before) ? ' ' : '';
  el.value = before + sep + text;
  el.dispatchEvent(new Event('input', { bubbles: true }));
  if (el.tagName === 'TEXTAREA') { el.style.height = ''; if (el.scrollHeight > el.clientHeight) el.style.height = Math.min(el.scrollHeight + 2, 420) + 'px'; }
}
function say(s, msg, kind, action) {
  const { status } = liveUi(s);
  if (!status) return;
  clearTimeout(status._t);
  status.hidden = !msg; status.className = 'vx-status' + (kind ? ' vx-' + kind : '');
  status.textContent = msg || '';
  if (action) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label;
    b.addEventListener('click', e => { e.preventDefault(); action.run(); });
    status.append(' ', b);
  }
  if (kind === 'ok' || kind === 'err') status._t = setTimeout(() => { status.hidden = true; }, kind === 'ok' ? 2600 : 9000);
}
function setOn(s, on) {
  const { btn, el } = liveUi(s);
  if (btn) { btn.classList.toggle('on', on); btn.innerHTML = on ? ICON_STOP : ICON_MIC; btn.setAttribute('aria-label', on ? t('stop') : t('mic')); btn.title = btn.getAttribute('aria-label'); btn.style.removeProperty('--lvl'); }
  const w = el.closest('.vx'); if (w) w.classList.toggle('vx-rec', on);
}
function clock(sec) { return Math.floor(sec / 60) + ':' + String(sec % 60).padStart(2, '0'); }

/* ---------- кнопка ---------- */
async function toggle(el, btn, status) {
  if (active && active.el === el) return active.stop();
  if (active) active.stop();
  const s = { el, btn, status };
  active = s;
  const useServer = await checkServer();
  if (active !== s) return;
  if (useServer) return record(s);
  if (SR) return listen(s);
  active = null;
  say(s, t('nomic'), 'err');
}

/* запис → сервер */
async function record(s) {
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); }
  catch (e) { active = null; return say(s, e && e.name === 'NotAllowedError' ? t('denied') : t('nomic'), 'err'); }
  if (active !== s) { stream.getTracks().forEach(x => x.stop()); return; }
  const type = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/webm', 'audio/aac'].find(m => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
  let rec;
  try { rec = new MediaRecorder(stream, type ? { mimeType: type, audioBitsPerSecond: 48000 } : undefined); }
  catch (e) { rec = new MediaRecorder(stream); }
  const chunks = [];
  rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
  const started = Date.now();
  let ac = null, raf = 0, tick = 0, hitLimit = false;
  // рівень гучності → пульсація кнопки
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    ac = new AC(); const an = ac.createAnalyser(); an.fftSize = 256;
    ac.createMediaStreamSource(stream).connect(an);
    const buf = new Uint8Array(an.fftSize);
    const loop = () => { an.getByteTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v - 128)); const { btn } = liveUi(s); if (btn) btn.style.setProperty('--lvl', Math.min(1, m / 50).toFixed(2)); raf = requestAnimationFrame(loop); };
    loop();
  } catch (e) { ac = null; }
  const show = () => { const sec = Math.floor((Date.now() - started) / 1000); say(s, '● ' + clock(sec) + ' · ' + t('rec'), 'rec'); if (sec >= MAX_SEC) { hitLimit = true; s.stop(); } };
  show(); tick = setInterval(show, 500);
  s.stop = () => { if (rec.state !== 'inactive') rec.stop(); };
  rec.onstop = async () => {
    clearInterval(tick); cancelAnimationFrame(raf);
    stream.getTracks().forEach(x => x.stop());
    if (ac) ac.close().catch(() => {});
    if (active === s) active = null;
    setOn(s, false);
    const blob = new Blob(chunks, { type: (rec.mimeType || type || 'audio/mp4') });
    if (Date.now() - started < 700 || !blob.size) return say(s, t('empty'), 'err');
    send(s, blob, hitLimit);
  };
  rec.start(1000);
  setOn(s, true);
}
async function send(s, blob, hitLimit) {
  say(s, t('busy'), 'busy');
  const { btn } = liveUi(s); if (btn) btn.classList.add('wait');
  const done = () => { const u = liveUi(s); if (u.btn) u.btn.classList.remove('wait'); };
  try {
    const q = opts.question ? opts.question(liveField(s)) : '';
    const j = await post({ action: 'transcribe', audio: await toBase64(blob), mime: blob.type, lang: opts.lang && opts.lang() === 'en' ? 'en' : 'ua', question: q || '' });
    done();
    if (!j || !j.ok) throw new Error(j && j.error || 'error');
    if (!j.text) return say(s, t('empty'), 'err');
    insert(s, j.text);
    say(s, hitLimit ? t('limit') : t('done'), 'ok');
  } catch (e) {
    done();
    say(s, t('fail'), 'err', { label: t('retry'), run: () => send(s, blob, false) });
  }
}

/* розпізнавання браузера (наживо) */
function listen(s) {
  const r = new SR();
  r.lang = opts.lang && opts.lang() === 'en' ? 'en-US' : 'uk-UA';
  r.continuous = true; r.interimResults = true; r.maxAlternatives = 1;
  let base = liveField(s).value, finals = '', stopped = false, heard = false, failed = false, restarts = 0;
  const started = Date.now();
  const text = (interim) => (finals + (interim ? (finals ? ' ' : '') + interim : '')).trim();
  r.onresult = e => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const x = e.results[i][0].transcript.trim();
      if (!x) continue;
      if (e.results[i].isFinal) finals = (finals ? finals + ' ' : '') + x; else interim = (interim ? interim + ' ' : '') + x;
    }
    heard = heard || !!text(interim);
    if (text(interim)) insert(s, text(interim), base);
  };
  r.onerror = e => {
    if (e.error === 'not-allowed' || e.error === 'service-not-allowed' || e.error === 'audio-capture') { stopped = true; failed = true; say(s, t('denied'), 'err'); }
  };
  r.onend = () => {
    // Safari і Chrome самі зупиняються після паузи — продовжуємо, поки людина не натисне ■
    if (!stopped && restarts < 40 && Date.now() - started < MAX_SEC * 1000) {
      restarts++; base = liveField(s).value; finals = '';
      try { r.start(); return; } catch (e) { /* впало — завершуємо */ }
    }
    clearInterval(tick);
    if (active === s) active = null;
    setOn(s, false);
    if (!failed) say(s, heard ? t('done') : t('empty'), heard ? 'ok' : 'err');
  };
  const show = () => { const sec = Math.floor((Date.now() - started) / 1000); say(s, '● ' + clock(sec) + ' · ' + t('live'), 'rec'); if (sec >= MAX_SEC) s.stop(); };
  s.stop = () => { stopped = true; try { r.stop(); } catch (e) {} };
  try { r.start(); } catch (e) { active = null; return say(s, t('nomic'), 'err'); }
  setOn(s, true);
  show(); const tick = setInterval(show, 500);
}

/* ---------- старт ---------- */
function init(o) {
  if (!SR && !CAN_REC) return; // браузер не вміє ні того, ні іншого — без кнопок
  opts = Object.assign({ selector: 'textarea', endpoint: '' }, o);
  document.documentElement.classList.add('has-voice');
  const go = () => {
    const root = $(opts.root);
    if (!root) return;
    scan();
    new MutationObserver(() => scan()).observe(root, { childList: true, subtree: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', go); else go();
}
window.StackupVoice = { init, refresh: () => opts && scan() };
})();
