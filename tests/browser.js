import { after, before, test } from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { chromium } from 'playwright-core'
import { serve } from '../scripts/serve.js'
import { createContract } from '../src/wallet.js'

const read = path => JSON.parse(readFileSync(new URL('../' + path, import.meta.url), 'utf8'))
const targets = read('tests/expected.json')
const sample = id => read('data/scenarios/' + id + '.json')
const normal = s => s.replace(/\s+/gu, ' ').trim()
const displayed = async (page, selector) => normal(await page.locator(selector).innerText())
const rules = ['ALL_CONFIRMED', 'COVERAGE', 'ZONE', 'EVIDENCE_MISSING', 'NO_DAMAGE']
let browser, context, server, url = process.env.SITE_URL

before(async () => {
  if (!url) {
    server = serve(0)
    await once(server, 'listening')
    url = 'http://127.0.0.1:' + server.address().port + '/'
  }
  browser = await chromium.launch({ channel: 'chrome' })
  // Один чистый профиль на прогон, отдельная вкладка и экземпляр контракта на проверку.
  context = await browser.newContext({ locale: 'ru-RU' })
})

after(async () => {
  await browser?.close()
  server?.close()
})

async function visit(t, width = 1366) {
  const page = await context.newPage()
  await page.setViewportSize({ width, height: 768 })
  const errors = []
  page.setDefaultTimeout(8000)
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url())
  })
  // Внешняя сеть не нужна. Для проверки Pages разрешён только домен самого проекта.
  await page.route('**/*', route => {
    if (new URL(route.request().url()).origin === new URL(url).origin) return route.continue()
    errors.push(route.request().url())
    return route.abort()
  })
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  await page.goto(url + '#claim', { timeout: 30000 })
  await page.locator('#decision').waitFor()
  return page
}

async function getDownload(page, selector) {
  const [download] = await Promise.all([page.waitForEvent('download'), page.locator(selector).click()])
  return JSON.parse(readFileSync(await download.path(), 'utf8'))
}

for (const [id, target] of Object.entries(targets)) {
  test('Сайт · ' + id + ' · ' + target.decision, async t => {
    const page = await visit(t)
    await page.locator('#scenario').selectOption(id)
    const input = sample(id)
    const receipt = createContract().submit(input)
    const money = target.amountKopecks === 0 ? '0 ₽' : '600 000 ₽'
    assert.equal(await displayed(page, '#district'), input.policy.district)
    assert.equal(await displayed(page, '#decision'), target.decision)
    const reason = receipt.reasons.join('. ').replace(/(\d{4})-(\d{2})-(\d{2})/g, '$3.$2.$1')
    assert.equal(await displayed(page, '#reason'), normal(reason))
    assert.equal(await displayed(page, '#balance'), money)
    assert.equal(await displayed(page, '#credit'), 'Зачислено сейчас · ' + money)
    assert.equal(await displayed(page, '#confirmed'), (id === '01' ? 3 : 2) + ' из 3')
    assert.equal(await displayed(page, '#sources'), (id === '01' ? 3 : 2) + ' при минимуме 2 →')
    assert.ok((await page.locator('#action').boundingBox()).y < 720)
    for (const [index, key] of ['U1', 'U2', 'U3'].entries()) {
      const details = page.locator('details').nth(index)
      await details.locator('summary').click()
      assert.equal(await details.getAttribute('data-result'), receipt.log.find(e => e.rule === key).result)
      const text = await details.innerText()
      for (const record of input.evidence.filter(e => e.condition === key)) {
        assert.ok(text.includes(record.issuer) && text.includes(record.status))
      }
    }
    await page.getByRole('button', { name: 'Журнал', exact: true }).click()
    assert.equal(await displayed(page, '#trail'), receipt.history.join(' → '))
    assert.ok((await displayed(page, '#trail')).endsWith(target.state))
    const log = await displayed(page, '#steps')
    assert.ok(log.includes(rules[Number(id) - 1]))
    assert.ok(log.includes(receipt.log.find(e => e.rule === 'INDEPENDENCE').evidenceIds.join(' · ')))
    assert.ok(log.includes('0 ₽ → ' + money))
    const [step] = await getDownload(page, '#download-log')
    assert.deepEqual(step.request, input)
    assert.deepEqual(step.receipt, receipt)
  })
}

