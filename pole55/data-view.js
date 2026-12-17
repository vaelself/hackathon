import { h, fill, number, signed, date, plural } from './dom.js'

// Раздел «Данные»: показания источников о сезоне и их пригодность для выплаты без выезда.
// Все числа приходят из сервиса. Здесь только вёрстка, графики и подсчёт по присланным рядам.

const yearsWord = ['год', 'года', 'лет']
const daysWord = ['день', 'дня', 'дней']
const minus = text => String(text).replace(/-(?=\d)/g, '−')
const comma = (value, digits) => number(value, digits)
const span = (from, to) => from === to ? date(from) : from.slice(5, 7) === to.slice(5, 7)
  ? Number(from.slice(8)) + '–' + date(to) : date(from) + ' — ' + date(to)

// dom.js не создаёт <title> в пространстве SVG, поэтому подсказку для фигур собираем здесь.
function hint(text) {
  const node = document.createElementNS('http://www.w3.org/2000/svg', 'title')
  node.textContent = text
  return node
}

const iconPaths = {
  yes: 'M3 8.6l3.2 3.1L13 4.6',
  no: 'M4 4l8 8M12 4l-8 8',
  real: 'M3 8.6l3.2 3.1L13 4.6',
}
function icon(kind) {
  const svg = h('svg', { class: 'dv-icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' })
  if (kind === 'partly') svg.append(h('circle', { cx: 8, cy: 8, r: 5.2 }), h('path', { class: 'is-solid', d: 'M8 2.8a5.2 5.2 0 0 0 0 10.4z' }))
  else if (kind === 'simulated') svg.append(h('circle', { cx: 8, cy: 8, r: 5.2, 'stroke-dasharray': '2.4 2.2' }))
  else svg.append(h('path', { d: iconPaths[kind] }))
  return svg
}

// Таблица, которая на узком экране складывается в карточки: у каждой ячейки есть подпись столбца.
function table(heads, rows, cls = '') {
  return h('table', { class: 'dv-table ' + cls },
    h('thead', {}, h('tr', {}, heads.map(([label, kind]) => h('th', { scope: 'col', class: kind ?? null }, label)))),
    h('tbody', {}, rows.map(row => h('tr', { class: row.cls ?? null },
      (row.cells ?? row).map((cell, index) => h('td', { 'data-label': heads[index][0], class: heads[index][1] ?? null }, cell))))))
}

// График под ширину контейнера: перерисовывается, когда меняется размер.
function plot(label, height, build) {
  const box = h('div', { class: 'dv-plot', style: { height: height + 'px' } })
  let last = 0
  new ResizeObserver(() => {
    const width = Math.round(box.getBoundingClientRect().width)
    if (width < 120 || width === last) return
    last = width
    const svg = h('svg', { class: 'dv-svg', width, height, viewBox: '0 0 ' + width + ' ' + height, role: 'img', 'aria-label': label })
    build(svg, width, height)
    box.replaceChildren(svg)
  }).observe(box)
  return box
}

function niceTicks(max, count = 5) {
  const raw = max / count
  const power = 10 ** Math.floor(Math.log10(raw))
  const step = [1, 2, 2.5, 5, 10].map(m => m * power).find(candidate => candidate >= raw)
  const ticks = []
  for (let tick = 0; tick <= max + step * 0.999; tick += step) ticks.push(Math.round(tick * 1e6) / 1e6)
  return ticks
}

// Столбики по годам. items: { year, value, title, tone }. У выделенных лет tone равен 'now' или 'contrast'.
function columns({ label, items, height = 200, digits = 0, reference }) {
  return plot(label, height, (svg, width) => {
    const pad = { left: 36, right: 6, top: 20, bottom: 22 }
    const top = Math.max(...items.map(item => item.value), reference?.value ?? 0)
    const ticks = niceTicks(top)
    const max = ticks.at(-1)
    const slot = (width - pad.left - pad.right) / items.length
    const bar = Math.max(2, Math.min(24, slot - 2))
    const base = height - pad.bottom
    const y = value => pad.top + (1 - value / max) * (base - pad.top)
    const center = index => pad.left + slot * (index + 0.5)
    const step = ticks[1] - ticks[0]
    const tickDigits = Number.isInteger(step) ? 0 : Number.isInteger(step * 10) ? 1 : 2
    for (const tick of ticks) {
      svg.append(
        h('line', { class: 'dv-grid', x1: pad.left, x2: width - pad.right, y1: y(tick), y2: y(tick) }),
        h('text', { class: 'dv-tick', x: pad.left - 6, y: y(tick) + 4, 'text-anchor': 'end' }, comma(tick, tickDigits)))
    }
    const marked = items.map((item, index) => item.tone ? index : -1).filter(index => index >= 0)
    items.forEach((item, index) => {
      const x = center(index) - bar / 2
      const tall = base - y(item.value)
      const r = Math.min(3, bar / 2, tall)
      const d = 'M' + x + ' ' + base + 'V' + (y(item.value) + r) + 'q0 ' + -r + ' ' + r + ' ' + -r + 'h' + (bar - 2 * r) +
        'q' + r + ' 0 ' + r + ' ' + r + 'V' + base + 'z'
      const group = h('g', { class: 'dv-col' + (item.tone ? ' is-' + item.tone : '') },
        h('rect', { class: 'dv-hit', x: pad.left + slot * index, y: pad.top, width: slot, height: base - pad.top }),
        h('path', { d }))
      group.append(hint(item.title))
      svg.append(group)
      const far = marked.every(other => Math.abs(other - index) * slot > 50)
      if (item.tone || (item.year % (slot < 9 ? 10 : 5) === 0 && far)) {
        svg.append(h('text', { class: 'dv-tick' + (item.tone ? ' is-strong' : ''), x: center(index), y: height - 6,
          'text-anchor': index === items.length - 1 ? 'end' : 'middle', dx: index === items.length - 1 ? bar / 2 : 0 }, item.year))
      }
    })
    if (reference) {
      // Опорная линия подписана в легенде под графиком: внутри поля подпись легла бы на столбики.
      const line = h('line', { class: 'dv-ref', x1: pad.left, x2: width - pad.right, y1: y(reference.value), y2: y(reference.value) })
      line.append(hint(reference.label))
      svg.append(line)
    }
    // Число подписано только у выделенных лет. Остальные значения есть в подсказке и в таблице.
    for (const index of marked) {
      const item = items[index]
      const last = index === items.length - 1
      svg.append(h('text', { class: 'dv-value', x: center(index) + (last ? bar / 2 : 0), y: y(item.value) - 5,
        'text-anchor': last ? 'end' : 'middle' }, comma(item.value, digits)))
    }
  })
}

const dayOfYear = iso => {
  const [, m, d] = iso.split('-').map(Number)
  return (Date.UTC(2001, m - 1, d) - Date.UTC(2001, 0, 1)) / 864e5
}

