// Сверка Solidity-версии с JS-ядром. Одни и те же заявки проходят через submit из src/wallet.js
// и через submit контракта в EVM. Сравнивается ответ целиком, при любом расхождении код выхода 1.
import { readFileSync, writeFileSync } from 'node:fs'
import { id } from 'ethers'
import { createContract } from '../src/wallet.js'
import { reference } from '../src/reference.js'
import { applyPatch } from '../src/traps.js'
import { compile, createChain, embed, encodeInput, file, readResult, settings, sizeLimit } from './lib.mjs'

// Датой рассмотрения служит срез справочника. Она передаётся и в JS, и в контракт.
const AS_OF = reference.asOf
const MAX_SAFE = Number.MAX_SAFE_INTEGER

const load = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'))
const scenario = number => load('data/scenarios/' + number + '.json')
const expected = load('tests/expected.json')
const trapsExpected = load('tests/traps.expected.json')
const traps = load('data/traps/variants.json')
const base = () => load('data/' + traps.base)
const vary = patch => applyPatch(base(), patch)
const doc = (input, name) => input.evidence.find(record => record.id === name)
const edit = change => {
  const input = base()
  change(input)
  return input
}
const without = (input, ...names) => {
  input.evidence = input.evidence.filter(record => !names.includes(record.id))
  return input
}
const renamed = (input, policyId, fieldId = input.policy.fieldId) => {
  input.policy.id = doc(input, 'POLICY').policyId = policyId
  input.policy.fieldId = doc(input, 'FIELD').fieldId = fieldId
  return input
}
// Реестр и заключение повторяют заявку: условия договора в записи U2, дата события в записи U3.
const fit = input => {
  const { sumKopecks, start, end, areaHa } = input.policy
  if (doc(input, 'POLICY')) Object.assign(doc(input, 'POLICY'), { sumKopecks, start, end, areaHa })
  if (doc(input, 'FIELD')) doc(input, 'FIELD').damageDate = input.event.date
  return input
}
// Та же заявка с другим номером события.
const another = (input, eventId) => {
  input.event.id = doc(input, 'FIELD').eventId = eventId
  return input
}

// ── Набор входов. В want задано ожидание, с которым сверяется JS-ядро до сравнения с контрактом.

const cases = []
const single = (group, name, input, want, extra = {}) => cases.push({ group, name, steps: [{ input, want }], ...extra })
const chain = (name, steps) => cases.push({ group: 'Цепочка', name, steps })

for (const [number, want] of Object.entries(expected)) {
  single('Сценарий', number, scenario(number),
    { decision: want.decision, state: want.state, amountKopecks: String(want.amountKopecks) })
}
single('Ловушка', 'own.json', load('data/traps/own.json'), trapsExpected.own)
for (const variant of traps.variants) {
  single('Вариант', variant.id + ' · ' + variant.title, vary(variant.patch), trapsExpected[variant.id])
}

const waiting = { decision: 'NOT_ENOUGH_DATA', state: 'WAITING_DATA', creditedKopecks: '0', balanceKopecks: '0', duplicate: false }
const paid = { decision: 'PAY_ADVANCE', state: 'ADVANCE_PAID', amountKopecks: '60000000', creditedKopecks: '60000000', balanceKopecks: '60000000', duplicate: false }
const replay = { ...paid, creditedKopecks: '0', duplicate: true }
chain('04 → 01 → 01', [
  { label: '04 · ожидание', input: scenario('04'), want: waiting },
  { label: '01 · выплата 600 000 ₽', input: scenario('01'), want: paid },
  { label: '01 · повтор без начисления', input: scenario('01'), want: replay },
])
chain('04 → 04 → 01', [
  { label: '04 · ожидание', input: scenario('04'), want: waiting },
  { label: '04 · снова ожидание', input: scenario('04'), want: waiting },
  { label: '01 · выплата', input: scenario('01'), want: paid },
])
chain('05 → 01', [
  { label: '05 · передано человеку', input: scenario('05'), want: { state: 'MANUAL_REVIEW', duplicate: false } },
  { label: '01 · решение не меняется', input: scenario('01'), want: { state: 'MANUAL_REVIEW', rule: 'NO_DAMAGE', creditedKopecks: '0', balanceKopecks: '0', duplicate: true } },
])
chain('02 → 01', [
  { label: '02 · отказ', input: scenario('02'), want: { state: 'REJECTED', duplicate: false } },
  { label: '01 · отказ остаётся', input: scenario('01'), want: { state: 'REJECTED', rule: 'COVERAGE', creditedKopecks: '0', balanceKopecks: '0', duplicate: true } },
])
chain('два полиса на разные поля в одном кошельке', [
  { label: 'первый полис', input: scenario('01'), want: paid },
  { label: 'второй полис, другое поле', input: renamed(scenario('01'), 'DEMO-55-002', 'DEMO-FIELD-02'), want: { ...paid, balanceKopecks: '120000000' } },
  { label: 'повтор первого', input: scenario('01'), want: { ...replay, balanceKopecks: '120000000' } },
])
const huge = name => renamed(fit(edit(input => { input.policy.sumKopecks = MAX_SAFE })), name, 'FIELD-' + name)
chain('переполнение кошелька', [
  { label: 'аванс 1 из трёх', input: huge('BIG-1'), want: { rule: 'ALL_CONFIRMED', balanceKopecks: '2702159776422297' } },
  { label: 'аванс 2 из трёх', input: huge('BIG-2'), want: { rule: 'ALL_CONFIRMED', balanceKopecks: '5404319552844594' } },
  { label: 'аванс 3 из трёх', input: huge('BIG-3'), want: { rule: 'ALL_CONFIRMED', balanceKopecks: '8106479329266891' } },
  { label: 'четвёртый не помещается', input: huge('BIG-4'), want: { error: 'переполнение кошелька' } },
  { label: 'обычная заявка после отказа', input: scenario('01'), want: { rule: 'ALL_CONFIRMED', creditedKopecks: '60000000', balanceKopecks: '8106479389266891' } },
])
// Одно поле получает аванс один раз за сезон.
const held = { decision: 'MANUAL_REVIEW', state: 'MANUAL_REVIEW', rule: 'DOUBLE_CLAIM', amountKopecks: '0', creditedKopecks: '0', balanceKopecks: '60000000', duplicate: false }
chain('одно поле, один аванс за сезон', [
  { label: 'первая заявка', input: scenario('01'), want: paid },
  { label: 'новый номер события', input: another(scenario('01'), 'DEMO-DROUGHT-2026-B'), want: held },
  { label: 'номер события с пробелом в конце даёт ту же заявку', input: another(scenario('01'), 'DEMO-DROUGHT-2026 '), want: replay },
  { label: 'второй полис на то же поле', input: renamed(scenario('01'), 'DEMO-55-002'), want: held },
  { label: 'номер поля с пробелом в конце', input: another(renamed(scenario('01'), 'DEMO-55-003', 'DEMO-FIELD-01 '), 'DEMO-DROUGHT-2026-C'), want: held },
  { label: 'повтор задержанной заявки', input: another(scenario('01'), 'DEMO-DROUGHT-2026-B'), want: { ...held, duplicate: true } },
  { label: 'повтор первой заявки', input: scenario('01'), want: replay },
])
chain('поле после передачи человеку', [
  { label: '05 · передано человеку', input: scenario('05'), want: { rule: 'NO_DAMAGE', state: 'MANUAL_REVIEW' } },
  { label: 'новое событие по тому же полю', input: another(scenario('01'), 'NEW-EVENT'), want: { ...held, balanceKopecks: '0' } },
])
chain('ожидание не занимает поле', [
  { label: '04 · ожидание', input: scenario('04'), want: waiting },
  { label: 'другая заявка по полю получает аванс', input: another(scenario('01'), 'DEMO-DROUGHT-2026-B'), want: paid },
  { label: 'первая заявка с данными уходит человеку', input: scenario('01'), want: held },
])
chain('отказ не занимает поле', [
  { label: '02 · отказ', input: scenario('02'), want: { state: 'REJECTED' } },
  { label: 'другая заявка по полю получает аванс', input: another(scenario('01'), 'DEMO-DROUGHT-2026-B'), want: paid },
])
chain('заявка без идентификаторов не хранится', [
  { label: 'пустой объект', input: {}, want: { rule: 'INPUT', duplicate: false } },
  { label: 'пустой объект ещё раз', input: {}, want: { rule: 'INPUT', duplicate: false } },
])