test('Сайт · 04 → ответ эксперта → повтор без второго аванса', async t => {
  const page = await visit(t)
  assert.equal(await page.locator('#scenario').inputValue(), '04')
  assert.equal(await displayed(page, '#balance'), '0 ₽')
  await page.getByRole('button', { name: 'Получить ответ эксперта' }).click()
  assert.equal(await displayed(page, '#decision'), 'PAY_ADVANCE')
  assert.equal(await displayed(page, '#balance'), '600 000 ₽')
  assert.equal(await displayed(page, '#credit'), 'Зачислено сейчас · 600 000 ₽')
  await page.getByRole('button', { name: 'Повторить запрос' }).click()
  assert.equal(await displayed(page, '#balance'), '600 000 ₽')
  assert.equal(await displayed(page, '#credit'), 'Зачислено сейчас · 0 ₽')
  await page.getByRole('button', { name: 'Открыть журнал' }).click()
  const steps = await getDownload(page, '#download-log')
  const contract = createContract()
  assert.deepEqual(steps.map(s => s.receipt), ['04','01','01'].map(id => contract.submit(sample(id))))
  assert.deepEqual(steps.map(s => s.before), [0, 0, 60000000])
  assert.equal(await displayed(page, '#trail'), steps.at(-1).receipt.history.join(' → '))
  assert.match(await displayed(page, '#steps'), /EVIDENCE_MISSING.*ALL_CONFIRMED.*DUPLICATE/)
})

test('Сайт · смена заявки не переносит баланс, переключение раздела сохраняет кошелёк', async t => {
  const page = await visit(t)
  for (const id of ['01', '04', '05', '01']) {
    await page.locator('#scenario').selectOption(id)
    assert.equal(await displayed(page, '#decision'), targets[id].decision)
    assert.equal(await displayed(page, '#balance'), id === '01' ? '600 000 ₽' : '0 ₽')
  }
  await page.locator('#sources').click()
  await page.locator('#back').click()
  await page.locator('#action').click()
  assert.equal(await displayed(page, '#credit'), 'Зачислено сейчас · 0 ₽')
  assert.equal(await displayed(page, '#balance'), '600 000 ₽')
})

test('Сайт · сверка всех пяти заявок и выгрузка входов, ожиданий и результатов', async t => {
  const page = await visit(t)
  await page.getByRole('button', { name: 'Все сценарии' }).click()
  await page.locator('#run').click()
  assert.equal(await displayed(page, '#total'), '5 из 5')
  assert.equal(await page.locator('#results .ok').count(), 5)
  const results = await getDownload(page, '#download-suite')
  assert.deepEqual(results.map(row => row.id), Object.keys(targets))
  for (const row of results) {
    assert.equal(row.passed, true)
    assert.equal(row.balanceBeforeKopecks, 0)
    assert.deepEqual(row.expected, targets[row.id])
    assert.deepEqual(row.input, sample(row.id))
    assert.deepEqual(row.actual, createContract().submit(row.input))
  }
  await page.locator('#results button').last().click()
  assert.equal(await displayed(page, '#decision'), 'MANUAL_REVIEW')
})

