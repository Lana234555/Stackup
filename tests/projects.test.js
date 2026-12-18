// Проєкти в адмінці: список, перші проєкти один раз, збереження, файли на Drive, захист.
const { create } = require('./gas-mock');
const path = require('path');
const CODE = ['Code.gs', 'TestBriefs.gs'].map(f => path.join(__dirname, '../backend', f));
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('✓', name); } catch (e) { fail++; console.log('✗', name, '—', e.message); } }
const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
function signIn(g) {
  g.props.NEW_CODE = '48271593'; g.ctx.setup();
  const a = g.post({ action: 'login', code: '48271593', ua: 'Test' });
  if (a.token) return a.token;
  const otp = (g.mails[g.mails.length - 1].subject.match(/(\d{6})$/) || [])[1];
  return g.post({ action: 'verify', challenge: a.challenge, otp, ua: 'Test' }).token;
}
const g = create(CODE), token = signIn(g);
const SEED = [
  { name: 'English курс', status: 'active', summary: 'Курс англійської', materials: [{ kind: 'report', name: 'Звіт', url: 'https://docs.google.com/x' }] },
  { name: 'Lina’s Studio', status: 'active', site: 'https://linasmusicgroup.org/' },
  { name: 'T-card', status: 'pitch', price: '$900' }
];
let list, eng;
t('без сесії не працює', () => { ok(g.post({ action: 'projects' }).error === 'unauthorized'); ok(g.post({ action: 'projectSave', name: 'x' }).error === 'unauthorized'); });
t('спершу порожньо і ще не засіяно', () => { const r = g.post({ action: 'projects', token }); ok(r.ok && r.items.length === 0 && r.seeded === false); });
t('перші проєкти додаються один раз', () => {
  list = g.post({ action: 'projectImport', token, items: SEED }).items;
  ok(list.length === 3, 'n ' + list.length);
  ok(g.post({ action: 'projectImport', token, items: SEED }).items.length === 3, 'не дублює');
  ok(g.post({ action: 'projects', token }).seeded === true);
  eng = list.find(x => x.name === 'English курс');
  ok(eng.materials.length === 1 && eng.materials[0].kind === 'report', 'матеріали');
  ok(list.find(x => x.name === 'T-card').status === 'pitch');
});
t('збереження змінює поля і не губить інші', () => {
  const r = g.post({ action: 'projectSave', token, ...eng, next: 'Здати 2 модуль', price: '$1 200' });
  ok(r.ok && r.item.id === eng.id && r.item.next === 'Здати 2 модуль' && r.item.price === '$1 200' && r.item.summary === 'Курс англійської');
  ok(g.post({ action: 'projects', token }).items.length === 3, 'не додав рядок');
});
t('посилання лише https, javascript: і http відкидаються', () => {
  const r = g.post({ action: 'projectSave', token, ...eng, site: 'javascript:alert(1)', materials: [{ kind: 'price', name: 'КП', url: 'javascript:alert(1)' }, { kind: 'bad', name: 'x', url: 'http://a.b' }, { kind: 'presentation', name: 'Deck', url: 'https://figma.com/deck' }] });
  ok(r.item.site === '' && r.item.materials.length === 1 && r.item.materials[0].kind === 'presentation');
});
t('формули в таблиці не виконуються', () => {
  const r = g.post({ action: 'projectSave', token, name: '=HYPERLINK("x")', client: '+1' });
  ok(r.ok); const p = g.post({ action: 'projects', token }).items.find(x => x.id === r.item.id);
  ok(p.name.indexOf('HYPERLINK') >= 0);
  g.post({ action: 'projectDelete', token, id: r.item.id });
});
t('новий проєкт без назви не зберігається, чужий id відхиляється', () => {
  ok(g.post({ action: 'projectSave', token, name: '' }).error === 'bad request');
  ok(g.post({ action: 'projectSave', token, id: 'x/../1', name: 'a' }).error === 'bad item');
  ok(g.post({ action: 'projectSave', token, id: 'pnotthere', name: 'a' }).error === 'not found');
});
t('файл лягає в Drive «Проєкти/<назва>» і додається в матеріали', () => {
  const r = g.post({ action: 'projectFile', token, id: eng.id, kind: 'report', name: 'Звіт грудень.pdf', type: 'application/pdf', data: Buffer.from('%PDF-1.4 test').toString('base64') });
  ok(r.ok, r.error); const m = r.item.materials.find(x => x.file);
  ok(m && m.kind === 'report' && /^https:\/\/drive\.google\.com\//.test(m.url), 'material');
  const r2 = g.post({ action: 'projectFile', token, id: eng.id, kind: 'price', name: 'КП.pdf', type: 'text/html', data: Buffer.from('x').toString('base64') });
  ok(r2.ok && r2.item.materials.filter(x => x.file).length === 2, 'та сама папка');
  ok(r.folder === r2.folder, 'одна папка на проєкт');
});
t('порожній файл відхиляється', () => { ok(g.post({ action: 'projectFile', token, id: eng.id, data: '' }).error === 'bad request'); });
t('етап, «Що робимо» і хід роботи зберігаються й чистяться', () => {
  const p = g.post({ action: 'projects', token }).items.find(x => x.name === 'T-card');
  ok(p.extra && Array.isArray(p.extra.work), 'extra за замовчуванням');
  const r = g.post({ action: 'projectSave', token, ...p, extra: { stage: 'CRM', work: [{ title: 'Сайт', state: 'done' }, { title: 'CRM', state: 'doing' }, { title: '', state: 'done' }, { title: 'x', state: 'hack' }], log: [{ date: '2026-12-12', text: 'Почали CRM' }, { date: 'bad', text: 'без дати' }], applied: ['p1', '../x'], pay: [{ amount: 30, note: 'аванс' }, { amount: '250', date: '2026-12-01' }, { amount: -5 }, { amount: 'x' }] } });
  ok(r.item.extra.pay.length === 2 && r.item.extra.pay[1].amount === 250, 'оплати ' + JSON.stringify(r.item.extra.pay));
  const e = r.item.extra;
  ok(e.stage === 'CRM' && e.work.length === 3 && e.work[2].state === 'todo' && e.work.every(w => /^w/.test(w.id)), JSON.stringify(e.work));
  ok(e.log.length === 2 && e.log[1].date === '' && e.applied.join() === 'p1', JSON.stringify(e));
  const r2 = g.post({ action: 'projectSave', token, id: p.id, name: 'T-card', status: 'paused' });
  ok(r2.item.extra.stage === 'CRM' && r2.item.extra.work.length === 3, 'без extra у запиті — не губиться');
  ok(['link', 'kpi', 'docs'].every(k => g.post({ action: 'projectSave', token, id: p.id, name: 'T-card', materials: [{ kind: k, name: k, url: 'https://a.b' }] }).item.materials[0].kind === k), 'нові види матеріалів');
});
t('задачі: група, примітка і чия черга зберігаються й чистяться', () => {
  const p = g.post({ action: 'projects', token }).items.find(x => x.name === 'T-card');
  const work = [{ title: 'Ключ GitHub', state: 'todo', group: 'Безпека', note: 'після PR', who: 'me' }, { title: 'Анкета', state: 'doing', group: 'CRM', who: 'client' }, { title: 'Етап', who: 'boss', group: 'x'.repeat(90), note: 'n'.repeat(400) }];
  for (let i = 0; i < 160; i++) work.push({ title: 'T' + i });
  const e = g.post({ action: 'projectSave', token, ...p, extra: { ...p.extra, work } }).item.extra;
  ok(e.work.length === 150, 'ліміт ' + e.work.length);
  ok(e.work[0].group === 'Безпека' && e.work[0].note === 'після PR' && e.work[0].who === 'me' && e.work[1].who === 'client', JSON.stringify(e.work.slice(0, 2)));
  ok(e.work[2].who === '' && e.work[2].group.length === 60 && e.work[2].note.length === 300 && e.work[3].group === '' && e.work[3].who === '', JSON.stringify(e.work[2]));
});
t('видалення', () => {
  ok(g.post({ action: 'projectDelete', token, id: eng.id }).ok);
  ok(g.post({ action: 'projects', token }).items.length === 2);
  ok(g.post({ action: 'projectDelete', token, id: eng.id }).error === 'not found');
});
console.log(`\n${pass} пройдено, ${fail} не пройдено`);
process.exit(fail ? 1 : 0);
