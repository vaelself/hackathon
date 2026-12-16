import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { evaluate } from '../src/contract.js'
import { createContract } from '../src/wallet.js'
import { applyPatch } from '../src/traps.js'
import { reference } from '../src/reference.js'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const json = path => JSON.parse(read(path))
const sample = () => json('../data/scenarios/01.json')
const expected = json('traps.expected.json')
const { variants } = json('../data/traps/variants.json')
const script = fileURLToPath(new URL('../scripts/trap.js', import.meta.url))
const run = (...args) => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' })

function stopped(input, want) {
  const receipt = createContract().submit(input)
  assert.equal(receipt.decision, want.decision)
  assert.equal(receipt.log.at(-1).rule, want.rule)
  assert.equal(receipt.creditedKopecks, 0)
  assert.equal(receipt.balanceKopecks, 0)
  assert.ok(receipt.reasons[0])
  return receipt
}

test('Своя ловушка · файл без подсказок, выплата остановлена по сроку режима ЧС', () => {
  const input = json('../data/traps/own.json')
  assert.deepEqual(Object.keys(input).sort(), ['event', 'evidence', 'policy'])
  assert.ok(!read('../data/traps/own.json').includes('2026-09-24'))
  assert.ok(!JSON.stringify(input).includes('revoked'))
  const receipt = stopped(input, expected.own)
  assert.match(receipt.reasons.join(' '), /24\.09\.2026.*151-р/)
})

test('Своя ловушка без справочника актов выглядит как обычная выплата', () => {
  const naive = evaluate(json('../data/traps/own.json'), { ...reference, acts: {} })
  assert.equal(naive.decision, 'PAY_ADVANCE')
})

test('Набор ожиданий совпадает с набором вариантов', () => {
  assert.deepEqual(['own', ...variants.map(variant => variant.id)], Object.keys(expected))
})

for (const variant of variants) {
  test('Ловушка · ' + variant.title, () => {
    stopped(applyPatch(sample(), variant.patch), expected[variant.id])
  })
}

test('Замены не меняют базовую заявку, которая по-прежнему ведёт к выплате', () => {
  const base = sample()
  for (const variant of variants) applyPatch(base, variant.patch)
  assert.deepEqual(base, sample())
  assert.equal(evaluate(base).decision, 'PAY_ADVANCE')
})

test('Отмена режима учитывается и для акта вне справочника', () => {
  const input = json('../data/traps/own.json')
  const act = input.evidence.find(record => record.id === 'ACT')
  Object.assign(act, { origin: 'DEMO-ACT-09', url: 'urn:demo:act:09', simulated: true, revokedAt: '2026-09-24' })
  input.evidence = input.evidence.filter(record => record.id !== 'MCHS')
  assert.equal(evaluate(input).log.at(-1).rule, 'PERIOD')
  act.revokedAt = '2026-09-27'
  assert.equal(evaluate(input).decision, 'PAY_ADVANCE')
})

test('Реквизиты известного акта берутся из публикации, а не из заявки', () => {
  const input = sample()
  input.evidence[0].districts = ['Колосовский район']
  assert.equal(evaluate(input).decision, 'PAY_ADVANCE')
  input.evidence[0].date = '2026-07-01'
  const result = evaluate(input)
  assert.deepEqual(result.missing, ['U1'])
  assert.match(result.reasons.join(' '), /108-р/)
})

test('Дата рассмотрения отсекает документы и события из будущего', () => {
  const input = { ...sample(), asOf: '2026-08-05' }
  const early = evaluate(input)
  assert.deepEqual(early.missing, ['U3'])
  assert.match(early.reasons.join(' '), /позже даты рассмотрения/)
  assert.equal(evaluate({ ...sample(), asOf: '2026-08-06' }).decision, 'PAY_ADVANCE')
  assert.deepEqual(evaluate({ ...sample(), asOf: '2026-07-09' }).missing, ['event.date'])
})

test('Полис в день введения режима не покрывает событие, накануне — покрывает по этому правилу', () => {
  const input = applyPatch(sample(), variants.find(variant => variant.id === 'late-policy').patch)
  input.policy.issuedAt = input.policy.start = '2026-08-04'
  assert.equal(evaluate(input).log.at(-1).rule, 'COVERAGE')
  // Накануне режима ЧС ещё нет, но засуха уже идёт. Это вопрос к человеку.
  input.policy.issuedAt = input.policy.start = '2026-08-03'
  assert.equal(evaluate(input).log.at(-1).rule, 'HAZARD')
})