const edge = (name, input, rule, extra) => single('Граница', name, input, typeof rule === 'string' ? { rule } : rule, extra)
const late = day => vary({ ...traps.variants.find(variant => variant.id === 'late-policy').patch, policy: { issuedAt: day, start: day } })
const trainingAct = revokedAt => {
  const input = without(load('data/traps/own.json'), 'MCHS')
  Object.assign(doc(input, 'ACT'), { origin: 'DEMO-ACT-09', url: 'urn:demo:act:09', simulated: true, revokedAt })
  return input
}

// Даты. Все границы включительно.
edge('asOf равен дате заключения 06.08.2026', base(), 'ALL_CONFIRMED', { asOf: '2026-08-06' })
edge('asOf на день раньше заключения', base(), 'EVIDENCE_MISSING', { asOf: '2026-08-05' })
edge('asOf равен дате события 10.07.2026', base(), 'EVIDENCE_MISSING', { asOf: '2026-07-10' })
edge('asOf на день раньше события', base(), 'INPUT', { asOf: '2026-07-09' })
edge('событие в последний день полиса', fit(vary({ policy: { end: '2026-07-10' } })), 'ALL_CONFIRMED')
edge('полис истёк накануне события', vary({ policy: { end: '2026-07-09' } }), 'COVERAGE')
edge('событие в первый день полиса', fit(vary({ policy: { start: '2026-07-10' } })), 'ALL_CONFIRMED')
edge('полис начинается на следующий день после события', vary({ policy: { start: '2026-07-11' } }), 'COVERAGE')
edge('полис оформлен в день начала засухи 18.06.2026',
  vary({ policy: { issuedAt: '2026-06-18' }, evidence: { POLICY: { date: '2026-06-18' } } }), 'ALL_CONFIRMED')
edge('полис оформлен на следующий день после начала засухи', vary({ policy: { issuedAt: '2026-06-19' } }), 'HAZARD')
edge('событие в день начала засухи', fit(vary({ event: { date: '2026-06-18' } })), 'ALL_CONFIRMED')
edge('событие накануне начала засухи', vary({ event: { date: '2026-06-17' } }), 'HAZARD')
edge('событие в день отмены режима 24.09.2026',
  fit(vary({ event: { date: '2026-09-24' }, evidence: { FIELD: { date: '2026-09-25' } } })), 'ALL_CONFIRMED')
edge('событие на следующий день после отмены режима',
  vary({ event: { date: '2026-09-25' }, evidence: { FIELD: { date: '2026-09-26' } } }), 'PERIOD')
edge('полис оформлен в день введения ЧС 04.08.2026', late('2026-08-04'), 'COVERAGE')
edge('полис оформлен накануне введения ЧС', late('2026-08-03'), 'HAZARD')
edge('заключение датировано днём события', vary({ evidence: { FIELD: { date: '2026-07-10' } } }), 'ALL_CONFIRMED')
edge('заключение на день раньше события', vary({ evidence: { FIELD: { date: '2026-07-09' } } }), 'EVIDENCE_MISSING')
edge('учебный акт вне справочника, отмена в заявке 24.09', trainingAct('2026-09-24'), 'EVIDENCE_MISSING')
edge('учебный акт вне справочника, отмена в заявке 27.09', trainingAct('2026-09-27'), 'EVIDENCE_MISSING')
edge('несуществующая дата 31.09 в сроке полиса', vary({ policy: { end: '2026-09-31' } }), 'INPUT')
edge('29 февраля невисокосного года', vary({ policy: { issuedAt: '2026-02-29' } }), 'INPUT')
edge('29 февраля високосного года',
  vary({ policy: { issuedAt: '2024-02-29' }, evidence: { POLICY: { date: '2024-02-29' } } }), 'ALL_CONFIRMED')
edge('начало полиса позже окончания', vary({ policy: { start: '2026-10-01' } }), 'INPUT')

// Площадь. Запись района в справочнике добавляется только на время прогона.
const regionLimit = reference.sownAreaHa['Омская область'].value
const districtLimit = value => ref => {
  ref.sownAreaHa['Оконешниковский район'] = { value, year: 2026 }
  return () => delete ref.sownAreaHa['Оконешниковский район']
}
// Для района без записи о территории и без записи УГМС действует только посевная площадь региона.
const elsewhere = (areaHa, district = 'Черлакский район') => fit(edit(input => {
  Object.assign(input.policy, { district, areaHa })
  for (const record of input.evidence) if (record.districts[0] !== '*') record.districts = [district]
}))
edge('площадь ровно на пределе региона', elsewhere(regionLimit), 'ALL_CONFIRMED')
edge('площадь на 1 га больше предела', elsewhere(regionLimit + 1), 'AREA')
edge('площадь на 1 м² больше предела', elsewhere(regionLimit + 0.0001), 'AREA')
// Поле не может быть больше всей территории района.
const territory = reference.districtAreaHa['Оконешниковский район'].value
edge('площадь ровно на границе территории района', fit(vary({ policy: { areaHa: territory } })), 'ALL_CONFIRMED')
edge('площадь на 1 га больше территории района', fit(vary({ policy: { areaHa: territory + 1 } })), 'AREA')
edge('район в другом написании, площадь больше территории',
  fit(vary({ policy: { district: ' оконешниковский  РАЙОН', areaHa: territory + 1 } })), 'AREA')
