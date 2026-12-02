# event-kit — готові сторіс і пости до свят і подій

Генерує кадри Instagram у затвердженому стилі Stackup (темний преміум, пастельний градієнт
peach → lavender → sky, скло, стікери Лани, Montserrat + Newsreader italic, без лайму як головного кольору).

```bash
node tools/event-kit/make.js tools/event-kit/specs/<id>.json
```

Скрипт пише `content/ig/<id>/01.jpg …` (1080×1920 для сторіс, 1080×1350 для поста) і мініатюри `t01.jpg …`,
а в консоль друкує готовий запис для `content/manifest.json`. Потім:
1. додати цей запис у `manifest.json` (`items`);
2. у `content/calendar.json` в подію додати `"example": ["<id>"]`, і в CRM («Стратегія → Свята і можливості») зʼявиться прев'ю з кнопкою затвердження.

## Spec
```jsonc
{
  "id": "bf-2026-stories",        // a-z 0-9 -, папка в content/ig
  "format": "stories",            // stories | post
  "title": "Сторіс: …", "event": "2026-11-27", "foot": "Підпис внизу сторіс",
  "proposedAt": "2026-11-30T10:00:00+02:00", "note": "Що це (бачить Лана)", "caption": "Підпис для поста",
  "frames": [{
    "eyebrow": "Black Friday", "h1": "Усі дають", "h2": "знижки.", "size": 116,
    "body": "Текст, **акцент** курсивом", "bodyWidth": 760,
    "big":  { "text": "−50%", "cross": true, "gradient": false, "font": 150, "size": 420, "x": 250 },
    "card": { "title": "Заголовок", "check": true, "items": [["Пункт", "пояснення"]] },
    "button": "Напишіть «АУДИТ»", "note": "дрібний текст", "pill": { "text": "До 3 грудня", "color": "lav" },
    "stickers": [["06-humor/11", 700, 1300, 320, 8]],   // папка/номер, x, y, ширина, поворот
    "colors": ["peach", "lav"], "x": 0, "y": 0
  }]
}
```
Стікери: `stickers/01-type-en … 06-humor`, по 12 у кожній (`sticker-01.png …`). Українські написи в `02-type-uk`.
Кольори: peach, lav, sky, mint, rose, stone або hex.

## Фото, світла тема, варіанти візуалу
```jsonc
{ "theme": "light",                                  // світлий фон paper, темний текст (або у кадрі "theme")
  "frames": [{ "photo": { "src": "content/bank/photos/park-portrait.jpg", "pos": "center 30%", "dim": 0.45 } }] }
```
Фото Лани для постів: `content/bank/photos/` (список у `content/bank.json → photos`). Готові пости-референси: `content/bank/<набір>/<n>.jpg`.

Варіант візуалу для вже існуючої публікації (кнопка «Переробити візуал» в адмінці):
```jsonc
{ "id": "bank-q8", "dir": "bank-q8", "prefix": "v4-", "label": "Світлий, пастель", "request": "r20261201-1248-ab12", "format": "post", "frames": [ … ] }
```
Скрипт пише `content/ig/<dir>/v4-01.jpg` і друкує запис для `variants` цієї публікації в `manifest.json`.
Приклади: `specs/variants/bank-q8-v*.json`.

## Фото: правило міксу (Лана, 2026-12-02)
Пости й сторіс не мають бути всі на одному градієнтному фоні. Правило:
- у кожній серії (сторіс, карусель, набір варіантів) щонайменше **кожен другий кадр з фото**, а розкладки фото різні;
- фото підбираємо за темою: люди, процес, робота за ноутбуком → фото Лани з `content/bank/photos/`;
  свята, ЗСУ, відключення, покупки, волонтери тощо → стокові з `content/bank/stock/` (автор і ліцензія в `credits.json`);
- для ЗСУ лише українські військові; без водяних знаків і чужих логотипів;
- **текст ніколи не на обличчі**: для портретів беремо `top`, `card`, `arch` або `split`.

```jsonc
"photo": {
  "src": "content/bank/stock/zsu-soldier-smile.jpg",
  "layout": "top",          // full (на весь кадр, за замовч.) | top | card | arch | split
  "pos": "60% center",      // object-position
  "dim": 0.2,               // затемнення
  "h": 1120,                // top: висота фото; card/arch: w, h, x, y, rot; split: side "right"|"left", w
  "credit": "Сухопутні війська ЗСУ · CC BY 4.0",   // обовʼязково для CC BY / CC BY-SA
  "bw": false               // чорно-біле
}
```
Нове стокове фото: Wikimedia Commons API (`commons.wikimedia.org/w/api.php`, generator=search, gsrnamespace=6,
prop=imageinfo, iiprop=url|size|extmetadata), качати з `upload.wikimedia.org` розміром 1920px.
Лише CC0, Public domain, CC BY, CC BY-SA. Зберегти в `content/bank/stock/<назва>.jpg` і додати запис у `credits.json`.
Для CC BY / CC BY-SA також рядок «Фото: автор, ліцензія» в підписі до поста.
