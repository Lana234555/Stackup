// Scenario tests for the CRM login & security in backend/Code.gs
const { create } = require('./gas-mock');
const CODE = process.argv[2] ? [process.argv[2]] : ['Code.gs', 'TestBriefs.gs'].map(f => require('path').join(__dirname, '../backend', f));
let pass = 0, fail = 0;
const results = [];
function t(name, fn) {
  try { fn(); pass++; results.push(['✓', name]); }
  catch (e) { fail++; results.push(['✗', name + ' — ' + e.message]); }
}
function eq(a, b, m) { if (a !== b) throw new Error((m || '') + ' expected ' + JSON.stringify(b) + ' got ' + JSON.stringify(a)); }
function ok(c, m) { if (!c) throw new Error(m || 'assertion failed'); }
const MIN = 60000;

function fresh(code = '48271593') {
  const g = create(CODE);
  g.props.NEW_CODE = code;
  g.ctx.setup();
  return g;
}
const otpOf = g => { const m = g.mails[g.mails.length - 1]; return (m.subject.match(/(\d{6})$/) || [])[1]; };
function signIn(g, extra = {}) {
  const a = g.post({ action: 'login', code: '48271593', ua: 'Test', ...extra });
  if (a.token) return a;
  const b = g.post({ action: 'verify', challenge: a.challenge, otp: otpOf(g), ua: 'Test', ...extra });
  return b;
}
function seedBrief(g, client = { name: 'Олена', email: 'o@example.com' }, extra = {}) {
  return g.post({ action: 'submit', mode: 'none', client, summary: { type: 'Лендинг' }, sections: [], fileCount: 1, html: '<p>x</p>', website: '', ...extra });
}

t('connectTelegram: прибирає пробіли/лапки в токені і пояснює неправильний токен', () => {
  const g = fresh(); g.props.TG_TOKEN = ' "1234567890:AAH_test-token-abcdefghijklmnopqrstuv" '; g.ctx.connectTelegram(); eq(g.props.TG_TOKEN, '1234567890:AAH_test-token-abcdefghijklmnopqrstuv');
  const h = fresh(); h.props.TG_TOKEN = 'abc'; let e; try { h.ctx.connectTelegram(); } catch (x) { e = x; } ok(e && /1234567890:AA/.test(e.message), e && e.message);
});
/* ---------- коротка заявка з головної ---------- */
t('lead: заявка з сайту зберігається в таблиці й видна в CRM', () => {
  const g = fresh(); const r = g.post({ action: 'lead', name: 'Олена', email: 'o@example.com', phone: '+48 600 000 000', website: '' }); ok(r.ok && r.id, JSON.stringify(r));
  const s = signIn(g); const l = g.post({ action: 'list', token: s.token }); eq(l.items[0].mode, 'lead'); eq(l.items[0].phone, '+48 600 000 000');
  const d = g.post({ action: 'get', token: s.token, id: r.id }); ok(d.ok, JSON.stringify(d)); eq(d.files.length, 0); eq(d.record.client.email, 'o@example.com');
});
t('lead: Telegram отримує ім’я, email і телефон', () => {
  const g = fresh(); g.props.TG_TOKEN = 'tkn'; g.props.TG_CHAT = '42';
  g.post({ action: 'lead', name: '<b>Ann</b>', email: 'a@b.co', phone: '123' });
  const f = g.fetches.find(x => /sendMessage/.test(x.url)); ok(f, 'no telegram'); const body = JSON.parse(f.o.payload);
  ok(/Нова заявка з сайту/.test(body.text) && /a@b\.co/.test(body.text) && /123/.test(body.text)); ok(!body.text.includes('<b>Ann</b>'), 'name not escaped');
});
t('lead: без телефону або з поганим email відхиляється', () => {
  const g = fresh(); ok(!g.post({ action: 'lead', name: 'x', email: 'a@b.co', phone: '' }).ok); eq(g.post({ action: 'lead', name: 'x', email: 'nope', phone: '1' }).error, 'bad email');
});
t('lead: honeypot і ліміт працюють', () => {
  const g = fresh(); g.post({ action: 'lead', name: 'b', email: 'b@b.co', phone: '1', website: 'spam' }); eq(g.sheets['Заявки'].length, 1);
  let last; for (let i = 0; i < 31; i++) last = g.post({ action: 'lead', name: 'n', email: i + '@x.co', phone: '1' }); eq(last.error, 'too many requests');
});
t('lead: токен брифу на заявку з сайту не працює', () => {
  const g = fresh(); const r = g.post({ action: 'lead', name: 'x', email: 'a@b.co', phone: '1' });
  eq(g.post({ action: 'file', id: r.id, token: '', name: 'x', data: 'eA==' }).error, 'bad id or token');
});

/* ---------- налаштування коду ---------- */
t('setup: код зберігається лише як хеш, NEW_CODE видаляється', () => {
  const g = fresh();
  ok(!('NEW_CODE' in g.props), 'NEW_CODE still present');
  ok(g.props.CODE_HASH && g.props.CODE_SALT, 'no hash');
  ok(!JSON.stringify(g.props).includes('48271593'), 'plain code in properties');
  ok(!g.logs.join(' ').includes('48271593'), 'plain code in logs');
});
t('setup: надто короткий код відхиляється', () => { const g = create(CODE); g.props.NEW_CODE = '12345'; let e; try { g.ctx.setup(); } catch (x) { e = x; } ok(e, 'accepted'); ok(!g.props.CODE_HASH); ok(!('NEW_CODE' in g.props), 'rejected code left in props'); });
t('setup: прості коди (111111, 123456, 654321, qwerty1) відхиляються', () => {
  for (const c of ['111111', '123456', '654321', '1234567890', 'qwerty1', 'stackup2026']) { const g = create(CODE); g.props.NEW_CODE = c; let e; try { g.ctx.setup(); } catch (x) { e = x; } ok(e, c + ' accepted'); }
});
t('setup: старий ADMIN_KEY видаляється і більше не відкриває кабінет', () => {
  const g = create(CODE); g.props.ADMIN_KEY = 'oldkey123'; g.props.NEW_CODE = '48271593'; g.ctx.setup();
  ok(!g.props.ADMIN_KEY);
  eq(g.post({ action: 'list', key: 'oldkey123' }).error, 'unauthorized');
  eq(g.get({ action: 'list', key: 'oldkey123' }).error, 'unauthorized');
});
t('без коду (не налаштовано) вхід неможливий', () => { const g = create(CODE); g.ctx.setup(); eq(g.post({ action: 'login', code: 'anything1' }).error, 'not configured'); });

/* ---------- вхід ---------- */
t('правильний код → лист з одноразовим кодом, токена ще немає', () => {
  const g = fresh(); const r = g.post({ action: 'login', code: '48271593', ua: 'Chrome · macOS' });
  ok(r.ok && r.step === 'otp' && r.challenge && !r.token, JSON.stringify(r));
  ok(/^\d{6}$/.test(otpOf(g)), 'no otp mail'); eq(g.mails[0].to, 'lana@example.com');
  ok(r.to.includes('•••@example.com'), 'email not masked');
});
t('код + правильний код із листа → сесія, список заявок відкривається', () => {
  const g = fresh(); seedBrief(g); const s = signIn(g);
  ok(s.token && s.token.length >= 40, 'no token');
  const l = g.post({ action: 'list', token: s.token }); ok(l.ok && l.items.length === 1, JSON.stringify(l));
  ok(!('token' in l.items[0]) && !('folderId' in l.items[0]), 'list leaks token/folderId');
});
t('невірний код → відмова без підказок', () => { const g = fresh(); const r = g.post({ action: 'login', code: '00000001' }); eq(r.ok, false); eq(r.error, 'bad code'); eq(g.mails.length, 0); });
t('порожній код / не рядок / масив / обʼєкт → відмова', () => {
  const g = fresh();
  for (const c of ['', null, 48271593, ['48271593'], { $ne: 1 }, true]) { g.props.LOCK_UNTIL = '0'; g.props.FAILS = '0'; } for (const c of ['', null, 48271593, ['48271593'], { $ne: 1 }, true]) { g.props.FAILS = '0'; eq(g.post({ action: 'login', code: c }).error, 'bad code', String(c)); }
});
t('дуже довгий код (DoS на хешуванні) → відмова', () => { const g = fresh(); eq(g.post({ action: 'login', code: 'x'.repeat(100000) }).error, 'bad code'); });
t('код з пробілами / іншим регістром не підходить', () => { const g = fresh('Ab48271593'); eq(g.post({ action: 'login', code: 'ab48271593' }).error, 'bad code'); eq(g.post({ action: 'login', code: ' Ab48271593' }).error, 'bad code'); });
t('невірний код із листа → відмова; правильний після цього працює', () => {
  const g = fresh(); const a = g.post({ action: 'login', code: '48271593' });
  const wrong = otpOf(g) === '000000' ? '111111' : '000000';
  eq(g.post({ action: 'verify', challenge: a.challenge, otp: wrong }).error, 'bad otp');
  ok(g.post({ action: 'verify', challenge: a.challenge, otp: otpOf(g) }).token);
});
t('код із листа одноразовий: вдруге не спрацьовує', () => {
  const g = fresh(); const a = g.post({ action: 'login', code: '48271593' }); const otp = otpOf(g);
  ok(g.post({ action: 'verify', challenge: a.challenge, otp }).token);
  eq(g.post({ action: 'verify', challenge: a.challenge, otp }).error, 'expired');
});
t('код із листа діє лише 10 хв', () => {
  const g = fresh(); const a = g.post({ action: 'login', code: '48271593' }); const otp = otpOf(g);
  g.clock.offset += 11 * MIN; eq(g.post({ action: 'verify', challenge: a.challenge, otp }).error, 'expired');
});
t('повторне «Далі»: підходить код з будь-якого свіжого листа, але лише з правильним кодом кабінету', () => {
  const g = fresh(); g.post({ action: 'login', code: '48271593' }); const otp1 = otpOf(g);
  const b = g.post({ action: 'login', code: '48271593' });
  eq(g.post({ action: 'verify', challenge: 'forged-challenge', otp: otp1 }).error, 'expired');
  ok(g.post({ action: 'verify', challenge: b.challenge, otp: otp1 }).token, 'older mail code rejected');
});
t('старий код із листа не діє після 10 хв навіть з новим викликом', () => {
  const g = fresh(); g.post({ action: 'login', code: '48271593' }); const otp1 = otpOf(g);
  g.clock.offset += 11 * MIN; const b = g.post({ action: 'login', code: '48271593' });
  if (otpOf(g) !== otp1) eq(g.post({ action: 'verify', challenge: b.challenge, otp: otp1 }).error, 'bad otp');
});
t('без коду кабінету не можна одразу вгадувати код із листа', () => { const g = fresh(); eq(g.post({ action: 'verify', challenge: '', otp: '123456' }).error, 'expired'); });

