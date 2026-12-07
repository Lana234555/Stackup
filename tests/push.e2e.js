// Push у справжньому браузері: панель «Сповіщення», підписка, тест, перемикачі, клік по сповіщенню.
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { create } = require('./gas-mock');
const REPO = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || require('os').tmpdir();
const API = 8793, WEB = 8794;
const g = create(path.join(REPO, 'backend/Code.gs'));
g.props.NEW_CODE = '48271593'; g.ctx.setup();
const otp = () => (g.mails.filter(m => /Код входу/.test(m.subject)).pop().subject.match(/(\d{6})$/) || [])[1];
http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*'); res.setHeader('Content-Type', 'application/json');
  let b = ''; req.on('data', c => b += c); req.on('end', () => res.end(JSON.stringify(req.method === 'POST' ? g.post(b) : g.get({}))));
}).listen(API);
http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (p === '/config.js') { res.setHeader('Content-Type', 'text/javascript'); return res.end(`window.STACKUP={endpoint:'http://localhost:${API}/exec'};`); }
  const f = path.join(REPO, p);
  if (!f.startsWith(REPO) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.statusCode = 404; return res.end('nf'); }
  let body = fs.readFileSync(f); const ext = path.extname(f);
  res.setHeader('Content-Type', { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webmanifest': 'application/manifest+json' }[ext] || 'application/octet-stream');
  if (ext === '.html') body = String(body).replace("connect-src 'self'", `connect-src 'self' http://localhost:${API}`);
  res.end(body);
}).listen(WEB);
const results = []; let fails = 0;
async function t(name, fn) { try { await fn(); results.push('✓ ' + name); } catch (e) { fails++; results.push('✗ ' + name + ' — ' + e.message.split('\n')[0]); } }
const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };

