// Картка заявки: «Налаштування заявки» і «Видалити заявку» в самому низу: перші 3 проєкти з content/projects.json, автозбереження,
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const { create } = require('./gas-mock');
const REPO = path.join(__dirname, '..');
const SHOTS = process.env.SHOTS || require('os').tmpdir();
const API = 8797, WEB = 8798;
const g = create(['Code.gs', 'TestBriefs.gs'].map(f => path.join(REPO, 'backend', f)));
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
const leads = () => g.ctx.list().map(x => x.id);

(async () => {
  g.ctx.seedTestBriefs();
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  await ctx.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: `http://localhost:${WEB}` });
  const page = await ctx.newPage();
  const errors = []; page.on('pageerror', e => errors.push(e.message));
  await page.goto(`http://localhost:${WEB}/admin.html`);
  await page.evaluate(() => localStorage.setItem('stackup-theme', JSON.stringify({ mode: 'dark', from: 7, to: 19 })));
  await page.fill('#codeInput', '48271593'); await page.click('#codeBtn');
  await page.waitForSelector('#otpInput', { state: 'visible' }); await page.fill('#otpInput', otp());
  await page.waitForSelector('#app:not([hidden])');
  const before = leads(), victim = before[0], keep = before[1];
  let name;
  await t('у картці заявки внизу: налаштування і «Видалити заявку»', async () => {
    await page.goto(`http://localhost:${WEB}/admin.html?s=leads#${victim}`);
    await page.waitForSelector('#detail .d-manage', { timeout: 8000 });
    name = await page.textContent('#detail .d-hero h2');
    const txt = await page.textContent('#detail .d-manage');
    ok(/НАЛАШТУВАННЯ ЗАЯВКИ/.test(txt) && /Видалити заявку/.test(txt) && /Перенести в архів/.test(txt) && /Скопіювати посилання/.test(txt), txt);
    const last = await page.evaluate(() => { const d = document.querySelector('#detail'); return d.lastElementChild.classList.contains('d-manage'); });
    ok(last, 'у самому низу');
    for (const tab of ['brief', 'client']) { await page.click(`#detail [data-dtab="${tab}"]`); ok(await page.isVisible('#detail .dm-del'), 'видно на вкладці ' + tab); }
    await page.locator('#detail .d-manage').scrollIntoViewIfNeeded();
    await page.locator('#drawer').screenshot({ path: path.join(SHOTS, 'lead-manage-dark.png') });
  });
  await t('копіювання номера заявки', async () => {
    await page.click('#detail [data-dmid]');
    ok(await page.evaluate(() => navigator.clipboard.readText()) === victim);
  });
  await t('архів і назад', async () => {
    await page.click('#detail .d-manage [data-st="archive"]');
    await page.waitForSelector('#detail .d-manage [data-st="new"]');
    await page.waitForTimeout(400);
    ok(g.ctx.list().find(x => x.id === victim).status === 'archive', 'archive');
    await page.click('#detail .d-manage [data-st="new"]');
    await page.waitForSelector('#detail .d-manage [data-st="archive"]'); await page.waitForTimeout(400);
    ok(g.ctx.list().find(x => x.id === victim).status === 'new', 'new');
  });
  await t('«Скасувати» в підтвердженні нічого не видаляє', async () => {
    page.once('dialog', d => d.dismiss());
    await page.click('#detail .dm-del'); await page.waitForTimeout(400);
    ok(leads().includes(victim) && await page.isVisible('#detail .d-manage'));
  });
  await t('видалення: заявка зникає з CRM і таблиці, інші лишаються', async () => {
    let msg = '';
    page.once('dialog', d => { msg = d.message(); d.accept(); });
    await page.click('#detail .dm-del');
    await page.waitForFunction(() => document.querySelector('#drawer').hidden, null, { timeout: 5000 });
    await page.waitForTimeout(600);
    ok(msg.includes(name), 'назва в підтвердженні');
    ok(!leads().includes(victim), 'видалено на сервері');
    ok(leads().includes(keep) && leads().length === before.length - 1, 'інші на місці');
    ok(await page.locator(`[data-open="${victim}"]`).count() === 0, 'зникла з дошки');
  });
  await t('світла тема', async () => {
    await page.evaluate(() => localStorage.setItem('stackup-theme', JSON.stringify({ mode: 'light', from: 7, to: 19 })));
    await page.goto(`http://localhost:${WEB}/admin.html?s=leads#${keep}`); await page.reload();
    await page.waitForSelector('#detail .d-manage', { timeout: 8000 });
    await page.click('#detail [data-dtab="client"]');
    await page.locator('#detail .d-manage').scrollIntoViewIfNeeded();
    await page.locator('#drawer').screenshot({ path: path.join(SHOTS, 'lead-manage-light.png') });
  });
  await t('без помилок у консолі', async () => { ok(!errors.length, errors.join(' | ')); });
  console.log(results.join('\n'));
  console.log(`\n${results.length - fails} пройдено, ${fails} не пройдено · скріни: ${SHOTS}`);
  await browser.close(); process.exit(fails ? 1 : 0);
})();