edge('район без записи о территории, та же площадь', elsewhere(territory + 1), 'ALL_CONFIRMED')
edge('предел района 79 га при поле 80 га', base(), 'AREA', { tune: districtLimit(79) })
edge('предел района 80 га при поле 80 га', base(), 'ALL_CONFIRMED', { tune: districtLimit(80) })
edge('запись района важнее записи региона', elsewhere(regionLimit + 1), 'ALL_CONFIRMED', { tune: ref => {
  ref.sownAreaHa['Черлакский район'] = { value: 3000000, year: 2026 }
  return () => delete ref.sownAreaHa['Черлакский район']
} })

// Акты и зона.
const otherZone = { condition: 'U1', issuer: 'Учебный орган власти', method: 'legal_act', origin: 'DEMO-ACT-03',
  url: 'urn:demo:act:03', date: '2026-08-04', region: 'Омская область', districts: ['Колосовский район'],
  landUse: 'agricultural_production', status: 'verified', finding: 'emergency', simulated: true }
edge('два акта с разной зоной', vary({ evidence: { ACT2: otherZone } }), 'ACT_CONFLICT')
edge('земля не используется в сельхозпроизводстве', vary({ policy: { agriculturalUse: false } }), 'ZONE')
edge('у известного акта подменена дата', vary({ evidence: { ACT: { date: '2026-07-01' } } }), 'EVIDENCE_MISSING')
edge('у известного акта подменена зона', vary({ evidence: { ACT: { districts: ['Колосовский район'] } } }), 'ALL_CONFIRMED')
edge('сообщение МЧС без акта', vary({ evidence: { ACT: null } }), 'EVIDENCE_MISSING')
edge('метод акта с пробелом и дефисом', vary({ evidence: { ACT: { method: ' Legal-Act' } } }), 'ALL_CONFIRMED')
edge('номер акта с пробелами по краям', vary({ evidence: { ACT: { origin: ' 5500202608040002 ' } } }), 'ALL_CONFIRMED')
edge('учебный акт прошлого сезона',
  vary({ evidence: { MCHS: null, ACT: { ...otherZone, districts: ['*'], date: '2025-08-04' } } }), 'EVIDENCE_MISSING')

// Ущерб.
const second = change => edit(input => input.evidence.push({ ...doc(input, 'FIELD'), id: 'FIELD2', ...change }))
edge('заключения damage и no_damage противоречат друг другу', second({ origin: 'DEMO-EXPERT-002',
  url: 'urn:demo:assessment:002', issuer: 'Комиссия (учебная)', method: 'commission_act', finding: 'no_damage' }), 'FIELD_CONFLICT')
edge('заключение по другому событию', vary({ evidence: { FIELD: { eventId: 'DEMO-OTHER' } } }), 'EVIDENCE_MISSING')
edge('заключение по другому полю', vary({ evidence: { FIELD: { fieldId: 'DEMO-FIELD-02' } } }), 'EVIDENCE_MISSING')
edge('метод заключения в другом регистре', vary({ evidence: { FIELD: { method: 'Satellite Assessment' } } }), 'ALL_CONFIRMED')
edge('метод заключения вне списка', vary({ evidence: { FIELD: { method: 'news' } } }), 'EVIDENCE_MISSING')
edge('заключение комиссии вместо снимка', vary({ evidence: { FIELD: { method: 'commission_act' } } }), 'ALL_CONFIRMED')
edge('заключение ссылается на номер акта с пробелами',
  vary({ evidence: { FIELD: { origin: ' 5500202608040002 ' } } }), 'EVIDENCE_MISSING')
edge('лишний документ с неизвестным условием U4', second({ condition: 'U4' }), 'ALL_CONFIRMED')
edge('ущерба нет и акта нет', without(scenario('05'), 'ACT', 'MCHS'), 'EVIDENCE_MISSING')

// Независимость источников.
const one = 'Одна организация (учебная)'
edge('все источники с одним issuer',
  vary({ evidence: { ACT: { issuer: one }, MCHS: { issuer: one }, POLICY: { issuer: one }, FIELD: { issuer: one } } }), 'SOURCES_MISSING')
edge('issuer отличается только регистром и пробелами', vary({ evidence: { ACT: { issuer: 'Учебная служба' },
  POLICY: { issuer: ' учебная служба ' }, FIELD: { issuer: 'УЧЕБНАЯ СЛУЖБА' } } }), 'SOURCES_MISSING')
edge('спорное авторство первоисточника не засчитано', edit(input => {
  input.evidence.push({ ...doc(input, 'FIELD'), id: 'FIELD2', issuer: 'Другая служба (учебная)' })
  doc(input, 'POLICY').issuer = doc(input, 'ACT').issuer
}), 'SOURCES_MISSING')
edge('у акта приоритет в группе с общим origin',
  vary({ evidence: { POLICY: { origin: '5500202608040002' } } }), 'ALL_CONFIRMED')
edge('паросочетание требует перестановки', edit(input => {
  const agency = 'Ведомство А (учебное)'
  doc(input, 'ACT').issuer = doc(input, 'FIELD').issuer = agency
  doc(input, 'POLICY').method = 'satellite_assessment'
  input.evidence = ['FIELD', 'ACT', 'POLICY'].map(name => doc(input, name))
}), 'ALL_CONFIRMED')

// Сумма и аванс.
const sum = sumKopecks => fit(vary({ policy: { sumKopecks } }))
edge('полкопейки округляются вверх · 123456785', sum(123456785), { rule: 'ALL_CONFIRMED', amountKopecks: '37037036' })
edge('наименьшая сумма 2 копейки', sum(2), { rule: 'ALL_CONFIRMED', amountKopecks: '1' })
edge('сумма 1 копейка не даёт аванса', sum(1), 'INPUT')
edge('наибольшая сумма 2^53 − 1', sum(MAX_SAFE), { rule: 'ALL_CONFIRMED', amountKopecks: '2702159776422297' })
edge('сумма 2^53 вне точности', sum(2 ** 53), 'INPUT')
edge('дробная сумма', sum(100.5), 'INPUT')

// Ошибки входа.
edge('пустой объект', {}, 'INPUT')
edge('пустой список документов', edit(input => { input.evidence = [] }), 'EVIDENCE_MISSING')
edge('evidence не список', edit(input => { input.evidence = null }), 'INPUT')
edge('повтор идентификатора документа', second({ id: 'FIELD' }), 'INPUT')
edge('доля аванса 0,25', vary({ policy: { advanceShare: 0.25 } }), 'INPUT')
edge('agriculturalUse строкой', vary({ policy: { agriculturalUse: 'да' } }), 'INPUT')
edge('полис другой программы', vary({ policy: { program: 'Урожай' } }), 'COVERAGE')
edge('риск не покрыт полисом', vary({ event: { risk: 'Град' } }), 'COVERAGE')

