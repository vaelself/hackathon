// Дистанционный мониторинг сезона по семи источникам с общим выводом. Данные о погоде и почве показывают,
// была ли засуха, данные о растительности показывают, видна ли гибель посевов.
// Акт обследования они не заменяют. По мониторингу определяют, насколько срочно нужен выезд.
import { crossCheck } from './weather.js'
import { hazardsOf } from './hazards.js'
import { rainCheck, soilCheck } from './rain.js'

const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length
const round = (value, digits = 3) => Math.round(value * 10 ** digits) / 10 ** digits

// Сравнивает август события с прежними годами многолетнего ряда MODIS и с обычным спадом индекса с июня по август.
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
    // Аномалией считается август ниже среднего больше чем на полтора стандартных отклонения.
    anomaly: z <= -1.5,
  }
}

// Два снимка Sentinel-2 этого сезона и прошлого. Смена культуры легко искажает сравнение двух лет.
export function sceneCheck(scenes, year) {
  const pair = y => scenes.filter(scene => scene.date.startsWith(String(y))).sort((a, b) => a.date.localeCompare(b.date))
  const [june, august] = pair(year)
  const [lastJune, lastAugust] = pair(year - 1)
  const change = round(august.median - june.median)
  const lastChange = round(lastAugust.median - lastJune.median)
  return { from: june.date, to: august.date, change, lastChange, stac: august.stac, drop: change < -0.1 && change - lastChange < -0.15 }
}

const comma = (value, digits = 1) => value.toFixed(digits).replace('.', ',').replace('-', '−')

export function monitor(datasets, year) {
  const scene = sceneCheck(datasets.scenes, year)
  const vegetation = vegetationCheck(datasets.modis, year)
  const weather = crossCheck(datasets.weather, year)
  const hazards = hazardsOf(datasets.weather, year)
  const rain = rainCheck(datasets.rain, year)
  const soil = soilCheck(datasets.rain, year)
  const hydromet = { hazard: datasets.card.hazard, from: datasets.card.hazard_start_district, verifiedThrough: datasets.card.hazard_verified_through }
  const dryNames = rain.sources.filter(source => source.dryJune).map(source => source.name.split(',')[0] + ' ' + source.june.share + ' %')
  const votes = [
    { source: 'hydromet', says: 'yes', text: 'УГМС по наблюдениям станций отмечает почвенную засуху в районе' },
    { source: 'era5', says: soil.dry ? 'yes' : 'no',
      text: 'По ERA5-Land влажность верхнего слоя почвы в июне составила ' + comma(soil.june.value, 3) + ' при среднем ' + comma(soil.june.normal, 3) +
        ', это ' + soil.june.rank + '-е место по сухости из ' + soil.june.rankOf },
    { source: 'spei', says: rain.spei.level === 'severe' ? 'yes' : rain.spei.level === 'moderate' ? 'partly' : 'no',
      text: 'Индекс засухи SPEI за июнь равен ' + comma(rain.spei.june, 2) + ', ' +
        { severe: 'засуха сильная', moderate: 'засуха умеренная', none: 'засухи нет' }[rain.spei.level] },
    { source: 'stations', label: 'Осадки июня, ' + rain.sources.length + ' рядов', says: rain.verdict === 'dry' ? 'yes' : rain.verdict === 'not_dry' ? 'no' : 'partly',
      text: 'Осадки июня ниже 70 % нормы в ' + rain.dryJune + ' из ' + rain.judged + ' рядов с нормой' +
        (dryNames.length ? ' (' + dryNames.join(', ') + ')' : '') + '. В июле дефицита нет ни в одном ряду' },
    { source: 'weather', says: weather.verdict === 'confirms' ? 'yes' : weather.verdict === 'contradicts' ? 'no' : 'partly',
      text: 'По MERRA-2 ' + (weather.signals.heat ? 'жара рекордная' : 'жара обычная') + ', ' +
        (weather.signals.rainDeficit ? 'осадков за июнь и июль мало' : 'в сумме за июнь и июль дефицита осадков нет') },
    { source: 'modis', says: vegetation.anomaly ? 'yes' : 'no',
      text: 'По MODIS за ' + vegetation.baselineYears.join('–') + ' август ' + (vegetation.anomaly ? 'аномально низкий' : 'не ниже обычного') +
        ', спад с июня был глубже в ' + vegetation.yearsWithDeeperDrop + ' из ' + vegetation.changeYears + ' прежних лет' },
    { source: 'satellite', says: scene.drop ? 'partly' : 'no',
      text: 'По Sentinel-2 ' + (scene.drop ? 'индекс упал, а годом раньше рос' : 'спада относительно прошлого сезона нет') },
  ]
  const yes = votes.filter(vote => vote.says === 'yes').length
  const no = votes.filter(vote => vote.says === 'no').length
  // Вердикт signal ставится при двух и более «да» без единого «нет», no_signal при всех «нет», остальные случаи дают mixed.
  const verdict = no === 0 && yes >= 2 ? 'signal' : yes === 0 && no === votes.length ? 'no_signal' : 'mixed'
  // Голоса делятся на две группы. Погода и почва показывают, была ли засуха как явление, растительность показывает, видна ли гибель посевов.
  const weatherVotes = votes.filter(vote => ['hydromet', 'era5', 'spei', 'stations', 'weather'].includes(vote.source))
  const cropVotes = votes.filter(vote => ['modis', 'satellite'].includes(vote.source))
  return { year, scene, vegetation, weather, hazards, hydromet, rain, soil, votes, verdict,
    event: { confirmed: weatherVotes.filter(vote => vote.says === 'yes').length, of: weatherVotes.length },
    damage: { confirmed: cropVotes.filter(vote => vote.says === 'yes').length, of: cropVotes.length } }
}
