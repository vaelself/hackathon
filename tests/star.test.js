import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createContract } from '../src/wallet.js'
import { createOracle, settle } from '../src/oracle.js'
import { createTargetWallet } from '../src/target-wallet.js'

const sample = (id = '01') => JSON.parse(readFileSync(new URL('../data/scenarios/' + id + '.json', import.meta.url), 'utf8'))

test('Оракул · источник не отвечает дважды, заявка ждёт и получает аванс один раз', () => {
  const steps = settle(createContract(), createOracle({ outages: { FIELD: 2 } }), sample())
  assert.deepEqual(steps.map(step => step.receipt.state), ['WAITING_DATA', 'WAITING_DATA', 'ADVANCE_PAID'])
  assert.deepEqual(steps.map(step => step.unavailable), [['FIELD'], ['FIELD'], []])
  assert.deepEqual(steps.map(step => step.receipt.creditedKopecks), [0, 0, 60000000])
  assert.deepEqual(steps[0].receipt.missing, ['U3'])
  assert.deepEqual(steps.at(-1).receipt.history,
    ['POLICY_ACTIVE', 'EVENT_REPORTED', 'CHECKING', 'WAITING_DATA', 'CHECKING', 'WAITING_DATA', 'CHECKING', 'ADVANCE_PAID'])
  assert.ok(steps[0].oracleLog.some(entry => entry.result === 'unavailable' && entry.evidenceIds[0] === 'FIELD'))
})

test('Оракул · источник не восстановился, заявка остаётся в ожидании без отказа и без денег', () => {
  const steps = settle(createContract(), createOracle({ outages: { ACT: 9 } }), sample(), { maxAttempts: 3 })
  assert.equal(steps.length, 3)
  assert.ok(steps.every(step => step.receipt.state === 'WAITING_DATA' && step.receipt.balanceKopecks === 0))
  assert.ok(steps.at(-1).receipt.missing.includes('U1'))
})

test('Оракул · без отказов одна попытка, отказ по заявке не повторяется', () => {
  assert.equal(settle(createContract(), createOracle(), sample()).length, 1)
  const steps = settle(createContract(), createOracle({ outages: { FIELD: 1 } }), sample('02'))
  assert.equal(steps.length, 1)
  assert.equal(steps[0].receipt.decision, 'NO_PAY')
})

test('Оракул не меняет исходную заявку', () => {
  const input = sample()
  const before = structuredClone(input)
  createOracle({ outages: { FIELD: 1 } }).collect(input)
  assert.deepEqual(input, before)
})

test('Целевой кошелёк · разрешённая покупка проходит, нецелевые платежи не списывают деньги', () => {
  const wallet = createTargetWallet()
  assert.equal(wallet.credit(60000000).balanceKopecks, 60000000)
  const seeds = wallet.spend({ sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 18000000 })
  assert.equal(seeds.ok, true)
  assert.equal(seeds.balanceKopecks, 42000000)
  for (const [payment, reason] of [
    [{ sellerId: 'DEMO-SELLER-01', category: 'Электроника', amountKopecks: 9000000 }, /не входит в целевые/],
    [{ sellerId: 'UNKNOWN', category: 'Топливо', amountKopecks: 100 }, /нет в списке/],
    [{ sellerId: 'DEMO-SELLER-01', category: 'Топливо', amountKopecks: 100 }, /не подтверждён/],
    [{ sellerId: 'DEMO-SELLER-03', category: 'Топливо', amountKopecks: 42000001 }, /недостаточно/],
    [{ sellerId: 'DEMO-SELLER-03', category: 'Топливо', amountKopecks: -5 }, /некорректна/],
    [{ sellerId: 'DEMO-SELLER-03', category: 'Топливо', amountKopecks: 1.5 }, /некорректна/],
  ]) {
    const refused = wallet.spend(payment)
    assert.equal(refused.ok, false)
    assert.match(refused.reason, reason)
    assert.equal(refused.balanceKopecks, 42000000)
  }
  assert.equal(wallet.spend({ sellerId: 'DEMO-SELLER-03', category: 'Топливо', amountKopecks: 42000000 }).balanceKopecks, 0)
  assert.equal(wallet.history().length, 9)
  assert.equal(wallet.credit(0).ok, false)
})

test('Оракул · источник с отрицательным заключением не отвечает, выплаты нет до его ответа', () => {
  const input = sample()
  input.evidence.push({ ...sample('05').evidence.at(-1), id: 'ND' })
  const steps = settle(createContract(), createOracle({ outages: { ND: 1 } }), input)
  assert.deepEqual(steps.map(step => step.receipt.state), ['WAITING_DATA', 'MANUAL_REVIEW'])
  assert.ok(steps.every(step => step.receipt.balanceKopecks === 0))
  assert.deepEqual(steps[0].receipt.missing, ['U3'])
  assert.ok(steps[0].oracleLog.some(entry => entry.result === 'withheld' && entry.evidenceIds[0] === 'FIELD'))
})