// ── Второй круг. Изменения ядра после слияния с веткой команды.

const own = () => load('data/traps/own.json')
const actAs = (input, origin) => {
  doc(input, 'ACT').origin = doc(input, 'MCHS').origin = origin
  return input
}

// Акт узнаётся по номеру опубликования или по псевдониму целым словом.
for (const [name, origin] of [
  ['номер распоряжения 108-р', '108-р'],
  ['полный текст распоряжения', 'Распоряжение Губернатора Омской области от 04.08.2026 № 108-р'],
  ['номер опубликования с ведущим нулём', '05500202608040002'],
  ['номер опубликования полноширинными цифрами', '５５００２０２６０８０４０００２'],
  ['ссылка на публикацию вместо номера', 'http://publication.pravo.gov.ru/document/5500202608040002'],
]) edge('акт записан иначе · ' + name, actAs(own(), origin), 'PERIOD')
for (const [name, origin, rule] of [
  ['1108-р, другой номер', '1108-р', 'EVIDENCE_MISSING'],
  ['108-ра, буква вплотную справа', '108-ра', 'EVIDENCE_MISSING'],
  ['приказ108-р, буква вплотную слева', 'приказ108-р', 'EVIDENCE_MISSING'],
  ['№108-р без пробела, знак номера считается разделителем', 'акт №108-р', 'ALL_CONFIRMED'],
  ['#108-р, решётка вместо знака номера', 'акт #108-р', 'ALL_CONFIRMED'],
  ['акт № 108-Р., знаки вокруг и заглавная', 'акт № 108-Р.', 'ALL_CONFIRMED'],
  ['2108-р и 108-р, подходит второе вхождение', '2108-р и 108-р', 'ALL_CONFIRMED'],
]) edge('псевдоним акта · ' + name, vary({ evidence: { ACT: { origin } } }), rule)

// Акт вне справочника положительно не принимается.
const foreign = change => vary({ evidence: { MCHS: null, ACT: change } })
edge('неизвестный акт, записан как омский',
  foreign({ origin: 'NSO-77-р', url: 'urn:demo:act:nso', issuer: 'Губернатор Новосибирской области' }), 'EVIDENCE_MISSING')
edge('неизвестный акт другого региона', foreign({ origin: 'NSO-77-р', url: 'urn:demo:act:nso', region: 'Новосибирская область' }), 'ZONE')
edge('хозяйство в другом регионе', vary({ policy: { region: 'Новосибирская область' } }), 'ZONE')
edge('лишний неизвестный акт не мешает выплате', edit(input => input.evidence.push(
  { ...doc(input, 'ACT'), id: 'FLOOD', origin: 'FLOOD-1', url: 'urn:demo:act:flood', date: '2026-04-10' })), 'ALL_CONFIRMED')
edge('ссылка известного акта при чужом номере', vary({ evidence: { ACT: { origin: 'другой номер' } } }), 'EVIDENCE_MISSING')
edge('ссылка известного акта при чужом номере и чужой зоне',
  vary({ evidence: { MCHS: null, ACT: { origin: 'другой номер', districts: ['Колосовский район'] } } }), 'EVIDENCE_MISSING')
edge('номер известного акта при чужой ссылке', vary({ evidence: { ACT: { url: 'urn:demo:act:copy' } } }), 'EVIDENCE_MISSING')
edge('ссылка на файл публикации с номером акта',
  vary({ evidence: { ACT: { url: 'http://publication.pravo.gov.ru/file/pdf?eoNumber=5500202608040002' } } }), 'ALL_CONFIRMED')
edge('дата отмены из заявки не читается', edit(input => {
  Object.assign(input, own())
  doc(input, 'ACT').revokedAt = '2026-09-30'
}), 'PERIOD')

edge('акт отменён, второй акт вне зоны, отказ по зоне',
  edit(input => { Object.assign(input, own()); input.evidence.push({ ...otherZone, id: 'ACT2' }) }), 'ZONE')

// Пересказ акта в U3 при любой записи.
edge('заключение с номером распоряжения вместо origin', vary({ evidence: { FIELD: { origin: '108-р' } } }), 'EVIDENCE_MISSING')
edge('заключение со ссылкой акта из пакета', edit(input => { doc(input, 'FIELD').url = doc(input, 'ACT').url }), 'EVIDENCE_MISSING')
edge('заключение со ссылкой на файл публикации',
  vary({ evidence: { FIELD: { url: 'http://publication.pravo.gov.ru/file/pdf?eoNumber=5500202608040002' } } }), 'EVIDENCE_MISSING')
edge('заключение со ссылкой сообщения МЧС', edit(input => { doc(input, 'FIELD').url = doc(input, 'MCHS').url.toUpperCase() }), 'EVIDENCE_MISSING')

// Покрытие началось после введения режима ЧС.
const startsAt = start => fit(vary({ policy: { start }, event: { date: '2026-08-10' }, evidence: { FIELD: { date: '2026-08-12' } } }))
edge('покрытие начинается 05.08, после введения ЧС', startsAt('2026-08-05'), 'COVERAGE')
edge('покрытие начинается в день введения ЧС', startsAt('2026-08-04'), 'COVERAGE')
edge('покрытие начинается накануне введения ЧС', startsAt('2026-08-03'), 'ALL_CONFIRMED')
edge('полис оформлен в день введения ЧС, покрытие с 01.05', vary({ policy: { issuedAt: '2026-08-04' },
  event: { date: '2026-08-10' }, evidence: { FIELD: { date: '2026-08-12' }, POLICY: { date: '2026-08-04' } } }), 'COVERAGE')

// Наблюдение УГМС при другом написании района и риска.
const bought = (district, risk) => vary({ policy: { district, issuedAt: '2026-07-01', start: '2026-07-01', risks: [risk] }, event: { risk } })
edge('район с пробелом в конце', bought('Оконешниковский район ', 'Почвенная засуха'), 'HAZARD')
edge('район строчными с двойным пробелом', bought('оконешниковский  район', 'Почвенная засуха'), 'HAZARD')
edge('риск записан одним словом «Засуха»', bought('Оконешниковский район', 'Засуха'), 'HAZARD')
edge('риск записан как «засуха почвенная»', bought('Оконешниковский район', 'засуха почвенная'), 'HAZARD')
edge('другой риск, событие раньше начала засухи',
  fit(vary({ policy: { risks: ['Суховей'] }, event: { risk: 'Суховей', date: '2026-06-17' } })), 'ALL_CONFIRMED')
edge('программа и риск в другом написании',
  vary({ policy: { program: 'ЧС ', region: 'Омская  область', risks: ['почвенная засуха'] } }), 'ALL_CONFIRMED')
