# content/academy — Академія Stackup

Розділ адмінки «Стратегія → Академія» (`academy.js`, `academy.css`). Щодня один новий урок на 15–30 хвилин.

- `curriculum.json` — програма: `tracks[{id,name,tone,about}]` (tone: blue|peach|rose|mint|lav|stone|sky), `plan[{topic,track,title,focus}]` у порядку публікації, `start`.
- `index.json` — опубліковані уроки: `lessons[{id,n,topic,track,date,title,subtitle,minutes,level}]`.
- `lessons/<id>.json` — урок (id `a001`, `a002`…):

```json
{
 "id": "a002", "n": 2, "topic": "mkt-01", "track": "mkt", "date": "YYYY-MM-DD",
 "minutes": 25, "level": "Основа | Поглиблено | Практика",
 "title": "…", "subtitle": "одне речення",
 "goals": ["Після уроку ти зможеш …"],
 "prep": {"minutes": 8, "items": [{"kind": "watch|read|listen", "title", "source", "url": "https://…", "minutes", "why"}]},
 "slides": [ … ],
 "summary": ["конспект, 5–7 пунктів"],
 "glossary": [{"term", "en", "meaning", "example"}],
 "quiz": [{"q", "options": ["…"], "answer": 0, "why"}],
 "homework": {"minutes": 15, "tasks": [{"title", "text", "deliverable"}], "review": "…"},
 "sources": [{"title", "url"}]
}
```

## Принцип змісту (Лана, 2026-12-02)

- **Головне — як це працює зараз.** Приблизно 70% уроку: сучасні механіки, інструменти, AI, платформи, свіжі кейси і цифри 2025–2026 (з джерелами).
- **Класика — лише та, що досі працює** (≈30%): фреймворки, методи, терміни, і завжди з поясненням, як вони виглядають сьогодні.
- У кожному уроці є слайд `compare` «Тоді → Зараз» (left = класика, right = як це працює зараз) і хоча б один сучасний приклад або інструмент.
- Теми з `"now": true` у плані повністю про сучасні механіки.

## Типи слайдів (візуал малює код, тексти — дані)

| type | поля | що показує |
|---|---|---|
| cover | kicker, title, text | обкладинка з градієнтом |
| case | title, company, text, question, reveal | кейс-метод: ситуація → «твоє рішення?» → кнопка «що сталося насправді» |
| idea | title, text | одна велика думка |
| compare | title, left{title,items[]}, right{title,items[]} | два стовпці «VS», правий підсвічений |
| list | title, items[] | великі номери 01 02 03 |
| steps | title, items[] | чек-лист з галочками |
| quote | text, translation, author | цитата |
| stat | value, label, note | велика цифра |
| bars | title, data[{label,value}], unit, suffix, note | горизонтальна діаграма |
| matrix | title, x, y, cells[4]{title,text} | матриця 2×2 (верхні дві підсвічені) |
| cycle | title, center, steps[] (4–8), note | коло з вузлами |
| funnel | title, steps[{label,value,note}] | воронка |
| pyramid | title, levels[{label,note}] (згори вниз) | піраміда |
| timeline | title, steps[{when,what}] (3–6) | часова шкала |
| equation | title, parts["LTV","=","чек","×","кількість"], note | формула |
| dialog | title, lines[{who: client|bad|good|you, text}] | діалог з клієнтом: як не варто / як краще |
| term | term, en, meaning, example | слово з мови індустрії |
| question | title, text | пауза «подумай» |

У тексті можна `**жирний**` (підсвічується кольором напряму). Ніякого HTML.
Прогрес, відповіді на тест і домашку адмінка зберігає на пристрої Лани. Домашку можна надиктувати голосом (кнопка «Голосом», розпізнавання браузера, uk-UA).

## Відгуки і екзамени

- `feedback/<lessonId>.json` — відгук викладача на домашку: `{lesson, date, grade, answers{"0":…}, items[{title,text}], next}`. Показується в кроці «Домашка»; `answers` підставляються в поля, якщо на пристрої порожньо.
- `feedback/index.json` — список перевірених домашок `{updated, items[{lesson, date, grade, note?}]}`. **Кожен новий або оновлений відгук додавай сюди** (нова `date` = нове сповіщення): за ним бекенд кожні 10 хв надсилає Лані push «Домашку перевірено» на телефон і комп’ютер. Нові уроки в `index.json` теж приходять push-ем («Нові уроки в Академії»).
- `exams/<trackId>.json` — міні-екзамен напряму (необов'язково): `{track, updated, questions[{q,options,answer,why}], case{title,text,question}}`. Без файлу екзамен збирається з тестів уроків напряму. Кнопка з'являється, коли в напрямі ≥ 2 уроки. Прохідний бал 80%.
- Усі уроки відкриті одразу: дат публікації в програмі немає, Лана проходить у своєму темпі.
