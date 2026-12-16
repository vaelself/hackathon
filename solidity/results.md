# Сверка Solidity-версии с JS-ядром

Файл собран командой `npm run check`. Каждая строка — одна подача заявки в `submit` из [src/wallet.js](../src/wallet.js) и в `submit` контракта [Pole55.sol](Pole55.sol), развёрнутого в EVM внутри процесса. Дата рассмотрения `asOf` — 2026-12-16, если в названии входа не указана другая.

**Сверка: входов 184, совпало 184, расхождений 0.**

| Параметр | Значение |
| --- | --- |
| Компилятор | solc 0.8.30+commit.73712a01.Emscripten.clang |
| Настройки | optimizer включён, runs 200, viaIR выключен, evmVersion prague |
| EVM | @ethereumjs/vm, hardfork prague |
| Размер байткода | 23 263 из 24 576 байт |
| Газ `submit` для сценария 01 | 409 615 |
| Газ развёртывания | 5 081 226 |
| Газ загрузки справочника | 731 438 |

В ячейках: решение · состояние · правило · аванс / начисление / баланс в копейках. В столбце «Совпало» учтены также признак повтора, число и состав независимых источников, число принятых документов и итог по U1–U3, перечень недостающего, история состояний, итог проверки каждого документа. Полные ответы обеих версий лежат в [results.json](results.json).

