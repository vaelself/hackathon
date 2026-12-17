import { test } from 'node:test'
import assert from 'node:assert/strict'
import { evaluate } from '../src/contract.js'
import { exampleForm, emptyForm } from '../pole55/check-form.js'
import { buildCase, missingFields } from '../service/intake.js'
import { createService } from '../service/claims.js'
import { handle } from '../service/api.js'
import { loadDatasets } from '../server/datasets.js'
import { analyze, archiveUrl } from '../pole55/openmeteo.js'

const run = (changes = {}) => {
  const { input, ref } = buildCase({ ...exampleForm, ...changes }, '2026-12-17')
  return evaluate(input, ref)
}

test('Пример из формы даёт аванс 30 % по трём независимым источникам', () => {
  const out = run()
  assert.equal(out.decision, 'PAY_ADVANCE')
  assert.equal(out.amountKopecks, 60000000)
  assert.equal(out.independentCount, 3)
})

test('Форма проводит заявку через те же правила отказа и ожидания', () => {
  assert.equal(run({ end: '2026-06-30' }).log.at(-1).rule, 'COVERAGE')
  assert.equal(run({ eventDate: '2026-09-27', surveyDate: '2026-09-28' }).log.at(-1).rule, 'PERIOD')
  assert.equal(run({ surveyState: 'none' }).decision, 'NOT_ENOUGH_DATA')
  assert.equal(run({ surveyState: 'no_damage' }).log.at(-1).rule, 'NO_DAMAGE')
  assert.equal(run({ surveyVerified: false }).decision, 'NOT_ENOUGH_DATA')
  // Зону акта № 108-р справочник берёт из публикации, ввод в форме её не меняет.
  assert.equal(run({ actZone: 'list', actDistricts: 'Черлакский район' }).decision, 'PAY_ADVANCE')
})

test('Акт другого региона попадает в справочник заявки со сроком и уровнем из формы', () => {
  const other = {
    region: 'Саратовская область', district: 'Ершовский район', lat: '51.35', lon: '48.28',
    actNumber: '45-р', actPub: '6400202607150001', actDate: '2026-07-15', actSigner: 'Губернатор Саратовской области',
    actRevokedAt: '', actFrom: '', eventDate: '2026-07-20', knownAt: '2026-07-20', reportedAt: '2026-07-21', surveyDate: '2026-07-28',
  }
  const { ref } = buildCase({ ...exampleForm, ...other }, '2026-12-17')
  assert.equal(ref.acts['6400202607150001'].region, 'Саратовская область')
  assert.equal(run(other).decision, 'PAY_ADVANCE')
  assert.equal(run({ ...other, actLevel: 'municipal' }).decision, 'NOT_ENOUGH_DATA')
  assert.equal(run({ ...other, actRevokedAt: '2026-07-18' }).log.at(-1).rule, 'PERIOD')
  assert.equal(run({ ...other, actZone: 'list', actDistricts: 'Балашовский район' }).log.at(-1).rule, 'ZONE')
})

test('Пустая форма называет обязательные поля, порог источников выбирается', () => {
  assert.ok(missingFields(emptyForm).includes('номер полиса'))
  assert.equal(buildCase({ ...exampleForm, threshold: '2' }, '2026-12-17').ref.minIndependentSources, 2)
})

test('Погода у поля: окно перед датой события сравнивается с теми же днями прошлых лет', () => {
  const time = [], rain = [], et0 = []
  for (let y = 1991; y <= 2026; y++) {
    for (let d = new Date(Date.UTC(y, 4, 1)); d <= new Date(Date.UTC(y, 6, 31)); d.setUTCDate(d.getUTCDate() + 1)) {
      time.push(d.toISOString().slice(0, 10)); rain.push(y === 2026 ? 0.3 : 1.5); et0.push(4)
    }
  }
  const w = analyze({ time, precipitation_sum: rain, et0_fao_evapotranspiration: et0 }, '2026-07-10')
  assert.equal(w.years, 36)
  assert.equal(w.rank, 1)
  assert.ok(w.signal)
  assert.ok(Math.abs(w.share - 0.2) < 1e-9)
  assert.match(archiveUrl(54.77, 75.18, '2026-07-10'), /archive-api\.open-meteo\.com.*end_date=2026-07-10/)
})

test('API: решение по форме, сохранение, список, сброс показа не удаляет заявки', () => {
  const service = createService(loadDatasets())
  const call = (method, path, body) => handle(service, method, path, body)
  const preview = call('POST', '/api/assessments/evaluate', { form: exampleForm })
  assert.equal(preview.status, 200)
  assert.equal(preview.body.decision, 'PAY_ADVANCE')
  assert.equal(preview.body.required, 3)
  assert.equal(call('GET', '/api/assessments').body.length, 0)
  const saved = call('POST', '/api/assessments', { form: { ...exampleForm, end: '2026-06-30' }, weather: { signal: true } })
  assert.equal(saved.status, 201)
  assert.equal(saved.body.rule, 'COVERAGE')
  const one = call('GET', '/api/assessments/' + saved.body.id).body
  assert.equal(one.form.end, '2026-06-30')
  assert.deepEqual(one.weather, { signal: true })
  const updated = call('POST', '/api/assessments/' + saved.body.id, { form: exampleForm })
  assert.equal(updated.body.decision, 'PAY_ADVANCE')
  assert.deepEqual(updated.body.history.map(step => step.rule), ['COVERAGE', 'ALL_CONFIRMED'])
  assert.equal(call('GET', '/api/assessments/' + saved.body.id).body.history.length, 2)
  assert.equal(call('POST', '/api/assessments/AS-999', { form: exampleForm }).status, 404)
  const registry = call('GET', '/api/registry/emergency').body
  const omsk = registry.find(row => row.number === '108-р')
  assert.deepEqual([omsk.region, omsk.date, omsk.revokedAt, omsk.revokedNumber, omsk.level], ['Омская область', '2026-08-04', '2026-09-24', '151-р', 'regional'])
  assert.ok(registry.some(row => row.region === 'Алтайский край'))
  call('POST', '/api/reset')
  assert.equal(call('GET', '/api/assessments').body.length, 1)
  assert.equal(call('POST', '/api/assessments/evaluate', { form: emptyForm }).status, 400)
  assert.match(call('POST', '/api/assessments/evaluate', { form: emptyForm }).body.error, /номер полиса/)
  assert.equal(call('POST', '/api/assessments/evaluate', {}).status, 400)
  assert.equal(call('GET', '/api/assessments/AS-999').status, 404)
})