/* ---------- підбір ---------- */
t('5 невдалих спроб → блокування 15 хв + лист вам', () => {
  const g = fresh();
  for (let i = 0; i < 4; i++) eq(g.post({ action: 'login', code: 'wrong' + i }).error, 'bad code');
  const r = g.post({ action: 'login', code: 'wrong5' }); eq(r.error, 'bad code');
  const l = g.post({ action: 'login', code: '48271593' }); ok(/^locked:\d+$/.test(l.error), 'not locked: ' + l.error);
  ok(g.mails.some(m => /заблоковано на 15 хв/.test(m.subject)), 'no lock mail');
});
t('під час блокування навіть правильний код не пускає', () => {
  const g = fresh(); for (let i = 0; i < 5; i++) g.post({ action: 'login', code: 'bad' + i });
  ok(/^locked/.test(g.post({ action: 'login', code: '48271593' }).error));
  g.clock.offset += 14 * MIN; ok(/^locked/.test(g.post({ action: 'login', code: '48271593' }).error));
  g.clock.offset += 2 * MIN; eq(g.post({ action: 'login', code: '48271593' }).step, 'otp');
});
t('повторне блокування довше: 15 → 30 → 60 хв', () => {
  const g = fresh(); const mins = [];
  for (let round = 0; round < 3; round++) {
    for (let i = 0; i < 5; i++) g.post({ action: 'login', code: 'bad' + i });
    const until = +g.props.LOCK_UNTIL; mins.push(Math.round((until - Date.now() - g.clock.offset) / MIN));
    g.clock.offset = until - Date.now() + 1000;
  }
  eq(mins.join(','), '15,30,60');
});
t('невірні коди з листа теж рахуються як спроби підбору', () => {
  const g = fresh();
  for (let i = 0; i < 5; i++) { const a = g.post({ action: 'login', code: '48271593' }); g.post({ action: 'verify', challenge: a.challenge, otp: otpOf(g) === '999999' ? '999998' : '999999' }); }
  ok(/^locked/.test(g.post({ action: 'login', code: '48271593' }).error));
});
t('5 невдалих кодів із листа → цей виклик анульовано', () => {
  const g = fresh(); g.props.FAILS = '0';
  const a = g.post({ action: 'login', code: '48271593' }); const otp = otpOf(g);
  for (let i = 0; i < 5; i++) { g.props.LOCK_UNTIL = '0'; g.post({ action: 'verify', challenge: a.challenge, otp: otp === '999999' ? '999998' : '999999' }); }
  g.props.LOCK_UNTIL = '0'; eq(g.post({ action: 'verify', challenge: a.challenge, otp }).error, 'expired');
});
t('успішний вхід скидає лічильник невдалих спроб', () => {
  const g = fresh(); for (let i = 0; i < 4; i++) g.post({ action: 'login', code: 'bad' + i });
  ok(signIn(g).token); eq(g.props.FAILS, '0');
});
t('unlockLogin() знімає блокування', () => { const g = fresh(); for (let i = 0; i < 5; i++) g.post({ action: 'login', code: 'b' + i }); g.ctx.unlockLogin(); eq(g.post({ action: 'login', code: '48271593' }).step, 'otp'); });

/* ---------- сесії ---------- */
t('без токена / з вигаданим токеном кабінет закритий (list, get, update, stages)', () => {
  const g = fresh(); const b = seedBrief(g);
  for (const tok of [undefined, '', 'x', 'A'.repeat(55), { $gt: '' }, ['a']])
    for (const a of [{ action: 'list' }, { action: 'get', id: b.id }, { action: 'update', id: b.id, status: 'done' }, { action: 'stages', stages: [{ id: 'new', name: 'X' }] }])
      eq(g.post({ ...a, token: tok }).error, 'unauthorized', a.action + ' ' + JSON.stringify(tok));
});
t('GET-запити більше не віддають дані (токен не потрапляє в адресу)', () => { const g = fresh(); const s = signIn(g); eq(g.get({ action: 'list', token: s.token }).error, 'unauthorized'); eq(g.get({ action: 'ping' }).ok, true); });
t('клієнтський токен брифу не відкриває кабінет', () => { const g = fresh(); const b = seedBrief(g); eq(g.post({ action: 'list', token: b.token }).error, 'unauthorized'); });
t('сесія діє 24 год від входу: годинами без дій не злітає, після 24 год — вихід', () => {
  const g = fresh(); const s = signIn(g);
  g.clock.offset += 8 * 3600000; ok(g.post({ action: 'list', token: s.token }).ok, '8h idle dropped');
  g.clock.offset += 15 * 3600000; ok(g.post({ action: 'list', token: s.token }).ok, '23h dropped');
  g.clock.offset += 61 * MIN; eq(g.post({ action: 'list', token: s.token }).error, 'unauthorized');
});
t('активність не продовжує сесію понад 24 год', () => { const g = fresh(); const s = signIn(g); for (let i = 0; i < 50; i++) { g.clock.offset += 29 * MIN; g.post({ action: 'list', token: s.token }); } eq(g.post({ action: 'list', token: s.token }).error, 'unauthorized'); });
t('сесій не більше 10: найстаріша відключається', () => { const g = fresh(); g.props.TWO_FACTOR = 'off'; const first = g.post({ action: 'login', code: '48271593' }).token; for (let i = 0; i < 10; i++) g.post({ action: 'login', code: '48271593' }); eq(g.post({ action: 'list', token: first }).error, 'unauthorized'); });
t('вихід скасовує сесію на сервері', () => { const g = fresh(); const s = signIn(g); g.post({ action: 'logout', token: s.token }); eq(g.post({ action: 'list', token: s.token }).error, 'unauthorized'); });
t('«Вийти на всіх пристроях» скасовує всі сесії і довірені пристрої', () => {
  const g = fresh(); const a = signIn(g, { trust: true }); const b = signIn(g);
  ok(a.device, 'no device token');
  g.post({ action: 'logoutAll', token: b.token });
  eq(g.post({ action: 'list', token: a.token }).error, 'unauthorized'); eq(g.post({ action: 'list', token: b.token }).error, 'unauthorized');
  eq(g.post({ action: 'login', code: '48271593', device: a.device }).step, 'otp', 'device still trusted');
});
t('зміна коду (setup з NEW_CODE) викидає всіх', () => { const g = fresh(); const s = signIn(g); g.props.NEW_CODE = '90817263'; g.ctx.setup(); eq(g.post({ action: 'list', token: s.token }).error, 'unauthorized'); eq(g.post({ action: 'login', code: '48271593' }).error, 'bad code'); });
t('токени сесій не зберігаються у відкритому вигляді', () => { const g = fresh(); const s = signIn(g); ok(!JSON.stringify(g.cacheStore).includes(s.token)); ok(!JSON.stringify(g.props).includes(s.token)); });

/* ---------- довірений пристрій ---------- */
t('довірений пристрій: код без листа, але код кабінету все одно потрібен', () => {
  const g = fresh(); const a = signIn(g, { trust: true }); const n = g.mails.length;
  const r = g.post({ action: 'login', code: '48271593', device: a.device }); ok(r.token, 'trusted login failed');
  ok(g.mails.length === n + 1 && /Вхід у CRM/.test(g.mails[n].subject), 'no login alert mail');
  eq(g.post({ action: 'login', code: 'wrongcode', device: a.device }).error, 'bad code');
});
t('довіра закінчується через 30 днів', () => { const g = fresh(); const a = signIn(g, { trust: true }); g.clock.offset += 31 * 864e5; eq(g.post({ action: 'login', code: '48271593', device: a.device }).step, 'otp'); });
t('вигаданий токен пристрою не дає пропустити лист', () => { const g = fresh(); signIn(g, { trust: true }); eq(g.post({ action: 'login', code: '48271593', device: 'Z'.repeat(55) }).step, 'otp'); });
t('не більше 5 довірених пристроїв', () => { const g = fresh(); const devs = []; for (let i = 0; i < 7; i++) devs.push(signIn(g, { trust: true }).device); eq(JSON.parse(g.props.TRUSTED).length, 5); eq(g.post({ action: 'login', code: '48271593', device: devs[0] }).step, 'otp'); ok(g.post({ action: 'login', code: '48271593', device: devs[6] }).token); });

/* ---------- публічний бриф ---------- */
t('Telegram: connectTelegram запам’ятовує чат, нова заявка приходить push-повідомленням з кнопкою в CRM', () => {
  const g = fresh(); g.props.TG_TOKEN = ' "1234567890:AAH_test-token-abcdefghijklmnopqrstuv" '; g.props.ADMIN_URL = 'https://stackup.studio/admin.html';
  g.ctx.connectTelegram(); eq(g.props.TG_CHAT, '777');
  const b = seedBrief(g); g.post({ action: 'finish', id: b.id, token: b.token, fileCount: 0 });
  const sent = g.fetches.filter(f => /sendMessage/.test(f.url)).map(f => JSON.parse(f.o.payload));
  ok(sent.length === 2 && /Нова заявка/.test(sent[1].text), JSON.stringify(sent));
  eq(sent[1].reply_markup.inline_keyboard[0][0].url, 'https://stackup.studio/admin.html#' + b.id);
});
t('без TG_TOKEN бриф працює і нічого не надсилає в Telegram', () => {
  const g = fresh(); const b = seedBrief(g); ok(g.post({ action: 'finish', id: b.id, token: b.token }).ok); eq(g.fetches.length, 0);
});
t('бриф працює як раніше: submit → file → finish → лист', () => {
  const g = fresh(); const b = seedBrief(g); ok(b.ok && b.token, JSON.stringify(b));
  ok(g.post({ action: 'file', id: b.id, token: b.token, field: 'specFiles', name: 'tz.pdf', type: 'application/pdf', data: Buffer.from('pdf').toString('base64') }).ok);
  ok(g.post({ action: 'finish', id: b.id, token: b.token, fileCount: 1 }).ok);
  ok(g.mails.some(m => /Нова заявка/.test(m.subject)));
});
t('після finish токен клієнта більше не додає файли', () => {
  const g = fresh(); const b = seedBrief(g); g.post({ action: 'finish', id: b.id, token: b.token });
  eq(g.post({ action: 'file', id: b.id, token: b.token, name: 'x', data: 'eA==' }).error, 'upload window closed');
});
t('чужий/підроблений токен брифу не додає файли', () => { const g = fresh(); const b = seedBrief(g); eq(g.post({ action: 'file', id: b.id, token: 'forged', name: 'x', data: 'eA==' }).error, 'bad id or token'); });
t('токен брифу в таблиці зберігається як хеш', () => { const g = fresh(); const b = seedBrief(g); ok(!JSON.stringify(g.sheets).includes(b.token)); });
t('формули в полях клієнта не виконуються в таблиці', () => {
  const g = fresh(); seedBrief(g, { name: '=IMPORTXML("http://evil","//a")', email: 'a@b.co', company: '+cmd', phone: '@SUM(1)' });
  const row = g.sheets['Заявки'][1];
  ok(row.every(v => !(typeof v === 'string' && /^[=+@]/.test(v))), 'formula stored raw: ' + JSON.stringify(row));
  const s = signIn(g); const l = g.post({ action: 'list', token: s.token }); eq(l.items[0].name, '=IMPORTXML("http://evil","//a")');
});
t('нотатки з формулою теж зберігаються як текст', () => { const g = fresh(); const b = seedBrief(g); const s = signIn(g); g.post({ action: 'update', token: s.token, id: b.id, notes: '=HYPERLINK("x")' }); const row = g.sheets['Заявки'][1]; ok(row[13].text === '=HYPERLINK("x")', JSON.stringify(row[13])); });
t('ліміт: не більше 30 брифів на годину', () => { const g = fresh(); let last; for (let i = 0; i < 31; i++) last = seedBrief(g, { name: 'n' + i, email: i + '@x.co' }); eq(last.error, 'too many requests'); g.clock.offset += 61 * MIN; ok(seedBrief(g).ok); });
t('невалідний email у брифі відхиляється', () => { const g = fresh(); eq(seedBrief(g, { name: 'x', email: 'not-an-email' }).error, 'bad email'); });
t('honeypot: бот із заповненим прихованим полем нічого не створює', () => { const g = fresh(); g.post({ action: 'submit', website: 'spam', client: { name: 'b', email: 'b@b.co' } }); eq(g.sheets['Заявки'].length, 1); });
t('небезпечний тип файлу (text/html) зберігається як бінарний', () => {
  const g = fresh(); const b = seedBrief(g); g.post({ action: 'file', id: b.id, token: b.token, field: 'x', name: 'a.html', type: 'text/html', data: Buffer.from('<script>').toString('base64') });
  const all = Object.values(g.drive).flatMap(f => f.files); ok(all.find(x => x.name === 'a.html').type === 'application/octet-stream');
});
t('шлях у назві файлу/поля не виходить за папку заявки', () => { const g = fresh(); const b = seedBrief(g); g.post({ action: 'file', id: b.id, token: b.token, field: '../../root', name: '../../x.pdf', data: 'eA==' }); const names = Object.values(g.drive).flatMap(f => f.files.map(x => x.name).concat([f.name])); ok(!names.some(n => n.includes('/')), names.join(',')); });

