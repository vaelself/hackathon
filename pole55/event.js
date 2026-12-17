import { h, date } from './dom.js'
import { decode, comparator } from './ndvi.js'
import { seasonChart } from './chart.js'

// Раздел «Событие»: слева спутниковые данные, справа документы из открытых источников.
export function eventView(data, { goClaim }) {
  const { card } = data
  const scenes = data.scenes.map(scene => decode(scene, data.window))
  const compare = comparator(scenes)
  const chart = seasonChart(data.season, card, card.representative_dates)
  const find = part => card.evidence.find(record => record.issuer.includes(part) || record.type.includes(part))
  const ugms = find('УГМС')
  const act = find('108-р')
  const mchs = find('МЧС')
  const cancel = find('151-р')
  const facts = [
    [card.hazard_start_district, 'В районе началась почвенная засуха', 'Обь-Иртышское УГМС, обзор от ' + date(ugms.date), ugms.url],
    [card.emergency_order_date, 'Введён режим ЧС на сельхозземлях области', act.type.split(',')[0] + ' и. о. губернатора', act.url],
    [mchs.date, 'МЧС подтвердило режим', 'Ссылается на то же распоряжение, второго первоисточника не добавляет', mchs.url],
    [card.cancellation_order_date, 'Режим ЧС отменён', cancel.type, cancel.url],
  ]
  const gaps = [
    ['Границы застрахованного поля', 'известны фермеру'],
    ['Наличие полиса и его покрытие', 'известны страховщику'],
    ['Гибель урожая на этом поле и её дата', 'устанавливают комиссия и страховщик'],
  ]
  const node = h('div', { class: 'event' },
    h('section', { class: 'sat' },
      h('header', { class: 'sat-head' },
        h('div', {},
          h('h1', {}, card.district),
          h('p', {}, card.hazard + ' летом 2026 года. Участок наблюдения ' +
            String(data.window.areaHa).replace('.', ',') + ' га, Sentinel-2, индекс растительности NDVI')),
        compare.toggle),
      h('div', { class: 'sat-body' }, compare.node, chart.node),
      h('p', { class: 'sat-note' }, 'Окно охватывает несколько полей и не совпадает с застрахованным участком. По одному индексу нельзя установить причину и размер ущерба. Точками отмечены съёмки, где пригодно не меньше 95 % участка, пунктиром показаны перерывы больше 12 дней. Contains modified Copernicus Sentinel data (2025, 2026).')),
    h('section', { class: 'known' },
      h('h2', {}, 'Подтверждения из открытых источников'),
      h('ol', { class: 'timeline' }, facts.map(([iso, title, source, url]) => h('li', {},
        h('time', { datetime: iso }, date(iso)),
        h('strong', {}, title), h('a', { href: url, target: '_blank', rel: 'noopener' }, source))))),
    h('section', { class: 'gap tone-wait' },
      h('p', { class: 'verdict-code' }, card.assessment),
      h('h2', {}, 'Для выплаты этого мало'),
      h('ul', {}, gaps.map(([what, who]) => h('li', {}, h('span', {}, what), h('em', {}, who)))),
      h('button', { type: 'button', class: 'btn btn-primary', onclick: goClaim }, 'Проверить учебную заявку')))
  return { node, show() {
    compare.reveal()
    chart.draw()
  } }
}
