# Поле 55 · API сервиса

Запуск: `npm run api`. Адрес по умолчанию `http://127.0.0.1:5525`, порт меняет переменная `PORT`. Ключ `--memory` отключает сохранение базы в `var/pole55-db.json`. Список маршрутов отдаёт `GET /api`.

Тела запросов и ответы — JSON. Ошибка приходит как `{"error": "…"}` с кодом 400, неизвестный путь — с кодом 404. Суммы передаются в копейках целым числом, даты — строкой `ГГГГ-ММ-ДД`.

## Заявка

| Метод и путь | Тело | Ответ |
|---|---|---|
| `POST /api/claims` | `policyId`, `eventDate`, `knownAt`, `reportedAt` — все необязательны, по умолчанию учебный полис и событие 10.07.2026 | 201, досье заявки |
| `GET /api/claims` | | Список заявок |
| `GET /api/claims/:id` | | Досье: шаги с галочками, документы, решения контракта, переводы |
| `POST /api/claims/:id/steps/:step` | Для `survey`: `finding` — `damage` или `no_damage`, `date` | Досье после шага. Шаги идут по порядку: `acts`, `policy`, `monitoring`, `survey` |
| `GET /api/claims/:id/package` | | Пакет в формате контракта: `policy`, `event`, `evidence[]` |
| `POST /api/claims/:id/spend` | `sellerId`, `category`, `amountKopecks`, `batchId` | `ok: true` и перевод либо `ok: false` и причина отказа |

```bash
curl -X POST http://127.0.0.1:5525/api/claims -d '{}'
curl -X POST http://127.0.0.1:5525/api/claims/CL-0001/steps/acts
curl -X POST http://127.0.0.1:5525/api/claims/CL-0001/steps/policy
curl -X POST http://127.0.0.1:5525/api/claims/CL-0001/steps/monitoring
curl -X POST http://127.0.0.1:5525/api/claims/CL-0001/steps/survey -d '{"finding":"damage"}'
curl -X POST http://127.0.0.1:5525/api/claims/CL-0001/spend \
  -d '{"sellerId":"DEMO-SELLER-01","category":"Семена","amountKopecks":18000000,"batchId":"SEED-2026-000184"}'
curl http://127.0.0.1:5525/api/report/state
```

Сокращённое досье после шага `survey`:

```json
{
  "claim": {"id": "CL-0001", "policy_id": "DEMO-55-001", "status": "ADVANCE_PAID"},
  "steps": [{"id": "survey", "title": "Эксперт обследовал поле", "sources": ["survey"],
    "check": {"result": "ok", "note": "Акт обследования от 12.08.2026: гибель посевов подтверждена"}}],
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

## Служебные

| Метод и путь | Ответ |
|---|---|
| `GET /api/health` | `{"status": "ok"}` и счётчики |
| `POST /api/reset` | Возвращает учебную базу к начальному состоянию |
| `GET /` | Интерфейс `pole55.html` |

## Коннекторы

Каждый источник описан в [service/connectors.js](../service/connectors.js): система, владелец, способ доступа и режим. Шаг заявки знает, к каким источникам он обращается, а запись в таблице `documents` хранит `source_id`. Чтобы заменить учебный источник настоящим, достаточно заменить выгрузку в [server/datasets.js](../server/datasets.js) или функцию шага в [service/claims.js](../service/claims.js): формат пакета для контракта не меняется.