/* ---------- кабінет: перевірка даних ---------- */
t('неіснуючий етап / архів / шкідливий tone у колонках відфільтровано', () => {
  const g = fresh(); const s = signIn(g); const b = seedBrief(g);
  eq(g.post({ action: 'update', token: s.token, id: b.id, status: '<img onerror=x>' }).error, 'bad status');
  g.post({ action: 'stages', token: s.token, stages: [{ id: 'new', name: 'Нові', tone: 'acid' }, { id: 'x"><svg onload=1>', name: 'Bad', tone: '" onmouseover="x' }] });
  const st = JSON.parse(g.props.STAGES); ok(st.every(x => /^[a-z0-9_-]+$/.test(x.id) && ['acid', 'line'].includes(x.tone)), JSON.stringify(st));
});
t('помилки сервера не розкривають деталей реалізації', () => { const g = fresh(); const s = signIn(g); eq(g.post('{not json').error, 'server error'); eq(g.post({ action: 'get', token: s.token, id: 'nope' }).error, 'not found'); });
t('вимкнена 2FA (TWO_FACTOR=off): вхід лише за кодом, блокування працює', () => { const g = fresh(); g.props.TWO_FACTOR = 'off'; ok(g.post({ action: 'login', code: '48271593' }).token); for (let i = 0; i < 5; i++) g.post({ action: 'login', code: 'b' + i }); ok(/^locked/.test(g.post({ action: 'login', code: '48271593' }).error)); });
t('журнал входів ведеться в аркуші «Журнал»', () => { const g = fresh(); g.post({ action: 'login', code: 'bad' }); signIn(g); const log = g.sheets['Журнал'].map(r => r[1]); ok(log.includes('bad-code') && log.includes('login'), log.join(',')); });

t('старий формат хешу (2000 раундів) приймається і тихо оновлюється до швидкого', () => {
  const g = fresh(); const salt = g.props.CODE_SALT;
  g.props.CODE_HASH = g.ctx.stretchLegacy('48271593', salt); delete g.props.CODE_ROUNDS;
  eq(g.post({ action: 'login', code: 'wrong123' }).error, 'bad code');
  eq(g.post({ action: 'login', code: '48271593' }).step, 'otp');
  eq(g.props.CODE_ROUNDS, '250'); eq(g.post({ action: 'login', code: '48271593' }).step, 'otp');
});

t('тестові заявки: seedTestBriefs додає 10 різних, без листів, повторно не дублює; removeTestBriefs прибирає лише їх', () => {
  const g = fresh(); const s = signIn(g); const mails = g.mails.length;
  const real = g.post({ action: 'submit', client: { name: 'Real', email: 'r@x.io' }, summary: {} });
  g.ctx.seedTestBriefs(); g.ctx.seedTestBriefs();
  const items = g.post({ action: 'list', token: s.token }).items;
  eq(items.length, 11); eq(g.mails.length, mails);
  const t = items.filter(x => /-TEST\d+$/.test(x.id)); eq(t.length, 10);
  ok(new Set(t.map(x => x.status)).size >= 4, 'statuses'); ok(t.every(x => !x.token && !x.folderId));
  const d = g.post({ action: 'get', token: s.token, id: t.find(x => x.files > 1).id });
  ok(d.ok && d.record.sections.length && d.files.length > 1, JSON.stringify(d).slice(0, 200));
  g.ctx.removeTestBriefs();
  const left = g.post({ action: 'list', token: s.token }).items; eq(left.length, 1); eq(left[0].id, real.id);
});

/* ---------- контент і Instagram ---------- */
const MANIFEST = { items: [
  { id: 'c01-test', kind: 'carousel', title: 'Карусель', media: ['ig/c01/01.jpg', 'ig/c01/02.jpg'], caption: 'Підпис ✦', proposedAt: '2026-12-01T10:00:00+02:00' },
  { id: 's-about', kind: 'stories', title: 'Сторіс', media: ['ig/s/01.jpg', 'ig/s/02.jpg'], highlight: 'Про нас' },
  { id: 'reel-x', kind: 'reel', title: 'Рілс', video: 'ig/r/video.mp4', media: ['ig/r/cover.jpg'], caption: 'R' },
  { id: 'bad-path', kind: 'post', title: 'Bad', media: ['../secret.jpg'] }
] };
function igWorld(g, opt = {}) {
  let n = 0; const calls = [];
  g.hooks.reply = (url, o) => {
    if (/manifest\.json/.test(url)) return opt.manifest || MANIFEST;
    if (/graph\.instagram\.com/.test(url)) {
      const u = new URL(url), path = u.pathname.replace(/^\/v[\d.]+/, ''), body = o.payload || Object.fromEntries(u.searchParams);
      calls.push({ path, body, method: o.method || 'get' });
      if (/refresh_access_token/.test(url)) return { access_token: 'NEWTOKEN', expires_in: 5184000 };
      if (path === '/me') return { user_id: '1789', username: 'stackup.studio', account_type: 'BUSINESS' };
      if (/\/media$/.test(path)) return opt.fail ? { error: { message: 'Invalid image' } } : { id: 'C' + (++n) };
      if (/\/media_publish$/.test(path)) return { id: 'M' + (++n) };
      if (body.fields === 'status_code') return { status_code: opt.status || 'FINISHED' };
      if (body.fields === 'permalink') return { permalink: 'https://www.instagram.com/p/XYZ/' };
    }
    return null;
  };
  return calls;
}
function connected(g) { g.props.IG_TOKEN = ' "IGAAtoken" '; const calls = igWorld(g); g.ctx.connectInstagram(); return calls; }

