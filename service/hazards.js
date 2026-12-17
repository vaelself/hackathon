// Опасные явления по суточному ряду погоды. По каждому году ищутся события, из-за которых гибнут посевы.
// Пороги близки к критериям опасных агрометеорологических явлений Росгидромета, но ряд взят из реанализа
// по ячейке около 50 км. Найденное событие служит сигналом для проверки и не заменяет официальное заключение.
const season = (rows, year, from, to) => rows.filter(row => row.date >= year + '-' + from && row.date <= year + '-' + to)
const round = (value, digits = 1) => Math.round(value * 10 ** digits) / 10 ** digits
// Число для подписи с запятой и типографским минусом. Округление идёт от нуля, чтобы −0,04 не стало нулём.
const label = value => ((value < 0 ? -1 : 1) * Math.max(0.1, Math.round(Math.abs(value) * 10) / 10)).toFixed(1).replace('.', ',').replace('-', '−')

function runs(days, test) {
  const found = []
  let current = null
  for (const row of days) {
    if (test(row)) {
      current ??= { from: row.date, days: 0 }
      current.days++
      current.to = row.date
    } else if (current) {
      found.push(current)
      current = null
    }
  }
  if (current) found.push(current)
  return found
}

export const hazardKinds = [
  { id: 'drought', title: 'Атмосферная засуха', rule: '30 дней подряд с осадками не больше 5 мм в сутки при максимуме выше 25 °C не меньше чем в половине дней, с мая по август' },
  { id: 'heat', title: 'Волна жары', rule: '5 дней подряд с максимумом от 30 °C, с мая по август' },
  { id: 'dry-wind', title: 'Суховей', rule: '3 дня подряд с максимумом от 25 °C, влажностью воздуха до 40 % и ветром от 4 м/с, с мая по август' },
  { id: 'frost', title: 'Заморозок в вегетацию', rule: 'Минимум ниже 0 °C с 25 мая по 31 августа' },
  { id: 'downpour', title: 'Сильный дождь', rule: 'От 30 мм за сутки, с мая по сентябрь' },
  { id: 'waterlogging', title: 'Переувлажнение', rule: '20 дней подряд с влажностью верхнего слоя почвы от 0,9, с мая по сентябрь' },
]

export function hazardsOf(rows, year) {
  const summer = season(rows, year, '05-01', '08-31')
  const warm = season(rows, year, '05-01', '09-30')
  const events = []
  const add = (kind, list, detail) => list.forEach(run => events.push({ kind, from: run.from, to: run.to, days: run.days, detail: detail?.(run) ?? null }))
  const between = (days, run) => days.filter(row => row.date >= run.from && row.date <= run.to)
  add('drought', runs(summer, row => row.PRECTOTCORR <= 5).filter(run => run.days >= 30 &&
    between(summer, run).filter(row => row.T2M_MAX > 25).length * 2 >= run.days))
  add('heat', runs(summer, row => row.T2M_MAX >= 30).filter(run => run.days >= 5),
    run => 'до ' + label(Math.max(...between(summer, run).map(row => row.T2M_MAX))) + ' °C')
  add('dry-wind', runs(summer, row => row.T2M_MAX >= 25 && row.RH2M <= 40 && row.WS2M >= 4).filter(run => run.days >= 3))
  add('frost', runs(season(rows, year, '05-25', '08-31'), row => row.T2M_MIN < 0),
    run => 'до ' + label(Math.min(...between(summer, run).map(row => row.T2M_MIN))) + ' °C')
  add('downpour', runs(warm, row => row.PRECTOTCORR >= 30),
    run => label(Math.max(...between(warm, run).map(row => row.PRECTOTCORR))) + ' мм за сутки')
  add('waterlogging', runs(warm, row => row.GWETTOP >= 0.9).filter(run => run.days >= 20))
  return events.sort((a, b) => a.from.localeCompare(b.from))
}

// Сводка по всем годам ряда с числом событий каждого вида и годами, когда они случались.
export function hazardHistory(rows) {
  const first = Number(rows[0].date.slice(0, 4))
  const last = Number(rows.at(-1).date.slice(0, 4))
  const years = []
  for (let year = first; year <= last; year++) years.push({ year, events: hazardsOf(rows, year) })
  const byKind = Object.fromEntries(hazardKinds.map(kind => [kind.id,
    years.filter(item => item.events.some(event => event.kind === kind.id)).map(item => item.year)]))
  return { from: first, to: last, kinds: hazardKinds, years, byKind }
}

// Режимы ЧС по годам из реестра распоряжений: введение, отмена и прочие акты.
export function emergencyHistory(acts) {
  const kind = name => /^О введении режима|^Об установлении .*уровня реагирования/i.test(name) ? 'introduced'
    : /^Об отмене|признании утратившим/i.test(name) ? 'revoked' : 'other'
  const years = {}
  for (const item of acts.items) {
    const year = item.documentDate.slice(0, 4)
    years[year] ??= { year: Number(year), introduced: 0, revoked: 0, other: 0 }
    years[year][kind(item.name.trim())]++
  }
  return Object.values(years).sort((a, b) => a.year - b.year)
}