test('Сайт · 375 px, два сезона, ползунок, график и отсутствие горизонтальной прокрутки', async t => {
  const page = await visit(t, 375)
  assert.ok((await page.locator('.result').boundingBox()).y < (await page.locator('.imagery').boundingBox()).y)
  for (const year of ['2025', '2026']) {
    await page.locator('[data-year="' + year + '"]').click()
    for (const [i, scene] of read('data/sentinel/scenes.json').scenes.filter(s => s.date.startsWith(year)).entries()) {
      const id = i ? '#aug' : '#june'
      assert.equal(await displayed(page, id + '-value'), scene.ndviMedian.toFixed(3).replace('.', ','))
      assert.equal(await page.locator(id).getAttribute('src'), 'data/case24/ndvi/' + scene.date + '.png')
      await page.locator(id).evaluate(img => img.decode())
    }
  }
  await page.locator('#split').press('End')
  assert.equal(await page.locator('.date.right').isVisible(), false)
  await page.locator('#split').press('Home')
  assert.equal(await page.locator('.date.left').isVisible(), false)
  await page.locator('#chart-open').click()
  await page.locator('#chart img').evaluate(img => img.decode())
  await page.keyboard.press('Escape')
  assert.equal(await displayed(page, '#decision'), 'NOT_ENOUGH_DATA')
  for (const screen of ['claim', 'journal', 'suite']) {
    await page.locator('[data-page="' + screen + '"]').click()
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375)
  }
})

// Отдельный эксперимент с копией входа в тестовом браузере. Публичные запросы остаются без подмен.
test('Сайт · решение меняется от данных, даже когда номер примера прежний', { skip: Boolean(process.env.SITE_URL) }, async t => {
  const page = await visit(t)
  const altered = sample('01')
  altered.policy.end = '2026-06-30'
  await page.route('**/data/scenarios/01.json', route => route.fulfill({ json: altered }))
  await page.reload()
  await page.locator('#scenario').selectOption('01')
  assert.equal(await displayed(page, '#decision'), 'NO_PAY')
  assert.equal(await displayed(page, '#balance'), '0 ₽')
  await page.locator('[data-page="suite"]').click()
  assert.equal(await displayed(page, '#total'), '4 из 5')
  assert.equal(await page.locator('#results .failed').count(), 1)
})

async function traps(t, width = 1366) {
  const page = await visit(t, width)
  await page.locator('[data-page="traps"]').click()
  await page.locator('#own-result h3').waitFor()
  return page
}

function upload(page, input, name = 'тест.json') {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(JSON.stringify(input))
  return page.locator('#trap-file').setInputFiles({ name, mimeType: 'application/json', buffer })
}

test('Ловушки · обменный файл без ответа, собственная копия и прямая ссылка', async t => {
  const page = await traps(t)
  assert.equal(new URL(page.url()).hash, '#traps')
  await page.reload()
  await page.locator('#check-own').click()
  assert.match(await displayed(page, '#own-result'), /NO_PAY PERIOD.*27\.09\.2026.*24\.09\.2026.*151-р.*0 ₽ → 0 ₽/)
  const own = await getDownload(page, '#download-own')
  assert.deepEqual(own, read('data/traps/own.json'))
  assert.doesNotMatch(JSON.stringify(own), /NO_PAY|PERIOD|revoked|2026-09-24/)
  const report = await getDownload(page, '#export-traps')
  assert.equal(report.results.length, 1)
  assert.deepEqual(report.results[0].receipt, createContract().submit(own))
  own.evidence.reverse()
  await upload(page, { evidence: own.evidence, policy: own.policy, event: own.event }, 'копия.json')
  await page.locator('.known-file').waitFor()
  assert.match(await displayed(page, '#uploaded-result'), /Копия нашей ловушки/)
  assert.equal(await page.locator('#export-table').isVisible(), false)
  assert.equal((await getDownload(page, '#export-traps')).results[1].source, 'own-copy')
})