// Сезонный ход NDVI: все годы серым, выделены год события и год с самым низким августом.
function seasonLines({ label, byYear, now, contrast }) {
  return plot(label, 240, (svg, width, height) => {
    const pad = { left: 34, right: 44, top: 12, bottom: 22 }
    const from = dayOfYear('2001-04-20')
    const to = dayOfYear('2001-09-30')
    const x = day => pad.left + (day - from) / (to - from) * (width - pad.left - pad.right)
    const y = value => pad.top + (1 - value / 0.9) * (height - pad.top - pad.bottom)
    for (const tick of [0, 0.2, 0.4, 0.6, 0.8]) {
      svg.append(
        h('line', { class: 'dv-grid', x1: pad.left, x2: width - pad.right, y1: y(tick), y2: y(tick) }),
        h('text', { class: 'dv-tick', x: pad.left - 6, y: y(tick) + 4, 'text-anchor': 'end' }, comma(tick, 1)))
    }
    const names = ['Май', 'Июнь', 'Июль', 'Август', 'Сентябрь']
    names.forEach((name, index) => {
      const start = dayOfYear('2001-' + String(index + 5).padStart(2, '0') + '-01')
      const end = index === 4 ? to : dayOfYear('2001-' + String(index + 6).padStart(2, '0') + '-01')
      svg.append(
        h('line', { class: 'dv-grid', x1: x(start), x2: x(start), y1: pad.top, y2: height - pad.bottom }),
        h('text', { class: 'dv-tick', x: (x(start) + x(end)) / 2, y: height - 6, 'text-anchor': 'middle' }, width < 430 ? name.slice(0, 3) : name))
    })
    const path = rows => rows.map((row, index) => (index ? 'L' : 'M') + x(dayOfYear(row.date)).toFixed(1) + ' ' + y(row.ndvi).toFixed(1)).join('')
    for (const [year, rows] of byYear) {
      if (year !== now && year !== contrast) svg.append(h('path', { class: 'dv-line', d: path(rows) }))
    }
    for (const [year, tone] of [[contrast, 'contrast'], [now, 'now']]) {
      const rows = byYear.get(year)
      if (!rows) continue
      svg.append(h('path', { class: 'dv-line is-' + tone, d: path(rows) }))
      for (const row of rows) {
        const dot = h('circle', { class: 'dv-dot is-' + tone, cx: x(dayOfYear(row.date)), cy: y(row.ndvi), r: 3.2 })
        dot.append(hint(date(row.date, { year: true }) + ': NDVI ' + comma(row.ndvi, 3)))
        svg.append(dot)
      }
      const end = rows.at(-1)
      svg.append(h('text', { class: 'dv-value', x: x(dayOfYear(end.date)) + 8, y: y(end.ndvi) + 4 }, year))
    }
  })
}

function legend(...items) {
  return h('p', { class: 'dv-legend' }, items.filter(Boolean).map(([cls, text]) => h('span', {}, h('i', { class: 'dv-key ' + cls }), text)))
}

function stat(label, value, note) {
  return h('div', { class: 'dv-stat' }, h('span', { class: 'dv-stat-label' }, label), h('strong', {}, value), h('span', { class: 'fine' }, note))
}

const says = {
  yes: ['подтверждает засуху', 'pay'],
  partly: ['частично', 'wait'],
  no: ['не подтверждает', 'no'],
}
const groups = [
  { ids: ['hydromet', 'era5', 'spei', 'stations', 'weather'], key: 'event', title: 'Почвенная засуха в районе', about: 'показателей указывают на засуху' },
  { ids: ['modis', 'satellite'], key: 'damage', title: 'Гибель посевов', about: 'спутниковых рядов подтверждают гибель посевов' },
]

function verdictCard(monitoring, system) {
  const { scene, vegetation, votes, year } = monitoring
  const sourcesWord = ['источник', 'источника', 'источников']
  const vote = item => {
    const [text, tone] = says[item.says] ?? [item.says, 'mute']
    return h('li', { class: 'dv-vote tone-' + tone },
      h('span', { class: 'dv-says' }, icon(item.says), text),
      h('strong', {}, item.label ?? system(item.source)),
      h('p', {}, item.text))
  }
  const grouped = groups.map(group => ({ ...group, votes: votes.filter(item => group.ids.includes(item.source)), count: monitoring[group.key] }))
  const rest = votes.filter(item => !groups.some(group => group.ids.includes(item.source)))
  const summary = [
    'С ' + date(scene.from) + ' по ' + date(scene.to) + ' индекс NDVI по Sentinel-2 изменился на ' +
      signed(scene.change) + '. Годом раньше за тот же период изменение составило ' + signed(scene.lastChange) + '.',
    'По MODIS средний индекс за август ' + year + ' года составил ' + comma(vegetation.august, 3) +
      ' при многолетнем среднем ' + comma(vegetation.normalAugust, 3) + ' (' + signed(vegetation.z, 2) + ' σ).',
    'В ' + vegetation.yearsWithDeeperDrop + ' из ' + vegetation.changeYears + ' прошлых сезонов спад был сильнее. ' +
      'На индекс влияют созревание зерновых и смена культуры.',
  ]
  return h('section', { class: 'dv-hero tone-' + (monitoring.verdict === 'mixed' ? 'wait' : monitoring.verdict === 'signal' ? 'pay' : 'mute') },
    h('p', { class: 'dv-eyebrow' }, 'Дистанционный мониторинг сезона ' + year + ', ' + votes.length + ' ' + plural(votes.length, sourcesWord)),
    h('h1', {}, 'Почвенная засуха в районе с ' + date(monitoring.hydromet.from)),
    h('p', { class: 'dv-hero-lead' }, 'УГМС зафиксировало дефицит влаги в пахотном слое. На снимках видны сразу несколько полей. ' +
      'Для выплаты по учебному полису комиссия должна установить, где и когда погибли посевы.'),
    h('div', { class: 'dv-questions' }, grouped.map(group => h('section', { class: 'dv-question is-' + group.key },
      h('h2', {}, group.title),
      h('p', { class: 'dv-answer' }, h('strong', {}, group.count.confirmed + ' из ' + group.count.of),
        h('span', {}, group.about)),
      h('ul', { class: 'dv-votes' }, group.votes.map(vote))))),
    rest.length ? h('ul', { class: 'dv-votes' }, rest.map(vote)) : null,
    h('p', { class: 'dv-moral' }, summary.join(' ')))
}

const rainKinds = { reanalysis: 'реанализ', 'gauge-grid': 'анализ по осадкомерам', station: 'метеостанция' }
// Шкала календаря дождей: границы ступеней в миллиметрах за сутки.
const rainSteps = [1, 5, 15]
const seasonDays = year => [[6, 30], [7, 31]].flatMap(([month, length]) => Array.from({ length }, (_, index) =>
  year + '-' + String(month).padStart(2, '0') + '-' + String(index + 1).padStart(2, '0')))