test('Событие раньше начала засухи по данным УГМС передаётся человеку', () => {
  const input = sample()
  input.event.date = '2026-06-17'
  assert.equal(evaluate(input).log.at(-1).rule, 'HAZARD')
  input.event.date = '2026-06-18'
  assert.equal(evaluate(input).decision, 'PAY_ADVANCE')
})

test('Граница площади · ровно посевная площадь региона допустима', () => {
  const input = sample()
  input.policy.areaHa = reference.sownAreaHa['Омская область'].value
  assert.equal(evaluate(input).decision, 'PAY_ADVANCE')
  input.policy.areaHa += 1
  assert.equal(evaluate(input).log.at(-1).rule, 'AREA')
  const local = { ...reference, sownAreaHa: { ...reference.sownAreaHa, 'Оконешниковский район': { value: 79, year: 2026 } } }
  assert.match(evaluate(sample(), local).reasons[0], /Оконешниковский район/)
})

test('Сводка ловушек совпадает с опубликованной', () => {
  const normalize = s => s.replace(/\s+/gu, ' ').trim()
  assert.equal(normalize(run()), normalize(read('../docs/traps.md')))
})

test('Чужой файл · строка результата, повреждённый JSON и пустой объект не дают выплаты', () => {
  const dir = mkdtempSync(join(tmpdir(), 'trap-'))
  const good = join(dir, 'theirs.json')
  writeFileSync(good, read('../data/traps/own.json'))
  assert.match(run(good), /theirs\.json \| NO_PAY \| PERIOD/)
  const empty = join(dir, 'empty.json')
  writeFileSync(empty, '{}')
  assert.match(run(empty), /NOT_ENOUGH_DATA \| INPUT/)
  const broken = join(dir, 'broken.json')
  writeFileSync(broken, '{ не json')
  assert.throws(() => execFileSync(process.execPath, [script, broken], { encoding: 'utf8', stdio: 'pipe' }))
})

test('Справочник совпадает с проверенной карточкой района и публикациями', () => {
  const card = json('../data/case24/event.json')
  assert.equal(reference.asOf, card.as_of)
  const act = reference.acts[sample().evidence[0].origin]
  assert.equal(act.date, card.emergency_order_date)
  assert.equal(act.revokedAt, card.cancellation_order_date)
  assert.equal(reference.hazards[0].from, card.hazard_start_district)
  for (const [url, date] of [[act.url, act.date], [act.revokedUrl, act.revokedAt]]) {
    const source = card.evidence.find(item => item.url === url)
    assert.equal(source.date, date)
    assert.equal(source.status, 'verified')
  }
})

test('Позднее заключение по июльскому событию само по себе не исключает выплату', () => {
  const input = sample()
  input.evidence.at(-1).date = '2026-09-29'
  assert.equal(evaluate(input).decision, 'PAY_ADVANCE')
})

test('Собственная ловушка не может подменить дату отмены или номер известной публикации', () => {
  const input = json('../data/traps/own.json')
  input.evidence[0].revokedAt = '2026-09-30'
  stopped(input, expected.own)
  input.evidence[0].origin = 'другой номер'
  const invalid = evaluate(input)
  assert.equal(invalid.decision, 'NOT_ENOUGH_DATA')
  assert.deepEqual(invalid.missing, ['U1'])
})

test('Проверку нельзя перенести позже среза через поле asOf', () => {
  for (const asOf of ['2027-01-31', '2026-02-29', 2026]) {
    const result = evaluate({ ...sample(), asOf })
    assert.equal(result.decision, 'NOT_ENOUGH_DATA')
    assert.deepEqual(result.missing, ['asOf'])
  }
})

test('Пересказ того же акта с другим идентификатором не закрывает U3', () => {
  const input = sample()
  input.evidence.at(-1).url = input.evidence[0].url
  const result = evaluate(input)
  assert.equal(result.decision, 'NOT_ENOUGH_DATA')
  assert.deepEqual(result.missing, ['U3'])
})
