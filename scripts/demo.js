import { readFileSync } from 'node:fs'
import { createContract } from '../src/wallet.js'

const scenarios = ['01', '02', '03', '04', '05']
const read = id => JSON.parse(readFileSync(new URL('../data/scenarios/' + id + '.json', import.meta.url), 'utf8'))
const print = data => console.log(JSON.stringify(data, null, 2))
const mode = process.argv[2]

if (mode === undefined) {
  const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 })
  console.log('| Заявка | Решение | Состояние | Зачислено | Обоснование |')
  console.log('| --- | --- | --- | ---: | --- |')
  for (const id of scenarios) {
    const result = createContract().submit(read(id))
    const amount = rubles.format(result.creditedKopecks / 100)
    console.log('| ' + [id, result.decision, result.state, amount, result.reasons.join('. ')].join(' | ') + ' |')
  }
} else if (mode === 'retry') {
  const contract = createContract()
  print(['04', '01', '01'].map(id => {
    const { state, creditedKopecks, balanceKopecks, duplicate } = contract.submit(read(id))
    return { state, creditedKopecks, balanceKopecks, duplicate }
  }))
} else if (scenarios.includes(mode)) {
  print(createContract().submit(read(mode)))
} else {
  console.error('Укажите номер от 01 до 05 или retry')
  process.exitCode = 1
}
