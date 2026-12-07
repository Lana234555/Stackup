# content/ — контент для системи керування Stackup

Кабінет (`admin.html` → розділи «Контент» і «Матеріали») читає звідси два файли.

## manifest.json — публікації Instagram
```json
{ "items": [ {
  "id": "c01-hto-my",              // a-z 0-9 -, унікальний і незмінний (стан у таблиці прив'язаний до id)
  "kind": "carousel",               // carousel | post | stories | reel
  "title": "Хто ми такі?",
  "media": ["ig/01-hto-my/01.jpg"], // JPEG (Instagram не приймає PNG), 1080×1350 для стрічки, 1080×1920 для сторіс
  "thumbs": ["ig/01-hto-my/t01.jpg"],
  "video": "ig/reel-x/video.mp4",   // лише для reel (H.264 + AAC, 9:16)
  "caption": "Підпис + хештеги",    // до 2200 символів; для stories порожньо
  "note": "Що це і навіщо (бачить Лана)",
  "proposedAt": "2026-12-01T10:00:00+02:00", // пропонований час, Лана може змінити
  "pin": true, "highlight": "Про нас", "series": "Запуск · 9 постів"
} ] }
```
Нові публікації: додати файли в `ig/<id>/` і запис у `items`. Після злиття в `main` вони з'являються в кабінеті як «На затвердженні», а в Telegram приходить сповіщення. Затверджене публікує `publishDue()` у `backend/Code.gs`.

## library.json — матеріали компанії
Групи `{ id, title, note, items: [{ name, file, thumb, type: png|jpg|pdf|link, link }] }`. Файли в `library/`.

## insights.json і calendar.json

`insights.json` — розділ «Стратегія»: `trends[]` (новіші першими: `date`, `title`, `summary`, `focus{title,why,steps[]}` — головне на сьогодні, `items[{tag,title,what,plus,use,actions[],source}]` — `plus` що це дає нам, `actions` конкретні дії, кожну можна одним кліком додати в задачі, `idea{title,text}` — ідея для розвитку Stackup, `tasks[{title,area,priority,days,why}]` — 3–4 конкретні задачі на основі дня: `area` = social (соцмережі) | leads (заявки й клієнти) | growth (розвиток) | other, `priority` = urgent|high|normal|low, `days` — термін через скільки днів від дати тренду. Задачі за останні 7 днів самі з’являються в розділі «Задачі» (кабінет і ранковий дайджест о 9:00), кожна один раз), `clients{updated,summary,metrics[{target,name}],positioning{title,text,proofs[]},aiAnswer,channels[{priority 1-3,name,why,how[],firstStep,effort}],offers[{kind,name,what,why,cta}],plan[{week,goal,actions[],target}],scripts[{title,when,text}],avoid[]}` — вкладка «Пошук клієнтів», `weekly[]` (`title`, `range`, `summary`, `blocks[{title,items}]`, `plan[{day,what,why}]`, `questions[]`), `market{summary,facts,ourPluses,ourMinuses,competitors,gaps,positioning,sources}`, `lessons[{id,module,minutes,title,body[],task}]`. У тексті можна `**жирний**`.

`calendar.json` — `events[{date:'YYYY-MM-DD', title, kind: holiday|sale|opportunity|industry|content, idea, prep, example:[id з manifest.json]}]`. Готові кадри до події робить `tools/event-kit` (див. його README).

Обидва файли Claude може оновлювати напряму в main (лише папка content/).


## Плашка «Нове»
У кожному записі `items[]` є `created` (дата). Коли Claude змінює вже наявну публікацію (новий візуал, текст, кадри), став `updated` = ISO-час зміни (наприклад `2026-12-02T17:10:00+01:00`). Варіанти мають свій `created`. Нові пости в `bank.json` можна позначити полем `added`. Адмінка показує «НОВЕ», доки Лана не відкриє публікацію (вкладка «Контент → Нове»).

## growth.json — «Стратегія → Маркетинг 0 $»

Банк безкоштовних маркетингових ідей. `updated`, `intro`, `focus{title,why,ids[]}` — «Головне зараз» (id ідей), `principles[]`, `avoid[]`, `ideas[{id, title, market:[ua|eu|us], channel, effort 1-3, impact 1-3, time, phase: now|launch|always|later, why, steps[], metric, script?, added?: 'YYYY-MM-DD'}]`. Кабінет сортує за `impact*2 - effort` і ділить на «Швидкі перемоги» (effort 1, impact ≥2), «Великі ставки» (effort ≥2, impact 3) і решту. Ідея з `added` за останні 8 днів має позначку «НОВЕ». `id` незмінний: позначки «Зроблено» зберігаються на пристрої за id. Claude може оновлювати файл напряму в main.

## Запити «Переробити візуал» (content/requests/*.json)

`changes` може містити: `copy` (новий текст на картинці, тема та сама), `colors`, `photo`, `nophoto`, `minimal`, `bright`, `dark`, `stickers`, `type`, `layout`.
Готові варіанти кладіть у `items[].variants` ({id, label, media, thumbs, request, created}). Лана переглядає їх у кабінеті без збереження і сама натискає «Затвердити цей варіант» або «Обрати без затвердження».
Підпис Claude переписує з кабінету кнопками «✱ Переписати з Claude» (дія бекенду `contentRewrite`; нічого не зберігає, поки Лана не натисне «Зберегти» чи «Затвердити»).

## Редагування фото і кодові слова (2026-12-03)

- Кадри, які Лана відредагувала сама («Редагувати фото»), лежать як `content/ig/<dir>/e-NN-<час>.jpg` (пише Apps Script через GH_TOKEN). У стані публікації колонка `frames` = `{ "ig/<dir>/NN.jpg": "ig/<dir>/e-….jpg" }` — кабінет і публікація підставляють їх замість оригіналу. Не видаляйте ці файли.
- Кодові слова з постів (АУДИТ, ФОНД, СВІТЛО, ДОСТУПНІСТЬ…) налаштовуються в кабінеті: Налаштування → Кодові слова. Бот відповідає лише коли Лана його ввімкнула.

## Пауза публікацій до 18 січня 2027 (Лана, 2026-12-07)

У грудні **нічого не публікуємо**: люди на святах. Публічний старт Instagram і запуск Stackup — **понеділок 18 січня 2027**. `manifest.json` має `hold.until = "2027-01-18"`: кабінет сам переносить затверджене раніше цієї дати на `proposedAt` з маніфесту.

Для всіх задач і сесій Claude: нові публікації, події з `example`, задачі на публікацію чи розсилки клієнтам — лише з датами від 18 січня 2027. До старту можна лише тиху підготовку (відгуки, список контактів, затвердження, профілі в каталогах). Свята до 18.01 у `calendar.json` не додаємо, крім підготовчих подій.
