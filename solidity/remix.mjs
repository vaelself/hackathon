// Готовые аргументы для Remix по сценарию 01. Собирает шаги в Markdown, затем читает
// собранные строки обратно, выполняет их в EVM и сверяет ответ с JS-ядром.
// Проверенный блок записывает в README.md.
import { readFileSync } from 'node:fs'
import { createContract } from '../src/wallet.js'
import { reference } from '../src/reference.js'
import { claimArgs, compile, createChain, embed, encodeInput, readResult, referenceCalls } from './lib.mjs'

const AS_OF = reference.asOf
const input = { ...JSON.parse(readFileSync(new URL('../data/scenarios/01.json', import.meta.url), 'utf8')), asOf: AS_OF }

// Remix принимает аргументы через запятую: числа и true/false как есть, bytes32 и текст в кавычках,
// структуры и массивы в квадратных скобках.
const plain = value => typeof value === 'bigint' ? Number(value) : Array.isArray(value) ? value.map(plain) : value
const line = args => args.map(value => JSON.stringify(plain(value))).join(',')
const parse = text => JSON.parse('[' + text + ']')

const steps = referenceCalls(reference).map(([name, args]) => ({ name, text: line(args) }))
const [policy, incident, evidence, asOf] = encodeInput(input, reference).map(value => line([value]))
const claim = line(claimArgs(input))

const out = []
const block = text => out.push('```', text, '```', '')
out.push('**Справочник.** Вызовы от имени владельца идут по одной строке на вызов, всего вызовов: ' + steps.length + '.', '')
for (const step of steps) {
  out.push('`' + step.name + '`', '')
  block(step.text)
}
out.push('**Заявка № 01.** Четыре поля для `evaluate` и `submit`: `policy`, `incident`, `evidence`, `asOf`.', '')
for (const [name, text] of [['policy', policy], ['incident', incident], ['evidence', evidence], ['asOf', asOf]]) {
  out.push('`' + name + '`', '')
  block(text)
}
out.push('**Заявка в хранилище.** Аргументы `claimOf`: `policyKey`, `eventKey`.', '')
block(claim)

// ── Проверка. В EVM выполняются те же строки, что напечатаны выше.

const compiled = compile()
const contract = await (await createChain(compiled)).deploy()
for (const step of steps) {
  const done = await contract.send(step.name, parse(step.text))
  if (done.reverted !== null) throw new Error(step.name + ' · ' + done.reverted)
}
const args = parse([policy, incident, evidence, asOf].join(','))
const flat = value => JSON.stringify(value, (_, item) => typeof item === 'bigint' ? Number(item) : item)
  .replace(/[\[\]]/g, '')
const preview = await contract.call('evaluate', args)
const first = await contract.send('submit', args)
const balance = await contract.call('balanceKopecks', [])
const again = await contract.send('submit', args)
const stored = await contract.call('claimOf', parse(claim))

const wallet = createContract()
const js = [wallet.submit(structuredClone(input)), wallet.submit(structuredClone(input))]
const problems = []
for (const [index, sent] of [first, again].entries()) {
  const receipt = sent.result[0]
  const sol = readResult(receipt.result, compiled.enums)
  const pairs = [
    [sol.decision, js[index].decision], [sol.state, js[index].state], [sol.amountKopecks, String(js[index].amountKopecks)],
    [String(receipt.creditedKopecks), String(js[index].creditedKopecks)],
    [String(receipt.balanceKopecks), String(js[index].balanceKopecks)], [receipt.duplicate, js[index].duplicate],
  ]
  if (pairs.some(([a, b]) => a !== b)) problems.push('submit № ' + (index + 1) + ' расходится с JS-ядром')
}
if (first.result[0].result.decision !== 3n || String(balance.result[0]) !== '60000000') problems.push('сценарий 01 не дал выплату 600 000 ₽')

out.push('**Ожидаемый результат.** Значения идут в порядке полей ответа.', '')
out.push('| Вызов | Ответ |', '| --- | --- |')
out.push('| `evaluate` | `' + flat(preview.result.toArray(true)) + '` |')
out.push('| `submit` | `' + flat(first.result.toArray(true)) + '` |')
out.push('| `balanceKopecks` | `' + flat(balance.result.toArray(true)) + '` |')
out.push('| `submit` повторно | `' + flat(again.result.toArray(true)) + '` |')
out.push('| `claimOf` | `' + flat(stored.result.toArray(true)) + '` |')
out.push('')
console.log(out.join('\n'))

if (problems.length === 0) embed('remix', ['', ...out])
console.error(problems.length ? 'Ошибка · ' + problems.join('; ')
  : 'Аргументы выполнены в EVM, ответ совпал с JS-ядром. Блок записан в README.md')
process.exit(problems.length ? 1 : 0)