function rainCalendar(rain, hydromet, year) {
  const days = seasonDays(year)
  const cols = { gridTemplateColumns: 'repeat(' + days.length + ', minmax(0, 1fr))' }
  const dry = iso => iso >= hydromet.from && iso <= hydromet.verifiedThrough
  const row = (name, cells, label) => h('div', { class: 'dv-cal-row', role: label ? 'img' : null, 'aria-label': label ?? null, 'aria-hidden': label ? null : 'true' },
    h('span', { class: 'dv-cal-name' }, name), h('div', { class: 'dv-cal-days', style: cols }, cells))
  const rows = rain.sources.filter(source => source.strip).map(source => {
    const wet = source.strip.filter(value => value !== null && value >= rainSteps[1]).length
    const gaps = source.strip.filter(value => value === null).length
    return row(source.name, days.map((iso, index) => {
      const value = source.strip[index]
      const step = value === null ? 'is-none' : 'is-step' + rainSteps.filter(limit => value >= limit).length
      return h('i', { class: 'dv-cal-day ' + step + (dry(iso) ? ' is-drought' : '') + (iso.endsWith('-01') ? ' is-first' : ''),
        title: source.name + ', ' + date(iso) + ': ' + (value === null ? 'нет данных' : comma(value, 1) + ' мм') })
    }), source.name + ', дней с осадками от ' + rainSteps[1] + ' мм: ' + wet + (gaps ? ', суток без данных: ' + gaps : ''))
  })
  const ticks = row('', days.map(iso => h('span', { class: 'dv-cal-tick' }, [1, 10, 20].includes(Number(iso.slice(8))) ? Number(iso.slice(8)) : null)))
  const months = h('div', { class: 'dv-cal-row', 'aria-hidden': 'true' }, h('span', { class: 'dv-cal-name' }),
    h('div', { class: 'dv-cal-months' }, h('span', { style: { flex: 30 } }, 'Июнь'), h('span', { style: { flex: 31 } }, 'Июль')))
  return h('div', { class: 'dv-cal' }, rows, ticks, months)
}

// Дата из учебной заявки служит начальной точкой. Просмотр другой даты не меняет договор.
function rainByDate(monitoring, client, card) {
  const { year, scene, hydromet, rainAtDate } = monitoring
  const events = [
    [hydromet.from, 'Начало засухи'],
    [scene.from, 'Снимок Sentinel-2'],
    [rainAtDate.date, 'Учебная заявка'],
    [card.emergency_order_date, 'Режим ЧС'],
    [scene.to, 'Снимок Sentinel-2'],
    [card.cancellation_order_date, 'Отмена ЧС'],
  ]
  const output = h('div', { class: 'rain-output', 'aria-live': 'polite' })
  const picker = h('input', { type: 'date', min: year + '-05-01', max: year + '-09-30', value: rainAtDate.date,
    'aria-label': 'Дата осадков', onchange: event => selectDay(event.target.value) })
  const buttons = events.map(([iso, label]) => h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => selectDay(iso) },
    h('small', {}, label), date(iso)))
  const mm = value => value === null ? 'Нет данных' : value.toLocaleString('ru-RU', { maximumFractionDigits: 2 }) + ' мм'
  function render(day) {
    const stations = day.rows.filter(row => row.kind === 'station' && row.mm !== null).sort((a, b) => a.distanceKm - b.distanceKm)
    const nearest = stations[0]
    const title = !day.reporting ? 'Нет показаний станций' : day.wet
      ? 'Осадки на ' + day.wet + ' из ' + day.reporting + ' станций'
      : 'На станциях осадков не было'
    const note = nearest ? 'Ближайшая станция с данными, ' + nearest.name.replace(/^Метеостанция /, '') +
      ', находится в ' + number(nearest.distanceKm, 1) + ' км от участка. За сутки там выпало ' + mm(nearest.mm) + '.' : ''
    fill(output,
      h('div', { class: 'rain-fact' }, h('strong', {}, date(day.date) + ' · ' + title), h('p', {}, note)),
      table([['Источник'], ['За сутки'], ['За 7 дней, ' + span(day.from, day.date)], [date(day.previous, { year: true })]],
        day.rows.map(row => [
          row.kind === 'station' ? row.name.replace(/^Метеостанция /, '') + ' · ' + number(row.distanceKm, 1) + ' км' : row.name,
          h('strong', { class: row.mm > 0 ? 'rain-wet' : null }, mm(row.mm)),
          row.missing ? 'Нет данных за ' + row.missing + ' ' + plural(row.missing, daysWord) : mm(row.weekMm),
          mm(row.previousMm),
        ]), 'rain-days'),
      h('p', { class: 'fine' }, 'В первых трёх строках приведены оценки по сетке. Ни одна станция не стоит на самом поле. ' +
        'Сумма за неделю включает выбранный день. При пропуске хотя бы за сутки сумма не рассчитывается.'))
  }
  let request = 0
  async function selectDay(iso) {
    const turn = ++request
    picker.value = iso
    buttons.forEach((button, i) => button.setAttribute('aria-pressed', String(events[i][0] === iso)))
    if (!iso || !picker.validity.valid) {
      fill(output, 'Выберите дату с 1 мая по 30 сентября ' + year + ' года.')
      return
    }
    if (iso === rainAtDate.date) return render(rainAtDate)
    fill(output, 'Загрузка показаний за ' + date(iso))
    try {
      const result = await client.get('/api/monitoring/' + year + '?date=' + encodeURIComponent(iso))
      if (turn === request) render(result.rainAtDate)
    } catch (error) {
      if (turn === request) fill(output, error.message)
    }
  }
  selectDay(rainAtDate.date)
  return h('section', { class: 'card dv-card rain-by-date' },
    h('div', { class: 'rain-pick' }, h('h2', {}, 'Осадки по датам'), picker),
    h('div', { class: 'rain-events' }, buttons), output)
}

