import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { evaluate } from '../src/contract.js'
import { createContract } from '../src/wallet.js'
import { reference } from '../src/reference.js'

const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const sample = (id = '01') => read('../data/scenarios/' + id + '.json')
const expected = read('expected.json')

for (const [id, want] of Object.entries(expected)) {
  test('Заявка ' + id + ' · ' + want.why, () => {
    const input = sample(id)
    const original = structuredClone(input)
    const result = evaluate(input)
    assert.equal(result.decision, want.decision)
    assert.equal(result.state, want.state)
    assert.equal(result.amountKopecks, want.amountKopecks)
    assert.ok(result.reasons[0])
    assert.equal(result.log.at(-1).result, want.decision)
    assert.deepEqual(input, original)
    assert.deepEqual(evaluate(input), result)
    const receipt = createContract().submit(input)
    assert.equal(receipt.creditedKopecks, want.amountKopecks)
    assert.equal(receipt.balanceKopecks, want.amountKopecks)
    assert.deepEqual(receipt.history, ['POLICY_ACTIVE', 'EVENT_REPORTED', 'CHECKING', want.state])
  })
}

test('Источник недоступен, затем подтверждает ущерб. При повторе второго перевода нет', () => {
  const contract = createContract()
  const input = sample()
  const assessment = input.evidence.pop()
  const waiting = contract.submit(input)
  assert.equal(waiting.state, 'WAITING_DATA')
  assert.equal(waiting.balanceKopecks, 0)
  assert.deepEqual(waiting.missing, ['U3'])

  input.evidence.push(assessment)
  const paid = contract.submit(input)
  assert.deepEqual(paid.history, [...waiting.history, 'CHECKING', 'ADVANCE_PAID'])
  assert.ok(paid.log.some(entry => entry.result === 'NOT_ENOUGH_DATA'))
  assert.equal(paid.creditedKopecks, 60000000)
  assert.equal(paid.balanceKopecks, 60000000)
  paid.history.length = 0
  input.policy.sumKopecks *= 2
  const replay = contract.submit(input)
  assert.equal(replay.duplicate, true)
  assert.equal(replay.balanceKopecks, 60000000)
  assert.equal(replay.creditedKopecks, 0)
  assert.equal(replay.history.filter(state => state === 'ADVANCE_PAID').length, 1)
  assert.equal(replay.log.at(-1).rule, 'DUPLICATE')
})

test('Один кошелёк различает полисы и события. Повтор учитывает оба ключа', () => {
  const contract = createContract()
  const input = sample()
  contract.submit(input)
  // Другой полис на другом поле и другое событие на третьем поле дают отдельные заявки.
  input.policy.id = input.evidence[2].policyId = 'OTHER'
  input.policy.fieldId = input.evidence[3].fieldId = 'FIELD-2'
  assert.equal(contract.submit(input).balanceKopecks, 120000000)
  input.event.id = input.evidence[3].eventId = 'OTHER'
  input.policy.fieldId = input.evidence[3].fieldId = 'FIELD-3'
  assert.equal(contract.submit(input).balanceKopecks, 180000000)
  const replay = contract.submit(sample())
  assert.equal(replay.balanceKopecks, 180000000)
  assert.equal(replay.creditedKopecks, 0)
})

test('Отказ и ручная проверка не превращаются в выплату при повторе той же заявки', () => {
  for (const id of ['02', '03', '05']) {
    const contract = createContract()
    const initial = contract.submit(sample(id))
    const replay = contract.submit(sample())
    assert.equal(replay.state, initial.state)
    assert.equal(replay.balanceKopecks, 0)
  }
})

