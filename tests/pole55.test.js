import test from 'node:test'
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { DATA } from '../pole55/data.js'
import { decode } from '../pole55/ndvi.js'
import { rules, scenarios, decisions, states, walletRules } from '../pole55/labels.js'
import { evaluate } from '../src/contract.js'

const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const page = read('../pole55.html')

test('Собранные pole55/data.js и pole55.html соответствуют исходникам', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../scripts/build-pole55.js', import.meta.url)), '--check'], { stdio: 'pipe' })
})

test('Файл для показа автономен и не обращается к внешним скриптам, стилям, шрифтам и адресам', () => {
  assert.ok(!/<script[^>]+src=/i.test(page))
  assert.ok(!/<link[^>]+href=/i.test(page))
  assert.ok(!/url\(\s*['"]?(https?:|\/\/|fonts\/)/i.test(page))
  assert.ok(!/XMLHttpRequest|import\(/.test(page))
  // Запросы идут к собственному серверу сервиса, когда страница открыта по HTTP, и к архиву Open-Meteo
  // только по кнопке «Проверить погоду у поля» в разделе «Проверка заявки».
  const fetches = page.match(/\bfetch\([^,)]*/g) ?? []
  assert.deepEqual(fetches, ["fetch('api/health'", 'fetch(path.replace(/^\\//', 'fetch(archiveUrl(lat'])
  assert.deepEqual([...new Set(page.match(/https:\/\/[a-z-]+\.open-meteo\.com[^'"]*/g))], ['https://archive-api.open-meteo.com/v1/archive'])
  assert.match(page, /location\.protocol === 'http:' \|\| location\.protocol === 'https:'/)
})

test('Интерфейс считает NDVI по тем же каналам и получает медианы из реестра сцен', () => {
  const { scenes } = JSON.parse(read('../data/sentinel/scenes.json'))
  assert.equal(DATA.scenes.length, 4)
  for (const [index, packed] of DATA.scenes.entries()) {
    const scene = decode(packed, DATA.window)
    assert.equal(scene.ndvi.length, DATA.window.width * DATA.window.height)
    assert.ok(Math.abs(scene.median - scenes[index].ndviMedian) < 1e-6, scene.date)
    assert.equal(scene.cloudsInWindow, scenes[index].windowCloudPercent)
  }
})

test('Сезонный ряд в интерфейсе совпадает с таблицей исследования', () => {
  const rows = read('../data/case24/ndvi/season.csv').trim().split(/\r?\n/).slice(1)
  assert.equal(DATA.season.length, rows.length)
  for (const date of DATA.card.representative_dates) {
    const point = DATA.season.find(entry => entry.date === date)
    const scene = DATA.scenes.find(entry => entry.date === date)
    assert.ok(Math.abs(point.median - scene.median) < 1e-6, date)
  }
})

test('Подписи интерфейса покрывают все правила, решения и состояния ядра', () => {
  const source = read('../src/contract.js')
  const inCode = [...source.matchAll(/decide\('[A-Z_]+', (?:outside\.result === 'outside_zone' \? )?'([A-Z_]+)'(?: : '([A-Z_]+)')?/g)]
    .flatMap(match => [match[1], match[2]]).filter(Boolean)
  assert.deepEqual([...new Set(inCode)].sort(), rules.map(([code]) => code).sort())
  for (const [, code] of read('../src/wallet.js').matchAll(/rule: '([A-Z_]+)'/g)) assert.ok(walletRules[code], code)
  assert.deepEqual(Object.keys(scenarios), Object.keys(DATA.scenarios))
  for (const input of Object.values(DATA.scenarios)) {
    const result = evaluate(input)
    assert.ok(decisions[result.decision])
    assert.ok(states[result.state])
    const rule = rules.find(([code]) => code === result.log.at(-1).rule)
    assert.equal(rule[2], result.decision)
  }
})

test('В интерфейс не попадают ожидаемые ответы тестов', () => {
  assert.ok(!page.includes('expected.json'))
  assert.ok(!JSON.stringify(DATA.trapVariants).includes('"decision"'))
})

test('Собранный сценарий страницы разбирается движком и не содержит import и export', async () => {
  const { Script } = await import('node:vm')
  const script = /<script type="module">\n([\s\S]*?)<\/script>/.exec(page)[1]
  assert.doesNotThrow(() => new Script(script, { filename: 'pole55.html' }))
  assert.ok(!/^\s*(import|export)\s/m.test(script))
})

test('Фронтенд обращается к серверной части только через client.js', async () => {
  const { readdirSync } = await import('node:fs')
  const files = readdirSync(new URL('../pole55/', import.meta.url)).filter(name => name.endsWith('.js'))
  for (const name of files) {
    const imports = [...read('../pole55/' + name).matchAll(/^import .* from '([^']+)'/gm)].map(match => match[1])
    const backend = imports.filter(path => /^\.\.\/(service|server)\//.test(path))
    // client.js держит два транспорта: HTTP к серверу и тот же обработчик маршрутов внутри автономной страницы.
    if (name === 'client.js') continue
    assert.deepEqual(backend, [], name + ' импортирует код серверной части')
  }
})

test('Шаги и порог источников интерфейс получает из GET /api/products', async () => {
  const { createService, steps, product } = await import('../service/claims.js')
  const { handle } = await import('../service/api.js')
  const { loadDatasets } = await import('../server/datasets.js')
  const advance = handle(createService(loadDatasets()), 'GET', '/api/products').body.find(item => item.id === 'advance')
  assert.deepEqual(advance.steps.map(step => step.id), steps.map(step => step.id))
  assert.equal(advance.minIndependentSources, product.minIndependentSources)
})