function rainCard(monitoring) {
  const { weather, hydromet, rain, year } = monitoring
  const { season } = weather
  const base = weather.baselineYears.join('–')
  const inDrought = season.rainDays.filter(day => day.date >= hydromet.from && day.date <= hydromet.verifiedThrough)
  const kind = source => (rainKinds[source.kind] ?? source.kind) + (source.distanceKm ? ', ' + comma(source.distanceKm, 1) + ' км до участка' : ', в точке участка')
  const amount = month => month.mm === null
    ? h('span', { class: 'fine' }, 'нет данных, пропущено суток: ' + month.missing)
    : [comma(month.mm, 1) + ' мм', month.missing ? h('span', { class: 'fine' }, ' пропущено суток: ' + month.missing) : null]
  const share = (month, dry) => month.share === null
    ? h('span', { class: 'fine' }, 'нормы нет, полных лет ' + month.normYears)
    : [h('span', { title: 'Норма ' + comma(month.norm, 1) + ' мм, ' + month.rank + '-е место из ' + month.rankOf + ', считая от самого сухого' }, month.share + ' %'),
      dry ? h('span', { class: 'tag tone-wait dv-dry' }, 'суше 70 % нормы') : null]
  const here = rain.sources.filter(source => !source.distanceKm && source.june.mm !== null).sort((a, b) => a.june.mm - b.june.mm)
  const stations = rain.sources.filter(source => source.kind === 'station').sort((a, b) => a.distanceKm - b.distanceKm)
  const rows = [...weather.baseline, season]
  const precipitation = columns({
    label: 'Осадки июня–июля по годам, ' + rows[0].year + '–' + year + ', миллиметры',
    items: rows.map(row => ({ year: row.year, value: row.precipitationMm, tone: row.year === year ? 'now' : null,
      title: row.year + ': ' + comma(row.precipitationMm, 1) + ' мм за июнь–июль' })),
    digits: 1, reference: { value: weather.normalPrecipitation, label: 'среднее за ' + base + ': ' + comma(weather.normalPrecipitation, 1) + ' мм' },
  })
  const hot = columns({
    label: 'Жаркие дни июня–июля по годам, ' + rows[0].year + '–' + year,
    items: rows.map(row => ({ year: row.year, value: row.hotDays, tone: row.year === year ? 'now' : null,
      title: row.year + ': ' + row.hotDays + ' ' + plural(row.hotDays, daysWord) + ' с максимумом выше 25 °C' })),
    height: 160, reference: { value: weather.hotDaysMaxBefore, label: 'прежний максимум: ' + weather.hotDaysMaxBefore },
  })
  return h('section', { class: 'card dv-card' },
    h('h2', {}, 'Дожди в сезоне ' + year),
    h('p', { class: 'lead' }, 'Дефицит осадков зависит от ряда и месяца. Июнь суше 70 % нормы в ' + rain.dryJune + ' из ' + rain.judged + ' рядов с нормой, ' +
      (rain.dryJuly === 0 ? 'в июле все ' + rain.judgedJuly + ' рядов с нормой выше порога.' : 'июль в ' + rain.dryJuly + ' из ' + rain.judgedJuly + '.') +
      ' Сумма за июнь и июль по MERRA-2 составляет ' + comma(season.precipitationMm, 1) + ' мм, это ' + weather.precipitationShare + ' % среднего. ' +
      'Такая сумма скрывает сухой июнь: ' + season.longestDrySpell + ' ' + plural(season.longestDrySpell, daysWord) + ' подряд без осадков больше 5 мм.'),
    h('h3', {}, 'Осадки июня и июля по ' + rain.sources.length + ' рядам'),
    h('div', { class: 'dv-scroll' }, table(
      [['Источник'], ['Тип и расстояние'], ['Июнь'], ['Июнь, доля нормы 1991–2020'], ['Июль'], ['Июль, доля нормы 1991–2020']],
      rain.sources.map(source => [h('strong', {}, source.name), kind(source), amount(source.june), share(source.june, source.dryJune),
        amount(source.july), share(source.july, source.dryJuly)]), 'dv-rain-table')),
    here.length > 1 ? h('p', { class: 'fine' }, 'Даже в точке участка ряды дают за июнь от ' + comma(here[0].june.mm, 1) + ' мм (' + here[0].name + ') до ' +
      comma(here.at(-1).june.mm, 1) + ' мм (' + here.at(-1).name + ').' + (stations.length ? ' Ближайшая метеостанция с данными за ' + year + ' год стоит в ' +
        comma(stations[0].distanceKm, 1) + ' км от участка (' + stations[0].name.replace(/^Метеостанция\s+/, '') + ').' : '') +
      ' У коротких рядов полных лет за 1991–2020 не хватает, поэтому нормы и вывода по ним нет.') : null,
    h('h3', {}, 'Календарь дождей за июнь и июль ' + year + ' по дням'),
    rainCalendar(rain, hydromet, year),
    legend(['is-step0', 'меньше ' + rainSteps[0] + ' мм'], ['is-step1', rainSteps[0] + '–' + rainSteps[1] + ' мм'], ['is-step2', rainSteps[1] + '–' + rainSteps[2] + ' мм'],
      ['is-step3', 'от ' + rainSteps[2] + ' мм за сутки'], ['is-none', 'нет данных'], ['is-drought', 'почвенная засуха по УГМС, ' + span(hydromet.from, hydromet.verifiedThrough)]),
    h('p', { class: 'dv-caveat' }, 'Реанализы MERRA-2 и ERA5 рассчитаны по ячейке сетки, NOAA CPC построен по наземным осадкомерам, станции стоят в десятках километров от участка. ' +
      'Ни один ряд не измеряет осадки на поле. Обь-Иртышское УГМС по наблюдениям станций фиксирует явление «' + hydromet.hazard.toLowerCase() + '» в районе с ' +
      date(hydromet.from) + '.'),
    h('h3', {}, 'Многолетний фон по MERRA-2, ' + base),
    h('div', { class: 'dv-split' },
      h('div', { class: 'dv-stack' },
        h('div', { class: 'dv-stats' },
          stat('Осадки, июнь–июль', comma(season.precipitationMm, 1) + ' мм', weather.precipitationShare + ' % среднего (' + comma(weather.normalPrecipitation, 1) + ' мм)'),
          stat('Жарких дней, выше 25 °C', String(season.hotDays), 'прежний максимум ' + weather.hotDaysMaxBefore + ' за ' + base),
          stat('ГТК Селянинова', comma(season.htc, 2), '10 × осадки / сумма температур за дни теплее 10 °C'),
          stat('Влажность верхнего слоя почвы', comma(season.soilWetness, 3), weather.soilRank + '-е место из ' + weather.soilRankOf + ', считая от самого сухого года')),
        h('p', { class: 'fine' }, 'Дней с осадками больше 5 мм было ' + season.rainDays.length + ', из них ' + inDrought.length + ' внутри периода засухи по УГМС. ' +
          'Самый длинный отрезок без таких осадков длился ' + season.longestDrySpell + ' ' + plural(season.longestDrySpell, daysWord) + '. ' +
          (weather.signals.heat ? 'Жарких дней больше, чем в любом прежнем сезоне ряда.' : 'Жарких дней не больше прежнего максимума.')),
        h('details', { class: 'dv-details' },
          h('summary', {}, 'Таблица по годам, ' + rows.length + ' ' + plural(rows.length, ['сезон', 'сезона', 'сезонов'])),
          h('div', { class: 'dv-scroll is-tall' }, table(
            [['Год'], ['Осадки, мм', 'num'], ['Жарких дней', 'num'], ['ГТК', 'num'], ['Влажность почвы', 'num'], ['Дней с осадками больше 5 мм', 'num'], ['Без таких осадков, дней подряд', 'num']],
            [...rows].reverse().map(row => ({ cls: row.year === year ? 'is-case' : null, cells: [row.year, comma(row.precipitationMm, 1), row.hotDays,
              comma(row.htc, 2), comma(row.soilWetness, 3), row.rainDays.length, row.longestDrySpell] })), 'is-plain')))),
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Осадки июня–июля по годам, мм'), precipitation,
        legend(['is-now', year + ' год'], ['is-rest', 'прежние годы'], ['is-ref', 'среднее за ' + base + ': ' + comma(weather.normalPrecipitation, 1) + ' мм']),
        h('h3', {}, 'Жаркие дни июня–июля по годам, максимум выше 25 °C'), hot,
        legend(['is-now', year + ' год'], ['is-rest', 'прежние годы'], ['is-ref', 'прежний максимум: ' + weather.hotDaysMaxBefore + ' ' + plural(weather.hotDaysMaxBefore, daysWord)]))))
}

