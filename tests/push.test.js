// Push-сповіщення: шифрування RFC 8291, підпис VAPID, підписка, типи, Академія.
// Розшифровуємо те, що надіслав Code.gs, звичайним Node crypto — як це зробить iPhone чи Chrome.
const { create } = require('./gas-mock');
const crypto = require('crypto'), path = require('path');
const CODE = ['Code.gs', 'TestBriefs.gs'].map(f => path.join(__dirname, '../backend', f));
let pass = 0, fail = 0;
function t(name, fn) { try { fn(); pass++; console.log('✓', name); } catch (e) { fail++; console.log('✗', name, '—', e.message); } }
const ok = (c, m) => { if (!c) throw new Error(m || 'assertion failed'); };
const b64u = b => Buffer.from(b).toString('base64url');
const u8 = a => Buffer.from(a.map(x => x & 255));

function device(endpoint) {
  const ecdh = crypto.createECDH('prime256v1'); ecdh.generateKeys();
  const auth = crypto.randomBytes(16);
  return { ecdh, auth, sub: { endpoint, keys: { p256dh: b64u(ecdh.getPublicKey()), auth: b64u(auth) } } };
}
function decrypt(dev, body) {
  const buf = u8(body);
  const salt = buf.subarray(0, 16), rs = buf.readUInt32BE(16), idlen = buf[20], asPub = buf.subarray(21, 21 + idlen), ct = buf.subarray(21 + idlen);
  ok(rs === 4096 && idlen === 65, 'header');
  const shared = dev.ecdh.computeSecret(asPub);
  const hmac = (k, m) => crypto.createHmac('sha256', k).update(m).digest();
  const ikm = hmac(hmac(dev.auth, shared), Buffer.concat([Buffer.from('WebPush: info\0'), dev.ecdh.getPublicKey(), asPub, Buffer.from([1])]));
  const prk = hmac(salt, ikm);
  const cek = hmac(prk, Buffer.from('Content-Encoding: aes128gcm\0\x01')).subarray(0, 16);
  const nonce = hmac(prk, Buffer.from('Content-Encoding: nonce\0\x01')).subarray(0, 12);
  const d = crypto.createDecipheriv('aes-128-gcm', cek, nonce);
  d.setAuthTag(ct.subarray(ct.length - 16));
  const plain = Buffer.concat([d.update(ct.subarray(0, ct.length - 16)), d.final()]);
  ok(plain[plain.length - 1] === 2, 'padding delimiter');
  return JSON.parse(plain.subarray(0, plain.length - 1).toString('utf8'));
}
function checkVapid(auth, aud, pubB64) {
  const m = auth.match(/^vapid t=([^,]+), k=(.+)$/); ok(m, 'auth header');
  ok(m[2] === pubB64, 'k = public key');
  const [h, c, s] = m[1].split('.');
  const claims = JSON.parse(Buffer.from(c, 'base64url'));
  ok(claims.aud === aud, 'aud ' + claims.aud);
  ok(claims.exp > Date.now() / 1000 && claims.exp < Date.now() / 1000 + 24 * 3600, 'exp');
  ok(/^(mailto:|https:)/.test(claims.sub), 'sub');
  const raw = Buffer.from(pubB64, 'base64url');
  const key = crypto.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33)) }, format: 'jwk' });
  ok(crypto.verify('sha256', Buffer.from(h + '.' + c), { key, dsaEncoding: 'ieee-p1363' }, Buffer.from(s, 'base64url')), 'ES256 signature');
}
function signIn(g) {
  g.props.NEW_CODE = '48271593'; g.ctx.setup();
  const a = g.post({ action: 'login', code: '48271593', ua: 'Test' });
  if (a.token) return a.token;
  const otp = (g.mails[g.mails.length - 1].subject.match(/(\d{6})$/) || [])[1];
  return g.post({ action: 'verify', challenge: a.challenge, otp, ua: 'Test' }).token;
}
const pushes = g => g.fetches.filter(f => /push\.apple\.com|fcm\.googleapis/.test(f.url));

t('AES-128-GCM збігається з Node для різних довжин', () => {
  const g = create(CODE);
  [0, 1, 15, 16, 17, 33, 300].forEach(n => {
    const key = crypto.randomBytes(16), iv = crypto.randomBytes(12), pt = crypto.randomBytes(n);
    const mine = Buffer.from(g.ctx.aesGcmEncrypt([...key], [...iv], [...pt]));
    const c = crypto.createCipheriv('aes-128-gcm', key, iv);
    const ref = Buffer.concat([c.update(pt), c.final(), c.getAuthTag()]);
    ok(mine.equals(ref), 'len ' + n);
  });
});