t('content: без сесії стан контенту і дії недоступні', () => {
  const g = fresh(); igWorld(g);
  eq(g.post({ action: 'content' }).error, 'unauthorized'); eq(g.post({ action: 'contentUpdate', id: 'c01-test', op: 'skip' }).error, 'unauthorized');
  eq(g.post({ action: 'publishNow', id: 'c01-test' }).error, 'unauthorized');
});
t('content: затвердити → заплановано з часом і підписом; правки з коментарем; перевірка даних', () => {
  const g = fresh(); const s = signIn(g); igWorld(g);
  const a = g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'approve', at: '2026-12-01T08:00:00Z', caption: '=HYPERLINK("x")' });
  ok(a.ok, JSON.stringify(a)); eq(a.state.status, 'scheduled'); eq(a.state.at, '2026-12-01T08:00:00.000Z');
  const st = g.post({ action: 'content', token: s.token }); eq(st.state['c01-test'].caption, '=HYPERLINK("x")'); eq(st.ig.connected, false);
  ok(!String(g.sheets['Контент'][1][3]).startsWith('#FORMULA'), 'formula in sheet');
  eq(g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'changes' }).error, 'bad request');
  eq(g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'changes', comment: 'Темніше фон' }).state.status, 'changes');
  eq(g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'approve', at: 'nope' }).error, 'bad date');
  eq(g.post({ action: 'contentUpdate', token: s.token, id: '../x', op: 'skip' }).error, 'bad item');
  eq(g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'delete' }).error, 'bad op');
  eq(g.sheets['Контент'].length, 2, 'one row per item');
});
t('content: publishNow без Instagram пояснює, що не підключено', () => {
  const g = fresh(); const s = signIn(g); igWorld(g);
  eq(g.post({ action: 'publishNow', token: s.token, id: 'c01-test' }).error, 'instagram not connected');
});
t('connectInstagram: чистить токен, зберігає акаунт, ставить тригери, токен не видно в кабінеті', () => {
  const g = fresh(); const s = signIn(g); connected(g);
  eq(g.props.IG_USER_ID, '1789'); eq(g.props.IG_USERNAME, 'stackup.studio'); eq(g.props.IG_TOKEN, 'NEWTOKEN');
  eq(g.triggers.map(x => x.fn).sort().join(','), 'dailyDigest,pollChannels,publishDue,refreshInstagramToken');
  g.ctx.connectInstagram(); eq(g.triggers.length, 4, 'no duplicate triggers');
  const st = g.post({ action: 'content', token: s.token }); eq(st.ig.connected, true); eq(st.ig.username, 'stackup.studio');
  ok(!JSON.stringify(st).includes('NEWTOKEN') && !JSON.stringify(st).includes('IGAA'), 'token leaked');
});
t('publishDue: публікує карусель у свій час, не раніше; посилання і Telegram', () => {
  const g = fresh(); const s = signIn(g); const calls = connected(g); g.props.TG_TOKEN = 't'; g.props.TG_CHAT = '1';
  const at = new Date(Date.now() + 30 * MIN).toISOString();
  g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'approve', at });
  calls.length = 0; g.ctx.publishDue(); ok(!calls.some(c => /media/.test(c.path)), 'published too early');
  g.clock.offset += 31 * MIN; g.ctx.publishDue();
  const kids = calls.filter(c => /\/1789\/media$/.test(c.path) && c.body.is_carousel_item === 'true');
  eq(kids.length, 2); eq(kids[0].body.image_url, 'https://stackup.studio/content/ig/c01/01.jpg');
  const parent = calls.find(c => c.body.media_type === 'CAROUSEL'); ok(parent && parent.body.caption === 'Підпис ✦' && parent.body.children.split(',').length === 2, JSON.stringify(parent));
  ok(calls.some(c => /media_publish$/.test(c.path)), 'not published');
  const st = g.post({ action: 'content', token: s.token }).state['c01-test'];
  eq(st.status, 'published'); eq(st.permalink, 'https://www.instagram.com/p/XYZ/');
  ok(g.fetches.some(f => /sendMessage/.test(f.url) && /Опубліковано/.test(JSON.parse(f.o.payload).text)), 'no telegram');
  calls.length = 0; g.ctx.publishDue(); ok(!calls.some(c => /media/.test(c.path)), 'published twice');
  eq(g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'review' }).error, 'locked item');
});
t('publishDue: сторіс — кожен кадр окремо, підказка про хайлайт', () => {
  const g = fresh(); const s = signIn(g); const calls = connected(g); g.props.TG_TOKEN = 't'; g.props.TG_CHAT = '1';
  g.post({ action: 'contentUpdate', token: s.token, id: 's-about', op: 'approve', at: new Date(Date.now() - MIN).toISOString() });
  calls.length = 0; g.ctx.publishDue();
  eq(calls.filter(c => c.body.media_type === 'STORIES').length, 2); eq(calls.filter(c => /media_publish$/.test(c.path)).length, 2);
  eq(g.post({ action: 'content', token: s.token }).state['s-about'].status, 'published');
  ok(g.fetches.some(f => /sendMessage/.test(f.url) && /хайлайт «Про нас»/.test(JSON.parse(f.o.payload).text)));
});
t('publishDue: рілс чекає обробку відео і публікується в наступний запуск', () => {
  const g = fresh(); const s = signIn(g); connected(g);
  g.post({ action: 'contentUpdate', token: s.token, id: 'reel-x', op: 'approve', at: new Date(Date.now() - MIN).toISOString() });
  let calls = igWorld(g, { status: 'IN_PROGRESS' }); g.ctx.publishDue();
  ok(calls.some(c => c.body.media_type === 'REELS' && c.body.video_url === 'https://stackup.studio/content/ig/r/video.mp4'));
  eq(g.post({ action: 'content', token: s.token }).state['reel-x'].status, 'publishing');
  calls = igWorld(g); g.clock.offset += 10 * MIN; g.ctx.publishDue();
  ok(!calls.some(c => c.body.media_type === 'REELS'), 'container recreated');
  eq(g.post({ action: 'content', token: s.token }).state['reel-x'].status, 'published');
});
t('publishDue: помилка Instagram — 3 спроби, потім «помилка» і Telegram; поганий шлях одразу', () => {
  const g = fresh(); const s = signIn(g); connected(g); g.props.TG_TOKEN = 't'; g.props.TG_CHAT = '1';
  g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'approve', at: new Date(Date.now() - MIN).toISOString() });
  g.post({ action: 'contentUpdate', token: s.token, id: 'bad-path', op: 'approve', at: new Date(Date.now() - MIN).toISOString() });
  igWorld(g, { fail: true });
  g.ctx.publishDue(); let st = g.post({ action: 'content', token: s.token }).state;
  eq(st['c01-test'].status, 'scheduled'); ok(/Invalid image/.test(st['c01-test'].error)); eq(st['bad-path'].status, 'failed');
  g.ctx.publishDue(); g.ctx.publishDue(); st = g.post({ action: 'content', token: s.token }).state;
  eq(st['c01-test'].status, 'failed');
  ok(g.fetches.some(f => /sendMessage/.test(f.url) && /Не вдалося опублікувати/.test(JSON.parse(f.o.payload).text)));
  eq(g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'approve', at: new Date().toISOString() }).state.status, 'scheduled', 'retry after failure');
});
t('publishNow: публікує одразу і повертає стан', () => {
  const g = fresh(); const s = signIn(g); connected(g);
  const r = g.post({ action: 'publishNow', token: s.token, id: 'c01-test', caption: 'Новий підпис' }); ok(r.ok, JSON.stringify(r)); eq(r.state.status, 'published');
});
t('announceNewContent: Telegram, коли в manifest з’явились нові публікації', () => {
  const g = fresh(); g.props.TG_TOKEN = 't'; g.props.TG_CHAT = '1'; igWorld(g, { manifest: { items: MANIFEST.items.slice(0, 1) } });
  g.ctx.publishDue(); ok(!g.fetches.some(f => /sendMessage/.test(f.url)), 'first run must be silent');
  igWorld(g); g.cacheStore = {}; g.ctx.publishDue();
  const m = g.fetches.filter(f => /sendMessage/.test(f.url)).map(f => JSON.parse(f.o.payload).text).join('\n'); ok(/Нове на затвердження: 3/.test(m), m);
});
t('refreshInstagramToken: раз на тиждень, попереджає перед закінченням', () => {
  const g = fresh(); connected(g); g.props.TG_TOKEN = 't'; g.props.TG_CHAT = '1';
  const calls = igWorld(g); g.ctx.refreshInstagramToken(); eq(g.fetches.filter(f => /refresh_access_token/.test(f.url)).length, 1, 'only the connect refresh');
  g.clock.offset += 8 * 864e5; g.ctx.refreshInstagramToken(); eq(g.fetches.filter(f => /refresh_access_token/.test(f.url)).length, 2);
});

/* ---------- фаза 2: редагування, задачі, листи, Claude, дайджест ---------- */
t('contentUpdate edit: назва і порядок кадрів зберігаються, статус не змінюється; публікація в новому порядку', () => {
  const g = fresh(); const s = signIn(g); const calls = connected(g);
  let r = g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'edit', title: 'Нова назва', slides: '1,0' });
  ok(r.ok, JSON.stringify(r)); eq(r.state.status, ''); eq(r.state.title, 'Нова назва'); eq(r.state.slides, '1,0');
  eq(g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'edit', slides: '1,x' }).error, 'bad request');
  g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'approve', at: new Date(Date.now() - MIN).toISOString() });
  calls.length = 0; g.ctx.publishDue();
  const kids = calls.filter(c => c.body.is_carousel_item === 'true');
  eq(kids[0].body.image_url, 'https://stackup.studio/content/ig/c01/02.jpg', 'order');
  const st = g.post({ action: 'content', token: s.token }).state['c01-test']; eq(st.status, 'published'); eq(st.title, 'Нова назва');
});
t('contentUpdate edit: приховати кадр — карусель з одного кадру стає звичайним постом', () => {
  const g = fresh(); const s = signIn(g); const calls = connected(g);
  g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'approve', slides: '1', at: new Date(Date.now() - MIN).toISOString() });
  calls.length = 0; g.ctx.publishDue();
  ok(!calls.some(c => c.body.media_type === 'CAROUSEL')); ok(calls.some(c => c.body.image_url === 'https://stackup.studio/content/ig/c01/02.jpg' && !c.body.is_carousel_item));
});
t('старий аркуш «Контент» без нових колонок дописує заголовок і не губить назву', () => {
  const g = fresh(); const s = signIn(g); connected(g);
  g.sheets['Контент'] = [['id', 'status', 'at', 'caption', 'comment', 'container', 'children', 'igId', 'permalink', 'publishedAt', 'error', 'tries', 'updated']];
  g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'edit', title: 'X' });
  eq(g.sheets['Контент'][0].length, 16); eq(g.post({ action: 'content', token: s.token }).state['c01-test'].title, 'X');
});
t('задачі з тренду дня: напрям, src, кожна створюється один раз, навіть після видалення', () => {
  const g = fresh(); const s = signIn(g);
  eq(g.post({ action: 'taskImport', items: [] }).error, 'unauthorized');
  const it = [{ src: 'tr-20261202-0', title: 'Написати 3 компаніям', area: 'leads', priority: 'high', due: '2026-12-04', note: 'Тренд' }, { src: 'bad', title: 'x' }, { src: 'tr-20261202-1', title: 'Сторіс', area: 'nope' }];
  let r = g.post({ action: 'taskImport', token: s.token, items: it }); ok(r.ok, JSON.stringify(r)); eq(r.items.length, 2); eq(r.items[0].area, 'leads'); eq(r.items[1].area, 'growth'); eq(r.items[0].src, 'tr-20261202-0');
  eq(g.post({ action: 'taskImport', token: s.token, items: it }).items.length, 0);
  eq(g.post({ action: 'taskDelete', token: s.token, id: r.items[0].id }).ok, true);
  eq(g.post({ action: 'taskImport', token: s.token, items: it }).items.length, 0, 'deleted must not come back');
  const m = g.post({ action: 'taskSave', token: s.token, title: 'Вручну', area: 'social', src: 'tr-20261201-2' }); eq(m.item.area, 'social'); eq(m.item.src, 'tr-20261201-2');
  const e = g.post({ action: 'taskSave', token: s.token, id: m.item.id, title: 'Вручну 2', src: 'tr-20261201-3' }); eq(e.item.src, 'tr-20261201-2'); eq(e.item.area, 'social');
});
t('задачі: лише з сесією; створити, змінити, виконати, видалити; погані дані відхиляються', () => {
  const g = fresh(); const s = signIn(g);
  eq(g.post({ action: 'tasks' }).error, 'unauthorized'); eq(g.post({ action: 'taskSave', title: 'x' }).error, 'unauthorized');
  let r = g.post({ action: 'taskSave', token: s.token, title: '=HYPERLINK("x")', priority: 'urgent', due: '2026-12-01', lead: '261101-A7F2' });
  ok(r.ok, JSON.stringify(r)); const id = r.item.id; ok(/^t/.test(id)); eq(r.item.status, 'open');
  ok(g.sheets['Задачі'].some(row => row.some(v => v && v.text === '=HYPERLINK("x")')), 'formula must be stored as text');
  eq(g.post({ action: 'taskSave', token: s.token, title: 'a', due: '1 грудня' }).error, 'bad date');
  eq(g.post({ action: 'taskSave', token: s.token, title: '' }).error, 'bad request');
  eq(g.post({ action: 'taskSave', token: s.token, title: 'z', priority: 'mega' }).item.priority, 'normal');
  r = g.post({ action: 'taskSave', token: s.token, id, title: 'Готово', priority: 'high', status: 'done' }); eq(r.item.status, 'done'); ok(r.item.doneAt);
  eq(g.post({ action: 'taskSave', token: s.token, id: 'tnope1', title: 'x' }).error, 'not found');
  eq(g.post({ action: 'tasks', token: s.token }).items.length, 2);
  ok(g.post({ action: 'taskDelete', token: s.token, id }).ok); eq(g.post({ action: 'tasks', token: s.token }).items.length, 1);
});
t('sendMessage: без confirm не надсилає; лише на email із заявки; журнал', () => {
  const g = fresh(); const s = signIn(g); const b = seedBrief(g);
  eq(g.post({ action: 'sendMessage', token: s.token, id: b.id, subject: 'Hi', body: 'Text' }).error, 'confirm required');
  eq(g.post({ action: 'sendMessage', id: b.id, subject: 'Hi', body: 'Text', confirm: true }).error, 'unauthorized');
  eq(g.gmail.sent.length, 0);
  const r = g.post({ action: 'sendMessage', token: s.token, id: b.id, subject: 'Hi', body: 'Text', confirm: true, to: 'evil@x.co' });
  ok(r.ok, JSON.stringify(r)); eq(g.gmail.sent.length, 1); eq(g.gmail.sent[0].to, 'o@example.com');
  ok(g.sheets['Листування'].length === 2);
  eq(g.post({ action: 'sendMessage', token: s.token, id: 'nope', subject: 'Hi', body: 'T', confirm: true }).error, 'not found');
});
t('thread: шукає листи клієнта, обрізає цитати, визначає хто писав', () => {
  const g = fresh(); const s = signIn(g); const b = seedBrief(g);
  g.gmail.threads = [{ id: 'T1', messages: [{ id: 'm1', from: 'Олена <o@example.com>', date: '2026-11-20T10:00:00Z', subject: 'Сайт', body: 'Привіт!\n\nOn Mon, Lana wrote:\n> старе' }, { id: 'm2', from: 'Lana <lana@example.com>', date: '2026-11-21T10:00:00Z', subject: 'Re: Сайт', body: 'Відповідь' }] }];
  const r = g.post({ action: 'thread', token: s.token, id: b.id }); ok(r.ok, JSON.stringify(r));
  eq(r.messages.length, 2); eq(r.messages[0].text, 'Привіт!'); eq(r.messages[0].mine, false); eq(r.messages[1].mine, true);
  ok(/from:"o@example.com"/.test(g.gmail.queries[0]));
});
t('mailing: confirm обовʼязковий, персоналізація, відписані пропускаються, ліміт', () => {
  const g = fresh(); const s = signIn(g);
  const a = seedBrief(g, { name: 'Олена Коваль', company: 'Coffee Lab', email: 'o@example.com' }), b = seedBrief(g, { name: 'Ігор', email: 'i@example.com' });
  eq(g.post({ action: 'mailing', token: s.token, ids: [a.id, b.id], subject: 'Привіт, {{name}}', body: 'Для {{company}}' }).error, 'confirm required');
  ok(g.post({ action: 'optout', token: s.token, email: 'I@example.com', on: true }).ok);
  const r = g.post({ action: 'mailing', token: s.token, ids: [a.id, b.id], subject: 'Привіт, {{name}}', body: 'Для {{company}}', confirm: true });
  ok(r.ok, JSON.stringify(r)); eq(r.sent, 1); eq(g.gmail.sent[0].subject, 'Привіт, Олена'); ok(/^Для Coffee Lab/.test(g.gmail.sent[0].body)); ok(/відписатися/.test(g.gmail.sent[0].body));
  g.hooks.quota = 0; eq(g.post({ action: 'mailing', token: s.token, ids: [a.id], subject: 's', body: 'b', confirm: true }).error, 'mail quota');
  eq(g.post({ action: 'mailing', token: s.token, ids: [b.id], subject: 's', body: 'b', confirm: true }).error, 'no recipients');
  const meta = g.post({ action: 'mailMeta', token: s.token }); ok(meta.ok); eq(meta.optout[0], 'i@example.com'); ok(meta.log.length >= 1);
});
t('aiLead: без ключа — зрозуміла помилка; з ключем — запит до Claude без ключа у відповіді', () => {
  const g = fresh(); const s = signIn(g); const b = seedBrief(g);
  eq(g.post({ action: 'aiLead', token: s.token, id: b.id }).error, 'ai not configured');
  g.props.ANTHROPIC_KEY = 'sk-ant-secret-123';
  let sent = null;
  g.hooks.reply = (url, o) => { if (/anthropic/.test(url)) { sent = { url, o }; return { stop_reason: 'end_turn', content: [{ type: 'thinking', thinking: '...' }, { type: 'text', text: 'Аналіз готовий' }] }; } };
  const r = g.post({ action: 'aiLead', token: s.token, id: b.id, task: 'reply' });
  ok(r.ok, JSON.stringify(r)); eq(r.text, 'Аналіз готовий'); ok(!JSON.stringify(r).includes('sk-ant'));
  eq(sent.o.headers['x-api-key'], 'sk-ant-secret-123'); const body = JSON.parse(sent.o.payload);
  eq(body.model, 'claude-opus-5-5'); eq(body.thinking.type, 'adaptive'); ok(!('temperature' in body)); ok(!JSON.stringify(body).includes('o@example.com'), 'email must not go to the model');
  g.hooks.reply = url => /anthropic/.test(url) ? { __code: 529, type: 'error', error: { message: 'overloaded' } } : undefined;
  eq(g.post({ action: 'aiLead', token: s.token, id: b.id }).error, 'ai busy');
  g.hooks.reply = url => /anthropic/.test(url) ? { stop_reason: 'refusal', content: [] } : undefined;
  eq(g.post({ action: 'aiLead', token: s.token, id: b.id }).error, 'ai error');
  eq(g.post({ action: 'aiLead', id: b.id }).error, 'unauthorized');
});
t('dailyDigest: Telegram із задачами, затвердженням, заявками і святами; планувальник створено', () => {
  const g = fresh(); const s = signIn(g); g.props.TG_TOKEN = 't'; g.props.TG_CHAT = '1'; seedBrief(g);
  const day = new Date(Date.now() + 2 * 864e5).toISOString().slice(0, 10);
  igWorld(g); const base = g.hooks.reply;
  g.hooks.reply = (url, o) => /calendar\.json/.test(url) ? { events: [{ date: day, title: 'Тестове свято', kind: 'holiday', idea: 'Пост' }] } : base(url, o);
  g.post({ action: 'taskSave', token: s.token, title: 'Термінова справа', priority: 'urgent' });
  g.ctx.setupContent(); ok(g.triggers.some(x => x.fn === 'dailyDigest'));
  g.ctx.dailyDigest();
  const m = g.fetches.filter(f => /sendMessage/.test(f.url)).map(f => JSON.parse(f.o.payload).text).pop() || '';
  ok(/Термінова справа/.test(m), m); ok(/Чекає твого затвердження/.test(m), m); ok(/Нові заявки/.test(m), m); ok(/Тестове свято/.test(m), m); ok(/рілс/.test(m), m);
});

