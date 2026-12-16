import { h, fill, number, signed, date, plural } from './dom.js'

// Раздел «Данные»: что говорят источники о сезоне и можно ли по ним платить без выезда.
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

// Столбики по годам. items: { year, value, title, tone }, tone — 'now' или 'contrast' для выделенных лет.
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
    // Число подписано только у выделенных лет, остальные значения — в подсказке и в таблице.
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
const verdicts = {
  mixed: 'Источники расходятся — нужен выезд эксперта',
  signal: 'Источники согласны: признаки засухи есть. Ущерб на поле устанавливает выезд',
  no_signal: 'Источники не видят засухи. Ущерб на поле устанавливает только выезд',
}

function verdictCard(monitoring, system) {
  const { scene, vegetation, votes, year } = monitoring
  const count = key => votes.filter(vote => vote.says === key).length
  const base = vegetation.baselineYears
  const span26 = base[1] - base[0] + 1
  const moral = [
    scene.drop
      ? 'Сравнение двух сезонов Sentinel-2 показывает спад: с ' + date(scene.from) + ' по ' + date(scene.to) + ' ' + year +
        ' года медиана NDVI изменилась на ' + signed(scene.change) + ', годом раньше — на ' + signed(scene.lastChange) + '.'
      : 'Sentinel-2 не показывает спада относительно прошлого сезона: ' + signed(scene.change) + ' против ' + signed(scene.lastChange) + ' годом раньше.',
    'Но ряд MODIS за ' + span26 + ' ' + plural(span26, yearsWord) + ' (' + base.join('–') + ') показывает, что спад с июня по август обычен: в среднем ' +
      signed(vegetation.normalChange) + ', посевы созревают. В ' + vegetation.yearsWithDeeperDrop + ' из ' + vegetation.changeYears +
      ' прежних лет он был глубже, чем в ' + year + '-м (' + signed(vegetation.change) + ').',
    vegetation.anomaly
      ? 'Август ' + year + ' аномально низкий: ' + comma(vegetation.august, 3) + ' при среднем ' + comma(vegetation.normalAugust, 3) + ' (' + signed(vegetation.z, 2) + ' σ).'
      : 'Август ' + year + ' не ниже нормы: ' + comma(vegetation.august, 3) + ' при среднем ' + comma(vegetation.normalAugust, 3) + ' (' + signed(vegetation.z, 2) +
        ' σ, ' + vegetation.rank + '-е место из ' + vegetation.rankOf + ' от самого низкого).',
    'Поэтому спутник не доказывает ущерб: запись мониторинга остаётся неподтверждённой, и контракт не принимает её как подтверждение.',
  ]
  return h('section', { class: 'dv-hero tone-' + (monitoring.verdict === 'mixed' ? 'wait' : monitoring.verdict === 'signal' ? 'pay' : 'mute') },
    h('p', { class: 'dv-eyebrow' }, 'Дистанционный мониторинг сезона ' + year + ', ' + votes.length + ' ' +
      plural(votes.length, ['независимый источник', 'независимых источника', 'независимых источников'])),
    h('h1', {}, verdicts[monitoring.verdict] ?? monitoring.verdict),
    h('p', { class: 'dv-hero-lead' }, 'Платить по этим данным без выезда нельзя. Мониторинг не заменяет акт обследования: он показывает, насколько срочно нужен выезд. ' +
      'Подтверждают засуху: ' + count('yes') + ', частично: ' + count('partly') + ', не подтверждают: ' + count('no') + '.'),
    h('ul', { class: 'dv-votes' }, votes.map(vote => {
      const [text, tone] = says[vote.says] ?? [vote.says, 'mute']
      return h('li', { class: 'dv-vote tone-' + tone },
        h('span', { class: 'dv-says' }, icon(vote.says), text),
        h('strong', {}, system(vote.source)),
        h('p', {}, vote.text))
    })),
    h('p', { class: 'dv-moral' }, moral.join(' ')))
}