test('Журнал отличает неподтверждённый ущерб от отрицательного заключения', () => {
  const waiting = evaluate(sample('04'))
  assert.deepEqual(waiting.missing, ['U3'])
  assert.deepEqual(waiting.evidenceByCondition, { U1: ['ACT', 'MCHS'], U2: ['POLICY'], U3: [] })
  assert.equal(waiting.independentCount, 2)
  assert.ok(waiting.log.some(entry => entry.evidenceIds.includes('FIELD') && entry.result === 'unverified'))
  const review = evaluate(sample('05'))
  assert.deepEqual(review.missing, [])
  assert.ok(review.log.some(entry => entry.evidenceIds.includes('FIELD') && entry.result === 'no_damage'))
  assert.match(review.reasons.join(' '), /ущерб/i)
})

test('Обе границы включены, дата акта может быть позже окончания полиса', () => {
  for (const boundary of ['start', 'end']) {
    const input = sample()
    // Срок меняется и в заявке, и в записи реестра, потому что условия договора подтверждает реестр.
    input.policy[boundary] = input.evidence[2][boundary] = input.event.date
    assert.equal(evaluate(input).decision, 'PAY_ADVANCE')
  }
})

for (const [name, change, reason] of [
  ['полис выпущен после события', { issuedAt: '2026-07-11' }, /оформлен/i],
  ['покрытие ещё не началось', { start: '2026-07-11' }, /период/i],
  ['засуха не входит в покрытие', { risks: ['Град'] }, /риск/i],
  ['другая программа', { program: 'Урожай' }, /программ/i],
  ['земля не используется для сельхозпроизводства', { agriculturalUse: false }, /сельхоз/i],
]) {
  test('Отказ · ' + name, () => {
    const input = sample()
    Object.assign(input.policy, change)
    const result = evaluate(input)
    assert.equal(result.decision, 'NO_PAY')
    assert.match(result.reasons.join(' '), reason)
    assert.equal(result.amountKopecks, 0)
  })
}

for (const [name, condition, patch] of [
  ['акт прошлого года', 'U1', { date: '2025-08-04' }],
  ['статус акта неизвестен', 'U1', { status: 'unverified' }],
  ['в акте нет территории', 'U1', { districts: [] }],
  ['запись другого полиса', 'U2', { policyId: 'OTHER' }],
  ['запись другого района', 'U2', { districts: ['Колосовский район'] }],
  ['снимок прошлого года', 'U3', { date: '2025-08-06' }],
  ['осмотр до события', 'U3', { date: '2026-07-09' }],
  ['осмотр другого поля', 'U3', { fieldId: 'OTHER' }],
  ['другое событие', 'U3', { eventId: 'OTHER' }],
  ['другой регион', 'U3', { region: 'Томская область' }],
  ['нет источника', 'U3', { origin: '' }],
  ['неизвестный вывод', 'U3', { finding: 'unknown' }],
]) {
  test('Нужно подтверждение · ' + name, () => {
    const input = sample()
    const record = input.evidence.find(e => e.condition === condition)
    Object.assign(record, patch)
    const result = evaluate(input)
    assert.equal(result.decision, 'NOT_ENOUGH_DATA')
    assert.ok(result.missing.includes(condition))
    assert.ok(!result.evidenceByCondition[condition].includes(record.id))
    assert.ok(result.log.some(entry => entry.evidenceIds.includes(record.id) && entry.reason))
  })
}

test('Противоречащие друг другу заключения нельзя разрешить порядком записей', () => {
  const input = sample()
  const second = sample('05').evidence.at(-1)
  input.evidence.push({ ...second, id: 'SECOND' })
  assert.equal(evaluate(input).decision, 'MANUAL_REVIEW')
  input.evidence.reverse()
  assert.equal(evaluate(input).decision, 'MANUAL_REVIEW')
  input.evidence[0].status = 'unverified'
  assert.equal(evaluate(input).decision, 'PAY_ADVANCE')
})

test('Смена идентификаторов и суммы · полкопейки округляется вверх', () => {
  const { policy, event, evidence } = sample()
  policy.sumKopecks = evidence[2].sumKopecks = 123456785
  policy.id = evidence[2].policyId = 'OTHER-POLICY'
  event.id = evidence[3].eventId = 'OTHER-EVENT'
  policy.fieldId = evidence[3].fieldId = 'OTHER-FIELD'
  evidence.forEach((entry, i) => { entry.id = 'proof-' + i })
  const result = evaluate({ policy, event, evidence })
  assert.equal(result.amountKopecks, 37037036)
  assert.deepEqual(result.evidenceByCondition.U3, ['proof-3'])
})

