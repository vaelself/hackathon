import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const script = fileURLToPath(new URL('../scripts/demo.js', import.meta.url))
const run = (...args) => execFileSync(process.execPath, [script, ...args], { encoding: 'utf8' })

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