edge('программа «Чс» с полноширинным пробелом, риск через «ё»',
  vary({ policy: { program: '　Чс', risks: ['Почвённая засуха'] } }), 'ALL_CONFIRMED')

// Наблюдение относится только к своему сезону. Срез и акт 2027 года добавляются на время прогона.
const season2027 = ref => {
  const asOf = ref.asOf
  ref.asOf = '2027-12-01'
  ref.acts['ACT-2027'] = { number: 'учебный 2027', date: '2027-08-04', region: 'Омская область',
    districts: ['*'], landUse: 'agricultural_production' }
  return () => {
    ref.asOf = asOf
    delete ref.acts['ACT-2027']
  }
}
edge('сезон 2027 года, запись УГМС за 2026 год не применяется', (() => {
  const input = JSON.parse(JSON.stringify(base()).replaceAll('2026-', '2027-'))
  Object.assign(doc(input, 'ACT'), { origin: 'ACT-2027', url: 'urn:demo:act:2027' })
  Object.assign(doc(input, 'MCHS'), { origin: 'ACT-2027' })
  return input
})(), 'ALL_CONFIRMED', { tune: season2027, asOf: '2027-12-01' })

// Для района без записи УГМС ориентиром служит начало явлений по преамбуле акта, 01.06.2026.
const cherlak = day => fit(edit(input => {
  Object.assign(input.policy, { district: 'Черлакский район', issuedAt: day, start: day })
  doc(input, 'POLICY').date = day
  for (const record of input.evidence) if (record.districts[0] !== '*') record.districts = ['Черлакский район']
}))
edge('район без записи УГМС, полис от 01.07', cherlak('2026-07-01'), 'HAZARD')
edge('район без записи УГМС, полис от 01.06', cherlak('2026-06-01'), 'HAZARD')
edge('район без записи УГМС, полис от 31.05', cherlak('2026-05-31'), 'ALL_CONFIRMED')

// DOUBT ставится, если проверенный документ не учтён либо запись реестра внесена не в день оформления.
const negative = change => edit(input => input.evidence.push({ ...scenario('05').evidence.at(-1), id: 'ND', ...change }))
edge('no_damage без eventId', negative({ eventId: undefined }), 'DOUBT')
edge('no_damage без fieldId', negative({ fieldId: undefined }), 'DOUBT')
edge('no_damage с методом вне списка', negative({ method: 'commission_report' }), 'DOUBT')
edge('no_damage без eventId, вывод «No-Damage »', negative({ eventId: undefined, finding: 'No-Damage ' }), 'DOUBT')
edge('no_damage с условием «u3»', negative({ condition: 'u3' }), 'FIELD_CONFLICT')
edge('no_damage с выводом «No damage»', negative({ finding: 'No damage' }), 'FIELD_CONFLICT')
edge('no_damage со статусом «Verified»', negative({ status: 'Verified' }), 'FIELD_CONFLICT')
edge('no_damage без проверки не мешает выплате', negative({ status: 'unverified' }), 'ALL_CONFIRMED')
edge('запись реестра policy_terminated',
  edit(input => input.evidence.push({ ...doc(input, 'POLICY'), id: 'TERMINATED', finding: 'policy_terminated' })), 'DOUBT')
edge('сообщение no_emergency',
  edit(input => input.evidence.push({ ...doc(input, 'MCHS'), id: 'NO-ES', finding: 'no_emergency' })), 'DOUBT')
edge('чужая запись реестра policy_record не вызывает сомнений',
  edit(input => input.evidence.push({ ...doc(input, 'POLICY'), id: 'POLICY2', policyId: 'DEMO-55-777' })), 'ALL_CONFIRMED')
edge('запись реестра датирована 05.08', vary({ evidence: { POLICY: { date: '2026-08-05' } } }), 'DOUBT')

// День съёмки и имя сцены Sentinel.
const scene = 'https://stac.dataspace.copernicus.eu/v1/collections/sentinel-2-l2a/items/'
edge('observedAt прошлого года', vary({ evidence: { FIELD: { observedAt: '2025-08-06' } } }), 'EVIDENCE_MISSING')
edge('observedAt в день события', vary({ evidence: { FIELD: { observedAt: '2026-07-10' } } }), 'ALL_CONFIRMED')
edge('observedAt накануне события', vary({ evidence: { FIELD: { observedAt: '2026-07-09' } } }), 'EVIDENCE_MISSING')
edge('observedAt позже даты заключения', vary({ evidence: { FIELD: { observedAt: '2026-08-07' } } }), 'EVIDENCE_MISSING')
edge('observedAt 32 июля', vary({ evidence: { FIELD: { observedAt: '2026-07-32' } } }), 'EVIDENCE_MISSING')
edge('observedAt не дата', vary({ evidence: { FIELD: { observedAt: 'вчера' } } }), 'EVIDENCE_MISSING')
edge('сцена 2025 года в ссылке',
  vary({ evidence: { FIELD: { url: scene + 'S2B_MSIL2A_20250806T061629_N0511_R034_T43UEA_20250806T083133' } } }), 'EVIDENCE_MISSING')
edge('сцена 2025 года в поле product',
  vary({ evidence: { FIELD: { product: 'S2B_MSIL2A_20250806T061629_N0511_R034_T43UEA_20250806T083133' } } }), 'EVIDENCE_MISSING')
edge('сцена этого года до события',
  vary({ evidence: { FIELD: { url: scene + 'S2C_MSIL2A_20260701T061631_N0512_R034_T43UEA_20260701T094309' } } }), 'EVIDENCE_MISSING')
edge('сцена и observedAt 06.08.2026', vary({ evidence: { FIELD: { observedAt: '2026-08-06',
  url: scene + 'S2C_MSIL2A_20260806T061631_N0512_R034_T43UEA_20260806T094309' } } }), 'ALL_CONFIRMED')

// Дата рассмотрения ограничена срезом справочника.
edge('asOf на день позже среза', base(), 'INPUT', { asOf: '2026-12-17' })
edge('asOf несуществующей датой', base(), 'INPUT', { asOf: '2026-02-29' })
edge('asOf числом', base(), 'INPUT', { asOf: 2026 })
edge('asOf словом', base(), 'INPUT', { asOf: 'завтра' })
edge('asOf не передан, берётся срез', base(), 'ALL_CONFIRMED', { asOf: null })
edge('asOf не передан, заключение датировано будущим',
  vary({ evidence: { FIELD: { date: '2027-01-15' } } }), 'EVIDENCE_MISSING', { asOf: null })

// Служебные имена вместо района не отключают сверку площади.
for (const district of ['constructor', '__proto__', 'toString']) {
  edge('район «' + district + '» при площади 5 млн га', edit(input => {
    Object.assign(input.policy, { district, areaHa: 5000000 })
    for (const record of input.evidence) if (record.districts[0] !== '*') record.districts = [district]
  }), 'AREA')
}