t('ECDH збігається з Node', () => {
  const g = create(CODE);
  const kp = g.ctx.ecKeyPair(), other = crypto.createECDH('prime256v1'); other.generateKeys();
  const mine = Buffer.from(g.ctx.ecdh(kp.priv, [...other.getPublicKey()]));
  ok(mine.equals(other.computeSecret(Buffer.from(kp.pub))), 'shared secret');
});

const g = create(CODE);
const token = signIn(g);
const iphone = device('https://web.push.apple.com/QGsX-test-iphone');
const mac = device('https://fcm.googleapis.com/fcm/send/mac-chrome-test');
let pub;

t('pushState без сесії не працює', () => { ok(g.post({ action: 'pushState' }).error === 'unauthorized'); });
t('ключ VAPID створюється сам (65 байт)', () => {
  const r = g.post({ action: 'pushState', token }); pub = r.publicKey;
  ok(r.ok && Buffer.from(pub, 'base64url').length === 65 && Buffer.from(pub, 'base64url')[0] === 4);
  ok(g.post({ action: 'pushState', token }).publicKey === pub, 'ключ стабільний');
});
t('чужий сервер у підписці відхиляється', () => {
  ok(g.post({ action: 'pushSubscribe', token, sub: { ...iphone.sub, endpoint: 'https://evil.example.com/x' } }).error === 'bad request');
});
t('iPhone і комп підписуються', () => {
  g.post({ action: 'pushSubscribe', token, sub: iphone.sub, ua: 'Safari · iOS' });
  const r = g.post({ action: 'pushSubscribe', token, sub: mac.sub, ua: 'Chrome · macOS' });
  ok(r.devices.length === 2, 'devices ' + r.devices.length);
});
t('нова заявка з сайту → push на обидва пристрої, розшифровується, підпис правильний', () => {
  g.fetches.length = 0;
  ok(g.post({ action: 'lead', name: 'Олена', email: 'o@example.com', phone: '+380501112233', website: '' }).ok);
  const ps = pushes(g); ok(ps.length === 2, 'pushes ' + ps.length);
  const a = ps.find(f => f.url === iphone.sub.endpoint);
  ok(a.o.headers['Content-Encoding'] === 'aes128gcm' && a.o.headers.TTL, 'headers');
  checkVapid(a.o.headers.Authorization, 'https://web.push.apple.com', pub);
  const msg = decrypt(iphone, a.o.payload);
  ok(/Нова заявка/.test(msg.title), msg.title); ok(/Олена/.test(msg.body), msg.body); ok(msg.kind === 'leads');
  ok(/^\/admin\.html/.test(msg.url), msg.url);
  const b = ps.find(f => f.url === mac.sub.endpoint);
  checkVapid(b.o.headers.Authorization, 'https://fcm.googleapis.com', pub);
  ok(/Нова заявка/.test(decrypt(mac, b.o.payload).title));
});
t('вимкнений тип не надсилається', () => {
  g.post({ action: 'pushPrefs', token, prefs: { leads: false } });
  g.fetches.length = 0;
  g.post({ action: 'lead', name: 'Ігор', email: 'i@example.com', phone: '+380501112244', website: '' });
  ok(pushes(g).length === 0);
  ok(g.post({ action: 'pushPrefs', token, prefs: {} }).prefs.leads === true);
});
t('тест надсилає лише на цей пристрій', () => {
  g.fetches.length = 0;
  const r = g.post({ action: 'pushTest', token, endpoint: mac.sub.endpoint });
  ok(r.sent === 1 && pushes(g).length === 1, JSON.stringify(r));
  ok(/працюють/.test(decrypt(mac, pushes(g)[0].o.payload).title));
});
t('опубліковано в Instagram → тип published, відкриває Контент', () => {
  g.fetches.length = 0;
  g.ctx.telegram('📣 <b>Опубліковано в Instagram</b>: Сторіс «Хто ми»', 'https://www.instagram.com/p/xyz');
  const m = decrypt(iphone, pushes(g).find(f => f.url === iphone.sub.endpoint).o.payload);
  ok(m.kind === 'published' && m.url === '/admin.html?s=content' && /Сторіс/.test(m.body), JSON.stringify(m));
});
t('Академія: перевірена домашка і нові уроки', () => {
  let idx = { lessons: [{ id: 'a001', title: 'Стратегія' }] }, fb = { items: [] };
  g.hooks.reply = url => /academy\/index\.json/.test(url) ? idx : /feedback\/index\.json/.test(url) ? fb : null;
  g.fetches.length = 0; g.ctx.checkAcademy();
  ok(pushes(g).length === 0, 'перший запуск лише запам’ятовує');
  idx = { lessons: idx.lessons.concat([{ id: 'a002', title: 'Маркетинг' }]) };
  fb = { items: [{ lesson: 'a001', date: '2026-12-03', grade: '9/10' }] };
  g.fetches.length = 0; g.ctx.checkAcademy();
  const ms = pushes(g).filter(f => f.url === iphone.sub.endpoint).map(f => decrypt(iphone, f.o.payload));
  ok(ms.some(m => /Новий урок/.test(m.title) && /Маркетинг/.test(m.body)), 'урок');
  ok(ms.some(m => /Домашку перевірено · 9\/10/.test(m.title) && /Стратегія/.test(m.body) && /lesson=a001/.test(m.url)), 'домашка');
  g.fetches.length = 0; g.ctx.checkAcademy();
  ok(pushes(g).length === 0, 'не повторюється');
  g.hooks.reply = null;
});
t('пристрій, що відписався (410), видаляється', () => {
  g.hooks.reply = url => url === iphone.sub.endpoint ? { __code: 410 } : null;
  g.ctx.telegram('🆕 <b>Нове на затвердження: 1</b>\n• Пост', '');
  g.hooks.reply = null;
  const r = g.post({ action: 'pushState', token });
  ok(r.devices.length === 1 && r.devices[0].ua === 'Chrome · macOS', JSON.stringify(r.devices));
});
t('вимкнути на пристрої', () => {
  const r = g.post({ action: 'pushUnsubscribe', token, endpoint: mac.sub.endpoint });
  ok(r.devices.length === 0);
});