/* ---------- чати: Telegram, Instagram, пошта ---------- */
function tgWorld(g, updates, opt = {}) {
  g.props.TG_TOKEN = '1234567890:AAH_test-token-abcdefghijklmnopqrstuv'; g.props.TG_CHAT = '777'; g.props.TG_BOT = 'Stackup_studio_bot';
  const sent = [];
  g.hooks.reply = (url, o) => {
    if (/getUpdates/.test(url)) { const off = JSON.parse(o.payload || '{}').offset || 0; return { ok: true, result: updates.filter(u => u.update_id >= off) }; }
    if (/api\.telegram\.org.*sendMessage/.test(url)) { const b = JSON.parse(o.payload); sent.push(b); if (opt.blocked && String(b.chat_id) !== '777') return { ok: false, description: 'Forbidden: bot was blocked by the user' }; return { ok: true, result: { message_id: 900 + sent.length } }; }
    return undefined;
  };
  return sent;
}
const tgMsg = (id, chat, text, from = {}) => ({ update_id: id, message: { message_id: id, date: Math.floor(Date.now() / 1000), chat: { id: chat, type: 'private' }, from: { id: chat, first_name: 'Ірина', username: 'ira_flowers', ...from }, text } });

t('чати: новий клієнт пише боту → нова картка, повідомлення, сповіщення Лані; свої повідомлення Лани ігноруються; повтор не дублюється', () => {
  const g = fresh(); g.ctx.setupContent();
  const ups = [tgMsg(1, 555, 'Добрий день! Скільки коштує лендинг?'), tgMsg(2, 777, 'це Лана пише боту'), tgMsg(3, 555, '=HYPERLINK("x")')];
  const sent = tgWorld(g, ups);
  g.ctx.pollChannels();
  const leads = g.sheets['Заявки'].slice(1).filter(r => r[7] === 'chat');
  eq(leads.length, 1, 'one new lead'); eq(leads[0][8], 'Telegram'); eq(leads[0][6].text, '@ira_flowers'); eq(leads[0][2], 'new');
  const msgs = g.sheets['Чат'].slice(1); eq(msgs.length, 2, 'owner message ignored');
  ok(msgs[1][4] && msgs[1][4].text === '=HYPERLINK("x")', 'formula stored as text');
  eq(g.props.TG_OFFSET, '4');
  ok(sent.some(b => String(b.chat_id) === '777' && /Скільки коштує лендинг|HYPERLINK/.test(b.text)), 'Lana notified');
  ok(!sent.some(b => String(b.chat_id) === '555'), 'nothing sent to the client automatically');
  g.props.TG_OFFSET = '0'; g.ctx.pollChannels();
  eq(g.sheets['Чат'].slice(1).length, 2, 'no duplicates on re-poll');
  eq(g.sheets['Заявки'].slice(1).filter(r => r[7] === 'chat').length, 1, 'no duplicate lead');
});
t('чати: посилання «Запросити в Telegram» прив’язує чат до існуючої картки лише з правильним підписом', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g); const b = seedBrief(g);
  tgWorld(g, []);
  const c = g.post({ action: 'chat', token: s.token, id: b.id });
  ok(c.ok, JSON.stringify(c)); ok(/^https:\/\/t\.me\/Stackup_studio_bot\?start=/.test(c.invite), c.invite);
  const payload = c.invite.split('start=')[1];
  tgWorld(g, [tgMsg(1, 601, '/start ' + b.id + '_AAAAAAAAAA', { username: 'fake' }), tgMsg(2, 602, '/start ' + payload, { username: 'real' })]);
  g.ctx.pollChannels();
  const peers = g.sheets['Контакти'].slice(1);
  eq(peers.find(p => p[0] === 'tg:602')[1], b.id, 'valid link → existing card');
  ok(peers.find(p => p[0] === 'tg:601')[1] !== b.id, 'forged link → new card');
  const c2 = g.post({ action: 'chat', token: s.token, id: b.id });
  eq(c2.channels.telegram, '@real'); eq(c2.invite, '');
});
t('чати: inbox і chat лише з сесією; непрочитані; chat позначає прочитаним; токени не видно', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g);
  tgWorld(g, [tgMsg(1, 555, 'Привіт'), tgMsg(2, 555, 'Ви тут?')]); g.ctx.pollChannels();
  eq(g.post({ action: 'inbox' }).error, 'unauthorized'); eq(g.post({ action: 'chat', id: 'x' }).error, 'unauthorized');
  const inb = g.post({ action: 'inbox', token: s.token }); ok(inb.ok, JSON.stringify(inb));
  const id = Object.keys(inb.convs)[0]; eq(inb.convs[id].unread, 2); eq(inb.convs[id].last.text, 'Ви тут?'); ok(inb.channels.telegram.on);
  ok(!JSON.stringify(inb).includes('AAH_test'), 'no bot token'); ok(!JSON.stringify(inb).includes('LINK_SECRET'));
  const c = g.post({ action: 'chat', token: s.token, id }); eq(c.messages.length, 2); eq(c.messages[0].channel, 'telegram'); eq(c.channels.telegram, '@ira_flowers');
  eq(g.post({ action: 'inbox', token: s.token }).convs[id].unread, 0);
  eq(g.post({ action: 'chat', token: s.token, id: 'nope' }).error, 'not found');
});
t('чати: chatSend — без confirm нічого; Telegram лише тому, хто писав; без каналу — помилка; блокування бота пояснюється', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g);
  let sent = tgWorld(g, [tgMsg(1, 555, 'Привіт')]); g.ctx.pollChannels();
  const id = g.sheets['Контакти'][1][1];
  eq(g.post({ action: 'chatSend', token: s.token, id, channel: 'telegram', text: 'Вітаю!' }).error, 'confirm required');
  eq(sent.filter(b => String(b.chat_id) === '555').length, 0);
  const r = g.post({ action: 'chatSend', token: s.token, id, channel: 'telegram', text: 'Вітаю!', confirm: true, chat_id: '999' });
  ok(r.ok, JSON.stringify(r)); const out = sent.filter(b => String(b.chat_id) !== '777'); eq(out.length, 1); eq(String(out[0].chat_id), '555', 'only to the linked peer');
  eq(g.sheets['Чат'].slice(1).pop()[3], 'out');
  eq(g.post({ action: 'chatSend', token: s.token, id, channel: 'instagram', text: 'x', confirm: true }).error, 'no channel');
  eq(g.post({ action: 'chatSend', token: s.token, id, channel: 'sms', text: 'x', confirm: true }).error, 'bad channel');
  eq(g.post({ action: 'chatSend', token: s.token, id, channel: 'telegram', text: '   ', confirm: true }).error, 'bad request');
  eq(g.post({ action: 'chatSend', id, channel: 'telegram', text: 'x', confirm: true }).error, 'unauthorized');
  sent = tgWorld(g, [], { blocked: true });
  ok(/^TG: Forbidden/.test(g.post({ action: 'chatSend', token: s.token, id, channel: 'telegram', text: 'Ще раз', confirm: true }).error));
});
t('чати: пошта — лист у розмові з Gmail, відповідь лише на email із заявки, новий лист клієнта стає непрочитаним', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g); const b = seedBrief(g);
  g.gmail.threads.push({ id: 'T1', messages: [{ id: 'M1', from: 'Олена <o@example.com>', date: new Date().toISOString(), subject: 'Сайт', body: 'Коли зможете почати?' }] });
  g.ctx.pollChannels();
  const inb = g.post({ action: 'inbox', token: s.token }); eq(inb.convs[b.id].unread, 1); eq(inb.convs[b.id].last.channel, 'email');
  const c = g.post({ action: 'chat', token: s.token, id: b.id }); ok(c.messages.some(m => m.channel === 'email' && /почати/.test(m.text)), JSON.stringify(c.messages)); eq(c.channels.email, 'o@example.com');
  const r = g.post({ action: 'chatSend', token: s.token, id: b.id, channel: 'email', subject: 'Re: Сайт', text: 'Наступного тижня', confirm: true, to: 'evil@example.com' });
  ok(r.ok, JSON.stringify(r)); eq(g.gmail.sent.pop().to, 'o@example.com');
  g.ctx.pollChannels(); eq(g.sheets['Чат'].slice(1).filter(m => m[6] === 'gmM1').length, 1, 'no duplicate email');
});
t('чати: Instagram Direct — нові повідомлення стають розмовою, відповідь через API без токена в кабінеті', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g);
  g.props.IG_TOKEN = 'IGSECRET'; g.props.IG_USER_ID = '1789'; g.props.IG_USERNAME = 'stackup.studio';
  const t0 = new Date(Date.now() - 60000).toISOString(); let posted = null;
  g.hooks.reply = (url, o) => {
    if (/\/me\/conversations/.test(url)) return { data: [{ id: 'cv1', updated_time: t0, participants: { data: [{ id: '1789', username: 'stackup.studio' }, { id: '42', username: 'nail.bar' }] }, messages: { data: [{ id: 'mm2', created_time: t0, from: { id: '1789' }, message: 'Вітаю!' }, { id: 'mm1', created_time: new Date(Date.now() - 120000).toISOString(), from: { id: '42' }, message: 'Хочу сайт' }] } }] };
    if (/\/1789\/messages/.test(url)) { posted = o; return { recipient_id: '42', message_id: 'mm3' }; }
    return undefined;
  };
  g.ctx.pollChannels();
  const lead = g.sheets['Заявки'].slice(1).find(r => r[7] === 'chat'); eq(lead[8], 'Instagram'); eq(lead[6].text, '@nail.bar');
  const id = lead[0]; const c = g.post({ action: 'chat', token: s.token, id });
  eq(c.messages.map(m => (m.mine ? '>' : '<') + m.text).join('|'), '<Хочу сайт|>Вітаю!');
  const r = g.post({ action: 'chatSend', token: s.token, id, channel: 'instagram', text: 'Що продаєте?', confirm: true });
  ok(r.ok, JSON.stringify(r)); eq(JSON.parse(posted.payload).recipient.id, '42'); eq(posted.headers.Authorization, 'Bearer IGSECRET'); ok(!JSON.stringify(r).includes('IGSECRET'));
  g.ctx.pollChannels(); eq(g.sheets['Чат'].slice(1).length, 3, 'no duplicates');
});
t('чати: Claude бачить розмову з усіх каналів, пише в стилі каналу, без email і телефону', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g); g.props.ANTHROPIC_KEY = 'sk-ant-x';
  tgWorld(g, [tgMsg(1, 555, 'Потрібен магазин косметики')]); g.ctx.pollChannels();
  const id = g.sheets['Контакти'][1][1]; let body = null; const base = g.hooks.reply;
  g.hooks.reply = (url, o) => { if (/anthropic/.test(url)) { body = JSON.parse(o.payload); return { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Чернетка' }] }; } return base(url, o); };
  const r = g.post({ action: 'aiLead', token: s.token, id, task: 'reply', channel: 'telegram' });
  ok(r.ok, JSON.stringify(r)); eq(r.channel, 'telegram');
  const u = body.messages[0].content; ok(/магазин косметики/.test(u), 'conversation included'); ok(/Канал: Telegram/.test(u)); ok(!/ira_flowers|555/.test(u), 'no handle or chat id');
});

t('чернетки: лише з сесією; зберегти, замінити, видалити; не потрапляють у розмову; Claude зберігає свою; надіслана зникає', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g); g.props.ANTHROPIC_KEY = 'sk-ant-x';
  const sent = tgWorld(g, [tgMsg(1, 555, 'Привіт')]); g.ctx.pollChannels();
  const id = g.sheets['Контакти'][1][1];
  eq(g.post({ action: 'draft', id, channel: 'telegram', text: 'x' }).error, 'unauthorized');
  const a = g.post({ action: 'draft', token: s.token, id, channel: 'telegram', text: 'Перша' }); ok(a.ok, JSON.stringify(a)); eq(a.drafts.length, 1);
  const b = g.post({ action: 'draft', token: s.token, id, channel: 'telegram', text: 'Перша, виправлена', did: a.draft.id }); eq(b.drafts.length, 1); eq(b.drafts[0].text, 'Перша, виправлена');
  const e = g.post({ action: 'draft', token: s.token, id, channel: 'email', subject: 'Тема', text: 'Лист' }); eq(e.drafts.length, 2); eq(e.draft.subject, 'Тема'); eq(e.draft.text, 'Лист');
  eq(g.post({ action: 'draft', token: s.token, id, channel: 'sms', text: 'x' }).error, 'bad channel');
  eq(g.post({ action: 'draft', token: s.token, id, channel: 'telegram', text: '  ' }).error, 'bad request');
  eq(g.post({ action: 'draft', token: s.token, id: 'nope', channel: 'telegram', text: 'x' }).error, 'not found');
  const c = g.post({ action: 'chat', token: s.token, id }); eq(c.messages.length, 1, 'drafts are not messages'); eq(c.drafts.length, 2);
  const inb = g.post({ action: 'inbox', token: s.token }); eq(inb.convs[id].drafts, 2); eq(inb.convs[id].last.text, 'Привіт'); eq(inb.convs[id].unread, 0);
  eq(sent.filter(x => String(x.chat_id) === '555').length, 0, 'a draft is never sent');
  const base = g.hooks.reply; g.hooks.reply = (url, o) => /anthropic/.test(url) ? { stop_reason: 'end_turn', content: [{ type: 'text', text: 'Чернетка Claude' }] } : base(url, o);
  const ai = g.post({ action: 'aiLead', token: s.token, id, task: 'reply', channel: 'telegram' }); ok(ai.draft && ai.draft.src === 'ai:reply', JSON.stringify(ai));
  eq(g.post({ action: 'aiLead', token: s.token, id, task: 'analyze' }).draft, undefined, 'analysis is not a draft');
  eq(g.post({ action: 'chat', token: s.token, id }).drafts.length, 3);
  const r = g.post({ action: 'chatSend', token: s.token, id, channel: 'telegram', text: 'Чернетка Claude', confirm: true, draft: ai.draft.id }); ok(r.ok, JSON.stringify(r));
  eq(g.post({ action: 'chat', token: s.token, id }).drafts.length, 2, 'sent draft is gone');
  const del = g.post({ action: 'draft', token: s.token, op: 'del', id, did: e.draft.id }); eq(del.drafts.length, 1);
  eq(g.post({ action: 'draft', token: s.token, op: 'del', id: 'nope', did: e.draft.id }).error, 'not found');
  ok(!JSON.stringify(g.post({ action: 'chat', token: s.token, id })).includes('sk-ant'), 'no key');
});
t('профіль: схема груп, полів і тегів; збереження компанії, соцмереж, тегів і полів; погані дані відкидаються', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g); const b = seedBrief(g);
  eq(g.post({ action: 'schema', groups: [] }).error, 'unauthorized');
  const sc = g.post({ action: 'schema', token: s.token, groups: [{ id: 'biz', name: 'Бізнес', fields: [{ id: 'niche', name: 'Ніша', type: 'text' }, { id: 'size', name: 'Команда', type: 'number' }, { id: 'src', name: 'Звідки', type: 'select', options: ['Instagram', 'Сарафан'] }, { id: 'vip', name: 'VIP', type: 'bool' }, { id: 'bad<', name: 'x', type: 'evil' }] }, { id: '', name: 'без id' }], tags: [{ id: 'hot', name: 'Гарячий', tone: 'rose' }, { id: 'hot', name: 'дубль' }, { id: 'shop', name: 'Магазин', tone: 'nope' }] });
  ok(sc.ok, JSON.stringify(sc)); eq(sc.schema.groups.length, 1); eq(sc.schema.groups[0].fields.length, 5); eq(sc.schema.groups[0].fields[4].id, 'bad'); eq(sc.schema.groups[0].fields[4].type, 'text');
  eq(sc.schema.tags.length, 2); eq(sc.schema.tags[1].tone, 'peach');
  eq(g.post({ action: 'profile', id: b.id, company: 'X' }).error, 'unauthorized');
  const p = g.post({ action: 'profile', token: s.token, id: b.id, company: '=HYPERLINK("x")', socials: { instagram: '@nail.bar', evil: 'x', website: 'https://nail.example' }, tags: ['hot', 'unknown', 'hot'], fields: { niche: 'Манікюр', size: '7', src: 'TikTok', vip: true, ghost: 'x' } });
  ok(p.ok, JSON.stringify(p)); eq(p.profile.socials.instagram, '@nail.bar'); eq(p.profile.socials.evil, undefined); eq(p.profile.tags.join(), 'hot');
  eq(p.profile.fields.niche, 'Манікюр'); eq(p.profile.fields.size, 7); eq(p.profile.fields.src, undefined, 'unknown option'); eq(p.profile.fields.vip, true); eq(p.profile.fields.ghost, undefined);
  ok(g.sheets['Заявки'][1].some(v => v && v.text === '=HYPERLINK("x")'), 'company stored as text');
  eq(g.post({ action: 'profile', token: s.token, id: b.id, email: 'not-an-email' }).error, 'bad email');
  eq(g.post({ action: 'profile', token: s.token, id: 'nope' }).error, 'not found');
  const p2 = g.post({ action: 'profile', token: s.token, id: b.id, fields: { niche: '' } }); eq(p2.profile.fields.niche, undefined); eq(p2.profile.tags.join(), 'hot', 'tags untouched');
  const l = g.post({ action: 'list', token: s.token }); eq(l.profiles[b.id].socials.instagram, '@nail.bar'); eq(l.schema.tags.length, 2);
});
t('масові дії: етап, додати і прибрати тег, видалення лише з confirm і папка йде в кошик', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g);
  const b1 = seedBrief(g), b2 = seedBrief(g, { name: 'Іра', email: 'i@example.com' }), b3 = seedBrief(g, { name: 'Max', email: 'm@example.com' });
  g.post({ action: 'schema', token: s.token, groups: [], tags: [{ id: 'hot', name: 'Гарячий' }, { id: 'vip', name: 'VIP' }] });
  eq(g.post({ action: 'bulk', op: 'status', ids: [b1.id], value: 'done' }).error, 'unauthorized');
  eq(g.post({ action: 'bulk', token: s.token, op: 'status', ids: [], value: 'done' }).error, 'no ids');
  eq(g.post({ action: 'bulk', token: s.token, op: 'status', ids: [b1.id], value: '<x>' }).error, 'bad status');
  eq(g.post({ action: 'bulk', token: s.token, op: 'evil', ids: [b1.id] }).error, 'bad op');
  const st = g.post({ action: 'bulk', token: s.token, op: 'status', ids: [b1.id, b2.id, 'nope'], value: 'done' }); eq(st.n, 2);
  let l = g.post({ action: 'list', token: s.token }); eq(l.items.filter(x => x.status === 'done').length, 2);
  g.post({ action: 'profile', token: s.token, id: b1.id, tags: ['vip'] });
  eq(g.post({ action: 'bulk', token: s.token, op: 'tagAdd', ids: [b1.id], value: 'ghost' }).error, 'bad tag');
  eq(g.post({ action: 'bulk', token: s.token, op: 'tagAdd', ids: [b1.id, b2.id], value: 'hot' }).n, 2);
  l = g.post({ action: 'list', token: s.token }); eq(l.profiles[b1.id].tags.join(), 'vip,hot'); eq(l.profiles[b2.id].tags.join(), 'hot');
  g.post({ action: 'bulk', token: s.token, op: 'tagRemove', ids: [b1.id, b2.id], value: 'hot' });
  l = g.post({ action: 'list', token: s.token }); eq(l.profiles[b1.id].tags.join(), 'vip'); eq(l.profiles[b2.id].tags.join(), '');
  eq(g.post({ action: 'bulk', token: s.token, op: 'delete', ids: [b1.id, b3.id] }).error, 'confirm required');
  eq(g.post({ action: 'bulk', token: s.token, op: 'delete', ids: [b1.id, b3.id], confirm: true }).n, 2);
  l = g.post({ action: 'list', token: s.token }); eq(l.items.map(x => x.id).join(), b2.id); eq(l.profiles[b1.id], undefined);
  eq(g.post({ action: 'get', token: s.token, id: b1.id }).error, 'not found');
});
t('розсилки-кампанії: чернетка з аудиторією, повторно тим самим не надсилається, видно хто отримав, надіслану не видалити', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g); const b = seedBrief(g);
  eq(g.post({ action: 'campaignSave', name: 'x' }).error, 'unauthorized');
  const c = g.post({ action: 'campaignSave', token: s.token, name: 'Чорна п’ятниця', subject: 'Знижка', body: 'Привіт, {{name}}!', audience: { kind: 'tag', value: 'hot' } });
  ok(c.ok, JSON.stringify(c)); eq(c.campaign.status, 'draft'); eq(c.campaign.audience.kind, 'tag');
  const c2 = g.post({ action: 'campaignSave', token: s.token, cid: c.campaign.id, name: 'Чорна п’ятниця', subject: 'Знижка', body: 'Привіт!', audience: { kind: 'evil' } }); eq(c2.campaign.audience.kind, 'all');
  eq(g.post({ action: 'mailing', token: s.token, ids: [b.id], subject: 'Знижка', body: 'Привіт!', campaign: c.campaign.id }).error, 'confirm required');
  const n0 = g.gmail.sent.length;
  const r = g.post({ action: 'mailing', token: s.token, ids: [b.id], subject: 'Знижка', body: 'Привіт!', campaign: c.campaign.id, confirm: true }); ok(r.ok, JSON.stringify(r)); eq(r.sent, 1); eq(g.gmail.sent.length, n0 + 1);
  const r2 = g.post({ action: 'mailing', token: s.token, ids: [b.id], subject: 'Знижка', body: 'Привіт!', campaign: c.campaign.id, confirm: true }); eq(r2.error, 'no recipients', 'not sent twice'); eq(g.gmail.sent.length, n0 + 1);
  const m = g.post({ action: 'mailMeta', token: s.token }); const cm = m.campaigns.find(x => x.id === c.campaign.id);
  eq(cm.status, 'sent'); eq(cm.sent, 1); eq(cm.got.join(), b.id); ok(cm.sentAt);
  eq(g.post({ action: 'campaignDel', token: s.token, cid: c.campaign.id }).error, 'already sent');
  const d = g.post({ action: 'campaignSave', token: s.token, name: 'Чернетка' }); ok(g.post({ action: 'campaignDel', token: s.token, cid: d.campaign.id }).ok);
  eq(g.post({ action: 'mailMeta', token: s.token }).campaigns.length, 1);
});