function rainCard(monitoring) {
  const { weather, hydromet, year } = monitoring
  const { season } = weather
  const base = weather.baselineYears.join('–')
  const inDrought = season.rainDays.filter(day => day.date >= hydromet.from && day.date <= hydromet.verifiedThrough)
  const months = [[6, 'Июнь', 30], [7, 'Июль', 31]]
  const days = months.flatMap(([month, , length]) => Array.from({ length }, (_, index) =>
    year + '-' + String(month).padStart(2, '0') + '-' + String(index + 1).padStart(2, '0')))
  const top = Math.max(...season.rainDays.map(day => day.mm), 1)
  const ribbon = h('div', { class: 'dv-ribbon', role: 'img',
    'aria-label': 'Дни с осадками больше 5 мм в июне и июле ' + year + ' года: ' + season.rainDays.map(day => date(day.date) + ' ' + comma(day.mm, 1) + ' мм').join(', ') },
    h('div', { class: 'dv-ribbon-days', style: { gridTemplateColumns: 'repeat(' + days.length + ', minmax(0, 1fr))' } }, days.map(iso => {
      const rain = season.rainDays.find(day => day.date === iso)
      const dry = iso >= hydromet.from && iso <= hydromet.verifiedThrough
      return h('span', { class: 'dv-day' + (dry ? ' is-drought' : '') + (iso.endsWith('-01') ? ' is-first' : ''),
        title: date(iso) + (rain ? ': ' + comma(rain.mm, 1) + ' мм' : ': 5 мм и меньше') + (dry ? '. Период почвенной засухи по УГМС' : '') },
      rain ? h('i', { style: { height: Math.max(8, rain.mm / top * 100) + '%' } }) : null)
    })),
    h('div', { class: 'dv-ribbon-ticks', 'aria-hidden': 'true', style: { gridTemplateColumns: 'repeat(' + days.length + ', minmax(0, 1fr))' } },
      days.map(iso => h('span', {}, [1, 10, 20].includes(Number(iso.slice(8))) ? Number(iso.slice(8)) : null))),
    h('div', { class: 'dv-ribbon-months', style: { gridTemplateColumns: months.map(([, , length]) => length + 'fr').join(' ') } },
      months.map(([, name]) => h('span', {}, name))))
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
  const answer = weather.precipitationShare >= 100
    ? 'По реанализу — да, и больше обычного.'
    : weather.signals.rainDeficit ? 'По реанализу — мало.' : 'По реанализу — меньше обычного, но дефицитом сервис это не считает.'
  return h('section', { class: 'card dv-card' },
    h('h2', {}, 'Были ли дожди'),
    h('p', { class: 'lead' }, answer + ' За июнь–июль ' + year + ' года выпало ' + comma(season.precipitationMm, 1) + ' мм — ' +
      weather.precipitationShare + ' % среднего за ' + base + ' годы. При этом ' +
      (weather.signals.heat ? 'жарких дней больше, чем в любом прежнем сезоне ряда.' : 'жарких дней не больше прежнего максимума.')),
    h('div', { class: 'dv-split' },
      h('div', { class: 'dv-stack' },
        h('div', { class: 'dv-stats' },
          stat('Осадки, июнь–июль', comma(season.precipitationMm, 1) + ' мм', weather.precipitationShare + ' % среднего (' + comma(weather.normalPrecipitation, 1) + ' мм)'),
          stat('Жарких дней, выше 25 °C', String(season.hotDays), 'прежний максимум ' + weather.hotDaysMaxBefore + ' за ' + base),
          stat('ГТК Селянинова', comma(season.htc, 2), '10 × осадки / сумма температур за дни теплее 10 °C'),
          stat('Влажность верхнего слоя почвы', comma(season.soilWetness, 3), weather.soilRank + '-е место из ' + weather.soilRankOf + ', считая от самого сухого года')),
        h('h3', {}, 'Дни с осадками больше 5 мм'),
        ribbon,
        legend(['is-rain', 'осадки больше 5 мм за сутки'], ['is-drought', 'почвенная засуха по УГМС, ' + span(hydromet.from, hydromet.verifiedThrough)]),
        h('ul', { class: 'dv-chips' }, season.rainDays.map(day => h('li', {}, date(day.date) + ' — ', h('b', {}, comma(day.mm, 1) + ' мм')))),
        h('p', { class: 'fine' }, 'Таких дней ' + season.rainDays.length + ', из них ' + inDrought.length + ' — внутри периода засухи по УГМС. ' +
          'Самый длинный отрезок без таких осадков — ' + season.longestDrySpell + ' ' + plural(season.longestDrySpell, daysWord) + '.')),
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Осадки июня–июля по годам, мм'), precipitation,
        legend(['is-now', year + ' год'], ['is-rest', 'прежние годы'], ['is-ref', 'среднее за ' + base + ': ' + comma(weather.normalPrecipitation, 1) + ' мм']),
        h('h3', {}, 'Жаркие дни июня–июля по годам, максимум выше 25 °C'), hot,
        legend(['is-now', year + ' год'], ['is-rest', 'прежние годы'], ['is-ref', 'прежний максимум: ' + weather.hotDaysMaxBefore + ' ' + plural(weather.hotDaysMaxBefore, daysWord)]))),
    h('p', { class: 'dv-caveat' }, 'Это реанализ MERRA-2 из NASA POWER: расчётная ячейка около 50 км, а не осадкомер станции. ' +
      'Обь-Иртышское УГМС по наблюдениям станций фиксирует явление «' + hydromet.hazard.toLowerCase() + '» в районе с ' + date(hydromet.from) +
      '. Расхождение двух источников — причина, по которой решение не принимается без выезда.'),
    h('details', { class: 'dv-details' },
      h('summary', {}, 'Таблица по годам, ' + rows.length + ' ' + plural(rows.length, ['сезон', 'сезона', 'сезонов'])),
      h('div', { class: 'dv-scroll is-tall' }, table(
        [['Год'], ['Осадки, мм', 'num'], ['Жарких дней', 'num'], ['ГТК', 'num'], ['Влажность почвы', 'num'], ['Дней с осадками больше 5 мм', 'num'], ['Без таких осадков, дней подряд', 'num']],
        [...rows].reverse().map(row => ({ cls: row.year === year ? 'is-case' : null, cells: [row.year, comma(row.precipitationMm, 1), row.hotDays,
          comma(row.htc, 2), comma(row.soilWetness, 3), row.rainDays.length, row.longestDrySpell] })), 'is-plain'))))
}

