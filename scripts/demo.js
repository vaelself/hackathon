import { readFileSync } from 'node:fs'
import { createContract } from '../src/wallet.js'

const scenarios = ['01', '02', '03', '04', '05']
const load = path => JSON.parse(readFileSync(new URL('../data/' + path, import.meta.url), 'utf8'))
const read = id => load('scenarios/' + id + '.json')
const print = data => console.log(JSON.stringify(data, null, 2))
const mode = process.argv[2]

if (mode === undefined) {
  const card = load('case24/event.json')
  const { scenes } = load('sentinel/scenes.json')
  const { policy, event } = read('01')
  const day = iso => iso.split('-').reverse().join('.')
  const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 })
  const money = kopecks => rubles.format(kopecks / 100)
  console.log(`# ${card.hazard} · ${card.district}, ${card.region}`)
  console.log(`\nЗасуха в районе началась ${day(card.hazard_start_district)}. Режим ЧС ввели ${day(card.emergency_order_date)}.`)
  console.log(`По открытым данным статус события **${card.assessment}**. Нет границ застрахованного поля, полиса и подтверждения ущерба.\n`)
  console.log('Медиана NDVI по участку наблюдения\n')
  for (const scene of scenes) {
    console.log(`- ${day(scene.date)} · ${scene.ndviMedian.toFixed(3).replace('.', ',')}`)
  }
  console.log('\n## Пять учебных сценариев\n')
  console.log(`Для демо заданы дата воздействия на поле ${day(event.date)}, полис на ${policy.areaHa} га со страховой суммой ${money(policy.sumKopecks)} и учебные заключения об ущербе.`)
  console.log('Каждый прогон начинается с пустого кошелька.\n')
  console.log('| Заявка | Решение | Состояние | Зачислено | Баланс | Обоснование |')
  console.log('| --- | --- | --- | ---: | ---: | --- |')
  for (const id of scenarios) {
    const result = createContract().submit(read(id))
    const row = [id, result.decision, result.state, money(result.creditedKopecks),
      money(result.balanceKopecks), result.reasons.join('. ')]
    console.log('| ' + row.join(' | ') + ' |')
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
