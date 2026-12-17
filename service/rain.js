// Станции и сеточные ряды осадков могут использовать одни и те же измерения.
// Сумма за два месяца может скрыть засуху, если сухой июнь и дождливый июль вместе дают «норму». Поэтому месяцы считаются отдельно.
const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits

// Сворачивает суточный ряд источника в суммы июня и июля по годам и суточную ленту выбранного года.
// Объект daily сопоставляет дате миллиметры осадков или null, если значения нет.
export function summarizeRain(meta, daily, year) {
  const months = {}
  for (const [date, value] of Object.entries(daily)) {
    const month = date.slice(5, 7)
    if (month !== '06' && month !== '07') continue
    const key = date.slice(0, 7)
    months[key] ??= [0, 0]
    if (!Number.isFinite(value) || value < 0) continue
    months[key][0] = round(months[key][0] + value, 2)
    months[key][1]++
  }
  const strip = []
  for (let time = Date.UTC(year, 5, 1); time <= Date.UTC(year, 6, 31); time += 86400000) {
    const value = daily[new Date(time).toISOString().slice(0, 10)]
    strip.push(Number.isFinite(value) && value >= 0 ? value : null)
  }
  // Шесть дней до начала сезона нужны для первой недельной суммы.
  const observations = {}
  for (const y of [year - 1, year]) {
    for (let time = Date.UTC(y, 3, 25); time <= Date.UTC(y, 8, 30); time += 86400000) {
      const date = new Date(time).toISOString().slice(0, 10)
      const mm = daily[date]
      if (Number.isFinite(mm) && mm >= 0) observations[date] = mm
    }
  }
  return { ...meta, months, year, strip, observations }
}

// Один и тот же семидневный интервал для каждого ряда, включая выбранный день.
export function rainAt(rain, date) {
  const time = Date.parse(date)
  const dates = Array.from({ length: 7 }, (_, i) => new Date(time - (6 - i) * 86400000).toISOString().slice(0, 10))
  const previous = (Number(date.slice(0, 4)) - 1) + date.slice(4)
  const rows = rain.sources.map(({ id, name, kind, distanceKm, observations }) => {
    const values = dates.map(day => observations[day] ?? null)
    const missing = values.filter(value => value === null).length
    return { id, name, kind, distanceKm, mm: values[6], previousMm: observations[previous] ?? null,
      weekMm: missing ? null : round(values.reduce((a, b) => a + b, 0), 2), missing }
  })
  const stations = rows.filter(row => row.kind === 'station' && row.mm !== null)
  return { date, from: dates[0], previous, rows, reporting: stations.length, wet: stations.filter(row => row.mm > 0).length }
}

const length = { '06': 30, '07': 31 }

// Норма 1991–2020 считается по годам, где пропущено не больше двух суток, и только если таких лет не меньше 20.
function monthCheck(source, year, month) {
  const [sum, days] = source.months[year + '-' + month] ?? [0, 0]
  const missing = length[month] - days
  const base = []
  for (let y = 1991; y <= 2020; y++) {
    const item = source.months[y + '-' + month]
    if (item && length[month] - item[1] <= 2) base.push(item[0])
  }
  const usable = missing <= 2
  const norm = base.length >= 20 ? round(base.reduce((a, b) => a + b, 0) / base.length) : null
  return {
    mm: usable ? round(sum) : null, missing, norm, normYears: base.length,
    share: usable && norm ? round(sum / norm * 100, 0) : null,
    rank: usable && norm ? base.filter(value => value < sum).length + 1 : null, rankOf: norm ? base.length + 1 : null,
  }
}

export function rainCheck(rain, year) {
  const sources = rain.sources.map(source => {
    const june = monthCheck(source, year, '06')
    const july = monthCheck(source, year, '07')
    return { id: source.id, name: source.name, kind: source.kind, distanceKm: source.distanceKm, june, july,
      // Месяц считается сухим, если осадков меньше 70 % нормы. Без нормы вывода нет.
      dryJune: june.share === null ? null : june.share < 70, dryJuly: july.share === null ? null : july.share < 70,
      strip: source.year === year ? source.strip : null }
  })
  const judged = sources.filter(source => source.dryJune !== null)
  const july = sources.filter(source => source.dryJuly !== null)
  const dry = judged.filter(source => source.dryJune)
  const index = rain.spei.data.filter(row => row[0] >= year + '-05' && row[0] <= year + '-08')
    .map(([month, one, three]) => ({ month, spei1: one, spei3: three }))
  const june = index.find(row => row.month === year + '-06')
  return {
    year, sources, judged: judged.length, judgedJuly: july.length, dryJune: dry.length, dryJuly: july.filter(source => source.dryJuly).length,
    spei: { cell: rain.spei.cell, months: index, june: june?.spei1 ?? null,
      // По шкале индекса значение −1,5 и ниже означает сильную засуху, от −1,5 до −1 умеренную.
      level: june ? (june.spei1 <= -1.5 ? 'severe' : june.spei1 <= -1 ? 'moderate' : 'none') : null },
    // По июню источники согласны, если сухо у всех или ни у кого.
    verdict: !judged.length ? 'unknown' : dry.length === judged.length ? 'dry' : dry.length === 0 ? 'not_dry' : 'split',
  }
}

// Влажность верхнего слоя почвы по модели ERA5-Land: июнь выбранного года на фоне всех прежних лет ряда.
export function soilCheck(rain, year) {
  const of = month => Object.entries(rain.soil).filter(([key]) => key.endsWith('-' + month) && Number(key.slice(0, 4)) < year).map(([, value]) => value)
  const month = code => {
    const value = rain.soil[year + '-' + code]
    const base = of(code)
    return { value, normal: round(base.reduce((a, b) => a + b, 0) / base.length, 3), rank: base.filter(item => item < value).length + 1, rankOf: base.length + 1 }
  }
  const june = month('06')
  // Почва считается сухой, если июнь входит в три самых сухих за весь ряд.
  return { year, june, july: month('07'), dry: june.rank <= 3 }
}