const monthNames = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь']
// Округление как в сервисе: 0,045 показывается как 0,05, а не 0,04.
const rounded = (value, digits) => Math.round(value * 10 ** digits) / 10 ** digits
const speiText = value => signed(rounded(value, 2), 2)
const speiLevels = { severe: 'сильная засуха', moderate: 'умеренная засуха', none: 'засухи нет' }
// Пороги шкалы индекса: умеренная засуха от −1, сильная от −1,5.
const speiLimits = [[-1, 'умеренная засуха'], [-1.5, 'сильная засуха']]

function speiChart(months) {
  return plot('Индекс засухи SPEI по месяцам: ' + months.map(row => monthNames[Number(row.month.slice(5)) - 1] + ' ' + speiText(row.spei1)).join(', '), 220, (svg, width, height) => {
    const pad = { left: 36, right: 8, top: 14, bottom: 24 }
    const reach = Math.max(2, Math.ceil(Math.max(...months.flatMap(row => [Math.abs(row.spei1), Math.abs(row.spei3)])) * 2) / 2)
    const y = value => pad.top + (reach - value) / (2 * reach) * (height - pad.top - pad.bottom)
    const slot = (width - pad.left - pad.right) / months.length
    const bar = Math.min(24, slot / 4)
    for (let tick = -reach; tick <= reach; tick += 1) {
      svg.append(
        h('line', { class: 'dv-grid' + (tick === 0 ? ' is-zero' : ''), x1: pad.left, x2: width - pad.right, y1: y(tick), y2: y(tick) }),
        h('text', { class: 'dv-tick', x: pad.left - 6, y: y(tick) + 4, 'text-anchor': 'end' }, signed(tick, 0)))
    }
    for (const [limit, name] of speiLimits) {
      const line = h('line', { class: 'dv-ref', x1: pad.left, x2: width - pad.right, y1: y(limit), y2: y(limit) })
      line.append(hint(name + ': от ' + comma(limit, 1) + ' и ниже'))
      svg.append(line)
    }
    months.forEach((row, index) => {
      const center = pad.left + slot * (index + 0.5)
      const name = monthNames[Number(row.month.slice(5)) - 1]
      for (const [key, tone, shift, text] of [['spei1', 'is-one', -bar / 2 - 1, 'за один месяц'], ['spei3', 'is-three', bar / 2 + 1, 'за три месяца']]) {
        const value = row[key]
        const top = Math.min(y(value), y(0))
        const mark = h('rect', { class: 'dv-spei ' + tone, x: center + shift - bar / 2, y: top, width: bar, height: Math.max(1, Math.abs(y(value) - y(0))), rx: Math.min(3, bar / 2) })
        mark.append(hint(name + ', SPEI ' + text + ': ' + speiText(value)))
        svg.append(mark)
      }
      svg.append(
        h('text', { class: 'dv-value', x: center - bar / 2 - 1, y: row.spei1 < 0 ? y(row.spei1) + 14 : y(row.spei1) - 5, 'text-anchor': 'middle' }, speiText(row.spei1)),
        h('text', { class: 'dv-tick', x: center, y: height - 6, 'text-anchor': 'middle' }, name))
    })
  })
}

function soilCard(monitoring, system) {
  const { soil, rain, year } = monitoring
  const { spei } = rain
  const place = (month, name) => month.rank === 1
    ? 'самый сухой ' + name + ' за ' + month.rankOf + ' ' + plural(month.rankOf, yearsWord)
    : month.rank + '-е место из ' + month.rankOf + ', считая от самого сухого'
  const cell = spei.cell
  return h('section', { class: 'card dv-card' },
    h('h2', {}, 'Почва и индекс засухи'),
    h('p', { class: 'lead' }, 'Влажность верхнего слоя почвы в июне ' + year + ' составила ' + comma(soil.june.value, 3) + ' при среднем ' + comma(soil.june.normal, 3) + ', это ' +
      place(soil.june, 'июнь') + '. ' + (spei.june === null ? 'Индекса засухи за июнь нет.'
        : 'Индекс засухи SPEI за июнь равен ' + speiText(spei.june) + ' (' + (speiLevels[spei.level] ?? spei.level) + ').')),
    h('div', { class: 'dv-split' },
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Влажность верхнего слоя почвы'),
        h('div', { class: 'dv-stats' },
          stat('Июнь ' + year, comma(soil.june.value, 3), 'среднее ' + comma(soil.june.normal, 3) + '; ' + place(soil.june, 'июнь')),
          stat('Июль ' + year, comma(soil.july.value, 3), 'среднее ' + comma(soil.july.normal, 3) + '; ' + place(soil.july, 'июль'))),
        h('p', { class: 'fine' }, 'Источник: ' + system('era5') + '. Значение сравнивается со всеми прежними годами ряда. ' +
          (soil.dry ? 'По правилу сервиса почва в июне сухая.' : 'По правилу сервиса почва в июне не сухая.'))),
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Индекс засухи SPEI по месяцам ' + year + ' года'),
        speiChart(spei.months),
        legend(['is-one', 'за один месяц'], ['is-three', 'за три месяца'], ['is-ref', 'пороги: ' + speiLimits.map(([limit, name]) => name + ' от ' + comma(limit, 1)).join(', ')]),
        h('p', { class: 'fine' }, 'Источник: ' + system('spei') + (cell ? '. Ячейка ' + comma(cell.size_deg, 0) + '° с центром ' + comma(cell.center_lat, 1) + '° с. ш., ' +
          comma(cell.center_lon, 1) + '° в. д.' : '.')))),
    h('p', { class: 'dv-caveat' }, 'Оба ряда рассчитаны моделью по ячейке сетки, а не измерены на поле. Они описывают засуху как явление в районе и не содержат данных об ущербе на застрахованном участке.'))
}

