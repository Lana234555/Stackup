// Stackup CRM as an installable app. Keeps the CRM's own files so it opens fast and
// shows the login screen even with a weak connection. Never touches the Apps Script
// backend: applications, tokens and files always go straight to the network.
const CACHE = 'stackup-crm-v21';
const SHELL = ['/admin.html', '/admin.css', '/brief.css', '/admin.js', '/hub.css', '/hub.js', '/chat.css', '/chat.js', '/profile.js', '/mail.js', '/projects.js', '/projects.css', '/academy.js', '/academy.css', '/sounds.js', '/sounds.css', '/push.js', '/push.css', '/home.css', '/nav.css', '/icons.js', '/light.css', '/theme.js', '/config.js', '/assets/icons/crm-192.png?v=2'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(SHELL)).catch(() => {}));
  self.skipWaiting();
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('stackup-crm-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
self.addEventListener('fetch', e => {
  const r = e.request, u = new URL(r.url);
  if (r.method !== 'GET' || u.origin !== location.origin) return;
  // великі файли (відео, PDF) не кешуємо: телефону вистачить місця на головне
  if (/\.(mp4|mov|pdf)$/i.test(u.pathname) || r.headers.has('range')) return;
  // network first (always the latest version), cache only as a fallback when offline
  // cache: 'no-cache' — питаємо GitHub Pages про свіжу версію навіть коли браузер тримає файл 10 хв (після деплою нове видно одразу)
  e.respondWith(fetch(r, { cache: 'no-cache' }).then(res => {
    if (res.ok && res.type === 'basic') { const copy = res.clone(); caches.open(CACHE).then(c => c.put(r, copy)); }
    return res;
  }).catch(() => caches.match(r, { ignoreSearch: true }).then(m => m || caches.match('/admin.html'))));
});

// Push-сповіщення (як в Instagram): сервер шле зашифроване повідомлення, ми показуємо банер.
self.addEventListener('push', e => {
  let d = {};
  try { d = e.data ? e.data.json() : {}; } catch (err) { d = { body: e.data ? e.data.text() : '' }; }
  const title = d.title || 'Stackup';
  const opts = { body: d.body || '', tag: d.tag || undefined, renotify: !!d.tag, icon: '/assets/icons/crm-192.png', badge: '/assets/icons/crm-192.png',
    timestamp: d.ts || Date.now(), data: { url: typeof d.url === 'string' && d.url.startsWith('/admin') ? d.url : '/admin.html' } };
  self.clients.matchAll({ type: 'window' }).then(l => l.forEach(c => c.postMessage({ type: 'push-new' }))).catch(() => {});
  e.waitUntil(self.registration.showNotification(title, opts).then(() => (self.navigator && self.navigator.setAppBadge ? self.registration.getNotifications().then(n => self.navigator.setAppBadge(n.length)).catch(() => {}) : null)));
});
self.addEventListener('notificationclick', e => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/admin.html';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    if (self.navigator && self.navigator.clearAppBadge) self.navigator.clearAppBadge().catch(() => {});
    const w = list.find(c => new URL(c.url).pathname.startsWith('/admin'));
    if (w) { w.postMessage({ type: 'push-open', url }); return w.focus(); }
    return self.clients.openWindow(url);
  }));
});