t('сторінка «Сповіщення»: історія, непрочитані, позначити прочитаним', () => {
  const r = g.post({ action: 'notifs', token });
  ok(r.ok && r.items.length >= 5, 'items ' + r.items.length);
  ok(r.items.some(x => /Домашку перевірено/.test(x.title) && /lesson=a001/.test(x.url)), 'домашка в історії');
  ok(r.items.some(x => /Опубліковано в Instagram/.test(x.title) && x.kind === 'published'), 'публікація');
  ok(!r.items.some(x => /працюють/.test(x.title)), 'тест не потрапляє в історію');
  ok(r.items[0].at >= r.items[r.items.length - 1].at, 'нові зверху');
  ok(r.unread === r.items.length, 'усі непрочитані');
  const one = g.post({ action: 'notifsRead', token, ids: [r.items[0].id] });
  ok(one.unread === r.unread - 1 && one.items[0].read, 'одне прочитане');
  ok(g.post({ action: 'notifsRead', token, all: true }).unread === 0, 'усі прочитані');
  ok(g.post({ action: 'notifs' }).error === 'unauthorized', 'без сесії');
});
t('стара перевірена домашка потрапляє в історію один раз (без push)', () => {
  const g2 = create(CODE); signIn(g2);
  g2.props.ACADEMY_KNOWN = JSON.stringify({ lessons: ['a001'], feedback: ['a001@2026-12-03'] });
  g2.hooks.reply = url => /academy\/index\.json/.test(url) ? { lessons: [{ id: 'a001', title: 'Стратегія' }] } : /feedback\/index\.json/.test(url) ? { items: [{ lesson: 'a001', date: '2026-12-03', grade: '8 з 10' }] } : null;
  g2.ctx.checkAcademy(); g2.ctx.checkAcademy();
  const items = g2.ctx.notifsList().items;
  ok(items.length === 1 && /8 з 10/.test(items[0].title) && /Стратегія/.test(items[0].body), JSON.stringify(items));
});

t('перше відкриття «Сповіщень» підтягує вже наявне: домашки, заявки, контент', () => {
  const g3 = create(CODE); const tk = signIn(g3);
  g3.post({ action: 'lead', name: 'Марта', email: 'm@example.com', phone: '+380501110000', website: '' });
  g3.hooks.reply = url => /academy\/index\.json/.test(url) ? { lessons: [{ id: 'a001', title: 'Стратегія' }] } : /feedback\/index\.json/.test(url) ? { items: [{ lesson: 'a001', date: '2026-12-03', grade: '8 з 10' }] }
    : /manifest\.json/.test(url) ? { items: [{ id: 'p1', title: 'Хто ми', kind: 'carousel', media: [] }, { id: 'p2', title: 'Сторіс', kind: 'stories', media: [] }] } : null;
  const r = g3.post({ action: 'notifs', token: tk });
  ok(r.items.some(x => /Домашку перевірено · 8 з 10/.test(x.title) && /step=hw/.test(x.url)), 'домашка');
  ok(r.items.some(x => /Нова заявка з сайту/.test(x.title) && /Марта/.test(x.body)), 'заявка');
  ok(r.items.some(x => /на затвердження: 2/.test(x.title)), 'контент');
  const n = r.items.length;
  ok(g3.post({ action: 'notifs', token: tk }).items.length === n, 'лише один раз');
  ok(!g3.fetches.some(f => /push\.apple|fcm/.test(f.url)), 'без push');
});

console.log(`\n${pass} пройдено, ${fail} з помилками`);
process.exit(fail ? 1 : 0);