const actKinds = {
  drought_in_title: 'засуха в названии',
  agri_emergency: 'ЧС и сельское хозяйство',
  emergency_regime: 'режим ЧС без причины в названии',
}
// Регионы рядом с Омской областью. Их акты за июль — сентябрь показаны отдельным списком.
const nearRegions = ['Новосибирская область', 'Тюменская область', 'Томская область', 'Алтайский край']

function neighboursCard(neighbours, year) {
  const { acts, events } = neighbours
  const day = iso => iso.split('-').reverse().join('.')
  const clean = text => String(text).replace(/\s+/g, ' ').trim()
  const region = item => item.region.replace(' - ', ' — ')
  const tally = key => {
    const map = new Map()
    for (const item of acts.items) map.set(key(item), (map.get(key(item)) ?? 0) + 1)
    return [...map].sort((a, b) => b[1] - a[1])
  }
  const regions = tally(region)
  const kinds = tally(item => item.category)
  const top = regions.slice(0, 6)
  const tail = regions.slice(top.length)
  const bars = list => {
    const max = Math.max(...list.map(([, count]) => count), 1)
    return h('ul', { class: 'dv-bars' }, list.map(([name, count]) => h('li', {},
      h('span', {}, name), h('i', { style: { width: count / max * 100 + '%' } }), h('b', {}, count))))
  }
  const link = item => h('a', { href: item.url, target: '_blank', rel: 'noopener', title: clean(item.name) }, clean(item.name))
  const near = acts.items.filter(item => nearRegions.includes(item.region) && item.documentDate >= year + '-07-01' && item.documentDate <= year + '-09-30')
    .sort((a, b) => a.documentDate.localeCompare(b.documentDate))
  const inFrame = events.events_bbox_omsk ?? []
  const when = item => item.geometry?.[0]?.date?.slice(0, 10) ?? item.closed?.slice(0, 10)
  return h('section', { class: 'card dv-card' },
    h('h2', {}, 'Соседние регионы и природные события, ' + year),
    h('p', { class: 'lead' }, 'На портале правовой информации ' + plural(acts.items.length, ['найден', 'найдено', 'найдено']) + ' ' + acts.items.length + ' ' + plural(acts.items.length, ['акт', 'акта', 'актов']) + ' ' + year +
      ' года о ЧС в других регионах и на федеральном уровне. На регионы рядом с Омской областью за июль — сентябрь приходится ' + near.length + ' ' +
      plural(near.length, ['акт', 'акта', 'актов']) + '.'),
    h('div', { class: 'dv-split' },
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Акты по регионам'),
        bars(top),
        tail.length ? h('p', { class: 'fine' }, 'Ещё ' + tail.length + ' ' + plural(tail.length, ['регион', 'региона', 'регионов']) + ': ' +
          tail.reduce((sum, [, count]) => sum + count, 0) + ' ' + plural(tail.reduce((sum, [, count]) => sum + count, 0), ['акт', 'акта', 'актов']) + '.') : null,
        h('h3', {}, 'Акты по виду'),
        bars(kinds.map(([code, count]) => [actKinds[code] ?? code, count]))),
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Рядом с Омской областью, июль — сентябрь ' + year),
        near.length ? h('ul', { class: 'dv-near' }, near.map(item => h('li', {},
          h('strong', {}, region(item) + ', № ' + item.number + ' от ' + day(item.documentDate)),
          link(item),
          h('span', { class: 'tag tone-mute' }, actKinds[item.category] ?? item.category))))
          : h('p', { class: 'fine' }, 'Таких актов в выборке нет.'),
        h('p', { class: 'fine' }, 'Отбор: ' + nearRegions.join(', ') + '.'))),
    h('details', { class: 'dv-details' },
      h('summary', {}, 'Все акты, ' + acts.items.length),
      h('div', { class: 'dv-scroll is-tall' }, table([['Дата', 'dv-nowrap'], ['Регион'], ['Номер', 'dv-nowrap'], ['Название и ссылка на публикацию'], ['Вид']],
        [...acts.items].sort((a, b) => b.documentDate.localeCompare(a.documentDate)).map(item => ({ cls: near.includes(item) ? 'is-case' : null,
          cells: [day(item.documentDate), region(item), '№ ' + item.number, link(item), actKinds[item.category] ?? item.category] })), 'is-plain'))),
    h('p', { class: 'dv-caveat' }, acts.source + '. Просмотрено названий ' + year + ' года: ' + acts.scanned_2026.toLocaleString('ru-RU') + '. ' + acts.note),
    h('h3', {}, 'Каталог природных событий NASA EONET'),
    h('p', {}, 'В рамке области в выгрузке ' + inFrame.length + ' ' + plural(inFrame.length, ['событие', 'события', 'событий']) + (inFrame.length ? ': ' : '.'),
      inFrame.map((item, index) => [index ? '; ' : '', h('a', { href: item.link, target: '_blank', rel: 'noopener' }, item.title), when(item) ? ' (' + date(when(item), { year: true }) + ')' : '']),
      inFrame.length ? '.' : ''),
    h('p', { class: 'dv-caveat' }, events.source + '. ' + events.note))
}

