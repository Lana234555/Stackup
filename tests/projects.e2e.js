// «Проєкти» у справжньому браузері: перші 3 проєкти з content/projects.json, автозбереження,
// посилання й файли в матеріалах, новий проєкт, старий сервер (зберігання на пристрої), світла тема, телефон.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { create } = require('./gas-mock');
const REPO = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || require('os').tmpdir();
const API = 8795, WEB = 8796;
const g = create(path.join(REPO, 'backend/Code.gs'));
g.props.NEW_CODE = '48271593'; g.ctx.setup();
const otp = () => (g.mails.filter(m => /Код входу/.test(m.subject)).pop().subject.match(/(\d{6})$/) || [])[1];
let OLD = false; // імітація сервера на старому коді
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Content-Type', 'application/json');
  let b = ''; req.on('data', c => b += c); req.on('end', () => {
    if (OLD && /"action":"project/.test(b)) return res.end(JSON.stringify({ ok: false, error: 'unknown action' }));
    res.end(JSON.stringify(req.method === 'POST' ? g.post(b) : g.get({})));
  });
}).listen(API);
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/config.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(`window.STACKUP={endpoint:'http://localhost:${API}/exec'};`); }
  const f = path.join(REPO, p);
  if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('nf'); }
  let body = fs.readFileSync(f); const ext = path.extname(f);
  res.setHeader('Content-Type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream');
  if (ext === '.html') body = String(body).replace("connect-src 'self'", `connect-src 'self' http://localhost:${API}`);
  res.end(body);
}).listen(WEB);
const results = []; let fails = 0;
async function t(name, fn) { try { await fn(); results.push('✓ ' + name); } catch (e) { fails++; results.push('✗ ' + name + ' — ' + e.message.split('\n')[0]); } }
const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const theme = (page, mode) => page.evaluate(m => localStorage.setItem('stackup-theme', JSON.stringify({ mode: m, from: 7, to: 19 })), mode);

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await ctx.newPage(); page.setDefaultTimeout(8000);
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://localhost:${WEB}/admin.html`);
  await theme(page, 'dark');
  await page.fill('#codeInput', '48271593'); await page.click('#codeBtn');
  await page.waitForSelector('#otpInput', { state: 'visible' }); await page.fill('#otpInput', otp());
  await page.waitForSelector('#app:not([hidden])');
  await theme(page, 'dark'); await page.reload(); await page.waitForSelector('#app:not([hidden])');

  await t('пункт «Проєкти» в меню (група РОБОТА) з лінійною іконкою', async () => {
    const b = page.locator('#sideNav button[data-sec="projects"]');
    ok(await b.count() === 1, 'кнопка');
    ok(await b.locator('svg').count() === 1, 'svg-іконка');
    ok(await page.locator('.side-sec[data-group="work"] button[data-sec="projects"]').count() === 1, 'у групі РОБОТА');
  });
  await t('картка «Проєкти» в «Розділах» на головній', async () => {
    await page.waitForSelector('.hm-card[data-sec="projects"]', { timeout: 8000 });
  });
  await t('перші 3 проєкти: English курс, Lina’s Studio, T-card — на сервері', async () => {
    await page.click('#sideNav button[data-sec="projects"]');
    await page.waitForSelector('.pj-card[data-pjopen]', { timeout: 8000 });
    const names = await page.$$eval('.pj-card .pj-name', l => l.map(x => x.textContent));
    ok(names.length === 3 && names.includes('English курс') && names.includes('Lina’s Studio') && names.includes('T-card'), names.join(', '));
    ok(g.ctx.projectsList().items.length === 3 && g.ctx.projectsList().seeded, 'на сервері');
    await page.waitForTimeout(900); await page.screenshot({ path: path.join(SHOTS, 'projects-list-dark.png') });
  });
  await t('меню сторінки: статуси, список проєктів, «Новий проєкт»', async () => {
    const s = await page.textContent('#subNav');
    ok(/Усі проєкти/.test(s) && /В роботі/.test(s) && /Продаю/.test(s) && /English курс/.test(s) && /Новий проєкт/.test(s), s);
  });
  await t('правки Claude застосовані один раз: T-card на паузі, Lina — CRM, English — домен', async () => {
    const L = g.ctx.projectsList().items, by = n => L.find(x => x.name.includes(n));
    ok(by('T-card').status === 'paused' && by('T-card').extra.stage === 'На паузі', 'tcard');
    const li = by('Lina');
    ok(li.extra.stage === 'CRM — загальна адмінка компанії' && li.extra.work.length === 68 && li.extra.work[0].title === 'CRM для студії' && li.extra.work[0].state === 'doing' && li.extra.work[0].group === 'CRM: розробка' && li.extra.work.filter(w => w.who === 'me').length > 5, 'lina work');
    ok(li.materials.some(m => m.kind === 'link' && /linasmusicgroup/.test(m.url)), 'lina link');
    ok(by('English').client === 'Свій проєкт' && by('English').extra.work.length === 13 && by('English').extra.stage === 'Спрощення навігації і талісман Лі', 'english');
    ok(/VPt2H1mmcHDZ2pc89r6znK/.test(by('English').site) && by('English').materials.some(m => m.name === 'Lailish — платформа (демо в Claude)'), 'english: платформа');
    ok(li.materials.some(m => m.url === 'https://linasmusicgroup.org/crm/' && m.kind === 'link') && li.materials.some(m => m.name === 'CRM — демо в Claude (усе найновіше)'), 'lina: CRM робоча і демо');
    await page.goto(`http://localhost:${WEB}/admin.html?s=projects`); await page.waitForSelector('.pj-card[data-pjopen]', { timeout: 8000 });
    await page.waitForTimeout(800);
    ok(g.ctx.projectsList().items.find(x => x.name.includes('Lina')).extra.log.length === 6 && g.ctx.projectsList().items.find(x => x.name.includes('Lina')).extra.work.length === 68, 'не дублює');
    const c = await page.textContent('.pj-card:has-text("Lina")');
    ok(/CRM — загальна адмінка компанії/.test(c) && /самозапис/.test(c) && /32%/.test(c) && /\$280/.test(c) && /\$500–700/.test(c) && /НАСТУПНИЙ КРОК/.test(c) && /Сайт \(linasmusicgroup\.org\)/.test(c) && /CRM — робоча/.test(c) && /ВІДКРИТИ/.test(c) && !/Сайт музичної студії/.test(c), c.replace(/\s+/g, " "));
    ok(li.extra.pay.length === 2 && li.price === '$500–700', 'lina pay');
  });
  await t('фільтр «На паузі» показує лише T-card', async () => {
    await page.click('#secProjects [data-pjfilter="paused"]');
    const names = await page.$$eval('.pj-card .pj-name', l => l.map(x => x.textContent));
    ok(names.length === 1 && names[0] === 'T-card', names.join(','));
    await page.click('#secProjects [data-pjfilter="all"]');
  });
  await t('відкрити English курс: вкладка «Огляд» з картками (наступний крок, термін, зароблено…)', async () => {
    await page.click('.pj-card:has-text("English курс")');
    await page.waitForSelector('.pj-stats');
    ok(await page.locator('.pj-stat').count() === 6, 'картки');
    ok(await page.locator('#pjNext').count() === 1 && await page.locator('.pj-stat.s-due').count() === 1, 'крок і термін');
    ok(await page.locator('.pj-tabs [aria-selected="true"]').textContent() === 'Огляд', 'вкладка');
  });
  await t('зміни зберігаються самі (без кнопки)', async () => {
    await page.fill('#pjNext', 'Здати модуль 2 до п’ятниці');
    await page.fill('#pjPrice', '$1 200');
    await page.waitForFunction(() => /ЗБЕРЕЖЕНО/.test(document.querySelector('#pjSave').textContent), null, { timeout: 6000 });
    const e = g.ctx.projectsList().items.find(r => r.name === 'English курс');
    ok(e && e.next === 'Здати модуль 2 до п’ятниці' && e.price === '$1 200', JSON.stringify(e && { next: e.next, price: e.price }));
  });
  await t('термін виділяється: скоро — помаранчевий', async () => {
    const d = new Date(Date.now() + 3 * 864e5), z = n => String(n).padStart(2, '0');
    await page.fill('#pjDeadline', `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`); await page.dispatchEvent('#pjDeadline', 'change');
    await page.waitForSelector('.pj-stat.s-due.t-soon');
    ok(/через 3 дн/.test(await page.textContent('.pj-stat.s-due')));
  });
  await t('оплата: додається, «Зароблено» рахується', async () => {
    await page.fill('#pjPayAmt', '150'); await page.fill('#pjPayNote', 'Аванс'); await page.press('#pjPayNote', 'Enter');
    await page.waitForSelector('.pj-pl li');
    ok(/\$150/.test(await page.textContent('.pj-stats')), 'зароблено');
    await page.waitForFunction(() => /ЗБЕРЕЖЕНО/.test(document.querySelector('#pjSave').textContent), null, { timeout: 6000 });
    await page.waitForTimeout(300);
    const e = g.ctx.projectsList().items.find(r => r.name === 'English курс');
    ok(e.extra.pay.length === 1 && e.extra.pay[0].amount === 150 && e.extra.pay[0].note === 'Аванс', JSON.stringify(e.extra.pay));
  });
  await t('вкладка «Матеріали»: 8 блоків', async () => {
    await page.click('[data-pjtab="files"]');
    ok(await page.locator('.pj-box').count() === 8, 'блоки');
    ok(/Звіти/.test(await page.textContent('#pjk-report')) && /Презентація/.test(await page.textContent('#pjk-presentation')) && /KPI/.test(await page.textContent('#pjk-kpi')) && /Документи/.test(await page.textContent('#pjk-docs')));
  });
  await t('посилання у «Звіти»: додається і зберігається', async () => {
    await page.click('[data-pjadd="report"]');
    await page.fill('#pjAddName', 'Звіт за листопад');
    await page.fill('#pjAddUrl', 'https://docs.google.com/document/d/abc');
    await page.click('[data-pjaddok="report"]');
    await page.waitForSelector('#pjk-report .pj-mat');
    await page.waitForFunction(() => /ЗБЕРЕЖЕНО/.test(document.querySelector('#pjSave').textContent), null, { timeout: 6000 });
    const e = g.ctx.projectsList().items.find(r => r.name === 'English курс');
    ok(e.materials.some(m => m.kind === 'report' && m.name === 'Звіт за листопад'));
  });
  await t('javascript: замість посилання не додається', async () => {
    await page.click('[data-pjadd="price"]');
    await page.fill('#pjAddUrl', 'javascript:alert(1)');
    await page.click('[data-pjaddok="price"]');
    ok(await page.locator('#pjk-price .pj-mat').count() === 0);
    await page.click('[data-pjaddno]');
  });
  await t('файл у «Презентація» лягає на Drive', async () => {
    await page.setInputFiles('[data-pjfile="presentation"]', { name: 'English-deck.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 deck') });
    await page.waitForSelector('#pjk-presentation .pj-mat', { timeout: 8000 });
    ok(/ФАЙЛ НА DRIVE/.test(await page.textContent('#pjk-presentation .pj-mat')));
    await page.screenshot({ path: path.join(SHOTS, 'projects-edit-dark.png'), fullPage: true });
  });
  await t('«Що робимо»: додати пункт, змінити стан, прогрес; «Хід роботи»: запис', async () => {
    await page.click('[data-pjtab="tasks"]');
    await page.fill('#pjWorkNew', 'Сторінка оплати'); await page.press('#pjWorkNew', 'Enter');
    await page.click('.pj-wl li:has(.pj-wtt:text-is("Сторінка оплати")) .pj-ws');
    await page.click('.pj-wl li:has(.pj-wtt:text-is("Сторінка оплати")) .pj-ws');
    await page.click('[data-pjtab="overview"]');
    await page.fill('#pjLogText', 'Додали сторінку оплати'); await page.click('[data-pjladd]');
    await page.fill('#pjStage', 'Оплата');
    await page.waitForFunction(() => /ЗБЕРЕЖЕНО/.test(document.querySelector('#pjSave').textContent), null, { timeout: 6000 });
    await page.waitForTimeout(300);
    const e = g.ctx.projectsList().items.find(r => r.name === 'English курс').extra;
    ok(e.stage === 'Оплата' && e.work.find(w => w.title === 'Сторінка оплати').state === 'done' && e.log.some(l => l.text === 'Додали сторінку оплати'), JSON.stringify(e));
  });
  await t('статус і колір змінюються', async () => {
    await page.click('[data-pjtab="settings"]');
    ok(await page.inputValue('#pjName') === 'English курс', 'назва');
    await page.click('[data-pjst="paused"]'); await page.click('[data-pjcolor="rose"]');
    await page.waitForFunction(() => /ЗБЕРЕЖЕНО/.test(document.querySelector('#pjSave').textContent), null, { timeout: 6000 });
    const e = g.ctx.projectsList().items.find(r => r.name === 'English курс');
    ok(e.status === 'paused' && e.color === 'rose', e.status + ' ' + e.color);
    await page.click('[data-pjst="active"]');
  });
  await t('недописане зберігається при переході в інший розділ', async () => {
    await page.fill('#pjNotes', 'Доступ до кабінету в Notion');
    await page.click('#sideNav button[data-sec="tasks"]');
    await page.waitForTimeout(1200);
    const e = g.ctx.projectsList().items.find(r => r.name === 'English курс');
    ok(e.notes === 'Доступ до кабінету в Notion', e.notes);
  });
  await t('новий проєкт: зберігається, коли є назва', async () => {
    await page.click('#sideNav button[data-sec="projects"]');
    await page.click('#secProjects [data-pjnew]');
    await page.fill('#pjName', 'Тестовий проєкт');
    await page.waitForFunction(() => /ЗБЕРЕЖЕНО/.test(document.querySelector('#pjSave').textContent), null, { timeout: 6000 });
    ok(g.ctx.projectsList().items.some(r => r.name === 'Тестовий проєкт'));
    page.once('dialog', d => d.accept());
    await page.click('#secProjects [data-pjback]'); await page.click('.pj-card:has-text("Тестовий проєкт")'); await page.click('[data-pjtab="settings"]'); await page.click('[data-pjdel]');
    await page.waitForTimeout(800);
    ok(!g.ctx.projectsList().items.some(r => r.name === 'Тестовий проєкт'), 'видалено');
  });
  await t('після перезавантаження все на місці', async () => {
    await page.goto(`http://localhost:${WEB}/admin.html?s=projects`);
    await page.waitForSelector('.pj-card[data-pjopen]', { timeout: 8000 });
    const c = await page.textContent('.pj-card:has-text("English курс")');
    ok(/\$1 200/.test(c) && /\$150/.test(c) && /Оплата/.test(c) && /ЕТАП/.test(c), c);
    await page.waitForTimeout(700); await page.screenshot({ path: path.join(SHOTS, 'projects-list-dark.png') });
    await page.click('.pj-card:has-text("Lina")'); await page.waitForSelector('.pj-stats');
    await page.waitForTimeout(500); await page.screenshot({ path: path.join(SHOTS, 'projects-lina-dark.png'), fullPage: true });
  });
  await t('Lina: вкладка «Задачі» — групи, фільтри, чия черга', async () => {
    const ov = await page.textContent('.pj-work');
    ok(/ЗАРАЗ РОБИМО/.test(ov) && /твоя дія/.test(ov) && /Усі задачі/.test(ov), ov.replace(/\s+/g, ' '));
    await page.click('.pj-work [data-pjtab="tasks"][data-pjwf="all"]');
    const hs = await page.$$eval('.pj-tg h2', a => a.map(x => x.textContent));
    ok(hs.join('|') === 'CRM: розробка|CRM: продаж і договір|Безпека|Передача студії|Сайт|Адмінка сайту', hs.join('|'));
    ok(/Задачі\s*47/.test(await page.textContent('[data-pjtab="tasks"]')), 'лічильник відкритих');
    await page.waitForTimeout(400); await page.screenshot({ path: path.join(SHOTS, 'projects-lina-tasks-dark.png'), fullPage: true });
    await page.click('[data-pjwf="me"]');
    const me = await page.$$eval('.pj-tg li', a => a.length);
    ok(me > 5 && await page.$$eval('.pj-tg li', a => a.every(li => li.classList.contains('who-me'))), 'фільтр «твоя дія» ' + me);
    await page.click('[data-pjwf="all"]');
    const li = '.pj-tg li:has(.pj-wtt:text-is("Підписати договір з переліком етапів"))';
    await page.click(li + ' .pj-who'); ok(await page.locator(li + '.who-me').count() === 1, 'who → me');
    await page.fill(li + ' .pj-wn', 'після вибору оплати');
    await page.waitForFunction(() => /ЗБЕРЕЖЕНО/.test(document.querySelector('#pjSave').textContent), null, { timeout: 6000 }); await page.waitForTimeout(300);
    const w = g.ctx.projectsList().items.find(x => x.name.includes('Lina')).extra.work.find(x => /договір/.test(x.title));
    ok(w.who === 'me' && w.note === 'після вибору оплати' && w.group === 'CRM: продаж і договір', JSON.stringify(w));
    await page.click('[data-pjtab="overview"]');
  });
  await t('світла тема', async () => {
    await theme(page, 'light'); await page.reload();
    await page.waitForSelector('.pj-card[data-pjopen]', { timeout: 8000 });
    ok(await page.evaluate(() => document.documentElement.classList.contains('light')));
    await page.waitForTimeout(900); await page.screenshot({ path: path.join(SHOTS, 'projects-list-light.png') });
    await page.click('.pj-card:has-text("Lina")'); await page.waitForSelector('.pj-stats');
    await page.screenshot({ path: path.join(SHOTS, 'projects-edit-light.png'), fullPage: true });
    await page.click('[data-pjtab="tasks"]'); await page.waitForTimeout(300);
    await page.screenshot({ path: path.join(SHOTS, 'projects-lina-tasks-light.png'), fullPage: true });
    await page.click('[data-pjtab="overview"]');
  });
  await t('телефон: список і проєкт без горизонтальної прокрутки', async () => {
    const ph = await (await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, storageState: await ctx.storageState() })).newPage();
    await ph.goto(`http://localhost:${WEB}/admin.html?s=projects`);
    await ph.evaluate(() => localStorage.setItem('stackup-theme', JSON.stringify({ mode: 'dark', from: 7, to: 19 }))); await ph.reload();
    await ph.waitForSelector('.pj-card[data-pjopen]', { timeout: 8000 });
    ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'list overflow');
    await ph.waitForTimeout(900); await ph.screenshot({ path: path.join(SHOTS, 'projects-phone-list.png'), fullPage: true });
    await ph.click('.pj-card:has-text("Lina")'); await ph.waitForSelector('.pj-stats');
    ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'edit overflow');
    await ph.screenshot({ path: path.join(SHOTS, 'projects-phone-edit.png'), fullPage: true });
    await ph.click('[data-pjtab="tasks"]'); await ph.waitForTimeout(300);
    ok(await ph.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'tasks overflow');
    await ph.screenshot({ path: path.join(SHOTS, 'projects-phone-tasks.png'), fullPage: true });
    await ph.click('[data-pjtab="overview"]');
  });
  await t('старий сервер: працює на пристрої і пояснює, що оновити', async () => {
    OLD = true;
    const p2 = await (await browser.newContext({ viewport: { width: 1440, height: 1000 }, storageState: await ctx.storageState() })).newPage();
    await p2.goto(`http://localhost:${WEB}/admin.html?s=projects`);
    await p2.waitForSelector('.pj-card[data-pjopen]', { timeout: 8000 });
    ok(/ЗБЕРІГАЄТЬСЯ НА ЦЬОМУ ПРИСТРОЇ/.test(await p2.textContent('#secProjects')), 'банер');
    ok(await p2.locator('.pj-card').count() === 3, 'з content/projects.json');
    ok(/На паузі|НА ПАУЗІ/.test(await p2.textContent('.pj-card:has-text("T-card")')), 'правки і на пристрої');
    await p2.click('.pj-card:has-text("T-card")'); await p2.fill('#pjPrice', '$900');
    await p2.waitForFunction(() => /ЗБЕРЕЖЕНО/.test(document.querySelector('#pjSave').textContent), null, { timeout: 6000 });
    ok(await p2.locator('[data-pjfile]').count() === 0, 'без файлів');
    await p2.reload(); await p2.waitForSelector('.pj-card[data-pjopen]');
    ok(/\$900/.test(await p2.textContent('.pj-card:has-text("T-card")')), 'зберіглося на пристрої');
    OLD = false;
  });
  await t('без помилок у консолі', async () => { ok(!errors.length, errors.join(' | ')); });

  console.log(results.join('\n'));
  console.log(`\n${results.length - fails} пройдено, ${fails} не пройдено · скріни: ${SHOTS}`);
  await browser.close(); process.exit(fails ? 1 : 0);
})();