test('Неполный или некорректный ввод не приводит к переводу', () => {
  for (const [key, value] of [
    ['event.date', '2026-02-29'], ['event.id', undefined], ['policy.id', ''],
    ['policy.sumKopecks', 0], ['policy.sumKopecks', 15.25], ['policy.advanceShare', 1],
    ['policy.district', undefined], ['policy.agriculturalUse', undefined], ['policy.areaHa', -1],
  ]) {
    const input = sample()
    const [group, field] = key.split('.')
    input[group][field] = value
    const result = evaluate(input)
    assert.equal(result.decision, 'NOT_ENOUGH_DATA', key)
    assert.ok(result.missing.includes(key), key)
    assert.equal(result.amountKopecks, 0)
  }
  assert.equal(evaluate({}).decision, 'NOT_ENOUGH_DATA')
})

test('Перепечатка акта не закрывает U1 без самого акта и не даёт четвёртый источник', () => {
  const input = sample()
  assert.equal(evaluate(input).independentCount, 3)
  input.evidence.shift()
  assert.deepEqual(evaluate(input).missing, ['U1'])
})

test('Пересказ с другим автором не может заменить первоисточник при перестановке записей', () => {
  const input = sample()
  const [act, , policy, field] = input.evidence
  policy.origin = act.origin
  field.issuer = act.issuer
  for (const records of [input.evidence, [...input.evidence].reverse()]) {
    const result = evaluate({ ...input, evidence: records })
    assert.equal(result.decision, 'NOT_ENOUGH_DATA')
    assert.equal(result.independentCount, 1)
  }
})

test('Независимая пара может не содержать первый документ', () => {
  const input = sample()
  const [act, , policy, field] = input.evidence
  policy.issuer = act.issuer
  field.method = act.method
  const result = evaluate(input, { ...reference, damageMethods: [...reference.damageMethods, act.method] })
  assert.equal(result.independentCount, 2)
  assert.equal(result.decision, 'PAY_ADVANCE')
})

test('Противоречие двух проверенных актов требует разбора человеком', () => {
  const input = sample()
  input.evidence.push({ ...sample('03').evidence[0], id: 'SECOND-ACT' })
  assert.equal(evaluate(input).decision, 'MANUAL_REVIEW')
})

test('Документ с повторяющимся ID не может скрыть конфликт в журнале', () => {
  const input = sample()
  input.evidence.push(sample('05').evidence.at(-1))
  assert.deepEqual(evaluate(input).missing, ['evidence.id'])
})

test('Пустой пакет запрашивает все три подтверждения, вместо отказа остаётся ожидание', () => {
  const input = sample()
  input.evidence = []
  const result = evaluate(input)
  assert.deepEqual(result.missing, ['U1', 'U2', 'U3'])
  assert.equal(result.state, 'WAITING_DATA')
  assert.equal(result.independentCount, 0)
})

for (const key of ['origin', 'method', 'issuer']) {
  test('Для выплаты недостаточно источников с общим ' + key, () => {
    const input = sample()
    for (const record of input.evidence) record[key] = input.evidence[0][key]
    // Общий метод проверяем на справочнике, где он допустим для заключения об ущербе.
    const result = evaluate(input, { ...reference, damageMethods: [...reference.damageMethods, 'legal_act'] })
    assert.equal(result.decision, 'NOT_ENOUGH_DATA')
    assert.equal(result.amountKopecks, 0)
    if (key === 'origin') {
      // Заключение с номером акта считается пересказом акта и не закрывает U3.
      assert.deepEqual(result.missing, ['U3'])
      return
    }
    assert.equal(result.independentCount, 1)
    assert.deepEqual(result.missing, ['independentSources'])
  })
}
