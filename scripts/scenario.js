// Print the input only. This command does not run the insurance contract.
import { readFileSync } from 'node:fs'

const id = process.argv[2] ?? '01'
if (!/^0[1-5]$/.test(id)) {
  console.error('Укажите номер от 01 до 05. Например, npm run --silent scenario -- 04')
  process.exitCode = 1
} else {
  const path = new URL('../data/scenarios/' + id + '.json', import.meta.url)
  process.stdout.write(readFileSync(path, 'utf8'))
}