// ── Третий круг: срок уведомления, условия договора по реестру, территория района, порог источников, уровень ЧС.

// Письменное уведомление подаётся в течение трёх рабочих дней после дня, когда страхователь узнал о событии.
const told = (knownAt, reportedAt, input = base()) => {
  Object.assign(input.event, { knownAt, reportedAt })
  return input
}
// 10.07.2026 приходится на пятницу, срок истекает в среду 15.07.
edge('уведомление в последний день срока', told('2026-07-10', '2026-07-15'), 'ALL_CONFIRMED')
edge('уведомление на день позже срока', told('2026-07-10', '2026-07-16'), 'NOTICE')
edge('уведомление в день события', told('2026-07-10', '2026-07-10'), 'ALL_CONFIRMED')
edge('уведомление датировано раньше, чем узнал', told('2026-07-10', '2026-07-09'), 'ALL_CONFIRMED')
// 10.06.2026 приходится на среду, 12.06 праздник, затем выходные, поэтому срок истекает во вторник 16.06.
const june = () => fit(vary({ event: { date: '2026-06-10' } }))
const inCherlak = input => {
  input.policy.district = 'Черлакский район'
  for (const record of input.evidence) if (record.districts[0] !== '*') record.districts = ['Черлакский район']
  return input
}
edge('срок через праздник 12 июня, уведомление 16.06', told('2026-06-10', '2026-06-16', inCherlak(june())), 'ALL_CONFIRMED')
edge('срок через праздник 12 июня, уведомление 17.06', told('2026-06-10', '2026-06-17', inCherlak(june())), 'NOTICE')
edge('дата уведомления не в формате', told('2026-07-10', '10.07.2026'), 'INPUT')
edge('дата «узнал» словом', told('вчера', '2026-07-15'), 'INPUT')
edge('дата уведомления 30 февраля', told('2026-02-27', '2026-02-30'), 'INPUT')
edge('дата уведомления позже дня рассмотрения', told('2026-07-10', '2026-12-17'), 'INPUT')
edge('задано только knownAt', told('2026-07-10', undefined), 'ALL_CONFIRMED')
edge('задано только reportedAt, спустя месяц', told(undefined, '2026-08-10'), 'ALL_CONFIRMED')
edge('опоздание с уведомлением при нехватке источников',
  told('2026-07-10', '2026-07-16', vary({ evidence: { POLICY: { issuer: one }, ACT: { issuer: one }, FIELD: { issuer: one } } })), 'SOURCES_MISSING')
edge('опоздание с уведомлением и запись реестра от 05.08',
  told('2026-07-10', '2026-07-16', vary({ evidence: { POLICY: { date: '2026-08-05' } } })), 'NOTICE')
const noticeDays = days => ref => {
  const before = ref.noticeWorkingDays
  ref.noticeWorkingDays = days
  return () => { ref.noticeWorkingDays = before }
}
edge('срок пять рабочих дней, уведомление 17.07', told('2026-07-10', '2026-07-17'), 'ALL_CONFIRMED', { tune: noticeDays(5) })
edge('срок пять рабочих дней, уведомление 20.07', told('2026-07-10', '2026-07-20'), 'NOTICE', { tune: noticeDays(5) })

// Условия договора подтверждает реестр. В этих входах заявка расходится с записью реестра.
edge('страховая сумма в заявке в 100 раз больше, чем в реестре', vary({ policy: { sumKopecks: 20000000000 } }), 'DOUBT')
edge('начало страхования в заявке раньше, чем в реестре', vary({ policy: { start: '2026-04-29' } }), 'DOUBT')
edge('окончание страхования в заявке позже, чем в реестре', vary({ policy: { end: '2026-10-31' } }), 'DOUBT')
edge('площадь в заявке больше, чем в реестре', vary({ policy: { areaHa: 81 } }), 'DOUBT')
edge('площадь в заявке на 0,5 га больше, чем в реестре', vary({ policy: { areaHa: 80.5 } }), 'DOUBT')
edge('запись реестра без условий договора', edit(input => {
  for (const key of ['sumKopecks', 'start', 'end', 'areaHa']) delete doc(input, 'POLICY')[key]
}), 'DOUBT')
for (const key of ['sumKopecks', 'start', 'end', 'areaHa']) {
  edge('запись реестра без поля ' + key, edit(input => { delete doc(input, 'POLICY')[key] }), 'DOUBT')
}
edge('сумма в реестре строкой', vary({ evidence: { POLICY: { sumKopecks: '200000000' } } }), 'DOUBT')
edge('вторая запись реестра с другой суммой', edit(input => input.evidence.push(
  { ...doc(input, 'POLICY'), id: 'POLICY2', sumKopecks: 100000000 })), 'DOUBT')

// Дату события устанавливает обследование.
const moved = () => edit(input => { Object.assign(input, scenario('02')); input.event.date = '2026-06-30' })
edge('сценарий 02, событие сдвинуто на 30.06 при прежнем заключении', moved(), 'DOUBT')
edge('сценарий 02, событие 30.06 и заключение с той же датой', fit(moved()), 'ALL_CONFIRMED')
edge('заключение без даты события', edit(input => { delete doc(input, 'FIELD').damageDate }), 'DOUBT')
edge('заключение с другой датой события', vary({ evidence: { FIELD: { damageDate: '2026-07-11' } } }), 'DOUBT')

// Порог независимых источников задаёт справочник.
const threshold = count => ref => {
  const before = ref.minIndependentSources
  ref.minIndependentSources = count
  return () => { ref.minIndependentSources = before }
}
const twoSources = () => edit(input => { doc(input, 'POLICY').issuer = doc(input, 'ACT').issuer })
edge('порог 3, независимых источников три', base(), 'ALL_CONFIRMED', { tune: threshold(3) })
edge('порог 3, независимых источников два', twoSources(), 'SOURCES_MISSING', { tune: threshold(3) })
edge('порог 2, независимых источников два', twoSources(), 'ALL_CONFIRMED')
edge('порог 1, все источники с одним issuer',
  vary({ evidence: { ACT: { issuer: one }, MCHS: { issuer: one }, POLICY: { issuer: one }, FIELD: { issuer: one } } }),
  'ALL_CONFIRMED', { tune: threshold(1) })
edge('порог 4, независимых источников три', base(), 'SOURCES_MISSING', { tune: threshold(4) })

