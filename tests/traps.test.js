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
  const [key, act] = Object.entries(reference.acts)[0]
  const naive = evaluate(json('../data/traps/own.json'), { ...reference, acts: { [key]: { ...act, revokedAt: undefined } } })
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

test('Акт, которого нет в справочнике, не подтверждает ЧС, пока его не сверили с публикацией', () => {
  const input = json('../data/traps/own.json')
  const act = input.evidence.find(record => record.id === 'ACT')
  Object.assign(act, { origin: 'DEMO-ACT-09', url: 'urn:demo:act:09', simulated: true, revokedAt: '2026-09-30' })
  input.evidence = input.evidence.filter(record => record.id !== 'MCHS')
  const unknown = evaluate(input)
  assert.deepEqual(unknown.missing, ['U1'])
  assert.match(unknown.reasons.join(' '), /нет в справочнике/)
  // После внесения в справочник срок действия берётся из него, а не из заявки.
  const entry = { number: 'учебный', date: act.date, region: act.region, districts: ['*'],
    landUse: 'agricultural_production', revokedAt: '2026-09-24' }
  const withAct = revokedAt => ({ ...reference, acts: { ...reference.acts, 'DEMO-ACT-09': { ...entry, revokedAt } } })
  assert.equal(evaluate(input, withAct('2026-09-24')).log.at(-1).rule, 'PERIOD')
  assert.equal(evaluate(input, withAct('2026-09-27')).decision, 'PAY_ADVANCE')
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

test('Полис в день введения режима не покрывает событие, а полис накануне покрывает по этому правилу', () => {
  const input = applyPatch(sample(), variants.find(variant => variant.id === 'late-policy').patch)
  input.policy.issuedAt = input.policy.start = '2026-08-04'
  assert.equal(evaluate(input).log.at(-1).rule, 'COVERAGE')
  // Накануне режима ЧС ещё нет, но засуха уже идёт, поэтому заявку разбирает человек.
  input.policy.issuedAt = input.policy.start = '2026-08-03'
  assert.equal(evaluate(input).log.at(-1).rule, 'HAZARD')
})

test('Событие раньше начала засухи по данным УГМС передаётся человеку', () => {
  const input = sample()
  input.event.date = input.evidence.at(-1).damageDate = '2026-06-17'
  assert.equal(evaluate(input).log.at(-1).rule, 'HAZARD')
  input.event.date = input.evidence.at(-1).damageDate = '2026-06-18'
  assert.equal(evaluate(input).decision, 'PAY_ADVANCE')
})

test('Граница площади · поле не больше территории района и посевной площади региона', () => {
  const area = value => {
    const input = sample()
    input.policy.areaHa = input.evidence[2].areaHa = value
    return input
  }
  const territory = reference.districtAreaHa['Оконешниковский район'].value
  assert.equal(evaluate(area(territory)).decision, 'PAY_ADVANCE')
  const over = evaluate(area(territory + 1))
  assert.equal(over.log.at(-1).rule, 'AREA')
  assert.match(over.reasons[0], /территории района/)
  // Для района без границы в справочнике действует посевная площадь региона.
  const noDistrict = { ...reference, districtAreaHa: {} }
  const sown = reference.sownAreaHa['Омская область'].value
  assert.equal(evaluate(area(sown), noDistrict).decision, 'PAY_ADVANCE')
  assert.match(evaluate(area(sown + 1), noDistrict).reasons[0], /посевной площади/)
  const local = { ...reference, sownAreaHa: { ...reference.sownAreaHa, 'Оконешниковский район': { value: 79, year: 2026 } } }
  assert.match(evaluate(sample(), local).reasons[0], /Оконешниковский район/)
})

test('Территория района в справочнике воспроизводится из сохранённой границы', () => {
  const { geometry, properties } = json('../data/case24/district/boundary.geojson')
  const radius = 6371008.8
  let sum = 0
  const ring = geometry.coordinates[0]
  for (let i = 1; i < ring.length; i++) {
    const [x1, y1] = ring[i - 1]
    const [x2, y2] = ring[i]
    sum += (x2 - x1) * Math.PI / 180 * (2 + Math.sin(y1 * Math.PI / 180) + Math.sin(y2 * Math.PI / 180))
  }
  const hectares = Math.round(Math.abs(sum * radius * radius / 2) / 1e4)
  assert.equal(hectares, properties.area_ha_spherical)
  assert.equal(hectares, reference.districtAreaHa['Оконешниковский район'].value)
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

// Второй круг. Те же ловушки в другой записи и случаи из независимой проверки.
const own = () => json('../data/traps/own.json')
const record = (input, id) => input.evidence.find(entry => entry.id === id)
const rule = input => createContract().submit(input).log.at(-1).rule

test('Акт узнаётся по номеру распоряжения, ссылке и записи с лишними знаками', () => {
  for (const origin of ['108-р', 'Распоряжение Губернатора Омской области от 04.08.2026 № 108-р',
    '05500202608040002', '5500202608040002.', '５５００２０２６０８０４０００２',
    'http://publication.pravo.gov.ru/document/5500202608040002']) {
    const input = own()
    record(input, 'ACT').origin = record(input, 'MCHS').origin = origin
    stopped(input, expected.own)
  }
  const other = sample()
  record(other, 'ACT').origin = '1108-р'
  assert.deepEqual(evaluate(other).missing, ['U1'])
})

test('Заключение со ссылкой или номером акта остаётся пересказом при любой записи', () => {
  for (const patch of [{ origin: '108-р' }, { origin: 'http://publication.pravo.gov.ru/document/5500202608040002' },
    { url: 'http://publication.pravo.gov.ru/file/pdf?eoNumber=5500202608040002' }]) {
    const input = sample()
    Object.assign(record(input, 'FIELD'), patch)
    const result = evaluate(input)
    assert.deepEqual(result.missing, ['U3'])
    assert.match(result.reasons.join(' '), /Пересказ акта/)
  }
})

test('Чужой или неизвестный акт не открывает выплату', () => {
  for (const [name, change, want] of [
    ['акт другого региона, в заявке записан как омский', { origin: 'NSO-77-р', url: 'urn:demo:act:nso', issuer: 'Губернатор Новосибирской области' }, 'EVIDENCE_MISSING'],
    ['муниципальный акт с датой отмены в неверном формате', { origin: 'MUN-1', url: 'urn:demo:act:mun', revokedAt: '24.09.2026' }, 'EVIDENCE_MISSING'],
    ['акт о паводке', { origin: 'FLOOD-1', url: 'urn:demo:act:flood', date: '2026-04-10' }, 'EVIDENCE_MISSING'],
    ['акт для другого региона', { origin: 'NSO-77-р', url: 'urn:demo:act:nso', region: 'Новосибирская область' }, 'ZONE'],
  ]) {
    const input = sample()
    Object.assign(record(input, 'ACT'), change)
    input.evidence = input.evidence.filter(entry => entry.id !== 'MCHS')
    assert.equal(rule(input), want, name)
  }
  const farmElsewhere = sample()
  farmElsewhere.policy.region = 'Новосибирская область'
  assert.equal(rule(farmElsewhere), 'ZONE')
})

test('Лишний неизвестный акт не превращает обоснованную заявку в отказ', () => {
  const input = sample()
  input.evidence.push({ ...record(input, 'ACT'), id: 'FLOOD', origin: 'FLOOD-1', url: 'urn:demo:act:flood', date: '2026-04-10' })
  assert.equal(evaluate(input).decision, 'PAY_ADVANCE')
})

test('Покрытие, которое началось после введения режима ЧС, не действует', () => {
  const input = sample()
  Object.assign(input.policy, { start: '2026-08-05' })
  input.event.date = '2026-08-10'
  record(input, 'FIELD').date = '2026-08-12'
  const result = evaluate(input)
  assert.equal(result.log.at(-1).rule, 'COVERAGE')
  assert.match(result.reasons[0], /Покрытие начинается 05\.08\.2026/)
})

test('Запись реестра, внесённая не в день оформления полиса, передаётся человеку', () => {
  const input = sample()
  record(input, 'POLICY').date = '2026-08-05'
  const result = evaluate(input)
  assert.equal(result.log.at(-1).rule, 'DOUBT')
  assert.equal(result.amountKopecks, 0)
})

test('Написание района, риска и программы не обходит сверку с УГМС и не ломает обоснованную заявку', () => {
  for (const [district, risk] of [['Оконешниковский район ', 'Почвенная засуха'], ['оконешниковский  район', 'Почвенная засуха'],
    ['Оконешниковский район', 'Засуха'], ['Оконешниковский район', 'засуха почвенная']]) {
    const input = sample()
    Object.assign(input.policy, { district, issuedAt: '2026-07-01', start: '2026-07-01', risks: [risk] })
    input.event.risk = risk
    assert.equal(evaluate(input).log.at(-1).rule, 'HAZARD', district + ' / ' + risk)
  }
  const honest = sample()
  Object.assign(honest.policy, { program: 'ЧС ', region: 'Омская область', risks: ['почвенная засуха'] })
  assert.equal(evaluate(honest).decision, 'PAY_ADVANCE')
  for (const risk of ['Град', 'Суховей', 'Атмосферная засуха', 'Град после засухи']) {
    const changed = sample()
    changed.policy.risks = [risk]
    changed.event.risk = risk
    const review = evaluate(changed)
    assert.equal(review.log.at(-1).rule, 'HAZARD', risk)
    assert.equal(review.decision, 'MANUAL_REVIEW')
    assert.equal(review.amountKopecks, 0)
  }
})

test('Для района без записи УГМС ориентиром служит начало явлений по преамбуле акта', () => {
  const input = sample()
  Object.assign(input.policy, { district: 'Черлакский район', issuedAt: '2026-07-01', start: '2026-07-01' })
  for (const entry of input.evidence) if (entry.districts[0] !== '*') entry.districts = ['Черлакский район']
  const result = evaluate(input)
  assert.equal(result.log.at(-1).rule, 'HAZARD')
  assert.match(result.reasons[0], /108-р.*с июня 2026/)
  input.policy.issuedAt = input.policy.start = '2026-05-31'
  Object.assign(input.evidence.find(entry => entry.id === 'POLICY'), { date: '2026-05-31', start: '2026-05-31' })
  assert.equal(evaluate(input).decision, 'PAY_ADVANCE')
})

test('Наблюдение УГМС относится только к своему сезону', () => {
  const ref = { ...reference, asOf: '2027-12-01', acts: { ...reference.acts, 'ACT-2027': {
    number: 'учебный 2027', date: '2027-08-04', region: 'Омская область', districts: ['*'], landUse: 'agricultural_production' } } }
  const input = JSON.parse(JSON.stringify(sample()).replaceAll('2026-', '2027-'))
  record(input, 'ACT').origin = record(input, 'MCHS').origin = 'ACT-2027'
  record(input, 'ACT').url = record(input, 'MCHS').url = 'urn:demo:act:2027'
  assert.equal(evaluate(input, ref).decision, 'PAY_ADVANCE')
})

test('Проверенный отрицательный документ нельзя потерять из-за формальной ошибки в записи', () => {
  const negative = { ...json('../data/scenarios/05.json').evidence.at(-1), id: 'ND' }
  for (const [name, change] of [['нет eventId', { eventId: undefined }], ['нет fieldId', { fieldId: undefined }],
    ['метод вне списка', { method: 'commission_report' }], ['условие строчными', { condition: 'u3' }],
    ['вывод с пробелом и заглавной', { finding: 'No damage' }], ['статус с заглавной', { status: 'Verified' }]]) {
    const input = sample()
    input.evidence.push({ ...negative, ...change })
    const result = evaluate(input)
    assert.equal(result.decision, 'MANUAL_REVIEW', name)
    assert.equal(result.amountKopecks, 0)
  }
  for (const stray of [
    { ...sample().evidence[2], id: 'TERMINATED', finding: 'policy_terminated' },
    { ...sample().evidence[1], id: 'NO-ES', finding: 'no_emergency' },
  ]) {
    const input = sample()
    input.evidence.push(stray)
    assert.equal(evaluate(input).log.at(-1).rule, 'DOUBT', stray.id)
  }
  const unverified = sample()
  unverified.evidence.push({ ...negative, status: 'unverified' })
  assert.equal(evaluate(unverified).decision, 'PAY_ADVANCE')
})

test('Снимок прошлого года ловится по дате съёмки и по имени сцены в ссылке', () => {
  const byField = sample()
  record(byField, 'FIELD').observedAt = '2025-08-06'
  assert.deepEqual(evaluate(byField).missing, ['U3'])
  const byUrl = sample()
  record(byUrl, 'FIELD').url = 'https://stac.dataspace.copernicus.eu/v1/collections/sentinel-2-l2a/items/S2B_MSIL2A_20250806T061629_N0511_R034_T43UEA_20250806T083133'
  const result = evaluate(byUrl)
  assert.deepEqual(result.missing, ['U3'])
  assert.match(result.reasons.join(' '), /06\.08\.2025/)
  const current = sample()
  record(current, 'FIELD').url = 'https://stac.dataspace.copernicus.eu/v1/collections/sentinel-2-l2a/items/S2C_MSIL2A_20260806T061631_N0512_R034_T43UEA_20260806T094309'
  record(current, 'FIELD').observedAt = '2026-08-06'
  assert.equal(evaluate(current).decision, 'PAY_ADVANCE')
})

test('Служебные имена вместо района не отключают сверку площади', () => {
  for (const district of ['constructor', '__proto__', 'toString']) {
    const input = sample()
    input.policy.district = district
    input.policy.areaHa = record(input, 'POLICY').areaHa = 5000000
    for (const entry of input.evidence) if (entry.districts[0] !== '*') entry.districts = [district]
    assert.equal(evaluate(input).log.at(-1).rule, 'AREA', district)
  }
})

test('Одно поле получает аванс один раз за сезон, новый номер события и второй полис уходят человеку', () => {
  const contract = createContract()
  assert.equal(contract.submit(sample()).creditedKopecks, 60000000)
  for (const change of [
    input => { input.event.id = record(input, 'FIELD').eventId = 'DEMO-DROUGHT-2026-B' },
    input => { input.event.id = record(input, 'FIELD').eventId = 'DEMO-DROUGHT-2026 ' },
    input => { input.policy.id = record(input, 'POLICY').policyId = 'DEMO-55-002' },
  ]) {
    const input = sample()
    change(input)
    const receipt = contract.submit(input)
    if (receipt.duplicate) continue
    assert.equal(receipt.decision, 'MANUAL_REVIEW')
    assert.equal(receipt.log.at(-1).rule, 'DOUBLE_CLAIM')
    assert.equal(receipt.creditedKopecks, 0)
  }
  assert.equal(contract.submit(sample()).balanceKopecks, 60000000)
  // После передачи человеку новая заявка по тому же полю тоже не оплачивается автоматически.
  const review = createContract()
  review.submit(json('../data/scenarios/05.json'))
  const again = sample()
  again.event.id = record(again, 'FIELD').eventId = 'NEW-EVENT'
  assert.equal(review.submit(again).log.at(-1).rule, 'DOUBLE_CLAIM')
})

test('Номер акта узнаётся и без пробела после знака номера', () => {
  for (const origin of ['акт №108-р', 'Распоряжение №108-р от 04.08.2026', '# 108-р']) {
    const input = own()
    record(input, 'ACT').origin = record(input, 'MCHS').origin = origin
    stopped(input, expected.own)
  }
})

test('Условия договора подтверждает реестр страховщика, а не заявка', () => {
  for (const [name, change] of [
    ['сумма в сто раз больше', { sumKopecks: 20000000000 }], ['срок продлён', { end: '2026-10-31' }],
    ['площадь увеличена', { areaHa: 800 }], ['начало сдвинуто', { start: '2026-04-28' }]]) {
    const input = sample()
    Object.assign(input.policy, change)
    const result = evaluate(input)
    assert.equal(result.log.at(-1).rule, 'DOUBT', name)
    assert.equal(result.amountKopecks, 0)
  }
  const bare = sample()
  for (const key of ['sumKopecks', 'start', 'end', 'areaHa']) delete record(bare, 'POLICY')[key]
  assert.equal(evaluate(bare).log.at(-1).rule, 'DOUBT')
})

test('Дату события подтверждает заключение, поэтому заявка со сдвинутой датой уходит человеку', () => {
  const shifted = json('../data/scenarios/02.json')
  shifted.event.date = '2026-06-30'
  const result = evaluate(shifted)
  assert.equal(result.log.at(-1).rule, 'DOUBT')
  assert.match(result.reasons[0], /дату события/)
})

test('Заявка с письменным уведомлением позже трёх рабочих дней передаётся человеку, а с уведомлением вовремя оплачивается', () => {
  const notice = (knownAt, reportedAt) => {
    const input = sample()
    Object.assign(input.event, { knownAt, reportedAt })
    return evaluate(input)
  }
  // Страхователь узнал о событии в пятницу 10 июля, срок истекает в среду 15 июля.
  assert.equal(notice('2026-07-10', '2026-07-15').decision, 'PAY_ADVANCE')
  const late = notice('2026-07-10', '2026-07-16')
  assert.equal(late.log.at(-1).rule, 'NOTICE')
  assert.match(late.reasons[0], /8\.6\.3\.1.*15\.07\.2026/)
  assert.deepEqual(notice('2026-07-10', '10.07.2026').missing, ['event.reportedAt'])
  assert.equal(notice('2026-07-10', undefined).decision, 'PAY_ADVANCE')
})

test('Рабочие дни считаются без выходных и праздников из Трудового кодекса', async () => {
  const { addWorkingDays, isWorkingDay } = await import('../src/calendar.js')
  assert.equal(addWorkingDays('2026-07-10', 3), '2026-07-15')
  assert.equal(addWorkingDays('2026-06-11', 3), '2026-06-17')
  assert.equal(addWorkingDays('2026-07-06', 3), '2026-07-09')
  assert.equal(isWorkingDay('2026-06-12'), false)
  assert.equal(isWorkingDay('2026-07-11'), false)
})

test('Продукт с обязательным выездом эксперта требует три независимых источника', () => {
  const strict = { ...reference, minIndependentSources: 3 }
  assert.equal(evaluate(sample(), strict).decision, 'PAY_ADVANCE')
  const two = sample()
  record(two, 'FIELD').issuer = record(two, 'POLICY').issuer
  record(two, 'FIELD').method = 'insurer_monitoring'
  assert.equal(evaluate(two).decision, 'PAY_ADVANCE')
  const result = evaluate(two, strict)
  assert.equal(result.log.at(-1).rule, 'SOURCES_MISSING')
  assert.match(result.reasons[0], /первоисточников: 3/)
  const wallet = createContract({ reference: strict })
  assert.equal(wallet.submit(two).creditedKopecks, 0)
  assert.equal(createContract().submit(two).creditedKopecks, 60000000)
})

test('Режим ЧС ниже регионального уровня исключён пунктом 4.3.1 правил страхования', () => {
  const [key, act] = Object.entries(reference.acts)[0]
  const local = { ...reference, acts: { [key]: { ...act, level: 'municipal' } } }
  const result = evaluate(sample(), local)
  assert.deepEqual(result.missing, ['U1'])
  assert.match(result.reasons.join(' '), /4\.3\.1/)
})