function vegetationCard(vegetation, monitoring) {
  const check = monitoring.vegetation
  const year = monitoring.year
  // Отбор как в сервисе: без снега и облаков. Значение августа считается как среднее композитов месяца.
  const good = vegetation.rows.filter(row => row.ndvi !== null && row.reliability <= 1)
  const byYear = new Map()
  for (const row of good) {
    const key = Number(row.date.slice(0, 4))
    if (!byYear.has(key)) byYear.set(key, [])
    byYear.get(key).push(row)
  }
  const august = [...byYear].map(([key, rows]) => {
    const values = rows.filter(row => row.date.slice(5, 7) === '08').map(row => row.ndvi)
    return { year: key, value: values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null }
  }).filter(item => item.value !== null)
  const lowest = august.reduce((min, item) => item.value < min.value ? item : min)
  const contrast = lowest.year === year ? null : lowest.year
  const dropped = vegetation.rows.length - good.length
  const [lat, lon] = vegetation.point
  return h('section', { class: 'card dv-card' },
    h('h2', {}, 'Растительность за ' + byYear.size + ' ' + plural(byYear.size, yearsWord)),
    h('p', { class: 'lead' }, 'В августе ' + year + ' NDVI составил ' + comma(check.august, 3) + ' при среднем ' + comma(check.normalAugust, 3) + ' за ' +
      check.baselineYears.join('–') + ' годы, ' + (check.anomaly ? 'это аномально низкое значение' : 'аномалии нет') + '. ' +
      (contrast ? 'Самый низкий август ряда был в ' + contrast + ' году, NDVI ' + comma(lowest.value, 3) + '.' : 'Это самый низкий август ряда.')),
    h('div', { class: 'dv-split' },
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Сезонный ход NDVI, каждый год отдельной линией'),
        seasonLines({ label: 'Сезонный ход NDVI по годам, выделены ' + year + (contrast ? ' и ' + contrast : ''), byYear, now: year, contrast }),
        legend(['is-now', year], contrast ? ['is-contrast', contrast + ', самый низкий август'] : null, ['is-rest', 'остальные годы'])),
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Средний NDVI августа по годам'),
        columns({ label: 'Средний NDVI августа по годам', height: 240, digits: 3,
          items: august.map(item => ({ year: item.year, value: item.value, tone: item.year === year ? 'now' : item.year === contrast ? 'contrast' : null,
            title: item.year + ': NDVI августа ' + comma(item.value, 3) })),
          reference: { value: check.normalAugust, label: 'среднее за ' + check.baselineYears.join('–') + ': ' + comma(check.normalAugust, 3) } }),
        legend(['is-now', year], contrast ? ['is-contrast', contrast] : null, ['is-rest', 'остальные годы'],
          ['is-ref', 'среднее за ' + check.baselineYears.join('–') + ': ' + comma(check.normalAugust, 3)]))),
    h('p', { class: 'dv-caveat' }, vegetation.source + '. Точка ' + comma(lat, 4) + '° с. ш., ' + comma(lon, 4) + '° в. д. ' + vegetation.note +
      (dropped ? ' В графики не вошли ' + dropped + ' ' + plural(dropped, ['композит', 'композита', 'композитов']) + ' со снегом или облаками.' : '') +
      ' Один пиксель описывает точку участка, а не застрахованное поле.'))
}

function hazardsCard(hazards, monitoring) {
  const { hydromet, year } = monitoring
  const title = id => hazards.kinds.find(kind => kind.id === id)?.title ?? id
  const describe = event => span(event.from, event.to) + ' (' + event.days + ' ' + plural(event.days, daysWord) + (event.detail ? ', ' + minus(event.detail) : '') + ')'
  const total = hazards.years.reduce((sum, item) => sum + item.events.length, 0)
  const now = hazards.years.find(item => item.year === year)
  const grid = h('table', { class: 'dv-grid-table' },
    h('thead', {}, h('tr', {}, h('th', { scope: 'col', class: 'dv-grid-kind' }, 'Явление'),
      hazards.years.map(item => h('th', { scope: 'col', class: item.year === year ? 'is-now' : null }, h('span', {}, item.year))),
      h('th', { scope: 'col', class: 'dv-grid-sum' }, 'Лет'))),
    h('tbody', {}, hazards.kinds.map(kind => h('tr', {},
      h('th', { scope: 'row', class: 'dv-grid-kind' }, kind.title),
      hazards.years.map(item => {
        const events = item.events.filter(event => event.kind === kind.id)
        const text = kind.title + ', ' + item.year + ': ' + (events.length ? events.map(describe).join('; ') : 'порог не достигнут')
        return h('td', { class: (events.length ? 'is-hit' : '') + (item.year === year ? ' is-now' : ''), title: text },
          events.length ? h('b', { 'aria-label': text }, events.length > 1 ? events.length : '') : null)
      }),
      h('td', { class: 'dv-grid-sum' }, hazards.byKind[kind.id].length)))))
  const events = hazards.years.flatMap(item => item.events.map(event => ({ ...event, year: item.year }))).reverse()
  return h('section', { class: 'card dv-card' },
    h('h2', {}, 'Опасные явления по годам, ' + hazards.from + '–' + hazards.to),
    h('p', { class: 'lead' }, now && now.events.length === 0
      ? 'В ' + year + ' году суточный ряд реанализа не достиг ни одного порога, хотя УГМС фиксирует явление «' + hydromet.hazard.toLowerCase() + '» с ' +
        date(hydromet.from) + '. УГМС измеряет влагу в пахотном слое, реанализ оценивает погоду по площади ячейки.'
      : 'В ' + year + ' году в суточном ряду реанализа найдено: ' + (now?.events ?? []).map(event => title(event.kind).toLowerCase() + ' ' + describe(event)).join('; ') + '.'),
    h('div', { class: 'dv-scroll is-end' }, grid),
    h('p', { class: 'fine' }, 'Закрашенная клетка означает, что порог достигнут. Число в клетке показывает, сколько раз это случилось за сезон. Даты видны при наведении и в списке ниже. Всего ' +
      total + ' ' + plural(total, ['событие', 'события', 'событий']) + ' за ' + hazards.years.length + ' ' + plural(hazards.years.length, yearsWord) + '.'),
    h('h3', {}, 'Пороги'),
    h('dl', { class: 'dv-rules' }, hazards.kinds.flatMap(kind => [h('dt', {}, kind.title), h('dd', {}, kind.rule)])),
    h('p', { class: 'dv-caveat' }, 'Пороги близки к критериям опасных агрометеорологических явлений Росгидромета, но ряд построен реанализом по ячейке около 50 км. ' +
      'Это сигнал для проверки, а не официальное заключение. Почвенной засухи среди порогов нет: её фиксирует УГМС по наблюдениям станций.'),
    h('details', { class: 'dv-details' },
      h('summary', {}, 'Все события списком, ' + total),
      h('div', { class: 'dv-scroll is-tall' }, table([['Год'], ['Явление'], ['Даты', 'dv-nowrap'], ['Дней', 'num'], ['Подробность', 'dv-nowrap']],
        events.map(event => [event.year, title(event.kind), span(event.from, event.to), event.days, event.detail ? minus(event.detail) : '—']), 'is-plain'))))
}