// Уровень режима ЧС из справочника. Муниципальные и локальные режимы не покрываются.
const level = value => ref => {
  const act = ref.acts['5500202608040002']
  const before = act.level
  if (value === undefined) delete act.level
  else act.level = value
  return () => { act.level = before }
}
edge('акт уровня municipal', base(), 'EVIDENCE_MISSING', { tune: level('municipal') })
edge('акт уровня local, событие после отмены', own(), 'EVIDENCE_MISSING', { tune: level('local') })
edge('акт уровня federal', base(), 'ALL_CONFIRMED', { tune: level('federal') })
edge('акт уровня interregional', base(), 'ALL_CONFIRMED', { tune: level('interregional') })
edge('уровень акта в другом регистре', base(), 'EVIDENCE_MISSING', { tune: level('Regional') })
edge('уровень акта не указан', base(), 'ALL_CONFIRMED', { tune: level(undefined) })

// ── Ответы в общем виде.

const compiled = compile()
const { enums } = compiled
// DOUBLE_CLAIM ставит кошелёк отдельной записью сразу после решения расчёта.
const rules = enums.Rule.slice(1).filter(name => name !== 'DOUBLE_CLAIM')
const text = value => typeof value === 'string' ? value : JSON.stringify(value)

function fromJs(receipt) {
  // Журнал копит прошлые проверки. Берём записи последнего расчёта.
  const last = receipt.log.findLastIndex(entry => rules.includes(entry.rule))
  const previous = receipt.log.slice(0, last).findLastIndex(entry => rules.includes(entry.rule))
  const run = receipt.log.slice(previous + 1, last + 1)
  const named = { 'evidence.id': 'evidence' }
  return {
    decision: receipt.decision,
    state: receipt.state,
    rule: receipt.log[last + 1]?.rule === 'DOUBLE_CLAIM' ? 'DOUBLE_CLAIM' : receipt.log[last].rule,
    amountKopecks: String(receipt.amountKopecks),
    creditedKopecks: String(receipt.creditedKopecks),
    balanceKopecks: String(receipt.balanceKopecks),
    duplicate: receipt.duplicate,
    independentCount: receipt.independentCount,
    sources: run.find(entry => entry.rule === 'INDEPENDENCE').evidenceIds.map(text).sort(),
    accepted: ['U1', 'U2', 'U3'].map(key => receipt.evidenceByCondition[key].length),
    conditions: ['U1', 'U2', 'U3'].map(key => run.find(entry => entry.rule === key).result),
    gaps: [...new Set(receipt.missing.map(name => named[name] ?? name))].sort(),
    history: receipt.history,
    checks: receipt.duplicate ? null : run.filter(entry => entry.rule === 'EVIDENCE')
      .map(entry => text(entry.evidenceIds[0]) + '=' + entry.result),
  }
}

// В ids передаются идентификаторы документов той подачи, по которой рассчитана заявка.
function fromSolidity(sent, ids) {
  const receipt = sent.result[0]
  const result = readResult(receipt.result, enums)
  const name = Object.fromEntries(ids.map(value => [id(text(value)), text(value)]))
  const { sourcesMask, ...rest } = result
  return {
    ...rest,
    creditedKopecks: String(receipt.creditedKopecks),
    balanceKopecks: String(receipt.balanceKopecks),
    duplicate: receipt.duplicate,
    sources: ids.filter((_, index) => sourcesMask & (1n << BigInt(index))).map(text).sort(),
    history: Array.from(receipt.history, value => enums.State[Number(value)]),
    checks: receipt.duplicate ? null : sent.logs.filter(entry => entry.name === 'EvidenceChecked')
      .map(entry => name[entry.args.evidenceId] + '=' + enums.Check[Number(entry.args.result)].toLowerCase()),
  }
}

// Журнал событий и просмотр без записи должны совпадать с ответом submit.
function inner(sent, preview, balance) {
  const notes = []
  const receipt = sent.result[0]
  const same = (a, b) => JSON.stringify(a, (_, value) => typeof value === 'bigint' ? String(value) : value) ===
    JSON.stringify(b, (_, value) => typeof value === 'bigint' ? String(value) : value)
  const events = kind => sent.logs.filter(entry => entry.name === kind)
  if (String(balance.result[0]) !== String(receipt.balanceKopecks)) notes.push('balanceKopecks() не равен балансу в ответе')
  if (receipt.duplicate) {
    if (events('Duplicate').length !== 1 || sent.logs.length !== 1) notes.push('журнал повтора')
    return notes
  }
  // При DOUBLE_CLAIM кошелёк меняет только решение, расчёт до этого давал выплату.
  const expected = receipt.result.toArray(true)
  if (Number(receipt.result.rule) === enums.Rule.indexOf('DOUBLE_CLAIM')) {
    expected.splice(0, 4, BigInt(enums.Decision.indexOf('PAY_ADVANCE')), BigInt(enums.State.indexOf('ADVANCE_PAID')),
      BigInt(enums.Rule.indexOf('ALL_CONFIRMED')), preview.result?.[0].amountKopecks)
    if (events('DoubleClaim').length !== 1 || receipt.creditedKopecks !== 0n) notes.push('событие DoubleClaim')
  } else if (events('DoubleClaim').length !== 0) notes.push('лишнее событие DoubleClaim')
  if (preview.reverted !== null || !same(preview.result[0].toArray(true), expected)) notes.push('evaluate расходится с submit')
  const decided = events('Decided')
  if (decided.length !== 1 || !same(decided[0].args.result.toArray(true), receipt.result.toArray(true))) notes.push('событие Decided расходится с ответом')
  const checks = events('EvidenceChecked').map(entry => Number(entry.args.result))
  if (preview.reverted === null && !same(checks, Array.from(preview.result[1], Number))) notes.push('события EvidenceChecked расходятся с evaluate')
  const credited = events('Credited')
  if ((receipt.creditedKopecks !== 0n) !== (credited.length === 1)) notes.push('событие Credited')
  return notes
}

const cell = outcome => outcome.error ? 'отказ · ' + outcome.error
  : [outcome.decision, outcome.state, outcome.rule,
    outcome.amountKopecks + ' / ' + outcome.creditedKopecks + ' / ' + outcome.balanceKopecks].join(' · ') +
    (outcome.duplicate ? ' · повтор' : '')

// ── Прогон.

const net = await createChain(compiled)
const rows = []
const gas = {}