test('Ловушки · загрузка в браузере, журнал и таблица, отдельный кошелёк', async t => {
  const page = await traps(t, 375)
  await page.waitForLoadState('networkidle')
  const requests = []
  page.on('request', r => requests.push(r.url()))
  const input = sample('01')
  input.evidence.at(-1).date = '2025-08-06'
  await upload(page, Buffer.from('\uFEFF' + JSON.stringify(input)))
  await page.locator('#team').fill('Контроль | тест')
  await page.locator('#uploaded-result summary').click()
  const info = await displayed(page, '#uploaded-result')
  assert.match(info, /NOT_ENOUGH_DATA EVIDENCE_MISSING.*0 ₽ → 0 ₽.*WAITING_DATA.*U3.*FIELD.*Независимых источников: 2/)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 375)
  assert.deepEqual(requests, [])
  const { results } = await getDownload(page, '#export-traps')
  assert.equal(results.length, 2)
  assert.equal(results[1].team, 'Контроль | тест')
  assert.deepEqual(results[1].input, input)
  assert.deepEqual(results[1].receipt, createContract().submit(input))
  const [file] = await Promise.all([page.waitForEvent('download'), page.locator('#export-table').click()])
  const lines = readFileSync(await file.path(), 'utf8').trim().split('\n')
  assert.equal(lines.length, 4)
  assert.match(lines[2], /NO_PAY.*PERIOD/)
  assert.match(lines[3], /Контроль &#124; тест.*NOT_ENOUGH_DATA.*EVIDENCE_MISSING/)
  await page.locator('#clear-file').click()
  assert.equal(await page.locator('#uploaded-result').textContent(), '')
  assert.equal((await getDownload(page, '#export-traps')).results.length, 1)
  await page.locator('[data-page="claim"]').click()
  assert.equal(await displayed(page, '#decision'), 'NOT_ENOUGH_DATA')
  assert.equal(await displayed(page, '#balance'), '0 ₽')
})

test('Ловушки · все пять контрольных входов, включая разрешённый аванс, без переноса баланса', async t => {
  const page = await traps(t)
  for (const [id, target] of Object.entries(targets)) {
    await upload(page, sample(id), id + '.json')
    await page.locator('#uploaded-result .known-file').filter({ hasText: 'Учебный сценарий № ' + id }).waitFor()
    const report = await getDownload(page, '#export-traps')
    const result = report.results[1]
    assert.equal(result.source, 'scenario-' + id)
    assert.equal(result.receipt.decision, target.decision)
    assert.equal(result.receipt.balanceKopecks, target.amountKopecks)
    assert.equal(await page.locator('#export-table').isVisible(), false)
    assert.equal(await displayed(page, '#uploaded-result .eyebrow'), target.decision)
  }
})

test('Ловушки · перетаскивание, повреждённый JSON, неверный формат и лимит файла', async t => {
  const page = await traps(t)
  const input = sample('01')
  input.policy.end = '2026-06-21'
  input.evidence.at(-1).id = '<b>Заключение</b>'
  const transfer = await page.evaluateHandle(data => {
    const container = new DataTransfer()
    container.items.add(new File([JSON.stringify(data)], 'тест.json', { type: 'application/json' }))
    return container
  }, input)
  await page.locator('#dropzone').dispatchEvent('drop', { dataTransfer: transfer })
  await page.locator('#uploaded-result summary').click()
  assert.match(await displayed(page, '#uploaded-result'), /NO_PAY COVERAGE.*<b>Заключение<\/b>/)
  assert.equal(await page.locator('#uploaded-result p b').count(), 0)
  for (const [data, name, message] of [
    [Buffer.from('{'), 'broken.json', /синтаксис/], [{}, 'empty.json', /policy/],
    [input, 'file.txt', /расширением/], [Buffer.alloc(524289), 'big.json', /512/],
    [{ ...input, evidence: [null] }, 'details.json', /evidence/],
  ]) {
    await upload(page, data, name)
    await page.locator('#file-error').waitFor()
    assert.match(await displayed(page, '#file-error'), message)
    assert.equal(await page.locator('#uploaded-result').textContent(), '')
    assert.equal(await page.locator('#export-table').isVisible(), false)
  }
  await upload(page, { ...input, policy: {} })
  await page.locator('#uploaded-result h3').waitFor()
  assert.match(await displayed(page, '#uploaded-result'), /INPUT.*Проверьте поля/)
  assert.equal(await page.locator('#export-table').isVisible(), false)
})

