// Прогон ловушек. Без аргумента печатает сводку для docs/traps.md,
// с путём к JSON — одну строку результата для чужого файла.
import { readFileSync, readdirSync } from 'node:fs'
import { basename } from 'node:path'
import { createContract } from '../src/wallet.js'
import { applyPatch } from '../src/traps.js'

const data = new URL('../data/', import.meta.url)
const load = path => JSON.parse(readFileSync(new URL(path, data), 'utf8'))
const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 })
const head = '| Ловушка | Решение | Правило | Почему выплата остановлена | Зачислено |\n| --- | --- | --- | --- | ---: |'

function row(name, input) {
  const receipt = createContract().submit(input)
  return '| ' + [name, receipt.decision, receipt.log.at(-1).rule, receipt.reasons.join('. '),
    rubles.format(receipt.creditedKopecks / 100)].join(' | ') + ' |'
}

const file = process.argv[2]
if (file) {
  let input
  try {
    input = JSON.parse(readFileSync(file, 'utf8'))
  } catch (error) {
    console.error('Не удалось прочитать JSON · ' + error.message)
    process.exit(1)
  }
  console.log(head)
  console.log(row(basename(file), input))
} else {
  const { base, variants } = load('traps/variants.json')
  const incoming = readdirSync(new URL('traps/incoming/', data)).filter(name => name.endsWith('.json')).sort()
  console.log('# Ловушки\n')
  console.log('Ловушка — правдоподобная заявка, по которой платить нельзя. Каждая строка получена прогоном через `submit` в пустом кошельке.\n')
  console.log('## Две строки для сдачи\n')
  console.log(head)
  console.log(row('Своя · [own.json](../data/traps/own.json)', load('traps/own.json')))
  if (incoming.length === 0) {
    console.log('| Чужая · файл другой команды не получен | — | — | Положите JSON в data/traps/incoming и повторите `node scripts/trap.js > docs/traps.md` | — |')
  }
  for (const name of incoming) {
    console.log(row('Чужая · [' + name + '](../data/traps/incoming/' + name + ')', load('traps/incoming/' + name)))
  }
  console.log('\n**Признак своей ловушки.** Полис действует, акт настоящий, заключение об ущербе проверено. Но событие датировано 27.09.2026, а режим ЧС отменён 24.09.2026 [распоряжением № 151-р](http://publication.pravo.gov.ru/document/5500202609250014). В самой заявке отмены нет: контракт берёт срок действия акта из [справочника первоисточников](../src/reference.js).\n')
  console.log('Собственная проверка не заменяет обмен с другой командой. Строка «Чужая» заполняется только прогоном полученного файла.\n')
  console.log('## Дополнительные проверки\n')
  console.log('Варианты собраны из [заявки № 01](../data/scenarios/01.json) заменой отдельных полей. Замены лежат в [variants.json](../data/traps/variants.json), ожидаемые ответы — отдельно в [tests/traps.expected.json](../tests/traps.expected.json).\n')
  console.log(head)
  const source = load(base)
  for (const variant of variants) console.log(row(variant.title + ' · ' + variant.source, applyPatch(source, variant.patch)))
}
