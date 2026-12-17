// Показатели погоды по суточному ряду NASA POWER (реанализ MERRA-2, ячейка около 50 км).
// Ряд описывает район в целом и не заменяет измерения на метеостанции и на поле.
const inRange = (row, year, from, to) => row.date >= year + '-' + from && row.date <= year + '-' + to
const mean = values => values.reduce((sum, value) => sum + value, 0) / values.length
const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits

// Разбирает CSV из API. Заголовок идёт до строки -END HEADER-, затем столбцы YEAR,DOY и показатели.
export function parsePower(csv) {
  const lines = csv.split(/\r?\n/)
  const start = lines.indexOf('-END HEADER-') + 1
  const names = lines[start].split(',')
  return lines.slice(start + 1).filter(Boolean).map(line => {
    const cells = line.split(',').map(Number)
    const date = new Date(Date.UTC(cells[0], 0, cells[1])).toISOString().slice(0, 10)
    const row = { date }
    names.forEach((name, index) => { if (index > 1) row[name] = cells[index] })
    return row
  })
}

export function seasonSummary(rows, year, from = '06-01', to = '07-31') {
  const days = rows.filter(row => inRange(row, year, from, to))
  const warm = days.filter(row => row.T2M > 10)
  // Гидротермический коэффициент Селянинова: 10 × осадки / сумма температур за дни теплее 10 °C.
  const htc = 10 * warm.reduce((sum, row) => sum + row.PRECTOTCORR, 0) / warm.reduce((sum, row) => sum + row.T2M, 0)
  // Самый длинный период без эффективных осадков, то есть без дней с осадками больше 5 мм.
  let run = 0
  let longest = 0
  for (const row of days) {
    run = row.PRECTOTCORR <= 5 ? run + 1 : 0
    longest = Math.max(longest, run)
  }
  const soil = rows.filter(row => inRange(row, year, '06-11', '07-31'))
  return {
    year, days: days.length,
    precipitationMm: round(days.reduce((sum, row) => sum + row.PRECTOTCORR, 0)),
    meanTemperature: round(mean(days.map(row => row.T2M)), 2),
    hotDays: days.filter(row => row.T2M_MAX > 25).length,
    htc: round(htc, 2),
    longestDrySpell: longest,
    soilWetness: round(mean(soil.map(row => row.GWETTOP)), 3),
    rainDays: days.filter(row => row.PRECTOTCORR > 5).map(row => ({ date: row.date, mm: round(row.PRECTOTCORR) })),
  }
}

export function dekads(rows, year, key, total = true) {
  const result = []
  for (let month = 5; month <= 9; month++) {
    for (const [from, to] of [[1, 10], [11, 20], [21, 31]]) {
      const mm = String(month).padStart(2, '0')
      const days = rows.filter(row => inRange(row, year, mm + '-' + String(from).padStart(2, '0'), mm + '-' + String(to).padStart(2, '0')))
      const values = days.map(row => row[key])
      result.push({ month, dekad: [1, 11, 21].indexOf(from) + 1, value: round(total ? values.reduce((a, b) => a + b, 0) : mean(values), total ? 1 : 3) })
    }
  }
  return result
}

// Сверка заявленной засухи с погодой. Сезон события сравнивается с предыдущими годами ряда.
export function crossCheck(rows, year) {
  const first = Number(rows[0].date.slice(0, 4))
  const baselineYears = []
  for (let y = first; y < year; y++) baselineYears.push(y)
  const season = seasonSummary(rows, year)
  const baseline = baselineYears.map(y => seasonSummary(rows, y))
  const rank = (key, value) => baseline.filter(item => item[key] < value).length + 1
  const normalPrecipitation = round(mean(baseline.map(item => item.precipitationMm)))
  const signals = {
    // Жара засчитывается, если жарких дней больше, чем в любом из предыдущих сезонов ряда.
    heat: season.hotDays > Math.max(...baseline.map(item => item.hotDays)),
    // Дефицит осадков засчитывается, если их меньше 70 % среднего или ГТК ниже 0,7.
    rainDeficit: season.precipitationMm < 0.7 * normalPrecipitation || season.htc < 0.7,
    // Почва считается сухой, если влажность верхнего слоя входит в два самых низких значения ряда.
    drySoil: rank('soilWetness', season.soilWetness) <= 2,
  }
  const count = Object.values(signals).filter(Boolean).length
  return {
    year, baselineYears: [first, year - 1], season, normalPrecipitation,
    precipitationShare: round(season.precipitationMm / normalPrecipitation * 100, 0),
    hotDaysMaxBefore: Math.max(...baseline.map(item => item.hotDays)),
    soilRank: rank('soilWetness', season.soilWetness), soilRankOf: baseline.length + 1,
    signals,
    verdict: count === 3 ? 'confirms' : count === 0 ? 'contradicts' : 'mixed',
    baseline,
  }
}

// Плотная упаковка ряда для автономной страницы. Хранятся только дни с 1 мая по 30 сентября, значения записаны целыми числами со множителем.
// Значения в файле NASA POWER даны с двумя знаками, поэтому распаковка возвращает их без потерь.
export const packedKeys = ['PRECTOTCORR', 'T2M', 'T2M_MAX', 'T2M_MIN', 'RH2M', 'WS2M', 'GWETTOP']

export function packWeather(rows) {
  const kept = rows.filter(row => row.date.slice(5) >= '05-01' && row.date.slice(5) <= '09-30')
  return { from: Number(kept[0].date.slice(0, 4)), to: Number(kept.at(-1).date.slice(0, 4)), keys: packedKeys,
    values: kept.flatMap(row => packedKeys.map(key => Math.round(row[key] * 100))) }
}

export function unpackWeather(packed) {
  const rows = []
  let index = 0
  for (let year = packed.from; year <= packed.to; year++) {
    for (let time = Date.UTC(year, 4, 1); time <= Date.UTC(year, 8, 30); time += 86400000) {
      const row = { date: new Date(time).toISOString().slice(0, 10) }
      for (const key of packed.keys) row[key] = packed.values[index++] / 100
      rows.push(row)
    }
  }
  return rows
}