async function openService(t, address, width = 1366) {
  const page = await context.newPage()
  await page.setViewportSize({ width, height: 820 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url())
  })
  page.setDefaultTimeout(8000)
  t.after(async () => {
    await page.close()
    assert.deepEqual(errors, [])
  })
  await page.goto(address, { timeout: 30000, waitUntil: 'commit' })
  await page.locator('html[data-ready="true"]').waitFor({ state: 'attached', timeout: 30000 })
  assert.equal(await page.locator('[data-view]').count(), 8)
  return page
}

const tab = (page, name) => page.locator('[data-view="' + name + '"]').click()

test('Главная страница · восемь разделов, даты наблюдений, пять решений и обе ловушки', async t => {
  const page = await openService(t, url)
  assert.match(await displayed(page, '.event h1'), /Оконешниковский/)
  await tab(page, 'data')
  await page.locator('.rain-days').waitFor()
  assert.match(await displayed(page, '.rain-fact'), /10 июля.*1 из 6/)
  await page.locator('.rain-events button').filter({ hasText: 'Режим ЧС' }).click()
  await page.locator('.rain-fact').filter({ hasText: '4 августа' }).waitFor()
  assert.match(await displayed(page, '.rain-fact'), /4 из 4/)
  assert.equal(await page.locator('.rain-days tbody tr').count(), 9)
  assert.match(await displayed(page, '.rain-days'), /Нет данных/)
  await tab(page, 'claim')
  for (const [id, target] of Object.entries(targets)) {
    await page.keyboard.press(id[1])
    await page.getByRole('button', { name: 'Проверить заявку', exact: true }).click()
    await page.locator('.claim .wallet-credit').waitFor()
    assert.match(await displayed(page, '.claim .verdict-code'), new RegExp(target.decision + '.*' + rules[Number(id) - 1]))
    assert.equal(await displayed(page, '.claim .wallet-credit'), target.amountKopecks ? '600 000 ₽' : '0 ₽')
  }
  await tab(page, 'traps')
  await page.locator('.trap-own .btn-primary').click()
  assert.match(await displayed(page, '.two-rows tbody'), /NO_PAY.*PERIOD.*0 ₽.*NO_PAY.*COVERAGE.*0 ₽/)
  await tab(page, 'rules')
  await page.locator('.rl-table').first().waitFor()
  await tab(page, 'extras')
  await page.locator('.extras').waitFor()
  await tab(page, 'service')
  await page.locator('.svc-score-text').waitFor()
})

async function checkAdvance(page) {
  await tab(page, 'service')
  for (const [step, count] of Object.entries({ notice: 0, acts: 1, policy: 2, monitoring: 2, survey: 3 })) {
    const selector = '[data-step="' + step + '"]'
    await page.locator(selector + ' [data-focus="action"]').click()
    await page.locator(selector + '.is-done').waitFor()
    assert.equal(await displayed(page, '.svc-score-text strong'), count + ' из 3')
    assert.equal(await page.locator('.svc-outcome.is-paid:visible').count(), Number(count === 3))
  }
  assert.match(await displayed(page, '.svc-outcome'), /PAY_ADVANCE.*600 000 ₽/)
  await page.locator('[data-focus="buy-0"]').click()
  await page.locator('.svc-purchases').waitFor()
  await page.locator('[data-focus="buy-3"]').click()
  await page.locator('.svc-refusals').waitFor()
  assert.match(await displayed(page, '.svc-kpis'), /48 000 ₽.*600 000 ₽.*180 000 ₽.*420 000 ₽/)
  assert.match(await displayed(page, '.svc-trace'), /DEMO-55-001.*DEMO-FIELD-01.*CL-0001.*SEED-2026-000184/)
  const report = await getDownload(page, '.svc-report-card button')
  assert.equal(report.simulated, true)
  assert.equal(report.trace.transfers[1].batch.id, 'SEED-2026-000184')
  assert.equal(report.stateReport.purchases[0].transfer, report.trace.transfers[1].id)
  assert.equal(report.stateReport.refusals.length, 1)
  assert.equal(report.stateReport.remainderKopecks, 42000000)
  assert.equal(report.stateReport.chain.ok, true)
}

