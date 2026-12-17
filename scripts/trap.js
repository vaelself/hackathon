// Прогон ловушек. Без аргумента печатает сводку для docs/traps.md,
// с путём к JSON печатает одну строку результата для чужого файла.
import { readFileSync } from 'node:fs'
import { basename } from 'node:path'
import { createContract } from '../src/wallet.js'
import { applyPatch } from '../src/traps.js'

const data = new URL('../data/', import.meta.url)
const load = path => JSON.parse(readFileSync(new URL(path, data), 'utf8'))
const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 })
const head = '| Ловушка | Решение | Правило | Основание | Зачислено |\n| --- | --- | --- | --- | ---: |'
const cell = text => text.replace(/\s+/gu, ' ').replace(/[&<>|\\[\]]/gu, c => '&#' + c.charCodeAt(0) + ';')

function row(name, input) {
  const receipt = createContract().submit(input)
  return '| ' + [name, receipt.decision, receipt.log.at(-1).rule, cell(receipt.reasons.join('. ')),
    rubles.format(receipt.creditedKopecks / 100)].join(' | ') + ' |'
}

const file = process.argv[2]
if (file) {
  let input
  try {
    input = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch (error) {
    console.error('Не удалось прочитать JSON · ' + error.message)
    process.exit(1)
  }
  console.log(head)
  console.log(row(cell(basename(file)), input))
} else {
  const { base, variants } = load('traps/variants.json')
  console.log('# Ловушки\n')
  console.log('Ловушкой называем правдоподобную заявку, по которой платить нельзя. Каждый прогон вызывает `submit` с пустым учебным кошельком.\n')
  console.log('## Две строки для сдачи\n')
  console.log(head)
  console.log(row('Своя · [own.json](../data/traps/own.json)', load('traps/own.json')))
  console.log(row('Чужая · участник команды кейса 26 · [theirs-case26.json](../data/traps/theirs-case26.json)', load('traps/theirs-case26.json')))
  console.log('\n**Признак своей ловушки.** Учебный полис действует до 30.09.2026. Дата события 27.09.2026 следует за отменой режима ЧС 24.09.2026 [распоряжением № 151-р](../data/case24/sources/5500202609250014.pdf). В самом файле отмены нет. Контракт сверяет номер публикации со [справочником](../src/reference.js). По правилам модели условие U1 не выполнено.\n')
  console.log('**Признак чужой ловушки.** Файл прислал участник команды, которая решает кейс № 26. За основу он взял нашу [заявку № 01](../data/scenarios/01.json) и сам изменил в ней даты полиса и записи реестра страховщика. Полис оформлен 06.08.2026 и действует с 07.08.2026, то есть куплен после гибели посевов 10.07.2026 и после введения режима ЧС 04.08.2026. Остальные поля совпадают с версией заявки № 01, которую он получил. После обмена мы переписали у себя только поясняющий текст `event.dateBasis`. Файл сохранён без изменений.\n')
  console.log('## Обмен через сайт\n')
  console.log('1. Откройте [раздел «Ловушки»](https://vaelself.github.io/hackathon/#traps). Передайте другой команде только файл по кнопке «Скачать заявку».')
  console.log('2. Полученный JSON перетащите в область загрузки. Нужна одна заявка до 512 КБ, до 256 документов, объекты `policy` и `event` и массив `evidence`. [Пример структуры](../data/scenarios/01.json). Суммы указаны в копейках. Если схема отличается, сохраните оригинал отдельно и опишите преобразования.')
  console.log('3. Сверьте решение, правило и журнал. Ошибка чтения не является обнаружением ловушки. Статус `PAY_ADVANCE` означает, что контракт допустил выплату. Происхождение файла подтверждает команда.')
  console.log('4. Укажите команду и скачайте таблицу для защиты и JSON-протокол до смены файла или перезагрузки. Проверка выполняется локально. Сайт не отправляет заявку в репозиторий. Копию своей заявки и встроенные примеры нельзя использовать как результат обмена.\n')
  console.log('Команда `npm run --silent trap -- путь/к/файлу.json` повторяет расчёт локально. Без аргумента она выводит сводку только по материалам проекта.\n')
  console.log('## Дополнительные проверки\n')
  console.log('Варианты собраны из [заявки № 01](../data/scenarios/01.json) заменой отдельных полей. Замены лежат в [variants.json](../data/traps/variants.json), а ожидаемые ответы хранятся отдельно в [tests/traps.expected.json](../tests/traps.expected.json).\n')
  console.log(head)
  const source = load(base)
  for (const variant of variants) console.log(row(variant.title + ' · ' + variant.source, applyPatch(source, variant.patch)))
}