function actsCard(acts, card) {
  const caseDates = { [card.emergency_order_date]: 'введение режима в этом кейсе', [card.cancellation_order_date]: 'отмена режима в этом кейсе' }
  const caseOf = item => card.evidence.some(record => record.url === item.url) ? caseDates[item.documentDate] ?? null : null
  const first = acts.years[0].year
  const last = acts.years.at(-1).year
  const years = []
  for (let y = first; y <= last; y++) years.push(acts.years.find(item => item.year === y) ?? { year: y, introduced: 0, revoked: 0, other: 0 })
  const sum = key => acts.years.reduce((total, item) => total + item[key], 0)
  const caseYear = Number(card.emergency_order_date.slice(0, 4))
  const stack = (count, cls) => h('span', { class: 'dv-units ' + cls }, Array.from({ length: count }, () => h('i')))
  const chart = h('div', { class: 'dv-acts', role: 'img', 'aria-label': 'Акты о режимах ЧС по годам: ' +
    years.map(item => 'в ' + item.year + ' введено ' + item.introduced + ', отменено ' + item.revoked).join('; ') },
  years.map(item => h('div', { class: 'dv-acts-year' + (item.year === caseYear ? ' is-now' : ''),
    title: item.year + ': введено ' + item.introduced + ', отменено ' + item.revoked + ', прочих актов ' + item.other },
  h('div', { class: 'dv-acts-bars' }, stack(item.introduced, 'is-in'), stack(item.revoked, 'is-out')),
  h('span', { class: 'dv-acts-count' }, item.introduced + ' / ' + item.revoked),
  h('span', { class: 'dv-acts-label' }, item.year))))
  const day = iso => iso.split('-').reverse().join('.')
  const link = item => h('a', { href: item.url, target: '_blank', rel: 'noopener' }, item.name.trim())
  const featured = acts.items.filter(caseOf)
  return h('section', { class: 'card dv-card' },
    h('h2', {}, 'Режимы ЧС в области, ' + first + '–' + last),
    h('p', { class: 'lead' }, 'В реестре ' + acts.items.length + ' ' + plural(acts.items.length, ['акт', 'акта', 'актов']) + ': ' + sum('introduced') +
      ' о введении режима или уровня реагирования, ' + sum('revoked') + ' об отмене, ' + sum('other') + ' прочих. Причина в названии обычно не указана, а среди актов есть связанные с паводком, поэтому число актов не равно числу засух.'),
    h('div', { class: 'dv-split' },
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Введено и отменено по годам'),
        h('div', { class: 'dv-scroll' }, chart),
        legend(['is-in', 'введено'], ['is-out', 'отменено']),
        h('p', { class: 'fine' }, h('span', { class: 'dv-wide' }, 'Под столбиками: введено / отменено. '), 'Один квадрат обозначает один акт.')),
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Акты этого кейса'),
        h('ul', { class: 'dv-case-acts' }, featured.map(item => h('li', {},
          h('span', { class: 'tag tag-ok' }, caseOf(item)),
          h('strong', {}, '№ ' + item.number + ' от ' + day(item.documentDate)),
          link(item),
          h('span', { class: 'fine' }, item.title))))) ),
    h('details', { class: 'dv-details' },
      h('summary', {}, 'Все акты, ' + acts.items.length),
      h('div', { class: 'dv-scroll is-tall' }, table([['Дата', 'dv-nowrap'], ['Номер', 'dv-nowrap'], ['Название и ссылка на публикацию'], ['Отметка', 'dv-nowrap']],
        [...acts.items].reverse().map(item => ({ cls: caseOf(item) ? 'is-case' : null, cells: [day(item.documentDate), '№ ' + item.number, link(item),
          caseOf(item) ? h('span', { class: 'tag tag-ok' }, 'акт этого кейса') : ''] })), 'is-plain'))),
    h('p', { class: 'dv-caveat' }, acts.source + '.' + (acts.authority ? ' Подписант: ' + acts.authority + '.' : '') +
      ' Просмотрено документов: ' + acts.scanned.toLocaleString('ru-RU') + (acts.filter ? ', отбор: ' + acts.filter : '') +
      '. Выгрузка от ' + date(acts.retrieved, { year: true }) + '.'))
}

const modes = {
  real: ['настоящие данные', 'tag-ok'],
  simulated: ['учебные записи в формате системы', 'tag-demo'],
}

function sourcesCard(sources) {
  const count = mode => sources.filter(source => source.mode === mode).length
  return h('section', { class: 'card dv-card' },
    h('h2', {}, 'Каталог источников'),
    h('p', { class: 'lead' }, 'Сервис связывает ' + sources.length + ' ' + plural(sources.length, ['источник', 'источника', 'источников']) + '. ' +
      count('real') + ' из них ' + plural(count('real'), ['даёт', 'дают', 'дают']) + ' настоящие данные. ' + count('simulated') + ' ' +
      plural(count('simulated'), ['источник', 'источника', 'источников']) + ' без открытого доступа ' +
      plural(count('simulated'), ['представлен', 'представлены', 'представлены']) + ' учебными записями в формате системы.'),
    h('div', { class: 'dv-scroll' }, table([['Система'], ['Владелец'], ['Доступ'], ['Хранимые данные'], ['В проекте']],
      sources.map(source => {
        const [text, cls] = modes[source.mode] ?? [source.mode, '']
        return [h('strong', {}, source.system), source.owner, source.access, source.holds,
          h('span', { class: 'tag dv-mode ' + cls }, icon(source.mode), text)]
      }))))
}

export function dataView(DATA, client) {
  const body = h('div', { class: 'dv-body' }, h('p', { class: 'fine' }, 'Данные сервиса загружаются'))
  const node = h('section', { class: 'view dv', hidden: true }, body)
  let state = 'idle'

  async function load() {
    state = 'loading'
    try {
      const [sources, monitoring, vegetation, hazards, acts, neighbours] = await Promise.all([
        client.get('/api/sources'), client.get('/api/monitoring/' + DATA.card.emergency_order_date.slice(0, 4)), client.get('/api/vegetation'),
        client.get('/api/hazards'), client.get('/api/registry/acts'), client.get('/api/neighbours'),
      ])
      const system = id => sources.find(source => source.id === id)?.system ?? id
      const cards = [
        ['Вывод', verdictCard(monitoring, system)],
        ['Осадки по датам', rainByDate(monitoring, client, DATA.card)],
        ['Дожди за сезон', rainCard(monitoring)],
        ['Почва и индекс засухи', soilCard(monitoring, system)],
        ['Растительность', vegetationCard(vegetation, monitoring)],
        ['Опасные явления', hazardsCard(hazards, monitoring)],
        ['Режимы ЧС', actsCard(acts, DATA.card)],
        ['Соседние регионы', neighboursCard(neighbours, monitoring.year)],
        ['Источники', sourcesCard(sources)],
      ]
      const jump = h('nav', { class: 'dv-jump', 'aria-label': 'Части раздела' }, cards.slice(1).map(([name, card]) =>
        h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => card.scrollIntoView({ behavior: 'smooth', block: 'start' }) }, name)))
      fill(body, cards[0][1], jump, cards.slice(1).map(([, card]) => card))
      // На узком экране сетка лет прокручивается: показываем сразу её конец, где год события.
      requestAnimationFrame(() => { for (const box of body.querySelectorAll('.is-end')) box.scrollLeft = box.scrollWidth })
      state = 'ready'
    } catch (error) {
      state = 'idle'
      fill(body, h('section', { class: 'card dv-card' },
        h('h1', {}, 'Данные не загрузились'),
        h('p', { class: 'lead' }, error.message),
        h('button', { type: 'button', class: 'btn btn-primary', onclick: load }, 'Повторить')))
    }
  }

  return { node, show() { if (state === 'idle') load() } }
}