(async () => {
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
  await ctx.grantPermissions(['notifications'], { origin: `http://localhost:${WEB}` });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://localhost:${WEB}/admin.html?s=settings`);
  await page.fill('#codeInput', '48271593'); await page.click('#codeBtn');
  await page.waitForSelector('#otpInput', { state: 'visible' }); await page.fill('#otpInput', otp());
  await page.waitForSelector('#app:not([hidden])');
  await t('панель «Сповіщення» в Налаштуваннях', async () => {
    await page.waitForSelector('#pushPanel .push-main:not([disabled])', { timeout: 8000 });
    ok((await page.textContent('#pushPanel')).includes('Нові заявки'));
  });
  await page.screenshot({ path: path.join(SHOTS, 'push-panel-off.png'), fullPage: false });
  let subscribed = false;
  await t('увімкнути: підписка або зрозуміла помилка', async () => {
    await page.click('#pushPanel .push-main');
    await page.waitForFunction(() => !document.querySelector('#pushPanel .push-main[disabled]') && document.querySelector('#pushPanel .push-msg'), null, { timeout: 15000 });
    const m = await page.textContent('#pushPanel .push-msg');
    subscribed = /Готово|тест не дійшов/.test(m);
    results.push('  · повідомлення: ' + m);
    ok(subscribed || /Не вдалося ввімкнути/.test(m), m);
  });
  if (subscribed) await t('сервер знає пристрій', async () => { ok(JSON.parse(g.props.PUSH_SUBS).length === 1); });
  await t('перемикач типу зберігається на сервері', async () => {
    await page.click('#pushPanel [data-pushkind="digest"]');
    await page.waitForFunction(() => document.querySelector('#pushPanel [data-pushkind="digest"]').getAttribute('aria-checked') === 'false');
    await page.waitForTimeout(500);
    ok(JSON.parse(g.props.PUSH_PREFS).digest === false);
  });
  await page.screenshot({ path: path.join(SHOTS, 'push-panel.png') });
  await t('дзвіночок з лічильником і сторінка «Сповіщення»', async () => {
    const h = n => new Date(Date.now() - n * 36e5).toISOString();
    g.ctx.notifLog({ title: '📣 Опубліковано в Instagram', body: 'Сторіс «Хто ми»', url: '/admin.html?s=content', at: h(26) }, 'published');
    g.ctx.notifLog({ title: '🔥 Нова заявка з сайту', body: '👤 Олена\n✉️ o@example.com', url: '/admin.html?s=leads', at: h(2) }, 'leads');
    g.ctx.notifLog({ title: '✅ Домашку перевірено · 8 з 10', body: 'Що таке стратегія насправді', url: '/admin.html?s=strategy&lesson=a001&step=hw', at: h(0.1) }, 'academy');
    await page.evaluate(() => window.StackupNotifs.reload());
    await page.waitForFunction(() => document.querySelector('#ncBell em') && document.querySelector('#ncBell em').textContent === '3');
    await page.click('#ncBell');
    await page.waitForSelector('#ncPanel .nc-item.unread');
    ok((await page.$$('#ncPanel .nc-item')).length === 3, 'items');
    await page.waitForTimeout(500);
  });
  await page.screenshot({ path: path.join(SHOTS, 'nc-mobile.png') });
  await t('клік на «Домашку перевірено» відкриває урок і знімає позначку', async () => {
    await page.click('#ncPanel .nc-item:has-text("Домашку перевірено")');
    await page.waitForFunction(() => document.querySelector('#ncBell em').textContent === '2', null, { timeout: 8000 });
    await page.waitForFunction(() => { const s = document.querySelector('#acBox [data-acstep="hw"]'); return s && s.getAttribute('aria-selected') === 'true'; }, null, { timeout: 10000 });
  });
  await page.waitForTimeout(800);
  await page.screenshot({ path: path.join(SHOTS, 'nc-lesson.png') });
  await page.keyboard.press('Escape'); await page.waitForTimeout(300);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.click('#ncBell'); await page.waitForSelector('#ncPanel .nc-item'); await page.waitForTimeout(500);
  await page.screenshot({ path: path.join(SHOTS, 'nc-desktop.png') });
  await t('прочитати все', async () => {
    await page.click('[data-ncall]');
    await page.waitForFunction(() => document.querySelector('#ncBell em').hidden);
  });
  await t('після входу відкривається Головна сторінка: Сьогодні, Розділи, Аналітика з Навчанням, Календар, Сповіщення', async () => {
    await page.goto(`http://localhost:${WEB}/admin.html`);
    await page.waitForSelector('#secHome:not([hidden]) .hm-learn .hm-next', { timeout: 15000 });
    await page.waitForSelector('#homeExtra .nc-home', { timeout: 15000 });
    const txt = await page.textContent('#secHome');
    ok(['Сьогодні', 'Розділи', 'Аналітика', 'Календар подій', 'Сповіщення', 'ПЕРЕВІРЕНІ ДОМАШКИ'].every(w => txt.includes(w)), txt.slice(0, 300));
    ok((await page.textContent('.side-nav [data-sec="home"]')).includes('Головна сторінка'), 'пункт меню');
    await page.click('[data-hmperiod="7"]'); ok(/ЗАЯВКИ ЗА 7 ДНІВ/.test(await page.textContent('.hm-leads')), 'перемикач періоду');
    await page.click('[data-hmmonth="1"]'); await page.click('[data-hmmonth="0"]'); ok(await page.$('.hm-cell.now.sel'), 'календар: сьогодні');
    await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, 'home-desktop.png') });
    await page.setViewportSize({ width: 390, height: 844 }); await page.waitForTimeout(400);
    await page.screenshot({ path: path.join(SHOTS, 'home-mobile.png'), fullPage: false });
    await page.click('.hm-learn [data-gostep="hw"]');
    await page.waitForFunction(() => { const s = document.querySelector('#acBox [data-acstep="hw"]'); return s && s.getAttribute('aria-selected') === 'true'; }, null, { timeout: 10000 });
  });
  await t('тема: кнопка в меню перемикає Авто → Світла → Темна, вибір зберігається', async () => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.evaluate(() => localStorage.setItem('stackup-theme', JSON.stringify({ mode: 'auto', from: 7, to: 19 })));
    await page.reload(); await page.waitForSelector('#themeBtn');
    await page.click('#themeBtn'); ok(await page.evaluate(() => document.documentElement.classList.contains('light')), 'світла');
    ok(await page.evaluate(() => getComputedStyle(document.body).backgroundColor) !== 'rgb(15, 16, 14)', 'фон світлий');
    await page.click('#themeBtn'); ok(!(await page.evaluate(() => document.documentElement.classList.contains('light'))), 'темна');
    await page.reload(); await page.waitForSelector('#themeBtn'); ok(!(await page.evaluate(() => document.documentElement.classList.contains('light'))), 'темна після перезавантаження');
    const auto = await page.evaluate(() => { window.StackupTheme.set({ mode: 'auto', from: 0, to: 24 }); return document.documentElement.classList.contains('light'); });
    ok(auto, 'авто вдень = світла');
    await page.evaluate(() => window.StackupTheme.set({ mode: 'auto', from: 7, to: 19 }));
  });
  await t('без помилок JS', async () => ok(!errors.length, errors.join('; ')));
  await browser.close();
  console.log(results.join('\n')); console.log(fails ? `\n${fails} з помилками` : '\nУсе пройдено');
  process.exit(fails ? 1 : 0);
})();