for (const item of cases) {
  const restore = item.tune?.(reference)
  const wallet = createContract()
  const contract = await net.deploy()
  gas.deploy ??= contract.gas
  const loaded = await contract.load(reference)
  gas.reference ??= loaded
  const lastIds = new Map()

  for (const [index, step] of item.steps.entries()) {
    // Значение asOf: null в описании входа означает, что дата рассмотрения не передаётся.
    const input = item.asOf === null ? structuredClone(step.input) : { ...step.input, asOf: item.asOf ?? AS_OF }
    const claim = JSON.stringify([input.policy?.id, input.event?.id].map(value => typeof value === 'string' ? value.trim() : value))
    let js
    try {
      js = fromJs(wallet.submit(structuredClone(input)))
    } catch (error) {
      js = { error: error instanceof RangeError ? 'переполнение кошелька' : error.name + ' · ' + error.message }
    }
    const args = encodeInput(input, reference)
    const preview = await contract.call('evaluate', args)
    const sent = await contract.send('submit', args)
    let sol
    let notes = []
    if (sent.reverted !== null) {
      sol = { error: sent.reverted === 'balance' ? 'переполнение кошелька' : 'revert · ' + sent.reverted }
    } else {
      if (!sent.result[0].duplicate) lastIds.set(claim, Array.isArray(input.evidence) ? input.evidence.map(record => record?.id) : [])
      sol = fromSolidity(sent, lastIds.get(claim) ?? [])
      notes = inner(sent, preview, await contract.call('balanceKopecks', []))
    }
    const keys = [...new Set([...Object.keys(js), ...Object.keys(sol)])]
    const diff = keys.filter(key => JSON.stringify(js[key]) !== JSON.stringify(sol[key]))
    const missed = Object.entries(step.want ?? {}).filter(([key, value]) => key !== 'why' && js[key] !== value)
      .map(([key, value]) => 'JS не совпал с ожиданием · ' + key + ' = ' + value)
    const name = item.group + ' · ' + item.name + (item.steps.length > 1 ? ' · шаг ' + (index + 1) + ' · ' + step.label : '')
    if (item.group === 'Сценарий' && item.name === '01') gas.submit01 = sent.gas
    rows.push({ number: rows.length + 1, input: name, asOf: input.asOf, js, solidity: sol, gas: sent.gas,
      match: diff.length === 0 && notes.length === 0 && missed.length === 0, differs: [...diff, ...notes, ...missed] })
  }
  restore?.()
}

// ── Отчёт.

const matched = rows.filter(row => row.match).length
const summary = 'Сверено входов ' + rows.length + ', совпало ' + matched + ', расхождений ' + (rows.length - matched)
const mark = row => row.match ? 'да' : 'НЕТ · ' + row.differs.join(', ')

console.log('вход | JS | Solidity | совпало')
for (const row of rows) console.log([row.number + ' ' + row.input, cell(row.js), cell(row.solidity), mark(row)].join(' | '))
console.log('\nsolc ' + compiled.version + ' · optimizer ' + settings.optimizer.runs + ' · viaIR ' + settings.viaIR +
  ' · evmVersion ' + settings.evmVersion)
console.log('Байткод ' + compiled.size + ' из ' + sizeLimit + ' байт · газ submit для сценария 01: ' + gas.submit01)
console.log(summary)

const compared = ['решение', 'состояние', 'правило', 'аванс', 'начисление', 'баланс', 'признак повтора',
  'число и состав независимых источников', 'число принятых документов и итог по U1–U3', 'перечень недостающего',
  'история состояний', 'итог проверки каждого документа']
const report = {
  summary: { inputs: rows.length, matched, mismatched: rows.length - matched },
  asOf: AS_OF,
  compiler: { solc: compiled.version, file, ...settings, warnings: compiled.warnings },
  evm: '@ethereumjs/vm, hardfork ' + settings.evmVersion,
  bytecode: { bytes: compiled.size, limit: sizeLimit },
  gas: { deploy: gas.deploy, reference: gas.reference, submitScenario01: gas.submit01 },
  compared,
  rows,
}
writeFileSync(new URL('results.json', import.meta.url), JSON.stringify(report, null, 2) + '\n')

const number = new Intl.NumberFormat('ru-RU')
const head = ['| № | Вход | JS | Solidity | Совпало |', '| ---: | --- | --- | --- | --- |']
const line = row => '| ' + [row.number, row.input + (row.asOf === AS_OF ? '' : ' · asOf ' + (row.asOf === undefined ? 'не передан' : JSON.stringify(row.asOf))),
  cell(row.js), cell(row.solidity), mark(row)].join(' | ') + ' |'
const facts = [
  '| Параметр | Значение |',
  '| --- | --- |',
  '| Компилятор | solc ' + compiled.version + ' |',
  '| Настройки | optimizer включён, runs ' + settings.optimizer.runs + ', viaIR ' + (settings.viaIR ? 'включён' : 'выключен') + ', evmVersion ' + settings.evmVersion + ' |',
  '| EVM | @ethereumjs/vm, hardfork ' + settings.evmVersion + ' |',
  '| Размер байткода | ' + number.format(compiled.size) + ' из ' + number.format(sizeLimit) + ' байт |',
  '| Газ `submit` для сценария 01 | ' + number.format(gas.submit01) + ' |',
  '| Газ развёртывания | ' + number.format(gas.deploy) + ' |',
  '| Газ загрузки справочника | ' + number.format(gas.reference) + ' |',
]
const legend = 'В ячейках: решение · состояние · правило · аванс / начисление / баланс в копейках.'
writeFileSync(new URL('results.md', import.meta.url), [
  '# Сверка Solidity-версии с JS-ядром',
  '',
  'Файл собран командой `npm run check`. Каждая строка соответствует одной подаче заявки в `submit` из [src/wallet.js](../src/wallet.js) и в `submit` контракта [Pole55.sol](Pole55.sol), развёрнутого в EVM внутри процесса. Дата рассмотрения `asOf` равна ' + AS_OF + ', если в названии входа не указана другая.',
  '',
  '**' + summary + '.**',
  '',
  ...facts,
  '',
  legend + ' В столбце «Совпало» учтены также ' + compared.slice(6).join(', ') + '. Полные ответы обеих версий лежат в [results.json](results.json).',
  '',
  ...head,
  ...rows.map(line),
  '',
].join('\n'))

// В README попадают итог, обязательные входы и число строк по группам.
const groups = [
  ['Сценарий', 'Пять сценариев, каждый в новом кошельке'],
  ['Ловушка', 'Своя ловушка own.json'],
  ['Вариант', 'Варианты из variants.json поверх сценария 01'],
  ['Цепочка', 'Несколько подач в один кошелёк, строка на каждую подачу'],
  ['Граница', 'Свои пограничные входы'],
]
const required = rows.filter(row => !row.input.startsWith('Граница') &&
  (!row.input.startsWith('Цепочка') || row.input.startsWith('Цепочка · 04 → 01 → 01')))
embed('results', [
  '',
  '**' + summary + '.** Дата рассмотрения `asOf` равна ' + AS_OF + '.',
  '',
  ...facts,
  '',
  '| Группа входов | Строк | Совпало |',
  '| --- | ---: | ---: |',
  ...groups.map(([group, title]) => {
    const own = rows.filter(row => row.input.startsWith(group + ' · '))
    return '| ' + [title, own.length, own.filter(row => row.match).length].join(' | ') + ' |'
  }),
  '',
  'Обязательные входы. ' + legend + ' Полная таблица из ' + rows.length + ' строк лежит в [results.md](results.md).',
  '',
  ...head,
  ...required.map(line),
  '',
])
process.exit(matched === rows.length ? 0 : 1)
