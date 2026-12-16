import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../scripts/demo.js', import.meta.url))
const run = (...args) => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' })
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')

test('Опубликованная сводка совпадает с демо и отделяет статус карточки от учебных решений', () => {
  const card = JSON.parse(read('../data/case24/event.json'))
  const report = run()
  const normalize = s => s.replace(/\s+/gu, ' ').trim()
  assert.equal(normalize(report), normalize(read('../docs/results.md')))
  const facts = report.split('## Пять учебных сценариев')[0]
  for (const value of [card.district, card.hazard, card.assessment]) assert.ok(facts.includes(value))
  assert.ok(!facts.includes('PAY_ADVANCE'))
})

const rules = { '01': 'ALL_CONFIRMED', '02': 'COVERAGE', '03': 'ZONE', '04': 'EVIDENCE_MISSING', '05': 'NO_DAMAGE' }
for (const [id, expected] of Object.entries(JSON.parse(read('expected.json')))) {
  test('Демо ' + id + ' · правило, решение и итоговый баланс', () => {
    const receipt = JSON.parse(run(id))
    assert.equal(receipt.log.at(-1).rule, rules[id])
    assert.equal(receipt.decision, expected.decision)
    assert.equal(receipt.state, expected.state)
    assert.equal(receipt.creditedKopecks, expected.amountKopecks)
    assert.equal(receipt.balanceKopecks, expected.amountKopecks)
  })
}

test('Сводка содержит пять независимых прогонов, подробный режим даёт журнал', () => {
  const report = run()
  for (const [index, decision] of ['PAY_ADVANCE', 'NO_PAY', 'NO_PAY', 'NOT_ENOUGH_DATA', 'MANUAL_REVIEW'].entries()) {
    assert.match(report, new RegExp('0' + (index + 1) + '.*' + decision))
  }
  const result = JSON.parse(run('04'))
  assert.equal(result.state, 'WAITING_DATA')
  assert.ok(result.log.some(entry => entry.result === 'unverified'))
})

test('При показе повтора один кошелёк получает аванс ровно один раз', () => {
  const steps = JSON.parse(run('retry'))
  assert.deepEqual(steps.map(step => step.state), ['WAITING_DATA', 'ADVANCE_PAID', 'ADVANCE_PAID'])
  assert.deepEqual(steps.map(step => step.creditedKopecks), [0, 60000000, 0])
  assert.deepEqual(steps.map(step => step.balanceKopecks), [0, 60000000, 60000000])
})