/* ---------- банк постів і ШІ-переробка ---------- */
const BANK = { sets: [{ id: 'a', title: 'Мікс А', items: [{ id: 'a1', title: 'Ваш сайт — найкращий продавець', media: 'bank/a/1.jpg', thumb: 'bank/a/t1.jpg' }, { id: 'a2', title: 'П’ять секунд', media: 'bank/a/2.jpg', thumb: 'bank/a/t2.jpg' }] }] };
function bankWorld(g, extra = {}) {
  const calls = connected(g), base = g.hooks.reply, seen = { gh: [], ai: [] };
  g.hooks.reply = (url, o) => {
    if (/bank\.json/.test(url)) return BANK;
    if (/manifest\.json/.test(url) && extra.manifest) return extra.manifest;
    if (/api\.github\.com/.test(url)) { seen.gh.push({ url, o }); return extra.ghFail ? { __code: 401, message: 'Bad credentials' } : { content: { path: 'x' }, permissions: { push: true }, full_name: 'Lana234555/Stackup' }; }
    if (/api\.anthropic\.com/.test(url)) { seen.ai.push(JSON.parse(o.payload)); return { content: [{ type: 'text', text: 'Підпис від Claude #сайт' }], stop_reason: 'end_turn' }; }
    return base(url, o);
  };
  return { calls, seen };
}
t('банк: «взяти в план» створює публікацію на затвердженні з підписом від Claude, і вона публікується', () => {
  const g = fresh(); const s = signIn(g); const { calls, seen } = bankWorld(g); g.props.ANTHROPIC_KEY = 'sk-test';
  eq(g.post({ action: 'contentAdopt', ids: ['bank-a1'] }).error, 'unauthorized');
  eq(g.post({ action: 'contentAdopt', token: s.token, ids: ['bank-z9'] }).error, 'bad item');
  eq(g.post({ action: 'contentAdopt', token: s.token, ids: ['../x'] }).error, 'bad item');
  eq(g.post({ action: 'contentAdopt', token: s.token, ids: [] }).error, 'bad item');
  const r = g.post({ action: 'contentAdopt', token: s.token, ids: ['bank-a1', 'bank-a2'] });
  ok(r.ok, JSON.stringify(r)); eq(r.states['bank-a1'].status, 'review'); eq(r.states['bank-a1'].title, 'Ваш сайт — найкращий продавець'); eq(r.states['bank-a1'].caption, 'Підпис від Claude #сайт');
  eq(seen.ai.length, 2); eq(seen.ai[0].messages[0].content[0].source.url, 'https://stackup.studio/content/bank/a/1.jpg', 'Claude бачить картинку');
  ok(!JSON.stringify(r).includes('sk-test'), 'ключ не виходить');
  // повторно — не дублюється і не перезаписує
  g.post({ action: 'contentUpdate', token: s.token, id: 'bank-a1', op: 'edit', caption: 'Мій підпис' });
  eq(g.post({ action: 'contentAdopt', token: s.token, ids: ['bank-a1'] }).states['bank-a1'].caption, 'Мій підпис'); eq(seen.ai.length, 2);
  eq(g.sheets['Контент'].filter(x => x[0] === 'bank-a1').length, 1);
  g.post({ action: 'contentUpdate', token: s.token, id: 'bank-a1', op: 'approve', at: new Date(Date.now() - MIN).toISOString() });
  calls.length = 0; g.ctx.publishDue();
  eq(calls.find(c => /\/media$/.test(c.path)).body.image_url, 'https://stackup.studio/content/bank/a/1.jpg');
  eq(g.post({ action: 'content', token: s.token }).state['bank-a1'].status, 'published');
});
t('переробка візуалу: запит валідується, пишеться в GitHub лише в content/requests, токен не виходить', () => {
  const g = fresh(); g.ctx.setupContent(); const s = signIn(g); const { seen } = bankWorld(g);
  const req = { action: 'contentRequest', token: s.token, items: ['c01-test', 'bank-a2'], keep: 'text', changes: ['colors', 'evil', 'colors', 'photo'], wish: 'Більше повітря', count: 6 };
  eq(g.post({ ...req, token: undefined }).error, 'unauthorized');
  eq(g.post({ ...req, items: ['nope'] }).error, 'bad item');
  eq(g.post({ ...req, items: ['../../x'] }).error, 'bad item');
  // без токена GitHub запит зберігається, але не пишеться
  let r = g.post(req); ok(r.ok, JSON.stringify(r)); eq(r.request.gh, ''); eq(r.request.changes.join(), 'colors,photo'); eq(r.request.count, 6); eq(seen.gh.length, 0);
  ok(/^r\d{8}-\d{4}-[0-9a-f]{4}$/.test(r.request.id), r.request.id);
  g.props.GH_TOKEN = 'github_pat_SECRET';
  r = g.post({ ...req, count: 99, keep: 'evil' }); eq(r.request.gh, 'ok'); eq(r.request.count, 3); eq(r.request.keep, 'text');
  eq(seen.gh.length, 1); const call = seen.gh[0];
  ok(/\/repos\/Lana234555\/Stackup\/contents\/content\/requests\/r\d{8}-\d{4}-[0-9a-f]{4}\.json$/.test(call.url), call.url);
  eq(call.o.method, 'put'); eq(call.o.headers.Authorization, 'Bearer github_pat_SECRET');
  const body = JSON.parse(call.o.payload), file = JSON.parse(Buffer.from(body.content, 'base64').toString('utf8'));
  eq(body.branch, 'main'); eq(file.items.join(), 'c01-test,bank-a2'); eq(file.items_info[1].media[0], 'bank/a/2.jpg'); eq(file.wish, 'Більше повітря'); eq(file.status, 'open');
  const st = g.post({ action: 'content', token: s.token });
  eq(st.requests.length, 2); eq(st.requests[0].gh, 'ok'); eq(st.github.connected, true);
  ok(!JSON.stringify(st).includes('SECRET'), 'токен не виходить');
  eq(g.ctx.ghPut.length, 3); let threw = ''; try { g.ctx.ghPut('backend/Code.gs', 'x', 'm'); } catch (e) { threw = e.message; } eq(threw, 'bad request', 'інші шляхи заборонені');
  const fail = fresh(); fail.ctx.setupContent(); const s2 = signIn(fail); bankWorld(fail, { ghFail: true }); fail.props.GH_TOKEN = 'x';
  eq(fail.post({ ...req, token: s2.token }).request.gh, 'error', 'помилка GitHub не ламає запит');
});
t('варіанти візуалу: вибір варіанту, публікуються його кадри, Telegram про нові варіанти', () => {
  const g = fresh(); const s = signIn(g); g.props.TG_TOKEN = 't'; g.props.TG_CHAT = '1';
  const man = JSON.parse(JSON.stringify(MANIFEST));
  const { calls } = bankWorld(g, { manifest: man }); g.ctx.publishDue();
  man.items[0].variants = [{ id: 'v1', label: 'Світлий', media: ['ig/c01/v1-01.jpg', 'ig/c01/v1-02.jpg'], thumbs: [] }];
  const tg0 = g.fetches.filter(f => /api\.telegram\.org/.test(f.url)).length;
  g.ctx.publishDue();
  const tg = g.fetches.filter(f => /api\.telegram\.org/.test(f.url)); eq(tg.length, tg0 + 1); ok(/нові варіанти/.test(tg[tg.length - 1].o.payload.text || JSON.stringify(tg[tg.length - 1].o.payload)));
  g.ctx.publishDue(); eq(g.fetches.filter(f => /api\.telegram\.org/.test(f.url)).length, tg0 + 1, 'не повторюється');
  eq(g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'edit', variant: '../x' }).error, 'bad request');
  const r = g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'edit', variant: 'v1' }); eq(r.state.variant, 'v1'); eq(r.state.slides, '');
  g.post({ action: 'contentUpdate', token: s.token, id: 'c01-test', op: 'approve', at: new Date(Date.now() - MIN).toISOString() });
  calls.length = 0; g.ctx.publishDue();
  eq(calls.filter(c => c.body.is_carousel_item === 'true').map(c => c.body.image_url.split('/').pop()).join(), 'v1-01.jpg,v1-02.jpg');
});
t('Академія: прогрес і домашка спільні для пристроїв; пройдене не губиться; новіші відповіді перемагають', () => {
  const g = fresh(); const s = signIn(g);
  eq(g.post({ action: 'acGet' }).error, 'unauthorized');
  let r = g.post({ action: 'acSave', token: s.token, items: [{ id: 'a001', p: { prep: true, slides: true, quiz: 4, sec: 600, done: '2026-12-03T10:00:00.000Z', evil: 1 }, hw: { 0: 'Відповідь 1', 1: 'Відповідь 2', x: 'нi' }, q: { 0: 2, 1: 1 }, t: 1000 }, { id: '../x', p: { done: true } }] });
  ok(r.ok, JSON.stringify(r)); eq(Object.keys(r.saved).join(), 'a001');
  // інший пристрій: старіша відповідь і без «done» — не перезаписує
  g.post({ action: 'acSave', token: s.token, items: [{ id: 'a001', p: { prep: true, quiz: 2 }, hw: { 0: 'старе' }, q: {}, t: 500 }] });
  r = g.post({ action: 'acGet', token: s.token });
  const a = r.lessons.a001; eq(a.p.done, '2026-12-03T10:00:00.000Z'); eq(a.p.quiz, 4); eq(a.p.sec, 600); eq(a.p.evil, undefined); eq(a.hw['0'], 'Відповідь 1'); eq(a.hw.x, undefined); eq(a.t, 1000);
  // новіша — перемагає
  g.post({ action: 'acSave', token: s.token, items: [{ id: 'a001', p: {}, hw: { 0: 'нове' }, q: {}, t: 2000 }] });
  eq(g.post({ action: 'acGet', token: s.token }).lessons.a001.hw['0'], 'нове');
  // довга домашка вкладається в ліміт властивості
  g.post({ action: 'acSave', token: s.token, items: [{ id: 'a002', p: { done: '2026-12-04T10:00:00.000Z' }, hw: { 0: 'я'.repeat(4000), 1: 'б'.repeat(4000), 2: 'в'.repeat(4000) }, t: 3000 }] });
  ok(g.props.AC_a002.length <= 8800, 'розмір ' + g.props.AC_a002.length); eq(JSON.parse(g.props.AC_a002).p.done, '2026-12-04T10:00:00.000Z');
  // meta: екзамени (кращий), дні (обʼєднання), позначки (новіші)
  g.post({ action: 'acSave', token: s.token, items: [], meta: { exam: { str: { best: 90, last: 90, date: 'x' } }, days: ['2026-12-03', 'bad'], learn: { l1: '2026' }, mt: 10 } });
  g.post({ action: 'acSave', token: s.token, items: [], meta: { exam: { str: { best: 60, last: 60 } }, days: ['2026-12-05'], learn: { l2: 'x' }, mt: 5 } });
  const m = g.post({ action: 'acGet', token: s.token }).meta; eq(m.exam.str.best, 90); eq(m.days.join(), '2026-12-03,2026-12-05'); eq(Object.keys(m.learn).join(), 'l1');
  ok(!('TG_TOKEN' in g.post({ action: 'acGet', token: s.token }).lessons), 'секрети не віддаються');
});

