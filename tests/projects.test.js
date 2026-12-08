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
t('видалення', () => {
  ok(g.post({ action: 'projectDelete', token, id: eng.id }).ok);
  ok(g.post({ action: 'projects', token }).items.length === 2);
  ok(g.post({ action: 'projectDelete', token, id: eng.id }).error === 'not found');
});
console.log(`\n${pass} пройдено, ${fail} не пройдено`);
process.exit(fail ? 1 : 0);
