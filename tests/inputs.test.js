import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const expected = JSON.parse(read('tests/expected.json'))
const sample = id => JSON.parse(read('data/scenarios/' + id + '.json'))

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
test('Базовый пример различает событие, акт и пересказ акта', () => {
  const {event, policy, evidence} = sample('01')
  assert.equal(event.date, '2026-07-10')
  assert.equal(evidence[0].date, '2026-08-04')
  assert.equal(evidence[0].origin, evidence[1].origin)
  assert.equal(policy.sumKopecks * policy.advanceShare, expected['01'].amountKopecks)
})
test('Варианты содержат нужные пограничные условия', () => {
  assert.equal(sample('02').policy.end, '2026-06-30')
  const acts = sample('03').evidence.filter(e => e.condition === 'U1')
  assert.ok(acts.every(e => e.simulated && !e.districts.includes('Шербакульский') && !e.districts.includes('*')))
  assert.deepEqual(sample('04').evidence.filter(e=>e.condition==='U3').map(e=>e.status), ['unverified'])
  assert.ok(sample('05').evidence.some(e=>e.condition==='U3' && e.status==='verified' && e.finding==='no_damage'))
})
const {scenes} = JSON.parse(read('data/sentinel/scenes.json'))
test('Пары снимков совпадают по датам двух сезонов', () => {
  assert.deepEqual(scenes.map(s=>s.date), ['2025-06-30','2025-08-09','2026-06-30','2026-08-09'])
})
for (const scene of scenes) test('Сетка Sentinel-2 • ' + scene.date, () => {
  const lines = read('data/sentinel/' + scene.date + '.csv').trim().split(/\r?\n/)
  assert.equal(lines.shift(), 'row,col,B04,B08,SCL')
  assert.equal(lines.length, 10000)
  let clouds = 0
  lines.forEach((line, i) => {
    const values = line.split(',').map(Number)
    assert.equal(values.length,5)
    const [row,col,red,nir,scl] = values
    assert.equal(row*100+col,i)
    assert.ok(values.every(Number.isInteger) && red>0 && nir>0 && [4,5].includes(scl))
    if ([8,9,10].includes(scl)) clouds++
  })
  assert.equal(clouds/100,scene.windowCloudPercent)
})