test('Автономный файл · выплата, покупка с партией, отказ и выгрузка на узком экране', async t => {
  const page = await openService(t, new URL('../pole55.html', import.meta.url).href, 390)
  await tab(page, 'data')
  await page.locator('.rain-days').waitFor()
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await checkAdvance(page)
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
})

test('HTTP · отчёт с сайта совпадает с записями SQLite после перезагрузки', async t => {
  const { start } = await import('../server/index.js')
  const local = await start({ port: 0, db: ':memory:' })
  if (!local.server.listening) await once(local.server, 'listening')
  t.after(() => local.server.close())
  const page = await openService(t, 'http://127.0.0.1:' + local.server.address().port + '/')
  await checkAdvance(page)
  assert.equal(local.service.stateReport().remainderKopecks, 42000000)
  await page.reload()
  await page.locator('.svc-purchases').waitFor()
  assert.match(await displayed(page, '.svc-kpis'), /420 000 ₽/)
  assert.match(await displayed(page, '.svc-mode'), /HTTP/)
})

test('Проверка заявки · пример из формы получает аванс, заявка сохраняется в браузере', async t => {
  const page = await openService(t, new URL('../pole55.html', import.meta.url).href)
  await tab(page, 'check')
  await page.getByRole('button', { name: 'Заполнить примером' }).click()
  await page.getByRole('button', { name: 'Принять решение' }).click()
  assert.match(await displayed(page, '.ck-result'), /Аванс перечислен.*600 000.*PAY_ADVANCE · ALL_CONFIRMED|PAY_ADVANCE · ALL_CONFIRMED.*Аванс перечислен.*600 000/s)
  assert.match(await displayed(page, '.ck-result'), /Независимых источников: 3 из 3/)
  await page.getByLabel('Действует по').fill('2026-06-30')
  await page.getByRole('button', { name: 'Принять решение' }).click()
  assert.match(await displayed(page, '.ck-result'), /NO_PAY · COVERAGE/)
  await page.getByRole('button', { name: 'Сохранить' }).click()
  assert.match(await displayed(page, '.ck-saved'), /DEMO-55-001 · Оконешниковский район · Отказ/)
})

test('Проверка заявки · пакет из шаблона CSV получает решение по каждой заявке', async t => {
  const page = await openService(t, new URL('../pole55.html', import.meta.url).href)
  await tab(page, 'check')
  const keys = ['policyId', 'insurer', 'region', 'district', 'crop', 'areaHa', 'issuedAt', 'start', 'end', 'sumRub', 'eventDate',
    'actNumber', 'actPub', 'actDate', 'actVerified', 'policyVerified', 'surveyState', 'surveyDate', 'surveyVerified']
  const row = ['DEMO-55-001', 'Страховщик', 'Омская область', 'Оконешниковский район', 'Пшеница', '80', '2026-04-28', '2026-05-01', '2026-09-30',
    '2000000', '2026-07-10', '108-р', '5500202608040002', '2026-08-04', 'да', 'да', 'damage', '2026-08-12', 'да']
  const late = row.slice(); late[0] = 'DEMO-55-002'; late[8] = '2026-06-30'
  await page.locator('input[aria-label="Файл с заявками"]').setInputFiles({ name: 'paket.csv', mimeType: 'text/csv',
    buffer: Buffer.from([keys, row, late].map(cells => cells.join(';')).join('\n')) })
  await page.locator('.ck-table').waitFor()
  assert.match(await displayed(page, '.ck-batch-out'), /Проверено заявок: 2.*Выплата: 1.*Отказ: 1.*600 000/)
})
