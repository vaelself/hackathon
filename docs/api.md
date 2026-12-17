# Поле 55 · API сервиса

Запуск: `npm run api`. Адрес по умолчанию `http://127.0.0.1:5525`, порт меняет переменная `PORT`, адрес меняет `HOST`. База хранится в SQLite в файле `var/pole55.db`, другой путь задаёт `--db` или `POLE55_DB`, с ключом `--memory` сервис работает без сохранения. Список маршрутов отдаёт `GET /api`.

Тела запросов и ответы передаются в JSON, запросы на изменение отправляются с заголовком `content-type: application/json`. Ошибка приходит как `{"error": "…"}`. Сервис возвращает код 400 при неверных данных, 404 при отсутствии записи или пути, 409 если шаг уже выполнен или идёт не по порядку, 403 без ключа для изменений, 415 если тело не JSON, 429 при слишком большом числе изменений за минуту, 500 при сбое сервиса. Суммы передаются в копейках целым числом, даты передаются строкой `ГГГГ-ММ-ДД`.

Если сервер запущен с переменной `POLE55_KEY`, запросы на изменение принимаются только с заголовком `x-pole55-key`. Страница берёт ключ из ссылки `?key=…`. Без ключа она работает в своей песочнице внутри браузера и общую базу не меняет.

## Заявка

| Метод и путь | Тело | Ответ |
|---|---|---|
| `POST /api/claims` | `policyId`, `eventDate`, `knownAt`, `reportedAt`. Все поля необязательны, по умолчанию берутся учебный полис и событие 10.07.2026 | 201, досье заявки |
| `GET /api/claims` | | Список заявок |
| `GET /api/claims/:id` | | Досье: шаги с галочками, документы, решения контракта, переводы |
| `POST /api/claims/:id/steps/:step` | Для `survey`: `finding` со значением `damage` или `no_damage` и датами `date` и `damageDate` | Досье после шага. Шаги идут по порядку: `acts`, `policy`, `monitoring`, `survey` |
| `GET /api/claims/:id/package` | | Пакет в формате контракта: `policy`, `event`, `evidence[]` |
| `GET /api/claims/:id/trace` | | След заявки через связанные таблицы: полис, поле, документы с источниками, решение, переводы и оплаченные партии |
| `POST /api/claims/:id/spend` | `sellerId`, `category`, `amountKopecks`, `batchId`, необязательная дата `at` | `ok: true` и перевод либо `ok: false` и причина отказа |

```bash
curl -H 'Content-Type: application/json' -X POST http://127.0.0.1:5525/api/claims -d '{}'
curl -H 'Content-Type: application/json' -X POST http://127.0.0.1:5525/api/claims/CL-0001/steps/acts
curl -H 'Content-Type: application/json' -X POST http://127.0.0.1:5525/api/claims/CL-0001/steps/policy
curl -H 'Content-Type: application/json' -X POST http://127.0.0.1:5525/api/claims/CL-0001/steps/monitoring
curl -H 'Content-Type: application/json' -X POST http://127.0.0.1:5525/api/claims/CL-0001/steps/survey -d '{"finding":"damage"}'
curl -H 'Content-Type: application/json' -X POST http://127.0.0.1:5525/api/claims/CL-0001/spend \
  -d '{"sellerId":"DEMO-SELLER-01","category":"Семена","amountKopecks":18000000,"batchId":"SEED-2026-000184"}'
curl http://127.0.0.1:5525/api/report/state
```

Сокращённое досье после шага `survey`:

```json
{
  "claim": {"id": "CL-0001", "policy_id": "DEMO-55-001", "status": "ADVANCE_PAID"},
  "steps": [{"id": "survey", "title": "Эксперт обследовал поле", "sources": ["survey"],
    "check": {"result": "ok", "note": "Акт обследования от 12.08.2026 подтверждает гибель посевов"}}],
  "decisions": [{"after_step": "survey", "decision": "PAY_ADVANCE", "rule": "ALL_CONFIRMED",
    "amount_kopecks": 60000000, "independent_count": 3}],
  "transfers": [{"id": "TR-0005", "from_wallet": "W-INSURER", "to_wallet": "W-FARM-TARGET", "amount_kopecks": 60000000}],
  "requiredSources": 3,
  "nextStep": null
}
```

## Данные и правила

| Метод и путь | Ответ |
|---|---|
| `GET /api/sources` | 21 источник: система, владелец, способ доступа, режим `real` или `simulated` |
| `GET /api/monitoring/:year` | Сверка сезона: УГМС, осадки по девяти рядам, почва, индекс засухи, MODIS, Sentinel-2, голоса источников и общий вывод |
| `GET /api/weather/:year` | Показатели июня и июля на фоне всех прежних лет ряда NASA POWER |
| `GET /api/vegetation` | Ряд NDVI MODIS в точке участка с 2000 года |
| `GET /api/neighbours` | 61 акт 2026 года о ЧС в других регионах и события NASA EONET вокруг области |
| `GET /api/hazards` | Опасные явления по годам с 1981 года и пороги, по которым они найдены |
| `GET /api/registry/acts` | 28 распоряжений о режимах ЧС и счёт по годам |
| `GET /api/rules/nsa` | Пункты правил НСА и проверки, которые их исполняют |
| `GET /api/products` | Продукты: работающие и предложенные |
| `GET /api/schema` | Таблицы и внешние ключи |

## Цифровой рубль

| Метод и путь | Ответ |
|---|---|
| `GET /api/wallets` | Кошельки и остатки |
| `GET /api/ledger` | Переводы и результат сверки цепочки хэшей |
| `GET /api/traceability` | Продавцы и партии |
| `GET /api/report/state` | Субсидия, аванс, покупки по категориям с партиями, остаток, отказы |

## Осадки и даты

`GET /api/monitoring/2026?date=2026-08-04` возвращает обзор сезона и блок `rainAtDate`. Доступен период с 1 мая по 30 сентября 2026 года. По умолчанию используется учебная дата ущерба 10 июля. Каждая строка содержит осадки в миллиметрах за сутки (`mm`), за семь дней с этой датой включительно (`weekMm`) и за тот же день прошлого года (`previousMm`). Пропуск обозначается `null`. Недельная сумма возвращается только при семи измерениях. В `wet` входят только станции с осадками больше нуля, в `reporting` все станции с наблюдением за сутки. Сеточные оценки в эти два счётчика не входят.

Заявление принимается за сезон 2026 года. Дата гибели не может быть позже даты акта обследования. Покупка до даты перечисления аванса возвращает 400, баланс и журнал переводов остаются прежними. Для каждого оплаченного товара `GET /api/report/state` содержит `claimId` и `transfer`. Состав документов и осадки по этой заявке доступны в `GET /api/claims/:id/trace`.

## Служебные

| Метод и путь | Ответ |
|---|---|
| `GET /api/health` | `{"status": "ok"}`, счётчики, хранилище (`sqlite`, `json` или `memory`) и признак `writable`: примет ли сервер изменения от этого запроса |
| `POST /api/reset` | Возвращает учебную базу к начальному состоянию |
| `GET /` | Интерфейс `pole55.html` |

## Коннекторы

Каждый источник описан в [service/connectors.js](../service/connectors.js): система, владелец, способ доступа и режим. Для каждого шага заявки указаны источники, к которым он обращается, а запись в таблице `documents` хранит `source_id`. Чтобы заменить учебный источник настоящим, достаточно заменить выгрузку в [server/datasets.js](../server/datasets.js) или функцию шага в [service/claims.js](../service/claims.js): формат пакета для контракта не меняется.
