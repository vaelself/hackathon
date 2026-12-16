import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const expected = JSON.parse(read('tests/expected.json'))
const sample = id => JSON.parse(read('data/scenarios/' + id + '.json'))
const card = JSON.parse(read('data/case24/event.json'))
const area = JSON.parse(read('data/case24/ndvi/area.geojson')).properties
const { scenes, bbox, centerLatLon } = JSON.parse(read('data/sentinel/scenes.json'))

test('Пять отдельных входов без подсказок о решении', () => {
  assert.deepEqual(Object.keys(expected), ['01', '02', '03', '04', '05'])
  for (const id of Object.keys(expected)) {
    const a = sample(id)
    assert.deepEqual(Object.keys(a).sort(), ['event', 'evidence', 'policy'])
    assert.deepEqual(new Set(a.evidence.map(e => e.condition)), new Set(['U1', 'U2', 'U3']))
    assert.equal(new Set(a.evidence.map(e => e.id)).size, a.evidence.length)
    for (const e of a.evidence) {
      for (const key of ['issuer','date','method','region','origin','url','finding']) assert.ok(e[key])
      assert.ok(['verified','unverified'].includes(e.status))
      assert.ok(e.districts.length)
      assert.equal(e.simulated, e.url.startsWith('urn:demo:'))
      if (e.condition !== 'U1') assert.equal(e.simulated, true)
    }
  }
})
test('Во всех пяти заявках район, риск и реквизиты реальных источников взяты из карточки', () => {
  assert.equal(card.district, 'Оконешниковский район')
  assert.equal(card.hazard, 'Почвенная засуха')
  assert.equal(card.assessment, 'NOT_ENOUGH_DATA')
  assert.equal(card.farm_event_date, null)
  for (const id of Object.keys(expected)) {
    const { policy, event, evidence } = sample(id)
    assert.equal(policy.region, card.region)
    assert.equal(policy.district, card.district)
    assert.deepEqual(policy.risks, [card.hazard])
    assert.equal(event.risk, card.hazard)
    assert.equal(event.simulated, true)
    assert.equal(policy.simulated, true)
    assert.ok(card.hazard_start_district <= event.date && event.date <= card.hazard_verified_through)
    assert.equal(event.date, '2026-07-10')
    assert.equal(evidence.find(e => e.id === 'FIELD').date, scenes.at(-1).date)
    const officials = evidence.filter(e => !e.simulated)
    assert.deepEqual(officials.map(e => e.id), id === '03' ? [] : ['ACT', 'MCHS'])
    for (const record of officials) {
      const source = card.evidence.find(s => s.url === record.url)
      assert.ok(source)
      for (const key of ['date', 'issuer', 'condition', 'status']) assert.equal(record[key], source[key])
      assert.equal(record.region, source.territory)
      assert.deepEqual(record.districts, ['*'])
    }
    for (const record of evidence.filter(e => e.condition !== 'U1')) {
      assert.deepEqual(record.districts, [card.district])
    }
  }
})
test('Базовый пример различает событие, акт и пересказ акта', () => {
  const {event, policy, evidence} = sample('01')
  assert.notEqual(event.date, card.emergency_order_date)
  assert.equal(evidence[0].date, card.emergency_order_date)
  assert.equal(evidence[0].origin, evidence[1].origin)
  assert.ok(evidence[0].url.endsWith('/' + evidence[0].origin))
  assert.equal(policy.sumKopecks * policy.advanceShare, expected['01'].amountKopecks)
})
test('Варианты содержат нужные пограничные условия', () => {
  assert.equal(sample('02').policy.end, '2026-06-30')
  assert.ok(sample('02').policy.end < sample('02').event.date)
  const acts = sample('03').evidence.filter(e => e.condition === 'U1')
  assert.ok(acts.every(e => e.simulated && !e.districts.includes(card.district) && !e.districts.includes('*')))
  assert.deepEqual(sample('04').evidence.filter(e=>e.condition==='U3').map(e=>e.status), ['unverified'])
  assert.ok(sample('05').evidence.some(e=>e.condition==='U3' && e.status==='verified' && e.finding==='no_damage'))
})
test('Снимки за оба сезона относятся к одному окну из карточки', () => {
  assert.deepEqual(scenes.map(s => s.date), [...card.representative_dates].sort())
  assert.deepEqual(bbox, area.bbox_utm)
  assert.deepEqual(centerLatLon, [...area.center_lon_lat].reverse().map(n => Number(n.toFixed(6))))
  for (const scene of scenes) {
    assert.ok(scene.product.includes('_' + area.tile + '_'))
    const product = card.evidence.find(e => e.date === scene.date && e.issuer === 'Copernicus / ESA')
    assert.ok(product.url.endsWith('/' + scene.product.replace(/\.SAFE$/, '')))
  }
})
for (const scene of scenes) test('Сетка Sentinel-2 • ' + scene.date, () => {
  const lines = read('data/sentinel/' + scene.date + '.csv').trim().split(/\r?\n/)
  assert.equal(lines.shift(), 'row,col,B04,B08,SCL')
  const [, , width, height] = area.B04_B08_window_col_row_width_height
  assert.equal(lines.length, width * height)
  const ndvi = []
  lines.forEach((line, i) => {
    const values = line.split(',').map(Number)
    assert.equal(values.length,5)
    const [row,col,red,nir,scl] = values
    assert.equal(row, Math.floor(i / width))
    assert.equal(col, i % width)
    assert.ok(values.every(Number.isInteger) && red>0 && nir>0 && [4,5].includes(scl))
    ndvi.push((nir - red) / (nir + red))
  })
  assert.equal(scene.windowCloudPercent, 0)
  ndvi.sort((a, b) => a - b)
  const mid = ndvi.length / 2
  const median = (ndvi[mid - 1] + ndvi[mid]) / 2
  assert.equal(Number(median.toFixed(7)), scene.ndviMedian)
})