function vegetationCard(vegetation, monitoring) {
  const check = monitoring.vegetation
  const year = monitoring.year
  // Тот же отбор, что в сервисе: без снега и облаков; август — среднее композитов месяца.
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
    h('p', { class: 'lead' }, 'Август ' + year + ': NDVI ' + comma(check.august, 3) + ' при среднем ' + comma(check.normalAugust, 3) + ' за ' +
      check.baselineYears.join('–') + ' годы — ' + (check.anomaly ? 'аномально низко' : 'аномалии нет') + '. ' +
      (contrast ? 'Самый низкий август ряда — ' + contrast + ' год: ' + comma(lowest.value, 3) + '.' : 'Это самый низкий август ряда.')),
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
      ? 'В ' + year + ' году суточный ряд реанализа не достиг ни одного порога. УГМС при этом фиксирует явление «' + hydromet.hazard.toLowerCase() + '» с ' +
        date(hydromet.from) + '. Это и есть расхождение источников.'
      : 'В ' + year + ' году в суточном ряду реанализа найдено: ' + (now?.events ?? []).map(event => title(event.kind).toLowerCase() + ' ' + describe(event)).join('; ') + '.'),
    h('div', { class: 'dv-scroll is-end' }, grid),
    h('p', { class: 'fine' }, 'Закрашенная клетка — порог достигнут, число — сколько раз за сезон. Даты видны при наведении и в списке ниже. Всего ' +
      total + ' ' + plural(total, ['событие', 'события', 'событий']) + ' за ' + hazards.years.length + ' ' + plural(hazards.years.length, yearsWord) + '.'),
    h('h3', {}, 'Пороги'),
    h('dl', { class: 'dv-rules' }, hazards.kinds.flatMap(kind => [h('dt', {}, kind.title), h('dd', {}, kind.rule)])),
    h('p', { class: 'dv-caveat' }, 'Пороги близки к критериям опасных агрометеорологических явлений Росгидромета, но ряд — реанализ по ячейке около 50 км. ' +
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
    years.map(item => item.year + ' — введено ' + item.introduced + ', отменено ' + item.revoked).join('; ') },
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
      ' о введении режима или уровня реагирования, ' + sum('revoked') + ' об отмене, ' + sum('other') + ' прочих. Причина в названии обычно не указана; среди актов есть связанные с паводком, так что это не счёт засух.'),
    h('div', { class: 'dv-split' },
      h('div', { class: 'dv-stack' },
        h('h3', {}, 'Введено и отменено по годам'),
        h('div', { class: 'dv-scroll' }, chart),
        legend(['is-in', 'введено'], ['is-out', 'отменено']),
        h('p', { class: 'fine' }, h('span', { class: 'dv-wide' }, 'Под столбиками: введено / отменено. '), 'Один квадрат — один акт.')),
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
    h('p', { class: 'lead' }, 'Сервис связывает ' + sources.length + ' ' + plural(sources.length, ['источник', 'источника', 'источников']) + ': ' +
      count('real') + ' — с настоящими данными, ' + count('simulated') + ' — учебные записи в формате системы, потому что открытого доступа нет.'),
    h('div', { class: 'dv-scroll' }, table([['Система'], ['Владелец'], ['Доступ'], ['Что хранит'], ['В проекте']],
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
      const [sources, monitoring, vegetation, hazards, acts] = await Promise.all([
        client.get('/api/sources'), client.get('/api/monitoring/2026'), client.get('/api/vegetation'),
        client.get('/api/hazards'), client.get('/api/registry/acts'),
      ])
      const system = id => sources.find(source => source.id === id)?.system ?? id
      const cards = [
        ['Вывод', verdictCard(monitoring, system)],
        ['Дожди', rainCard(monitoring)],
        ['Растительность', vegetationCard(vegetation, monitoring)],
        ['Опасные явления', hazardsCard(hazards, monitoring)],
        ['Режимы ЧС', actsCard(acts, DATA.card)],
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
