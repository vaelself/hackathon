// Дистанционный мониторинг: четыре независимых взгляда на один сезон и общий вывод.
// Ни один из них не заменяет акт обследования: мониторинг решает, насколько срочно нужен выезд.
import { crossCheck } from './weather.js'
import { hazardsOf } from './hazards.js'

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length
const round = (value, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits

// Многолетний ряд MODIS: август события на фоне прежних лет и обычный спад индекса с июня по август.
export function vegetationCheck(modis, year) {
  const good = modis.rows.filter(row => row.ndvi !== null && row.reliability <= 1)
  const part = (y, from, to) => {
    const values = good.filter(row => row.date >= y + '-' + from && row.date <= y + '-' + to).map(row => row.ndvi)
    return values.length ? mean(values) : null
  }
  const years = [...new Set(good.map(row => Number(row.date.slice(0, 4))))].filter(y => y < year)
  const august = part(year, '08-01', '08-31')
  const base = years.map(y => part(y, '08-01', '08-31')).filter(value => value !== null)
  const sd = Math.sqrt(mean(base.map(value => (value - mean(base)) ** 2)))
  const change = y => part(y, '08-01', '08-31') - part(y, '06-10', '06-30')
  const changes = years.filter(y => part(y, '08-01', '08-31') !== null && part(y, '06-10', '06-30') !== null).map(change)
  const z = (august - mean(base)) / sd
  return {
    year, baselineYears: [years[0], years.at(-1)], august: round(august), normalAugust: round(mean(base)), z: round(z, 2),
    rank: base.filter(value => value < august).length + 1, rankOf: base.length + 1,
    change: round(change(year)), normalChange: round(mean(changes)),
    yearsWithDeeperDrop: changes.filter(value => value < change(year)).length, changeYears: changes.length,
    // Аномалия: август ниже среднего больше чем на полтора стандартных отклонения.
    anomaly: z <= -1.5,
  }
}

// Два снимка Sentinel-2 этого сезона и прошлого. Сравнение двух лет легко обмануть сменой культуры.
export function sceneCheck(scenes, year) {
  const pair = y => scenes.filter(scene => scene.date.startsWith(String(y))).sort((a, b) => a.date.localeCompare(b.date))
  const [june, august] = pair(year)
  const [lastJune, lastAugust] = pair(year - 1)
  const change = round(august.median - june.median)
  const lastChange = round(lastAugust.median - lastJune.median)
  return { from: june.date, to: august.date, change, lastChange, stac: august.stac, drop: change < -0.1 && change - lastChange < -0.15 }
}

export function monitor(datasets, year) {
  const scene = sceneCheck(datasets.scenes, year)
  const vegetation = vegetationCheck(datasets.modis, year)
  const weather = crossCheck(datasets.weather, year)
  const hazards = hazardsOf(datasets.weather, year)
  const hydromet = { hazard: datasets.card.hazard, from: datasets.card.hazard_start_district, verifiedThrough: datasets.card.hazard_verified_through }
  const votes = [
    { source: 'hydromet', says: 'yes', text: 'УГМС по наблюдениям станций: почвенная засуха в районе' },
    { source: 'weather', says: weather.verdict === 'confirms' ? 'yes' : weather.verdict === 'contradicts' ? 'no' : 'partly',
      text: 'Реанализ: ' + (weather.signals.heat ? 'жара рекордная' : 'жара обычная') + ', ' +
        (weather.signals.rainDeficit ? 'осадков мало' : 'дефицита осадков нет') + ', ' +
        (weather.signals.drySoil ? 'почва сухая' : 'влажность почвы в пределах ряда') },
    { source: 'modis', says: vegetation.anomaly ? 'yes' : 'no',
      text: 'MODIS за ' + vegetation.baselineYears.join('–') + ': август ' + (vegetation.anomaly ? 'аномально низкий' : 'не ниже обычного') +
        ', спад с июня глубже в ' + vegetation.yearsWithDeeperDrop + ' из ' + vegetation.changeYears + ' прежних лет' },
    { source: 'satellite', says: scene.drop ? 'partly' : 'no',
      text: 'Sentinel-2: ' + (scene.drop ? 'индекс упал, а годом раньше рос' : 'спада относительно прошлого сезона нет') },
  ]
  const yes = votes.filter(vote => vote.says === 'yes').length
  const no = votes.filter(vote => vote.says === 'no').length
  // Источники согласны, только когда никто не возражает. Иначе вывод — «расходятся».
  const verdict = no === 0 && yes >= 2 ? 'signal' : yes === 0 && votes.every(vote => vote.says === 'no') ? 'no_signal' : 'mixed'
  return { year, scene, vegetation, weather, hazards, hydromet, votes, verdict }
}
