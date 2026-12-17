import { h, number, date, reduced, plural } from './dom.js'

const dayOfYear = iso => {
  const [y, m, d] = iso.split('-').map(Number)
  return (Date.UTC(y, m - 1, d) - Date.UTC(y, 0, 1)) / 864e5
}

// Сезонный ряд медианы NDVI за два года на общей оси «день года». Рисуется под размер контейнера.
export function seasonChart(season, card, keyDates) {
  const pad = { left: 34, right: 10, top: 30, bottom: 24 }
  const from = dayOfYear('2026-05-01')
  const to = dayOfYear('2026-09-30')
  const years = { 2025: [], 2026: [] }
  for (const point of season) years[point.date.slice(0, 4)]?.push({ ...point, day: dayOfYear(point.date) })
  const all = Object.values(years).flat()
  const tip = h('div', { class: 'chart-tip', hidden: true })
  const box = h('div', { class: 'chart-box' }, tip)
  let lines = []
  let animate = false

  function build(width, height) {
    const x = day => pad.left + (day - from) / (to - from) * (width - pad.left - pad.right)
    const y = value => pad.top + (1 - value / 0.9) * (height - pad.top - pad.bottom)
    const svg = h('svg', { class: 'chart', width, height, viewBox: '0 0 ' + width + ' ' + height, role: 'img',
      'aria-label': 'Медиана NDVI участка наблюдения, сезоны 2025 и 2026' })
    for (const tick of [0, 0.2, 0.4, 0.6, 0.8]) {
      svg.append(
        h('line', { class: 'chart-grid', x1: pad.left, x2: width - pad.right, y1: y(tick), y2: y(tick) }),
        h('text', { class: 'chart-tick', x: pad.left - 7, y: y(tick) + 4, 'text-anchor': 'end' }, number(tick, 1)))
    }
    const monthNames = ['Май', 'Июнь', 'Июль', 'Август', 'Сентябрь']
    monthNames.forEach((name, index) => {
      const start = dayOfYear('2026-' + String(index + 5).padStart(2, '0') + '-01')
      const end = index === 4 ? to : dayOfYear('2026-' + String(index + 6).padStart(2, '0') + '-01')
      if (index) svg.append(h('line', { class: 'chart-grid', x1: x(start), x2: x(start), y1: pad.top, y2: height - pad.bottom }))
      svg.append(h('text', { class: 'chart-tick', x: (x(start) + x(end)) / 2, y: height - 6, 'text-anchor': 'middle' },
        width < 430 ? name.slice(0, 3) : name))
    })

    // Период засухи по наблюдениям УГМС и даты распоряжений. Относятся к 2026 году.
    const droughtFrom = x(dayOfYear(card.hazard_start_district))
    const droughtTo = x(dayOfYear(card.hazard_verified_through))
    svg.append(
      h('rect', { class: 'chart-band', x: droughtFrom, width: droughtTo - droughtFrom, y: pad.top, height: height - pad.top - pad.bottom }),
      h('text', { class: 'chart-note', x: droughtFrom + 6, y: height - pad.bottom - 7 }, 'засуха в районе, УГМС'))
    for (const [iso, label, anchor] of [
      [card.emergency_order_date, 'режим ЧС', 'end'],
      [card.cancellation_order_date, 'отмена', 'end'],
    ]) {
      const at = x(dayOfYear(iso))
      svg.append(
        h('line', { class: 'chart-mark', x1: at, x2: at, y1: pad.top - 8, y2: height - pad.bottom }),
        // На узком экране полные даты не помещаются, поэтому дата пишется числами.
        h('text', { class: 'chart-mark-label', x: at - 5, y: pad.top - 12, 'text-anchor': anchor },
          width < 560 ? label + ' ' + iso.slice(8, 10).replace(/^0/, '') + '.' + iso.slice(5, 7) : label + ' ' + date(iso)))
    }

    lines = []
    for (const [year, points] of Object.entries(years)) {
      // Интервалы длиннее 12 дней рисуются пунктиром, потому что между пролётами наблюдений нет.
      let solid = ''
      let dashed = ''
      points.forEach((point, index) => {
        const here = x(point.day).toFixed(1) + ' ' + y(point.median).toFixed(1)
        if (index === 0) {
          solid += 'M' + here
          return
        }
        const previous = x(points[index - 1].day).toFixed(1) + ' ' + y(points[index - 1].median).toFixed(1)
        if (point.day - points[index - 1].day > 12) {
          dashed += 'M' + previous + 'L' + here
          solid += 'M' + here
        } else solid += 'L' + here
      })
      const line = h('path', { class: 'chart-line y' + year, d: solid })
      lines.push(line)
      svg.append(h('path', { class: 'chart-line chart-gap y' + year, d: dashed }), line)
      for (const point of points) {
        const key = keyDates.includes(point.date)
        svg.append(h('circle', { class: 'chart-dot y' + year + (key ? ' is-key' : ''), cx: x(point.day), cy: y(point.median), r: key ? 5 : 2.2 }))
        if (key) {
          // Верхнюю подпись первой пары уводим влево, остальные вправо, чтобы не ложились на линии.
          const pair = all.find(other => other.day === point.day && other !== point)
          const upper = !pair || point.median >= pair.median
          const left = !upper || point.date.slice(5) === keyDates[0].slice(5)
          svg.append(h('text', { class: 'chart-value y' + year, 'text-anchor': left ? 'end' : 'start',
            x: x(point.day) + (left ? -10 : 10), y: y(point.median) + (upper ? -9 : 19) }, number(point.median)))
        }
      }
    }

    const cursor = h('line', { class: 'chart-cursor', y1: pad.top, y2: height - pad.bottom, visibility: 'hidden' })
    svg.append(cursor)
    svg.addEventListener('pointermove', event => {
      const rect = svg.getBoundingClientRect()
      const px = event.clientX - rect.left
      const py = event.clientY - rect.top
      let best = null
      for (const point of all) {
        const distance = Math.hypot(x(point.day) - px, (y(point.median) - py) * 0.6)
        if (!best || distance < best.distance) best = { point, distance }
      }
      if (!best || best.distance > 60) {
        tip.hidden = true
        cursor.setAttribute('visibility', 'hidden')
        return
      }
      const { point } = best
      cursor.setAttribute('visibility', 'visible')
      cursor.setAttribute('x1', x(point.day))
      cursor.setAttribute('x2', x(point.day))
      tip.hidden = false
      tip.replaceChildren(
        h('strong', {}, date(point.date, { year: true })),
        h('span', {}, 'Медиана ' + number(point.median) + ', 10–90 % ' + number(point.p10, 2) + '–' + number(point.p90, 2)),
        h('span', {}, point.platform.replace('S2', 'Sentinel-2') + ', облака на тайле ' + number(point.cloudTile, 0) + ' %'))
      tip.style.left = Math.min(Math.max(x(point.day) / width * 100, 22), 78) + '%'
      tip.style.top = y(point.median) + 'px'
    })
    svg.addEventListener('pointerleave', () => {
      tip.hidden = true
      cursor.setAttribute('visibility', 'hidden')
    })
    return svg
  }

  function render() {
    const { width, height } = box.getBoundingClientRect()
    if (width < 80 || height < 80) return
    box.querySelector('svg')?.remove()
    box.prepend(build(Math.round(width), Math.round(height)))
    if (animate && !reduced()) {
      animate = false
      for (const line of lines) {
        const length = line.getTotalLength()
        line.animate([{ strokeDasharray: length, strokeDashoffset: length }, { strokeDasharray: length, strokeDashoffset: 0 }],
          { duration: 1500, easing: 'cubic-bezier(.3,.7,.2,1)' })
      }
    }
  }
  new ResizeObserver(render).observe(box)

  const counts = Object.fromEntries(Object.entries(years).map(([year, points]) => [year, points.length]))
  const node = h('div', { class: 'chart-wrap' },
    h('div', { class: 'chart-head' },
      h('h3', {}, 'Весь сезон на том же участке'),
      h('p', { class: 'chart-legend' },
        h('span', { class: 'key y2026' }), '2026, ' + counts[2026] + ' ' + plural(counts[2026], ['съёмка', 'съёмки', 'съёмок']),
        h('span', { class: 'key y2025' }), '2025, ' + counts[2025] + ' ' + plural(counts[2025], ['съёмка', 'съёмки', 'съёмок']))),
    box)

  let drawn = false
  function draw() {
    if (drawn) return
    drawn = true
    animate = true
    render()
  }
  return { node, draw }
}
