# Поле 55

[Кейс № 24 «Поле после засухи»](https://xn--26-dlcmzyoo.xn--p1ai/materials/kejsy.html#k24) — смарт-контракт для выплаты по агрострахованию.

**Оконешниковский район Омской области** · Почвенная засуха 2026 года

[Карточка события (PDF)](output/pdf/okoneshnikovo-2026.pdf) · [Снимки и источники](docs/evidence.md) · [Схема и правила](docs/contract.md) · [Результаты пяти сценариев](docs/results.md)

Открытых данных для выплаты конкретному хозяйству недостаточно. Демо дополняет их учебными сведениями о поле, договоре и ущербе. В [заявке 03](data/scenarios/03.json) границы зоны ЧС также заданы учебным актом.

**Показ без установки.** Откройте [pole55.html](pole55.html) двойным щелчком: снимки, пять сценариев по шагам, ловушки, журнал решения и дополнительное задание в одном автономном файле. [Как устроен показ и сценарий защиты](docs/pole55.md) · [Ловушки](docs/traps.md) · [Версия на Solidity](solidity/README.md)

Для запуска из консоли нужен Node.js 20 или новее. Программа работает локально.

```sh
npm run demo
npm run --silent scenario -- 04
npm run --silent demo -- 04
npm run --silent demo -- retry
npm run --silent trap
npm run check
```

Команды показывают сводку, вход заявки 04, журнал решения, повторную проверку, прогон ловушек и результаты тестов. [Сохранённая сводка](docs/results.md) воспроизводится командой `node scripts/demo.js > docs/results.md`.

Для дополнительной сверки пикселей, сезонного ряда и PDF в окружении Python 3.12 выполните из корня проекта

```sh
python3 -m pip install -r requirements-checks.txt
python3 data/case24/ndvi/verify.py
python3 scripts/check-card.py
```
