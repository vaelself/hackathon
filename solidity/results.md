# Сверка Solidity-версии с JS-ядром

Файл собран командой `npm run check`. Каждая строка — одна подача заявки в `submit` из [src/wallet.js](../src/wallet.js) и в `submit` контракта [Pole55.sol](Pole55.sol), развёрнутого в EVM внутри процесса. Дата рассмотрения `asOf` — 2026-12-16, если в названии входа не указана другая.

**Сверка: входов 98, совпало 98, расхождений 0.**

| Параметр | Значение |
| --- | --- |
| Компилятор | solc 0.8.30+commit.73712a01.Emscripten.clang |
| Настройки | optimizer включён, runs 200, viaIR выключен, evmVersion prague |
| EVM | @ethereumjs/vm, hardfork prague |
| Размер байткода | 16 695 из 24 576 байт |
| Газ `submit` для сценария 01 | 325 555 |
| Газ развёртывания | 3 661 150 |
| Газ загрузки справочника | 414 528 |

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
| 24 | Цепочка · два полиса в одном кошельке · шаг 1 · первый полис | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 25 | Цепочка · два полиса в одном кошельке · шаг 2 · второй полис | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 120000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 120000000 | да |
| 26 | Цепочка · два полиса в одном кошельке · шаг 3 · повтор первого | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 0 / 120000000 · повтор | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 0 / 120000000 · повтор | да |
| 27 | Цепочка · переполнение кошелька · шаг 1 · аванс 1 из трёх | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 2702159776422297 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 2702159776422297 | да |
| 28 | Цепочка · переполнение кошелька · шаг 2 · аванс 2 из трёх | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 5404319552844594 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 5404319552844594 | да |
| 29 | Цепочка · переполнение кошелька · шаг 3 · аванс 3 из трёх | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 8106479329266891 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 8106479329266891 | да |
| 30 | Цепочка · переполнение кошелька · шаг 4 · четвёртый не помещается | отказ · переполнение кошелька | отказ · переполнение кошелька | да |
| 31 | Цепочка · переполнение кошелька · шаг 5 · обычная заявка после отказа | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 8106479389266891 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 8106479389266891 | да |
| 32 | Цепочка · заявка без идентификаторов не хранится · шаг 1 · пустой объект | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 33 | Цепочка · заявка без идентификаторов не хранится · шаг 2 · пустой объект ещё раз | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 34 | Граница · asOf равен дате заключения 06.08.2026 · asOf 2026-08-06 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 35 | Граница · asOf на день раньше заключения · asOf 2026-08-05 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 36 | Граница · asOf равен дате события 10.07.2026 · asOf 2026-07-10 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 37 | Граница · asOf на день раньше события · asOf 2026-07-09 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 38 | Граница · событие в последний день полиса | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 39 | Граница · полис истёк накануне события | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 40 | Граница · событие в первый день полиса | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 41 | Граница · полис начинается на следующий день после события | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 42 | Граница · полис оформлен в день начала засухи 18.06.2026 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 43 | Граница · полис оформлен на следующий день после начала засухи | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 44 | Граница · событие в день начала засухи | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 45 | Граница · событие накануне начала засухи | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 46 | Граница · событие в день отмены режима 24.09.2026 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 47 | Граница · событие на следующий день после отмены режима | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | да |
| 48 | Граница · полис оформлен в день введения ЧС 04.08.2026 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 49 | Граница · полис оформлен накануне введения ЧС | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · HAZARD · 0 / 0 / 0 | да |
| 50 | Граница · заключение датировано днём события | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 51 | Граница · заключение на день раньше события | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 52 | Граница · учебный акт отменён 24.09, событие 27.09 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | NO_PAY · REJECTED · PERIOD · 0 / 0 / 0 | да |
| 53 | Граница · учебный акт отменён 27.09, событие 27.09 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 54 | Граница · несуществующая дата 31.09 в сроке полиса | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 55 | Граница · 29 февраля невисокосного года | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 56 | Граница · 29 февраля високосного года | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 57 | Граница · начало полиса позже окончания | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 58 | Граница · площадь ровно на пределе региона | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 59 | Граница · площадь на 1 га больше предела | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | да |
| 60 | Граница · площадь на 1 м² больше предела | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | да |
| 61 | Граница · предел района 79 га при поле 80 га | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · AREA · 0 / 0 / 0 | да |
| 62 | Граница · предел района 80 га при поле 80 га | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 63 | Граница · запись района важнее записи региона | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 64 | Граница · два акта с разной зоной | MANUAL_REVIEW · MANUAL_REVIEW · ACT_CONFLICT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · ACT_CONFLICT · 0 / 0 / 0 | да |
| 65 | Граница · земля не используется в сельхозпроизводстве | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | NO_PAY · REJECTED · ZONE · 0 / 0 / 0 | да |
| 66 | Граница · у известного акта подменена дата | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 67 | Граница · у известного акта подменена зона | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 68 | Граница · сообщение МЧС без акта | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 69 | Граница · метод акта с лишним пробелом | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 70 | Граница · номер акта с пробелами по краям | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 71 | Граница · учебный акт прошлого сезона | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 72 | Граница · заключения damage и no_damage противоречат друг другу | MANUAL_REVIEW · MANUAL_REVIEW · FIELD_CONFLICT · 0 / 0 / 0 | MANUAL_REVIEW · MANUAL_REVIEW · FIELD_CONFLICT · 0 / 0 / 0 | да |
| 73 | Граница · заключение по другому событию | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 74 | Граница · заключение по другому полю | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 75 | Граница · метод заключения в другом регистре | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 76 | Граница · заключение комиссии вместо снимка | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 77 | Граница · заключение ссылается на номер акта с пробелами | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 78 | Граница · лишний документ с неизвестным условием U4 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 79 | Граница · ущерба нет и акта нет | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 80 | Граница · все источники с одним issuer | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | да |
| 81 | Граница · issuer отличается только регистром и пробелами | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | да |
| 82 | Граница · спорное авторство первоисточника не засчитано | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · SOURCES_MISSING · 0 / 0 / 0 | да |
| 83 | Граница · у акта приоритет в группе с общим origin | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 84 | Граница · паросочетание требует перестановки | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 60000000 / 60000000 / 60000000 | да |
| 85 | Граница · полкопейки округляются вверх · 123456785 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 37037036 / 37037036 / 37037036 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 37037036 / 37037036 / 37037036 | да |
| 86 | Граница · наименьшая сумма 2 копейки | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 1 / 1 / 1 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 1 / 1 / 1 | да |
| 87 | Граница · сумма 1 копейка не даёт аванса | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 88 | Граница · наибольшая сумма 2^53 − 1 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 2702159776422297 | PAY_ADVANCE · ADVANCE_PAID · ALL_CONFIRMED · 2702159776422297 / 2702159776422297 / 2702159776422297 | да |
| 89 | Граница · сумма 2^53 вне точности | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 90 | Граница · дробная сумма | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 91 | Граница · пустой объект | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 92 | Граница · пустой список документов | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · EVIDENCE_MISSING · 0 / 0 / 0 | да |
| 93 | Граница · evidence не список | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 94 | Граница · повтор идентификатора документа | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 95 | Граница · доля аванса 0,25 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 96 | Граница · agriculturalUse строкой | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | NOT_ENOUGH_DATA · WAITING_DATA · INPUT · 0 / 0 / 0 | да |
| 97 | Граница · полис другой программы | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
| 98 | Граница · риск не покрыт полисом | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | NO_PAY · REJECTED · COVERAGE · 0 / 0 / 0 | да |
