import { h, date, material } from './dom.js'
import { decode, comparator } from './ndvi.js'
import { seasonChart } from './chart.js'

export function eventView(data, { goClaim, goService }) {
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
    [mchs.date, 'МЧС сообщило о режиме ЧС', 'МЧС ссылается на распоряжение № 108-р. Учитываем его один раз', mchs.url],
    [card.cancellation_order_date, 'Режим ЧС отменён', cancel.type, cancel.url],
  ]
  const gaps = [
    ['Контур застрахованного поля', 'предоставляет хозяйство'],
    ['Полис и перечень рисков', 'проверяет страховщик'],
    ['Акт о гибели посевов с датой', 'составляет комиссия'],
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
      h('h2', {}, 'Засуха и режим ЧС в Омской области'),
      h('ol', { class: 'timeline' }, facts.map(([iso, title, source, url]) => h('li', {},
        h('time', { datetime: iso }, date(iso)),
        h('strong', {}, title), h('a', { href: url, target: '_blank', rel: 'noopener' }, source)))),
      h('div', { class: 'row fine' },
        [['Карточка события · PDF', 'pdf/okoneshnikovo-2026.pdf'], ['Слайды · PDF', 'pdf/pole55-slides.pdf'],
          ['Презентация · PPTX', 'presentation/pole55.pptx']].map(([label, path]) =>
          h('a', { href: material('output/' + path), target: '_blank', rel: 'noopener' }, label)))),

    h('section', { class: 'gap tone-wait' },
      h('p', { class: 'verdict-code' }, card.assessment),
      h('h2', {}, 'Какие документы нужны для аванса'),
      h('ul', {}, gaps.map(([what, who]) => h('li', {}, h('span', {}, what), h('em', {}, who)))),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn btn-primary', onclick: goService }, 'Оформить аванс'),
        h('button', { type: 'button', class: 'btn btn-quiet', onclick: goClaim }, 'Пять сценариев'))))
  return { node, show() {
    compare.reveal()
    chart.draw()
  } }
}