/* ---------- блокування не зачиняє власницю (довірений пристрій) ---------- */
function trustedDev(g) { const a = g.post({ action: 'login', code: '48271593', ua: 'Lana iPhone' }); const b = g.post({ action: 'verify', challenge: a.challenge, otp: otpOf(g), trust: true, ua: 'Lana iPhone' }); ok(b.device, 'no device'); return b.device; }
t('блокування: довірений пристрій + правильний код входить, лист про вхід', () => {
  const g = fresh(); const dev = trustedDev(g);
  for (let i = 0; i < 5; i++) g.post({ action: 'login', code: 'bad' + i, ua: 'Attacker' });
  ok(/^locked/.test(g.post({ action: 'login', code: '48271593' }).error), 'без пристрою має бути заблоковано');
  const r = g.post({ action: 'login', code: '48271593', device: dev, ua: 'Lana iPhone' }); ok(r.token, JSON.stringify(r));
  ok(g.post({ action: 'session', token: r.token }).ok);
  ok(g.mails.some(m => /під час блокування/.test(m.subject)), 'no mail');
  ok(+g.props.LOCK_UNTIL > Date.now() + g.clock.offset, 'блокування для інших лишається');
});
t('блокування: довірений пристрій з неправильним кодом не входить і продовжує рахувати спроби', () => {
  const g = fresh(); const dev = trustedDev(g);
  for (let i = 0; i < 5; i++) g.post({ action: 'login', code: 'bad' + i });
  const r = g.post({ action: 'login', code: 'nope123', device: dev }); ok(/^locked/.test(r.error) && !r.token, JSON.stringify(r));
  eq(g.props.FAILS, '1');
});
t('блокування: підроблений ключ пристрою не допомагає, код навіть не перевіряється', () => {
  const g = fresh(); trustedDev(g); for (let i = 0; i < 5; i++) g.post({ action: 'login', code: 'bad' + i });
  const fails = g.props.FAILS; const r = g.post({ action: 'login', code: '48271593', device: 'x'.repeat(50) }); ok(/^locked/.test(r.error)); eq(g.props.FAILS, fails);
});

