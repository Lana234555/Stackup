/* STACKUP — єдині іконки меню адмінки (рейка, меню сторінки, нижня панель на телефоні).
   Замість символів різних шрифтів малюємо одну SVG-лінію 1.6 px у квадраті 24×24:
   однакова товщина, розмір і центр. Іконку можна задати data-i="назва" або старим символом. */
(() => {
'use strict';
const P = {
  home: '<path d="M3.5 10.5 12 3.8l8.5 6.7"/><path d="M5.5 9v11h13V9"/><path d="M10 20v-5.5h4V20"/>',
  leads: '<path d="M3.5 13.5h4.8l1.6 2.8h4.2l1.6-2.8h4.8"/><path d="M6 5h12l2.5 8.5V19a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1v-5.5z"/>',
  chat: '<path d="M20.5 11.5a8 8 0 0 1-11.7 7.1L4 20l1.4-4.4a8 8 0 1 1 15.1-4.1z"/>',
  mail: '<rect x="3.5" y="5.5" width="17" height="13" rx="2"/><path d="m4 7 8 6 8-6"/>',
  content: '<path d="M11 3.5 12.9 9l5.6 1.9-5.6 1.9L11 18.5l-1.9-5.7-5.6-1.9L9.1 9z"/><path d="M18.5 15v5M16 17.5h5"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15.5" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  grid: '<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
  tasks: '<rect x="4" y="4" width="16" height="16" rx="3.5"/><path d="m8.5 12.2 2.4 2.4 4.6-5"/>',
  strategy: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/><circle cx="12" cy="12" r=".8" fill="currentColor"/>',
  learn: '<path d="M2.5 9 12 4.5 21.5 9 12 13.5z"/><path d="M6.5 11.2v4.6c1.5 1.5 3.4 2.3 5.5 2.3s4-.8 5.5-2.3v-4.6M21.5 9v5"/>',
  library: '<path d="M3.5 7A1.5 1.5 0 0 1 5 5.5h4.3l2 2.3H19a1.5 1.5 0 0 1 1.5 1.5v9.2A1.5 1.5 0 0 1 19 20H5a1.5 1.5 0 0 1-1.5-1.5z"/>',
  settings: '<path d="M4 7.5h9.5M18 7.5h2M4 16.5h3.5M12 16.5h8"/><circle cx="15.8" cy="7.5" r="2.2"/><circle cx="9.8" cy="16.5" r="2.2"/>',
  copy: '<rect x="8.5" y="8.5" width="11.5" height="11.5" rx="2"/><path d="M15.5 8.5V5.5A1.5 1.5 0 0 0 14 4H5.5A1.5 1.5 0 0 0 4 5.5V14a1.5 1.5 0 0 0 1.5 1.5h3"/>',
  today: '<circle cx="12" cy="12" r="3.8"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M5.6 18.4l1.6-1.6M16.8 7.2l1.6-1.6"/>',
  sections: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M3.5 9.5h17M10 9.5V20"/>',
  chart: '<path d="M4 20h16"/><path d="M7.5 16.5v-5M12 16.5V6.5M16.5 16.5v-8"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  bell: '<path d="M6.2 16v-5a5.8 5.8 0 0 1 11.6 0v5l1.7 2.2h-15z"/><path d="M10 20.5a2 2 0 0 0 4 0"/>',
  trend: '<path d="m3.5 16.5 6-6 4 4 7-7"/><path d="M15 7.5h5.5V13"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  list: '<path d="M8.5 6.5H20M8.5 12H20M8.5 17.5H20"/><circle cx="4.8" cy="6.5" r=".9" fill="currentColor"/><circle cx="4.8" cy="12" r=".9" fill="currentColor"/><circle cx="4.8" cy="17.5" r=".9" fill="currentColor"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/><path d="m13.5 6.5 4 4"/>',
  review: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  dot: '<circle cx="12" cy="12" r="3.2" fill="currentColor" stroke="none"/>',
  book: '<path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5zM13 4h5.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H13z"/>',
  money: '<path d="M12 3.5v17M16.3 7.6c-.7-1.4-2.3-2.3-4.3-2.3-2.4 0-4.3 1.3-4.3 3.1 0 4 8.6 2.3 8.6 6.3 0 1.8-1.9 3.4-4.3 3.4-2.1 0-3.8-.9-4.5-2.5"/>',
  people: '<circle cx="9" cy="8.5" r="3.3"/><path d="M3 19.5c.6-3.3 3-5.2 6-5.2s5.4 1.9 6 5.2"/><path d="M15.8 5.4a3.3 3.3 0 0 1 0 6.2M18 14.6c1.6.8 2.6 2.4 3 4.9"/>',
  globe: '<circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.3 2.4 3.4 5.2 3.4 8.5s-1.1 6.1-3.4 8.5c-2.3-2.4-3.4-5.2-3.4-8.5s1.1-6.1 3.4-8.5z"/>',
  image: '<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><circle cx="9" cy="10" r="1.7"/><path d="m4 18 5-5 4 4 2.5-2.5L20 19"/>',
  brand: '<path d="M12 3.5 20.5 12 12 20.5 3.5 12z"/>',
  archive: '<rect x="3.5" y="4.5" width="17" height="4" rx="1"/><path d="M5 8.5V19a1.5 1.5 0 0 0 1.5 1.5h11A1.5 1.5 0 0 0 19 19V8.5M10 12.5h4"/>',
  board: '<rect x="3.5" y="4" width="17" height="16" rx="2"/><path d="M9.2 4v16M14.8 4v16"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  star: '<path d="m12 3.8 2.5 5.1 5.6.8-4 3.9 1 5.6-5.1-2.6-5 2.6.9-5.6-4-3.9 5.6-.8z"/>',
  logo: '<path d="M16 7.5c-.8-1.3-2.2-2-4-2-2.3 0-4 1.2-4 3 0 4 8.5 2.4 8.5 6.6 0 1.9-1.9 3.4-4.5 3.4-2 0-3.6-.8-4.4-2.3"/>',
  stories: '<rect x="6.5" y="3.5" width="11" height="17" rx="2.5"/><path d="M10 6.5h4"/>',
  layers: '<path d="m12 4 8.5 4.5L12 13 3.5 8.5z"/><path d="m3.5 12.5 8.5 4.5 8.5-4.5"/>',
  wave: '<path d="M3.5 12h3l2-5 3 10 3-7 2 2h4"/>',
  alert: '<path d="M12 4 21 19.5H3z"/><path d="M12 10v4.2"/><circle cx="12" cy="16.9" r=".8" fill="currentColor"/>',
  projects: '<rect x="3.5" y="7" width="17" height="12.5" rx="2"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7M3.5 12.5h17M12 11.5v2"/>',
  more: '<circle cx="5.5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="18.5" cy="12" r="1.3" fill="currentColor"/>'
};
const G = {
  '◇': 'home', '◆': 'projects', '⌂': 'archive', '▦': 'leads', '✺': 'chat', '✉': 'mail', '✦': 'content', '▤': 'calendar', '⊞': 'grid', '☐': 'tasks', '◎': 'strategy',
  '✎': 'edit', '❒': 'library', '⚙': 'settings', '⧉': 'copy', '◉': 'review', '❏': 'list', '◔': 'chart', '🔔': 'bell', '◷': 'clock', '✓': 'check',
  '≡': 'list', '☰': 'list', '＋': 'plus', '✚': 'plus', '•': 'dot', '●': 'dot', '↗': 'trend', '$': 'money', '◈': 'globe', '✱': 'star', '✿': 'star',
  '⊙': 'review', '▣': 'stories', '◫': 'layers', 'S': 'logo', '▨': 'image', '▥': 'board', '×': 'close', '›': 'dot', '!': 'dot', '✷': 'wave', '🎓': 'learn', '📖': 'book', '👥': 'people', '☀': 'today', '▧': 'sections', '⚠': 'alert', '⋯': 'more'
};
const svg = n => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${P[n]}</svg>`;
function apply(root) {
  if (!root) return;
  root.querySelectorAll('.ico, .tabbar button > span:first-child, .hm-card-i, .hm-act-i').forEach(el => {
    const n = el.dataset.i || G[el.textContent.trim()];
    if (!n || !P[n] || el.dataset.done === n) return;
    el.innerHTML = svg(n); el.dataset.done = n; el.classList.add('svg-ico');
  });
}
const watch = sel => { const el = document.querySelector(sel); if (!el) return; apply(el); new MutationObserver(() => apply(el)).observe(el, { childList: true, subtree: true }); };
['#sideNav', '#subNav', '#tabbar'].forEach(watch);
window.StackupIcons = { apply, svg: n => P[n] ? svg(n) : '' };
})();
