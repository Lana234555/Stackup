// Stackup event kit: turns a small JSON spec into ready Instagram stories / posts
// in the approved brand style (dark premium, pastel gradient, glass, Lana's stickers).
//
//   node tools/event-kit/make.js tools/event-kit/specs/black-friday-2026.json
//
// Writes content/ig/<id>/01.jpg … (+ t01.jpg … thumbnails) and prints the manifest entry.
// Spec format: see tools/event-kit/README.md.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const C = { ink: '#131412', paper: '#F4F4EC', peach: '#FDAA7E', lav: '#D0C6E8', sky: '#ACD2EB', mint: '#99DAAF', rose: '#F3B7B0', stone: '#E2E1D6' };
const GRAD = `linear-gradient(120deg,${C.peach} 0%,${C.rose} 30%,${C.lav} 55%,${C.sky} 100%)`;
// Логотип: біле STACKUP + оранжева квадратна крапка (Лана, 2026-12-02) — на кожному кадрі
const LOGO_DOT = '#FF8A3D';
const col = c => C[c] || c || C.peach;
const esc = s => String(s == null ? '' : s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
// **word** → italic serif accent
const rich = s => esc(s).replace(/\*\*(.+?)\*\*/g, '<span class="ser">$1</span>').replace(/\n/g, '<br>');

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Montserrat:wght@500;600;700;800&family=Newsreader:ital,opsz,wght@1,6..72,400&family=Literata:ital,opsz,wght@0,7..72,600;1,7..72,400&family=JetBrains+Mono:wght@500;700&display=swap');
*{box-sizing:border-box;margin:0}
body{background:#fff}
.fr{position:relative;overflow:hidden;background:${C.ink};color:${C.paper};font-family:Montserrat,sans-serif}
.fr::after{content:"";position:absolute;inset:0;opacity:.16;mix-blend-mode:overlay;z-index:40;pointer-events:none;background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='200' height='200'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2'/></filter><rect width='200' height='200' filter='url(%23n)'/></svg>")}
.abs{position:absolute}
.blob{position:absolute;border-radius:50%}
.lines{position:absolute;inset:0;z-index:1;background-image:repeating-linear-gradient(90deg,rgba(255,255,255,.06) 0 1.5px,transparent 1.5px 180px)}
.logo{position:absolute;left:0;right:0;text-align:center;z-index:30;font:800 30px Montserrat;letter-spacing:.02em}
.logo{color:${C.paper};text-shadow:0 2px 18px rgba(19,20,18,.35)}
.ink .logo{color:${C.ink};text-shadow:none}
.logo i{display:inline-block;width:.24em;height:.24em;background:${LOGO_DOT};margin-left:.06em;font-style:normal}
.ey{font:700 22px Montserrat;letter-spacing:.14em;text-transform:uppercase;opacity:.75}
.h{font-weight:800;letter-spacing:-.035em;line-height:1}
.ser{font-family:'Newsreader','Literata',serif;font-style:italic;font-weight:400;letter-spacing:-.02em}
.b{font:500 36px/1.4 Montserrat}
.gls{position:relative;background:linear-gradient(135deg,rgba(255,255,255,.22),rgba(255,255,255,.06));border:1.5px solid rgba(255,255,255,.35);backdrop-filter:blur(26px);border-radius:36px;box-shadow:0 30px 80px rgba(0,0,0,.35),inset 0 1px 0 rgba(255,255,255,.4)}
.ck{display:flex;gap:20px;align-items:center;padding:20px 0;border-bottom:1.5px solid rgba(255,255,255,.18);font:700 32px/1.25 Montserrat}
.ck:last-child{border-bottom:0}
.ck small{display:block;font:500 24px/1.35 Montserrat;opacity:.75;margin-top:4px}
.dot{width:46px;height:46px;border-radius:14px;color:${C.ink};font:800 24px/46px Montserrat;text-align:center;flex:none}
.btn{display:inline-flex;align-items:center;gap:22px;padding:30px 44px;border-radius:99px;background:${GRAD};color:${C.ink};font:800 40px Montserrat;box-shadow:0 0 120px rgba(253,170,126,.55)}
.pill{display:inline-block;padding:12px 26px;border-radius:99px;font:700 26px Montserrat;color:${C.ink}}
.big{display:flex;align-items:center;justify-content:center;border-radius:50%;font-weight:800;letter-spacing:-.06em}
body.ov{background:transparent}.ov .ph{visibility:hidden}.ov .fr.edph{background:transparent}.ov .fr::after{display:none}
.st{position:absolute;filter:drop-shadow(0 20px 40px rgba(0,0,0,.45))}
.ph{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;z-index:0}
.phs{position:absolute;inset:0;z-index:1}
.light{background:${C.paper};color:${C.ink}}
.light .gls{background:rgba(255,255,255,.7);border-color:rgba(19,20,18,.08);box-shadow:0 30px 80px rgba(19,20,18,.12)}
.light .ck{border-color:rgba(19,20,18,.1)}
.light .lines{background-image:repeating-linear-gradient(90deg,rgba(19,20,18,.05) 0 1.5px,transparent 1.5px 180px)}
.cross{position:absolute;left:-4%;right:-4%;top:50%;height:12px;border-radius:6px;background:${C.peach};transform:rotate(-12deg);box-shadow:0 0 30px rgba(253,170,126,.8)}
.mono{font-family:'JetBrains Mono',monospace;letter-spacing:.06em;text-transform:uppercase}
.ink{color:${C.ink}}
.ink .ey{opacity:.8}
.news-top{display:flex;justify-content:space-between;align-items:center;padding:14px 0;border-top:4px solid currentColor;border-bottom:1.5px solid currentColor;font:700 22px 'JetBrains Mono',monospace;letter-spacing:.08em;text-transform:uppercase}
.news-h{font-family:Literata,serif;font-weight:600;letter-spacing:-.03em;line-height:1.02}
.tag{display:inline-block;padding:10px 20px;font:700 24px 'JetBrains Mono',monospace;letter-spacing:.08em;text-transform:uppercase;color:${C.ink}}
.qm{font-family:Newsreader,Literata,serif;font-style:italic;line-height:.6;height:140px}
.q{font-family:Newsreader,Literata,serif;font-style:italic;letter-spacing:-.02em;line-height:1.12}
.hl{padding:0 .12em;-webkit-box-decoration-break:clone;box-decoration-break:clone}
.up{text-transform:uppercase;letter-spacing:-.045em}
`;

// Фото в кадрі. f.photo: {src, pos, dim, layout, credit, ...}
//  layout "full"  — фото на весь кадр + затемнення (за замовчуванням)
//  layout "top"   — фото у верхній частині кадру, плавно переходить у темний фон, текст під ним
//  layout "card"  — фото в рамці-картці з поворотом поверх градієнта (x, y, w, h, rot)
//  layout "arch"  — фото в арці (x, y, w, h)
//  layout "split" — фото праворуч/ліворуч на половину кадру (side: "right" | "left")
//  layout "fit"   — фото ЦІЛКОМ, нічого не обрізано (люди видно повністю): саме фото по центру,
//                   а за ним те саме фото, розмите й темне. pos — де стоїть фото ("center 62%" = трохи нижче центру)
// Для кадрів із "full" і "fit" генератор ще пише шар тексту oNN.png і edit.json,
// щоб Лана могла сама посунути / наблизити / освітлити фото в кабінеті (Контент → пост → «Редагувати фото»).
const photoFile = ph => {
  const file = path.resolve(ROOT, ph.src);
  if (!file.startsWith(ROOT + path.sep) || !fs.existsSync(file)) throw new Error('photo not found: ' + ph.src);
  return file;
};
const photoOf = f => f && f.photo ? (typeof f.photo === 'string' ? { src: f.photo } : f.photo) : null;
const grain = ph => ph.bw ? 'filter:grayscale(1) contrast(1.08);' : (ph.filter ? `filter:${ph.filter};` : '');

function photoLayer(ph, W, H, story) {
  const file = photoFile(ph), lay = ph.layout || 'full';
  const img = st => `<img class="ph" src="file://${file}" style="object-position:${ph.pos || 'center'};${grain(ph)}${st || ''}">`;
  if (lay === 'top') {
    const h = ph.h || Math.round(H * (story ? .56 : .52));
    return `<div class="abs" style="left:0;top:0;width:${W}px;height:${h}px;z-index:2;overflow:hidden">${img()}
      <div class="phs" style="background:linear-gradient(180deg,rgba(19,20,18,${ph.dim == null ? .25 : ph.dim}) 0%,rgba(19,20,18,0) 35%,rgba(19,20,18,0) 55%,${C.ink} 100%)"></div></div>`;
  }
  if (lay === 'card' || lay === 'arch') {
    const w = ph.w || (story ? 720 : 560), h = ph.h || (story ? 900 : 640);
    const x = ph.x == null ? W - w - 70 : ph.x, y = ph.y == null ? H - h - (story ? 330 : 170) : ph.y;
    const rad = lay === 'arch' ? `${w / 2}px ${w / 2}px 36px 36px` : '36px';
    return `<div class="abs" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;z-index:${ph.z || 8};transform:rotate(${ph.rot == null ? (lay === 'card' ? 4 : 0) : ph.rot}deg);border-radius:${rad};overflow:hidden;border:${lay === 'card' ? '10px solid ' + C.paper : '1.5px solid rgba(255,255,255,.35)'};box-shadow:0 40px 100px rgba(0,0,0,.55)">${img()}
      ${ph.dim ? `<div class="phs" style="background:rgba(19,20,18,${ph.dim})"></div>` : ''}</div>`;
  }
  if (lay === 'split') {
    const w = ph.w || Math.round(W * .5), left = ph.side === 'left';
    return `<div class="abs" style="${left ? 'left' : 'right'}:0;top:0;width:${w}px;height:${H}px;z-index:2;overflow:hidden">${img()}
      <div class="phs" style="background:linear-gradient(${left ? 270 : 90}deg,${C.ink} 0%,rgba(19,20,18,0) 40%)"></div></div>`;
  }
  const d = ph.dim == null ? .5 : ph.dim, sh = ph.shade || 'top';
  const base = lay === 'fit'
    ? `<img class="ph" src="file://${file}" style="filter:blur(46px) brightness(.5);transform:scale(1.2)"><img class="ph" src="file://${file}" style="object-fit:contain;object-position:${ph.pos || 'center'};${grain(ph)}">`
    : img();
  const tint = ph.paper ? '244,244,236' : '19,20,18';
  const grad = sh === 'bottom'
    ? `linear-gradient(180deg,rgba(${tint},${d * .5}) 0%,rgba(${tint},0) 30%,rgba(${tint},${d * .6}) 55%,rgba(${tint},${Math.min(.95, d * 1.7)}) 100%)`
    : sh === 'base' ? `linear-gradient(180deg,rgba(${tint},${d * .4}) 0%,rgba(${tint},0) 22%,rgba(${tint},${d * .88}) 50%,rgba(${tint},${Math.min(.97, d)}) 70%)`
    : sh === 'left' ? `linear-gradient(90deg,rgba(${tint},${Math.min(.92, d * 1.6)}) 0%,rgba(${tint},${d * .6}) 45%,rgba(${tint},0) 75%)`
    : sh === 'all' ? `rgba(${tint},${d})`
    : `linear-gradient(180deg,rgba(${tint},${Math.min(.95, d * 1.6)}) 0%,rgba(${tint},${d * .7}) 40%,rgba(${tint},0) 62%,rgba(${tint},${d * .9}) 100%)`;
  return `${base}<div class="phs" style="background:${grad}"></div>`;
}

function bg(i, c1, c2, W, H, f, light, story) {
  const ph = photoOf(f);
  if (ph && ['full', 'fit'].includes(ph.layout || 'full')) return photoLayer(ph, W, H, story);
  if (light) return `<div class="blob" style="left:${-260 + (i % 2) * 380}px;top:-300px;width:820px;height:820px;background:${c1};filter:blur(170px);opacity:.45"></div><div class="blob" style="left:520px;top:${H - 560}px;width:760px;height:760px;background:${c2};filter:blur(170px);opacity:.4"></div><div class="lines"></div>${ph ? photoLayer(ph, W, H, story) : ''}`;
  const blob = (x, y, d, c, o, b) => `<div class="blob" style="left:${x}px;top:${y}px;width:${d}px;height:${d}px;background:${c};filter:blur(${b}px);opacity:${o}"></div>`;
  return blob(-300 + (i % 2) * 380, -260, 900, c1, .9, 150) + blob(480, H - 670 - (i % 3) * 120, 900, c2, .85, 150) + blob(620, H * .3, 520, C.lav, .35, 140) + '<div class="lines"></div>' + (ph ? photoLayer(ph, W, H, story) : '');
}

const editable = f => { const ph = photoOf(f); return !!ph && ['full', 'fit'].includes(ph.layout || 'full'); };
function frame(f, i, n, spec) {
  const story = spec.format !== 'post';
  const W = 1080, H = story ? 1920 : 1350;
  const ph = photoOf(f), lay = ph && (ph.layout || 'full');
  const top = lay === 'top' ? Math.round((ph.h || H * (story ? .56 : .52)) - (story ? 60 : 40)) : (story ? 300 : 150), pad = 72;
  const c1 = col(f.colors && f.colors[0] || ['peach', 'sky', 'lav', 'mint'][i % 4]), c2 = col(f.colors && f.colors[1] || ['lav', 'peach', 'sky', 'peach'][i % 4]);
  let body = '';
  if (f.eyebrow) body += `<div class="ey">◆ ${esc(f.eyebrow)}</div>`;
  const tc = c => c ? col(c) : '';
  const h2style = f.hl ? `background:${col(f.hl)};color:${C.ink}` : (f.h2Color ? `color:${tc(f.h2Color)}` : '');
  if (f.tpl === 'news') {
    const s = f.size || (story ? 100 : 86);
    body = `<div class="news-top"><span>STACKUP · ${esc(f.desk || 'Новини')}</span><span>${esc(f.date || '')}</span></div>`
      + (f.tag ? `<div style="margin-top:34px"><span class="tag" style="background:${col(f.tagColor || 'peach')}">${esc(f.tag)}</span></div>` : '')
      + `<div class="news-h" style="font-size:${s}px;margin-top:26px${f.h1Color ? ';color:' + tc(f.h1Color) : ''}">${rich(f.h1 || '')}</div>`
      + (f.h2 ? `<div class="q" style="font-size:${Math.round(s * .78)}px;margin-top:10px"><span class="hl" style="${h2style}">${esc(f.h2)}</span></div>` : '')
      + `<div style="height:1.5px;background:currentColor;opacity:.5;margin-top:34px"></div>`;
  } else if (f.tpl === 'quote') {
    const s = f.size || (story ? 72 : 60);
    body += `<div class="qm" style="font-size:300px;color:${col(f.quoteColor || 'peach')}">“</div>
      <div class="q" style="font-size:${s}px;margin-top:10px">${rich(f.quote || '')}</div>
      <div class="mono" style="margin-top:36px;font-size:24px;display:flex;align-items:center;gap:18px"><span style="width:60px;height:2px;background:currentColor"></span>${esc(f.author || '')}</div>`;
  } else if (f.h1 || f.h2) {
    const s = f.size || (story ? 116 : 100);
    body += `<div style="margin-top:22px">${f.h1 ? `<div class="h${f.upper ? ' up' : ''}" style="font-size:${s}px${f.h1Color ? ';color:' + tc(f.h1Color) : ''}">${rich(f.h1)}</div>` : ''}${f.h2 ? `<div class="ser" style="font-size:${Math.round(s * (f.upper ? .8 : 1.05))}px;line-height:1.1;margin-top:6px"><span class="hl" style="${h2style}">${esc(f.h2)}</span></div>` : ''}</div>`;
  }
  if (f.body) body += `<div class="b" style="margin-top:30px;max-width:${f.bodyWidth || 760}px;opacity:.88">${rich(f.body)}</div>`;
  if (f.big) {
    const d = f.big.size || 460;
    body += `<div style="margin:${story ? 70 : 40}px 0 0 ${f.big.x == null ? 230 : f.big.x}px;position:relative;width:${d + 140}px;height:${d + 140}px">
      <div class="abs" style="inset:0;border-radius:50%;border:2px solid rgba(255,255,255,.35)"></div>
      ${f.big.gradient ? `<div class="abs" style="inset:70px;border-radius:50%;background:${GRAD};box-shadow:0 0 160px rgba(253,170,126,.55)"></div>` : ''}
      <div class="gls big" style="position:absolute;inset:70px;font-size:${f.big.font || 200}px;${f.big.gradient ? `background:transparent;color:${C.ink};border:none;box-shadow:none;backdrop-filter:none` : ''}"><span style="position:relative">${esc(f.big.text)}${f.big.cross ? '<i class="cross"></i>' : ''}</span></div></div>`;
  }
  if (f.card) {
    const rows = (f.card.items || []).map((it, k) => {
      const [a, b] = Array.isArray(it) ? it : [it, ''];
      return `<div class="ck"><span class="dot" style="background:${col([C.peach, C.lav, C.sky, C.mint][k % 4])}">${f.card.check ? '✓' : k + 1}</span><span>${esc(a)}${b ? `<small>${esc(b)}</small>` : ''}</span></div>`;
    }).join('');
    body += `<div class="gls" style="margin-top:${story ? 60 : 40}px;width:${f.card.width || 840}px;padding:${f.card.title ? 34 : 14}px 44px 14px;transform:rotate(${f.card.rot == null ? -2 : f.card.rot}deg)">
      ${f.card.title ? `<div class="ey" style="opacity:.9">${esc(f.card.title)}</div>` : ''}${rows}</div>`;
  }
  if (f.button) body += `<div style="margin-top:${story ? 70 : 44}px"><span class="btn">${rich(f.button)}<span style="font-size:44px">→</span></span></div>`;
  if (f.note) body += `<div class="b" style="margin-top:28px;font-size:30px;opacity:.75">${rich(f.note)}</div>`;
  if (f.pill) body += `<div style="margin-top:34px"><span class="pill" style="background:${col(f.pill.color)}">${esc(f.pill.text)}</span></div>`;
  const st = (f.stickers || []).map(([p, x, y, w, r]) => {
    const [d, nn] = p.split('/');
    const file = path.join(__dirname, 'stickers', d, `sticker-${nn}.png`);
    if (!fs.existsSync(file)) throw new Error('sticker not found: ' + p);
    return `<img class="st" src="file://${file}" style="left:${x}px;top:${y}px;width:${w}px;transform:rotate(${r || 0}deg);z-index:${f.stickerZ || 12}">`;
  }).join('');
  const foot = story && spec.foot !== false
    ? `<div class="abs ey" style="left:${pad}px;top:1655px;z-index:30;display:flex;align-items:center;gap:14px"><span style="width:14px;height:14px;background:${LOGO_DOT}"></span>${esc(spec.foot || spec.title)}</div><div class="abs ey" style="right:${pad}px;top:1655px;z-index:30">${String(i + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}</div>`
    : (!story ? `<div class="abs ey" style="left:${pad}px;top:${H - 96}px;z-index:30;font-size:18px">${esc(spec.footLeft || 'stackup.studio')}</div>${n > 1 ? `<div class="abs ey" style="right:${pad}px;top:${H - 96}px;z-index:30;font-size:18px">${String(i + 1).padStart(2, '0')} / ${String(n).padStart(2, '0')}</div>` : ''}` : '');
  const light = (f.theme || spec.theme) === 'light' && !['full', 'fit', 'top', 'split'].includes(lay);
  const inkText = f.ink || light;
  const posCss = f.place === 'bottom' ? `bottom:${(story ? 330 : 150) - (f.y || 0)}px` : f.place === 'center' ? `top:50%;transform:translateY(-50%)` : `top:${top + (f.y || 0)}px`;
  const credit = ph && ph.credit ? `<div class="abs" style="right:${pad}px;top:${story ? 1610 : H - 130}px;z-index:30;font:500 17px Montserrat;opacity:.55;text-align:right">Фото: ${esc(ph.credit)}</div>` : '';
  return `<div class="fr${light ? ' light' : ''}${inkText ? ' ink' : ''}${editable(f) ? ' edph' : ''}" id="f${i}" style="width:${W}px;height:${H}px">${bg(i + (spec.seed || 0), c1, c2, W, H, f, light, story)}
    <div class="logo" style="top:${story ? 205 : 58}px">STACKUP<i></i></div>
    <div class="abs" style="left:${pad + (f.x || 0)}px;${posCss};right:${pad}px;z-index:20${f.width ? `;width:${f.width}px` : ''}${f.align ? `;text-align:${f.align}` : ''}">${body}</div>${st}${credit}${foot}</div>`;
}

(async () => {
  const specPath = process.argv[2];
  if (!specPath) { console.error('usage: node tools/event-kit/make.js <spec.json>'); process.exit(1); }
  const spec = JSON.parse(fs.readFileSync(specPath, 'utf8'));
  if (!/^[a-z0-9-]+$/.test(spec.id || '')) throw new Error('spec.id must be a-z 0-9 -');
  // варіант візуалу для існуючої публікації: dir = id публікації, prefix = 'v1-'
  const dir = spec.dir || spec.id, prefix = spec.prefix || '';
  if (!/^[a-z0-9-]+$/.test(dir) || !/^([a-z0-9]+-)?$/.test(prefix)) throw new Error('bad dir/prefix');
  const out = path.join(ROOT, 'content', 'ig', dir);
  fs.mkdirSync(out, { recursive: true });
  const frames = spec.frames || [];
  const html = `<!doctype html><meta charset="utf-8"><style>${CSS}</style><body>${frames.map((f, i) => frame(f, i, frames.length, spec)).join('')}</body>`;
  const tmp = path.join(out, '_render.html');
  fs.writeFileSync(tmp, html);
  const proxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  const b = await chromium.launch({ proxy: proxy ? { server: proxy } : undefined });
  const p = await b.newPage({ viewport: { width: 1200, height: 2000 }, ignoreHTTPSErrors: true });
  await p.goto('file://' + tmp);
  await p.evaluate(() => document.fonts.ready); await p.waitForTimeout(1500);
  const media = [], thumbs = [];
  for (let i = 0; i < frames.length; i++) {
    const nn = String(i + 1).padStart(2, '0');
    const el = p.locator('#f' + i);
    await el.screenshot({ path: path.join(out, prefix + nn + '.jpg'), type: 'jpeg', quality: 92 });
    media.push(`ig/${dir}/${prefix}${nn}.jpg`);
  }
  // шар тексту без фото (прозорий) + edit.json — для «Редагувати фото» в кабінеті
  const edit = { w: 1080, h: spec.format !== 'post' ? 1920 : 1350, frames: {} };
  if (frames.some(editable)) {
    await p.evaluate(() => document.body.classList.add('ov'));
    for (let i = 0; i < frames.length; i++) {
      if (!editable(frames[i])) continue;
      const nn = String(i + 1).padStart(2, '0'), ph = photoOf(frames[i]);
      await p.locator('#f' + i).screenshot({ path: path.join(out, prefix + 'o' + nn + '.png'), omitBackground: true });
      edit.frames[`ig/${dir}/${prefix}${nn}.jpg`] = { photo: path.relative(path.join(ROOT, 'content'), photoFile(ph)).split(path.sep).join('/'), overlay: `ig/${dir}/${prefix}o${nn}.png`,
        fit: ph.layout === 'fit', pos: ph.pos || 'center', bw: !!ph.bw };
    }
    await p.evaluate(() => document.body.classList.remove('ov'));
  }
  const editFile = path.join(out, prefix + 'edit.json');
  if (Object.keys(edit.frames).length) fs.writeFileSync(editFile, JSON.stringify(edit, null, 1)); else if (fs.existsSync(editFile)) fs.unlinkSync(editFile);
  // thumbnails 360px wide
  const tp = await b.newPage({ viewport: { width: 400, height: 700 } });
  for (let i = 0; i < frames.length; i++) {
    const nn = String(i + 1).padStart(2, '0');
    const data = fs.readFileSync(path.join(out, prefix + nn + '.jpg')).toString('base64');
    await tp.setContent(`<body style="margin:0"><img id="i" src="data:image/jpeg;base64,${data}" style="width:360px;display:block"></body>`);
    await tp.locator('#i').screenshot({ path: path.join(out, prefix + 't' + nn + '.jpg'), type: 'jpeg', quality: 82 });
    thumbs.push(`ig/${dir}/${prefix}t${nn}.jpg`);
  }
  await b.close();
  fs.unlinkSync(tmp);
  if (prefix) { console.log(JSON.stringify({ id: prefix.replace(/-$/, ''), label: spec.label || spec.title || '', media, thumbs, request: spec.request || '', created: new Date().toISOString().slice(0, 10) }, null, 1)); return; }
  const entry = { id: spec.id, kind: spec.format === 'post' ? (frames.length > 1 ? 'carousel' : 'post') : 'stories', title: spec.title, media, thumbs, caption: spec.caption || '', note: spec.note || '', proposedAt: spec.proposedAt || '', series: spec.series || 'Свята і події', event: spec.event || '', created: new Date().toISOString().slice(0, 10) };
  console.log(JSON.stringify(entry, null, 1));
})().catch(e => { console.error(e); process.exit(1); });