| № | Вход | JS | Solidity | Совпало |
| ---: | --- | --- | --- | --- |
| 1 | Сценарий · 01 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 2 | Сценарий · 02 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 3 | Сценарий · 03 | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | да |
| 4 | Сценарий · 04 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 5 | Сценарий · 05 | MANUAL_REVIEW · MANUAL_REVIEW · NO_DAMAGE · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · NO_DAMAGE · 0 / 0 / 0 | да |
| 6 | Ловушка · own.json | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | да |
| 7 | Вариант · late-policy · Полис оформлен после введения ЧС | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 8 | Вариант · area · Площадь больше посевной по Росстату | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | да |
| 9 | Вариант · retelling · Два источника пересказывают один акт | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 10 | Вариант · last-year · Снимок прошлого года | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 11 | Вариант · neighbour · Акт соседнего региона | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | да |
| 12 | Вариант · mid-drought · Полис куплен, когда засуха уже шла | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 13 | Вариант · future-date · Заключение датировано будущим | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 14 | Цепочка · 04 → 01 → 01 · шаг 1 · 04 · ожидание | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 15 | Цепочка · 04 → 01 → 01 · шаг 2 · 01 · выплата 600 000 ₽ | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 16 | Цепочка · 04 → 01 → 01 · шаг 3 · 01 · повтор без начисления | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 0 / 60000000 · повтор | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 0 / 60000000 · повтор | да |
| 17 | Цепочка · 04 → 04 → 01 · шаг 1 · 04 · ожидание | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 18 | Цепочка · 04 → 04 → 01 · шаг 2 · 04 · снова ожидание | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 19 | Цепочка · 04 → 04 → 01 · шаг 3 · 01 · выплата | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 20 | Цепочка · 05 → 01 · шаг 1 · 05 · передано человеку | MANUAL_REVIEW · MANUAL_REVIEW · NO_DAMAGE · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · NO_DAMAGE · 0 / 0 / 0 | да |
| 21 | Цепочка · 05 → 01 · шаг 2 · 01 · решение не меняется | MANUAL_REVIEW · MANUAL_REVIEW · NO_DAMAGE · 0 / 0 / 0 · повтор | MANUAL_REVIEW · MANUAL_REVIEW · NO_DAMAGE · 0 / 0 / 0 · повтор | да |
| 22 | Цепочка · 02 → 01 · шаг 1 · 02 · отказ | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 23 | Цепочка · 02 → 01 · шаг 2 · 01 · отказ остаётся | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 · повтор | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 · повтор | да |
| 24 | Цепочка · два полиса на разные поля в одном кошельке · шаг 1 · первый полис | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 25 | Цепочка · два полиса на разные поля в одном кошельке · шаг 2 · второй полис, другое поле | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 120000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 120000000 | да |
| 26 | Цепочка · два полиса на разные поля в одном кошельке · шаг 3 · повтор первого | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 0 / 120000000 · повтор | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 0 / 120000000 · повтор | да |
| 27 | Цепочка · переполнение кошелька · шаг 1 · аванс 1 из трёх | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 2702159776422297 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 2702159776422297 | да |
| 28 | Цепочка · переполнение кошелька · шаг 2 · аванс 2 из трёх | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 5404319552844594 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 5404319552844594 | да |
| 29 | Цепочка · переполнение кошелька · шаг 3 · аванс 3 из трёх | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 8106479329266891 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 8106479329266891 | да |
| 30 | Цепочка · переполнение кошелька · шаг 4 · четвёртый не помещается | отказ · переполнение кошелька | отказ · переполнение кошелька | да |
| 31 | Цепочка · переполнение кошелька · шаг 5 · обычная заявка после отказа | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 8106479389266891 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 8106479389266891 | да |
| 32 | Цепочка · одно поле, один аванс за сезон · шаг 1 · первая заявка | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 33 | Цепочка · одно поле, один аванс за сезон · шаг 2 · новый номер события | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 60000000 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 60000000 | да |
| 34 | Цепочка · одно поле, один аванс за сезон · шаг 3 · номер события с пробелом в конце — та же заявка | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 0 / 60000000 · повтор | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 0 / 60000000 · повтор | да |
| 35 | Цепочка · одно поле, один аванс за сезон · шаг 4 · второй полис на то же поле | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 60000000 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 60000000 | да |
| 36 | Цепочка · одно поле, один аванс за сезон · шаг 5 · номер поля с пробелом в конце | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 60000000 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 60000000 | да |
| 37 | Цепочка · одно поле, один аванс за сезон · шаг 6 · повтор задержанной заявки | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 60000000 · повтор | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 60000000 · повтор | да |
| 38 | Цепочка · одно поле, один аванс за сезон · шаг 7 · повтор первой заявки | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 0 / 60000000 · повтор | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 0 / 60000000 · повтор | да |
| 39 | Цепочка · поле после передачи человеку · шаг 1 · 05 · передано человеку | MANUAL_REVIEW · MANUAL_REVIEW · NO_DAMAGE · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · NO_DAMAGE · 0 / 0 / 0 | да |
| 40 | Цепочка · поле после передачи человеку · шаг 2 · новое событие по тому же полю | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 0 | да |
| 41 | Цепочка · ожидание не занимает поле · шаг 1 · 04 · ожидание | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 42 | Цепочка · ожидание не занимает поле · шаг 2 · другая заявка по полю получает аванс | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 43 | Цепочка · ожидание не занимает поле · шаг 3 · первая заявка с данными уходит человеку | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 60000000 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBLE_CLAIM · 0 / 0 / 60000000 | да |
| 44 | Цепочка · отказ не занимает поле · шаг 1 · 02 · отказ | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 45 | Цепочка · отказ не занимает поле · шаг 2 · другая заявка по полю получает аванс | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 46 | Цепочка · заявка без идентификаторов не хранится · шаг 1 · пустой объект | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 47 | Цепочка · заявка без идентификаторов не хранится · шаг 2 · пустой объект ещё раз | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 48 | Граница · asOf равен дате заключения 06.08.2026 · asOf "2026-08-06" | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 49 | Граница · asOf на день раньше заключения · asOf "2026-08-05" | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 50 | Граница · asOf равен дате события 10.07.2026 · asOf "2026-07-10" | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 51 | Граница · asOf на день раньше события · asOf "2026-07-09" | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 52 | Граница · событие в последний день полиса | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 53 | Граница · полис истёк накануне события | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 54 | Граница · событие в первый день полиса | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 55 | Граница · полис начинается на следующий день после события | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 56 | Граница · полис оформлен в день начала засухи 18.06.2026 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 57 | Граница · полис оформлен на следующий день после начала засухи | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 58 | Граница · событие в день начала засухи | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 59 | Граница · событие накануне начала засухи | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 60 | Граница · событие в день отмены режима 24.09.2026 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 61 | Граница · событие на следующий день после отмены режима | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | да |
| 62 | Граница · полис оформлен в день введения ЧС 04.08.2026 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 63 | Граница · полис оформлен накануне введения ЧС | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 64 | Граница · заключение датировано днём события | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 65 | Граница · заключение на день раньше события | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 66 | Граница · учебный акт вне справочника, отмена в заявке 24.09 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 67 | Граница · учебный акт вне справочника, отмена в заявке 27.09 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 68 | Граница · несуществующая дата 31.09 в сроке полиса | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 69 | Граница · 29 февраля невисокосного года | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 70 | Граница · 29 февраля високосного года | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 71 | Граница · начало полиса позже окончания | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 72 | Граница · площадь ровно на пределе региона | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 73 | Граница · площадь на 1 га больше предела | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | да |
| 74 | Граница · площадь на 1 м² больше предела | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | да |
| 75 | Граница · предел района 79 га при поле 80 га | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | да |
| 76 | Граница · предел района 80 га при поле 80 га | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 77 | Граница · запись района важнее записи региона | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 78 | Граница · два акта с разной зоной | MANUAL_REVIEW · MANUAL_REVIEW · ACT_CONFLICT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · ACT_CONFLICT · 0 / 0 / 0 | да |
| 79 | Граница · земля не используется в сельхозпроизводстве | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | да |
| 80 | Граница · у известного акта подменена дата | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 81 | Граница · у известного акта подменена зона | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 82 | Граница · сообщение МЧС без акта | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 83 | Граница · метод акта с пробелом и дефисом | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 84 | Граница · номер акта с пробелами по краям | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 85 | Граница · учебный акт прошлого сезона | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 86 | Граница · заключения damage и no_damage противоречат друг другу | MANUAL_REVIEW · MANUAL_REVIEW · FIELD_CONFLICT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · FIELD_CONFLICT · 0 / 0 / 0 | да |
| 87 | Граница · заключение по другому событию | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 88 | Граница · заключение по другому полю | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 89 | Граница · метод заключения в другом регистре | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 90 | Граница · метод заключения вне списка | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 91 | Граница · заключение комиссии вместо снимка | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 92 | Граница · заключение ссылается на номер акта с пробелами | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 93 | Граница · лишний документ с неизвестным условием U4 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 94 | Граница · ущерба нет и акта нет | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 95 | Граница · все источники с одним issuer | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | да |
| 96 | Граница · issuer отличается только регистром и пробелами | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | да |
| 97 | Граница · спорное авторство первоисточника не засчитано | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | да |
| 98 | Граница · у акта приоритет в группе с общим origin | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 99 | Граница · паросочетание требует перестановки | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 100 | Граница · полкопейки округляются вверх · 123456785 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 37037036 / 37037036 / 37037036 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 37037036 / 37037036 / 37037036 | да |
| 101 | Граница · наименьшая сумма 2 копейки | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 1 / 1 / 1 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 1 / 1 / 1 | да |
| 102 | Граница · сумма 1 копейка не даёт аванса | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 103 | Граница · наибольшая сумма 2^53 − 1 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 2702159776422297 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 2702159776422297 | да |
| 104 | Граница · сумма 2^53 вне точности | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 105 | Граница · дробная сумма | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 106 | Граница · пустой объект | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 107 | Граница · пустой список документов | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 108 | Граница · evidence не список | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 109 | Граница · повтор идентификатора документа | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 110 | Граница · доля аванса 0,25 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 111 | Граница · agriculturalUse строкой | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 112 | Граница · полис другой программы | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 113 | Граница · риск не покрыт полисом | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 114 | Граница · акт записан иначе · номер распоряжения 108-р | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | да |
| 115 | Граница · акт записан иначе · полный текст распоряжения | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | да |
| 116 | Граница · акт записан иначе · номер опубликования с ведущим нулём | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | да |
| 117 | Граница · акт записан иначе · номер опубликования полноширинными цифрами | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | да |
| 118 | Граница · акт записан иначе · ссылка на публикацию вместо номера | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | да |
| 119 | Граница · псевдоним акта · 1108-р — другой номер | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 120 | Граница · псевдоним акта · 108-ра — буква вплотную справа | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 121 | Граница · псевдоним акта · приказ108-р — буква вплотную слева | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 122 | Граница · псевдоним акта · №108-р без пробела — знак номера считается разделителем | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 123 | Граница · псевдоним акта · акт № 108-Р. — знаки вокруг и заглавная | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 124 | Граница · псевдоним акта · 2108-р и 108-р — второе вхождение подходит | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 125 | Граница · неизвестный акт, записан как омский | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 126 | Граница · неизвестный акт другого региона | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | да |
| 127 | Граница · хозяйство в другом регионе | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | да |
| 128 | Граница · лишний неизвестный акт не мешает выплате | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 129 | Граница · ссылка известного акта при чужом номере | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 130 | Граница · ссылка известного акта при чужом номере и чужой зоне | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 131 | Граница · номер известного акта при чужой ссылке | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 132 | Граница · ссылка на файл публикации с номером акта | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 133 | Граница · дата отмены из заявки не читается | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | да |
| 134 | Граница · акт отменён, а второй акт вне зоны — отказ по зоне | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | да |
| 135 | Граница · заключение с номером распоряжения вместо origin | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 136 | Граница · заключение со ссылкой акта из пакета | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 137 | Граница · заключение со ссылкой на файл публикации | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 138 | Граница · заключение со ссылкой сообщения МЧС | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 139 | Граница · покрытие начинается 05.08, после введения ЧС | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 140 | Граница · покрытие начинается в день введения ЧС | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 141 | Граница · покрытие начинается накануне введения ЧС | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 142 | Граница · полис оформлен в день введения ЧС, покрытие с 01.05 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 143 | Граница · район с пробелом в конце | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 144 | Граница · район строчными с двойным пробелом | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 145 | Граница · риск записан одним словом «Засуха» | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 146 | Граница · риск записан как «засуха почвенная» | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 147 | Граница · другой риск, событие раньше начала засухи | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 148 | Граница · программа и риск в другом написании | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 149 | Граница · программа «Чс» с полноширинным пробелом, риск через «ё» | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 150 | Граница · сезон 2027 года, запись УГМС за 2026 год не применяется · asOf "2027-12-01" | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 151 | Граница · район без записи УГМС, полис от 01.07 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 152 | Граница · район без записи УГМС, полис от 01.06 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 153 | Граница · район без записи УГМС, полис от 31.05 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 154 | Граница · no_damage без eventId | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | да |
| 155 | Граница · no_damage без fieldId | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | да |
| 156 | Граница · no_damage с методом вне списка | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | да |
| 157 | Граница · no_damage без eventId, вывод «No-Damage » | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | да |
| 158 | Граница · no_damage с условием «u3» | MANUAL_REVIEW · MANUAL_REVIEW · FIELD_CONFLICT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · FIELD_CONFLICT · 0 / 0 / 0 | да |
| 159 | Граница · no_damage с выводом «No damage» | MANUAL_REVIEW · MANUAL_REVIEW · FIELD_CONFLICT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · FIELD_CONFLICT · 0 / 0 / 0 | да |
| 160 | Граница · no_damage со статусом «Verified» | MANUAL_REVIEW · MANUAL_REVIEW · FIELD_CONFLICT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · FIELD_CONFLICT · 0 / 0 / 0 | да |
| 161 | Граница · no_damage без проверки не мешает выплате | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 162 | Граница · запись реестра policy_terminated | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | да |
| 163 | Граница · сообщение no_emergency | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | да |
| 164 | Граница · чужая запись реестра policy_record не вызывает сомнений | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 165 | Граница · запись реестра датирована 05.08 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · DOUBT · 0 / 0 / 0 | да |
| 166 | Граница · observedAt прошлого года | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 167 | Граница · observedAt в день события | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 168 | Граница · observedAt накануне события | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 169 | Граница · observedAt позже даты заключения | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 170 | Граница · observedAt 32 июля | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 171 | Граница · observedAt не дата | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 172 | Граница · сцена 2025 года в ссылке | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 173 | Граница · сцена 2025 года в поле product | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 174 | Граница · сцена этого года до события | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 175 | Граница · сцена и observedAt 06.08.2026 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 176 | Граница · asOf на день позже среза · asOf "2026-12-17" | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 177 | Граница · asOf несуществующей датой · asOf "2026-02-29" | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 178 | Граница · asOf числом · asOf 2026 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 179 | Граница · asOf словом · asOf "завтра" | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 180 | Граница · asOf не передан — берётся срез · asOf не передан | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 181 | Граница · asOf не передан, заключение датировано будущим · asOf не передан | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 182 | Граница · район «constructor» при площади 5 млн га | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | да |
| 183 | Граница · район «__proto__» при площади 5 млн га | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | да |
| 184 | Граница · район «toString» при площади 5 млн га | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | да |