/* ---------- резервні копії і стан безпеки ---------- */
t('резервна копія: таблиця копіюється, секрети не потрапляють у файл налаштувань', () => {
  const g = fresh(); g.props.TG_TOKEN = '1:AAsecret'; g.props.ANTHROPIC_KEY = 'sk-ant-x'; g.props.GH_TOKEN = 'ghp'; g.props.STAGES = '[1]';
  g.ctx.backupNow(); eq(g.copies.length, 1); ok(/^Stackup — Заявки · копія /.test(g.copies[0].name));
  const dir = g.drive[g.props.BACKUP_FOLDER]; const pf = dir.files.find(f => /^Налаштування/.test(f.name)); ok(pf, 'no props file');
  const txt = pf.bytes.toString('utf8'); ok(!/AAsecret|sk-ant|ghp|CODE_HASH|CODE_SALT|SESSIONS|TRUSTED/.test(txt), txt); ok(/STAGES/.test(txt));
});
t('резервна копія: раз на тиждень з планувальника, тримаємо 12 останніх', () => {
  const g = fresh(); g.ctx.maybeBackup(); g.ctx.maybeBackup(); eq(g.copies.length, 1);
  for (let i = 0; i < 14; i++) { g.clock.offset += 7 * 864e5 + MIN; g.ctx.maybeBackup(); }
  eq(g.copies.length, 15); const dir = g.drive[g.props.BACKUP_FOLDER];
  eq(dir.files.filter(f => !f.trashed && /копія/.test(f.name)).length, 12); eq(dir.files.filter(f => !f.trashed && /^Налаштування/.test(f.name)).length, 12);
});
t('стан безпеки: лише з сесією; показує входи, пристрої, копію', () => {
  const g = fresh(); eq(g.post({ action: 'security' }).error, 'unauthorized'); eq(g.post({ action: 'backupNow' }).error, 'unauthorized');
  trustedDev(g); g.post({ action: 'login', code: 'bad1' }); const s = signIn(g);
  const st = g.post({ action: 'security', token: s.token }).security; ok(st, 'no state');
  eq(st.trusted.length, 1); ok(st.events.some(e => e.event === 'bad-code'), JSON.stringify(st.events)); ok(st.events.some(e => e.event === 'login'));
  eq(st.backupAt, 0); const b = g.post({ action: 'backupNow', token: s.token }); ok(b.ok && b.security.backupAt > 0, JSON.stringify(b));
  ok(!JSON.stringify(st).includes(g.props.CODE_HASH), 'хеш не віддається');
});

for (const [m, n] of results) console.log(m, n);
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
