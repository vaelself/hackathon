import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createService, steps, product } from '../service/claims.js'
import { createStore } from '../service/store.js'
import { schema } from '../service/schema.js'
import { sha256 } from '../service/sha256.js'
import { parsePower, seasonSummary, crossCheck } from '../service/weather.js'
import { handle, routes } from '../service/api.js'
import { exampleForm } from '../pole55/check-form.js'
import { nsaRules } from '../service/nsa.js'
import { sources, traceability } from '../service/connectors.js'
import { products } from '../service/products.js'
import { hazardsOf, hazardHistory, emergencyHistory } from '../service/hazards.js'
import { vegetationCheck, sceneCheck, monitor } from '../service/monitoring.js'
import { rainCheck, soilCheck, summarizeRain } from '../service/rain.js'
import { loadDatasets } from '../server/datasets.js'
import { start } from '../server/index.js'
import { rules, walletRules } from '../pole55/labels.js'
import { reference } from '../src/reference.js'

const datasets = loadDatasets()
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8')
const full = (service, finding) => {
  const id = service.openClaim().claim.id
  for (const step of ['acts', 'policy', 'monitoring']) service.runStep(id, step)
  return service.runStep(id, 'survey', { finding })
}

test('SHA-256 на чистом JS совпадает с системным', () => {
  for (const text of ['', 'abc', 'Поле 55 · цифровой рубль', 'я'.repeat(500)]) {
    assert.equal(sha256(text), createHash('sha256').update(text).digest('hex'))
  }
})

test('Хранилище не принимает чужие столбцы, повтор ключа и ссылку на несуществующую запись', () => {
  const store = createStore(schema)
  store.insert('farms', { id: 'F1', name: 'x', region: 'r', district: 'd', simulated: true })
  assert.throws(() => store.insert('farms', { id: 'F1', name: 'y' }), /уже есть/)
  assert.throws(() => store.insert('farms', { id: 'F2', color: 'red' }), /нет столбца/)
  assert.throws(() => store.insert('fields', { id: 'X', farm_id: 'NOPE' }), /Внешний ключ fields\.farm_id/)
  assert.throws(() => store.update('farms', 'F9', {}), /нет записи/)
  const copy = createStore(schema, store.snapshot())
  assert.deepEqual(copy.all('farms'), store.all('farms'))
})

test('Описание таблиц совпадает с docs/schema.sql, а SQL исполняется в SQLite', async () => {
  const sql = read('../docs/schema.sql')
  for (const [table, definition] of Object.entries(schema)) {
    const body = new RegExp('CREATE TABLE ' + table + ' \\(([\\s\\S]*?)\\n\\);').exec(sql)?.[1]
    assert.ok(body, table)
    const columns = body.split('\n').map(line => line.trim().split(' ')[0]).filter(name => /^[a-z_]+$/.test(name))
    assert.deepEqual(columns, definition.columns, table)
    for (const [column, target] of Object.entries(definition.refs)) {
      assert.match(body, new RegExp(column + ' [^\\n]*REFERENCES ' + target + '\\(id\\)'), table + '.' + column)
    }
  }
  let sqlite
  try { sqlite = await import('node:sqlite') } catch { return }
  const db = new sqlite.DatabaseSync(':memory:')
  db.exec(sql)
  const names = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name").all().map(row => row.name)
  assert.deepEqual(names, Object.keys(schema).sort())
})

test('Ряд погоды NASA POWER читается целиком, показатели сезона воспроизводятся', () => {
  const rows = datasets.weather
  assert.equal(rows.length, 16770)
  assert.equal(rows[0].date, '1981-01-01')
  assert.equal(rows.at(-1).date, '2026-11-30')
  const season = seasonSummary(rows, 2026)
  assert.equal(season.days, 61)
  assert.equal(season.precipitationMm, 150.5)
  assert.equal(season.hotDays, 54)
  assert.equal(season.htc, 1.08)
  const check = crossCheck(rows, 2026)
  assert.deepEqual(check.signals, { heat: true, rainDeficit: false, drySoil: false })
  assert.equal(check.verdict, 'mixed')
  assert.ok(check.season.rainDays.some(day => day.date === '2026-06-01' && day.mm === 27.9))
  // Контрольный расчёт без модуля считает осадки и жаркие дни прямо по строкам файла.
  const lines = read('../data/weather/nasa-power-daily.csv').split(/\r?\n/)
  const data = lines.slice(lines.indexOf('-END HEADER-') + 2).filter(Boolean).map(line => line.split(',').map(Number))
  const june1 = 152
  const summer = data.filter(([year, doy]) => year === 2026 && doy >= june1 && doy <= june1 + 60)
  assert.equal(Math.round(summer.reduce((sum, row) => sum + row[2], 0) * 10) / 10, 150.5)
  assert.equal(summer.filter(row => row[4] > 25).length, 54)
  assert.equal(parsePower(lines.join('\n')).length, rows.length)
})

test('Заявка проходит пять шагов, четыре галочки ставятся без денег, после выезда эксперта уходит аванс цифровыми рублями', () => {
  const service = createService(datasets)
  const opened = service.openClaim()
  const id = opened.claim.id
  assert.equal(opened.steps[0].check.result, 'ok')
  assert.equal(opened.nextStep, 'acts')
  const seen = []
  for (const step of ['acts', 'policy', 'monitoring', 'survey']) {
    const dossier = service.runStep(id, step, step === 'survey' ? { finding: 'damage' } : {})
    const decision = dossier.decisions.at(-1)
    seen.push([decision.decision, decision.rule, decision.independent_count])
  }
  assert.deepEqual(seen, [['NOT_ENOUGH_DATA', 'EVIDENCE_MISSING', 1], ['NOT_ENOUGH_DATA', 'EVIDENCE_MISSING', 2],
    ['NOT_ENOUGH_DATA', 'EVIDENCE_MISSING', 2], ['PAY_ADVANCE', 'ALL_CONFIRMED', 3]])
  const dossier = service.dossier(id)
  assert.equal(dossier.requiredSources, 3)
  assert.deepEqual(dossier.decisions.map(d => d.at), ['2026-08-05', '2026-08-05', '2026-08-06', '2026-08-12'])
  assert.equal(dossier.documents.find(d => d.condition === 'U2').doc_date, '2026-04-28')
  assert.equal(dossier.nextStep, null)
  assert.equal(dossier.claim.status, 'ADVANCE_PAID')
  assert.equal(dossier.transfers.length, 1)
  assert.equal(dossier.transfers[0].amount_kopecks, 60000000)
  assert.equal(service.store.get('wallets', 'W-FARM-TARGET').balance_kopecks, 60000000)
  assert.equal(service.store.get('wallets', 'W-FARM').balance_kopecks, 0)
  const monitoring = dossier.steps.find(step => step.id === 'monitoring').check
  assert.equal(monitoring.result, 'unverified')
  assert.match(monitoring.note, /УГМС.*1-м месте по сухости из 46.*−1,59.*2 из 5.*10.07.2026.*1 из 6.*−0,168.*DEMO-FIELD-01/)
  // Запись мониторинга лежит в досье, но в независимые источники не входит.
  assert.equal(dossier.documents.find(row => row.method === 'satellite_assessment').status, 'unverified')
  assert.throws(() => service.runStep(id, 'survey', { finding: 'damage' }), /уже выполнен/)
})

test('Шаги идут по порядку, а отрицательный акт обследования останавливает аванс', () => {
  const service = createService(datasets)
  const id = service.openClaim().claim.id
  assert.throws(() => service.runStep(id, 'survey', { finding: 'damage' }), /Сначала нужен шаг «Режим ЧС подтверждён»/)
  assert.throws(() => service.runStep(id, 'payout'), /Неизвестный шаг/)
  const dossier = full(createService(datasets), 'no_damage')
  assert.equal(dossier.decisions.at(-1).decision, 'MANUAL_REVIEW')
  assert.equal(dossier.decisions.at(-1).rule, 'NO_DAMAGE')
  assert.equal(dossier.transfers.length, 0)
})

test('Опоздание с письменным уведомлением видно на первом шаге и останавливает выплату', () => {
  const service = createService(datasets)
  const opened = service.openClaim({ reportedAt: '2026-07-16' })
  assert.equal(opened.steps[0].check.result, 'late')
  const id = opened.claim.id
  for (const step of ['acts', 'policy', 'monitoring']) service.runStep(id, step)
  const decision = service.runStep(id, 'survey', { finding: 'damage' }).decisions.at(-1)
  assert.equal(decision.rule, 'NOTICE')
  assert.equal(service.store.get('wallets', 'W-FARM-TARGET').balance_kopecks, 0)
})

test('Вторая заявка по тому же полю в сезоне не получает второй аванс', () => {
  const service = createService(datasets)
  full(service, 'damage')
  const second = full(service, 'damage')
  assert.equal(second.decisions.at(-1).rule, 'DOUBLE_CLAIM')
  assert.equal(service.store.get('wallets', 'W-FARM-TARGET').balance_kopecks, 60000000)
})

test('Целевые покупки цифровыми рублями с партией проходят, остальное не списывается, цепочка хэшей сходится', () => {
  const service = createService(datasets)
  const id = full(service, 'damage').claim.id
  const pay = payment => service.spend(id, payment)
  assert.equal(pay({ sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 18000000, batchId: 'SEED-2026-000184' }).ok, true)
  assert.equal(pay({ sellerId: 'DEMO-SELLER-03', category: 'Топливо', amountKopecks: 12000000 }).ok, true)
  for (const [payment, reason] of [
    [{ sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 100 }, /Нет партии/],
    [{ sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 100, batchId: 'SEED-2026-000184' }, /уже оплачена/],
    [{ sellerId: 'DEMO-SELLER-02', category: 'Удобрения', amountKopecks: 100, batchId: 'SEED-2026-000185' }, /другой категории/],
    [{ sellerId: 'DEMO-SELLER-02', category: 'Семена', amountKopecks: 100, batchId: 'SEED-2026-000185' }, /не подтверждён/],
    [{ sellerId: 'DEMO-SELLER-01', category: 'Электроника', amountKopecks: 100 }, /не входит в целевые/],
    [{ sellerId: 'NOBODY', category: 'Топливо', amountKopecks: 100 }, /нет в списке/],
    [{ sellerId: 'DEMO-SELLER-03', category: 'Топливо', amountKopecks: 99999999 }, /недостаточно/],
  ]) {
    const result = pay(payment)
    assert.equal(result.ok, false)
    assert.match(result.reason, reason)
    assert.equal(result.wallet.balance_kopecks, 30000000)
  }
  const report = service.stateReport()
  assert.deepEqual(report.byCategory, { 'Семена': 18000000, 'Топливо': 12000000 })
  assert.equal(report.advanceKopecks, 60000000)
  assert.equal(report.remainderKopecks, 30000000)
  assert.equal(report.subsidyKopecks, 4800000)
  assert.equal(report.refusals.length, 7)
  assert.equal(report.purchases[0].batch.id, 'SEED-2026-000184')
  assert.deepEqual(report.chain, { ok: true, brokenAt: null, checked: 7, problem: null })
  // Сумма по всем кошелькам равна нулю, потому что деньги только перемещаются.
  assert.equal(service.wallets().reduce((sum, wallet) => sum + wallet.balance_kopecks, 0), 0)
})

test('Правка перевода задним числом ломает цепочку хэшей', () => {
  const service = createService(datasets)
  full(service, 'damage')
  const snapshot = service.snapshot()
  snapshot.tables.transfers[2].amount_kopecks += 1
  const tampered = createService(datasets, snapshot)
  assert.deepEqual(tampered.ledger.verify(), { ok: false, brokenAt: 'TR-0003', checked: 2, problem: 'Цепочка хэшей нарушена на записи TR-0003' })
  // Правка остатка или сброс отметки об оплате партии видны, даже если журнал не тронут.
  const balance = service.snapshot()
  balance.tables.wallets.find(row => row.id === 'W-FARM-TARGET').balance_kopecks += 100
  assert.match(createService(datasets, balance).ledger.verify().problem, /Остаток кошелька W-FARM-TARGET/)
  const bought = createService(datasets, service.snapshot())
  bought.spend(bought.claims()[0].id, { sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 100, batchId: 'SEED-2026-000184' })
  const batch = bought.snapshot()
  batch.tables.batches.find(row => row.id === 'SEED-2026-000184').used_by_transfer = null
  assert.match(createService(datasets, batch).ledger.verify().problem, /партии SEED-2026-000184/)
})

test('Снимок базы восстанавливает заявку, и повторный расчёт не создаёт второй перевод', () => {
  const service = createService(datasets)
  const id = service.openClaim().claim.id
  for (const step of ['acts', 'policy']) service.runStep(id, step)
  const restored = createService(datasets, JSON.parse(JSON.stringify(service.snapshot())))
  restored.runStep(id, 'monitoring')
  assert.equal(restored.runStep(id, 'survey', { finding: 'damage' }).decisions.at(-1).decision, 'PAY_ADVANCE')
  assert.equal(restored.store.find('transfers', row => row.claim_id === id).length, 1)
  // Память контракта восстановлена из базы: после перезапуска второй аванс по полю не уходит.
  const again = createService(datasets, JSON.parse(JSON.stringify(restored.snapshot())))
  assert.equal(full(again, 'damage').decisions.at(-1).rule, 'DOUBLE_CLAIM')
  assert.equal(again.store.get('wallets', 'W-FARM-TARGET').balance_kopecks, 60000000)
})

test('Каждый описанный маршрут сервиса отвечает, ошибки приходят с кодом 400, 404 и 409', () => {
  const service = createService(datasets)
  const created = handle(service, 'POST', '/api/claims', {})
  assert.equal(created.status, 201)
  const id = created.body.claim.id
  for (const step of ['acts', 'policy', 'monitoring']) handle(service, 'POST', '/api/claims/' + id + '/steps/' + step)
  const assessment = handle(service, 'POST', '/api/assessments', { form: exampleForm }).body.id
  for (const [method, route] of routes) {
    if (route === '/api/reset') continue
    const path = route.startsWith('/api/assessments/:id') ? '/api/assessments/' + assessment
      : route.replace(':id', id).replace(':step', 'survey').replace(':year', '2026')
    const body = route.endsWith('/spend') ? { sellerId: 'DEMO-SELLER-03', category: 'Топливо', amountKopecks: 100 }
      : route.endsWith(':step') ? { finding: 'damage' } : route.startsWith('/api/assessments') ? { form: exampleForm } : {}
    const result = handle(service, method, path, body)
    assert.ok(result.status < 300, method + ' ' + route + ' → ' + result.status + ' ' + JSON.stringify(result.body).slice(0, 120))
  }
  assert.equal(handle(service, 'POST', '/api/reset').status, 200)
  const code = (method, path, body) => handle(service, method, path, body).status
  assert.equal(code('GET', '/api/claims/NOPE'), 404)
  assert.equal(code('GET', '/api/claims/NOPE/package'), 404)
  assert.equal(code('GET', '/api/nothing'), 404)
  assert.equal(code('GET', '/api/monitoring/abc'), 400)
  assert.equal(code('GET', '/api/monitoring/2025'), 404)
  assert.equal(code('GET', '/api/weather/abc'), 400)
  assert.equal(code('GET', '/api/weather/1950'), 404)
  assert.equal(code('POST', '/api/claims', { policyId: 'X' }), 404)
  assert.equal(code('POST', '/api/claims', [1]), 400)
  assert.equal(code('POST', '/api/claims', null), 400)
  // Неверное заявление не оставляет пустой заявки.
  for (const body of [{ eventDate: '10.07.2026' }, { eventDate: 5 }, { knownAt: 'x' }, { eventDate: '2026-02-30' },
    { knownAt: '2026-07-01' }, { reportedAt: '2026-07-01' }, { eventDate: '2027-01-01' },
    { eventDate: '2026-19-39' }, { eventDate: '2025-07-10', reportedAt: '2025-07-12' }]) {
    assert.equal(code('POST', '/api/claims', body), 400, JSON.stringify(body))
  }
  assert.equal(service.claims().length, 0)
})

test('В акте обследования принимаются только два вывода, неверный запрос не заклинивает шаг, дату гибели ставит комиссия', () => {
  const service = createService(datasets)
  const id = service.openClaim().claim.id
  for (const step of ['acts', 'policy', 'monitoring']) service.runStep(id, step)
  for (const options of [{}, { finding: 'NO DAMAGE' }, { finding: 'no-damage' }, { finding: null }, { finding: 123 }, { finding: 'garbage' },
    { finding: 'damage', date: 5 }, { finding: 'damage', date: '2026-07-01' }, { finding: 'damage', damageDate: 'вчера' },
    { finding: 'damage', damageDate: '2026-08-13' }]) {
    assert.throws(() => service.runStep(id, 'survey', options), error => error.status === 400, JSON.stringify(options))
  }
  assert.equal(service.dossier(id).documents.length, 4)
  assert.equal(service.store.get('wallets', 'W-FARM-TARGET').balance_kopecks, 0)
  // Регистр и пробелы не мешают распознать вывод « NO_DAMAGE », и выплаты нет.
  assert.equal(service.runStep(id, 'survey', { finding: ' NO_DAMAGE ' }).decisions.at(-1).rule, 'NO_DAMAGE')
  // Комиссия установила другую дату гибели, и заявку проверяет страховщик.
  const other = createService(datasets)
  const second = other.openClaim().claim.id
  for (const step of ['acts', 'policy', 'monitoring']) other.runStep(second, step)
  assert.equal(other.runStep(second, 'survey', { finding: 'damage', damageDate: '2026-07-20' }).decisions.at(-1).rule, 'DOUBT')
})

test('При покупке заявку и кошелёк задаёт сервис, ошибка не меняет остатки', () => {
  const service = createService(datasets)
  const id = full(service, 'damage').claim.id
  const before = service.wallets()
  const pay = { sellerId: 'DEMO-SELLER-03', category: 'Топливо', amountKopecks: 10000000 }
  assert.equal(handle(service, 'POST', '/api/claims/NOPE/spend', pay).status, 404)
  const early = handle(service, 'POST', '/api/claims/' + id + '/spend', { ...pay, at: '2026-08-11' })
  assert.equal(early.status, 400)
  assert.match(early.body.error, /аванс/)
  assert.deepEqual(service.wallets(), before)
  assert.equal(service.stateReport().purchases.length, 0)
  // Поля claimId и walletId в теле игнорируются, потому что перевод привязан к заявке из пути.
  const result = handle(service, 'POST', '/api/claims/' + id + '/spend', { ...pay, claimId: 'NOPE', walletId: 'W-INSURER', at: '2026-08-21' })
  assert.equal(result.body.ok, true)
  assert.equal(result.body.transfer.claim_id, id)
  assert.equal(result.body.transfer.from_wallet, 'W-FARM-TARGET')
  assert.equal(handle(service, 'POST', '/api/claims/' + id + '/spend', { ...pay, at: 'завтра' }).status, 400)
  assert.equal(service.ledger.verify().ok, true)
  assert.equal(service.wallets().find(row => row.id === 'W-INSURER').balance_kopecks, before.find(row => row.id === 'W-INSURER').balance_kopecks)
  // Без аванса тратить нечего.
  const fresh = createService(datasets)
  const open = fresh.openClaim().claim.id
  assert.equal(handle(fresh, 'POST', '/api/claims/' + open + '/spend', pay).status, 409)
})

test('Сервер по HTTP проводит заявку от заявления до аванса и отчёта для государства', async () => {
  const { server } = await start({ port: 0 })
  if (!server.listening) await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const call = async (method, path, body) => {
    const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json' }, body: body && JSON.stringify(body) })
    return { status: response.status, body: await response.json() }
  }
  try {
    assert.equal((await call('GET', '/api/health')).body.status, 'ok')
    assert.equal((await call('GET', '/api')).body.length, routes.length)
    const rain = (await call('GET', '/api/monitoring/2026?date=2026-08-04')).body.rainAtDate
    assert.deepEqual([rain.from, rain.date, rain.previous, rain.reporting, rain.wet],
      ['2026-07-29', '2026-08-04', '2025-08-04', 4, 4])
    const station = rain.rows.find(row => row.id === 'station-29605')
    assert.deepEqual([station.mm, station.weekMm, station.previousMm], [10, 82, 6.1])
    const gap = rain.rows.find(row => row.id === 'station-29706')
    assert.deepEqual([gap.mm, gap.weekMm, gap.missing], [null, null, 4])
    for (const date of ['2026-08-42', '2026-04-30', '2025-08-04', '']) {
      assert.equal((await call('GET', '/api/monitoring/2026?date=' + date)).status, 400)
    }
    const { body } = await call('POST', '/api/claims', {})
    for (const step of ['acts', 'policy', 'monitoring']) await call('POST', '/api/claims/' + body.claim.id + '/steps/' + step)
    const paid = await call('POST', '/api/claims/' + body.claim.id + '/steps/survey', { finding: 'damage' })
    assert.equal(paid.body.decisions.at(-1).decision, 'PAY_ADVANCE')
    const bought = await call('POST', '/api/claims/' + body.claim.id + '/spend',
      { sellerId: 'DEMO-SELLER-02', category: 'Удобрения', amountKopecks: 7000000, batchId: 'SAT-2026-004417' })
    assert.equal(bought.body.ok, true)
    const report = (await call('GET', '/api/report/state')).body
    assert.equal(report.spentKopecks, 7000000)
    const trace = (await call('GET', '/api/claims/' + body.claim.id + '/trace')).body
    assert.equal(trace.rainAtEvent.date, '2026-07-10')
    assert.equal(trace.rainAtEvent.wet, 1)
    assert.equal(trace.documents.at(-1).condition, 'U3')
    assert.equal(trace.transfers.at(-1).id, report.purchases[0].transfer)
    assert.equal(report.chain.ok, true)
    for (const text of ['не json', '"строка"', '[1]', 'null']) {
      const bad = await fetch(base + '/api/claims', { method: 'POST', headers: { 'content-type': 'application/json' }, body: text })
      assert.equal(bad.status, 400, text)
    }
    // Простой запрос с чужой страницы (text/plain) не сбрасывает базу.
    assert.equal((await fetch(base + '/api/reset', { method: 'POST', body: '{}' })).status, 415)
    // Неразборчивый адрес не роняет сервер.
    const { request: raw } = await import('node:http')
    const status = await new Promise(resolve => raw({ host: '127.0.0.1', port: server.address().port, path: 'http://[', method: 'GET' },
      response => resolve(response.statusCode)).on('error', () => resolve('error')).end())
    assert.equal(status, 400)
    assert.equal((await call('GET', '/api/health')).body.status, 'ok')
    const page = await fetch(base + '/')
    assert.match(await page.text(), /Поле 55/)
    assert.equal(page.headers.get('access-control-allow-origin'), null)
  } finally {
    server.close()
  }
})

test('Оцифрованные пункты правил НСА ссылаются на существующие проверки', () => {
  const known = new Set([...rules.map(([code]) => code), ...Object.keys(walletRules), 'U1', 'U2', 'U3'])
  for (const rule of nsaRules) {
    assert.ok(rule.clause && rule.page && rule.gist.length > 20 && rule.how)
    for (const code of rule.checks) assert.ok(known.has(code), rule.clause + ' → ' + code)
  }
  assert.equal(nsaRules.find(rule => rule.clause === '8.6.3.1').params.workingDays, reference.noticeWorkingDays)
  assert.equal(product.minIndependentSources, 3)
})

test('Каждый шаг заявки и каждая категория покупки привязаны к известному источнику', () => {
  const ids = new Set(sources.map(source => source.id))
  assert.equal(ids.size, sources.length)
  for (const step of steps) for (const id of step.sources) assert.ok(ids.has(id), step.id + ' → ' + id)
  for (const system of Object.values(traceability)) if (system) assert.ok(ids.has(system))
  for (const source of sources) assert.ok(['real', 'simulated'].includes(source.mode))
  for (const product of products) for (const id of product.sources) assert.ok(ids.has(id), product.id + ' → ' + id)
})

test('Реестр распоряжений о ЧС содержит акт о введении режима и его отмену с теми же реквизитами, что в справочнике', () => {
  const { items } = datasets.acts
  assert.equal(items.length, 28)
  const [key, act] = Object.entries(reference.acts)[0]
  const introduced = items.find(item => item.eoNumber === key)
  assert.equal(introduced.number, act.number)
  assert.equal(introduced.documentDate, act.date)
  const revoked = items.find(item => item.eoNumber === act.revokedBy)
  assert.equal(revoked.number, act.revokedNumber)
  assert.equal(revoked.documentDate, act.revokedAt)
})

test('В ряду погоды находится засуха 2012 года, а в 2026 году реанализ не достигает порогов опасных явлений', () => {
  const y2012 = hazardsOf(datasets.weather, 2012)
  assert.deepEqual(y2012.map(event => [event.kind, event.from, event.days]),
    [['drought', '2012-06-19', 44], ['heat', '2012-06-23', 5], ['heat', '2012-07-11', 17]])
  assert.deepEqual(hazardsOf(datasets.weather, 2026), [])
  const history = hazardHistory(datasets.weather)
  assert.equal(history.years.length, 46)
  assert.ok(history.byKind.frost.includes(2024))
  // В синтетическом ряду 30 сухих жарких дней дают засуху и волну жары, а заморозок 1 июня даёт отдельное событие.
  const day = (index, patch) => ({ date: new Date(Date.UTC(2030, 4, 1 + index)).toISOString().slice(0, 10),
    PRECTOTCORR: 8, T2M: 15, T2M_MAX: 20, T2M_MIN: 8, RH2M: 60, WS2M: 3, GWETTOP: 0.5, ...patch })
  const rows = Array.from({ length: 123 }, (_, index) => day(index, index >= 40 && index < 70 ? { PRECTOTCORR: 0, T2M_MAX: 31 }
    : index === 31 ? { T2M_MIN: -1.5 } : {}))
  assert.deepEqual(hazardsOf(rows, 2030).map(event => [event.kind, event.days]), [['frost', 1], ['drought', 30], ['heat', 30]])
})

test('Счёт распоряжений о ЧС по годам сходится с реестром', () => {
  const years = emergencyHistory(datasets.acts)
  assert.equal(years.reduce((sum, item) => sum + item.introduced + item.revoked + item.other, 0), datasets.acts.items.length)
  assert.deepEqual(years.find(item => item.year === 2026), { year: 2026, introduced: 1, revoked: 2, other: 1 })
})

test('Сравнение двух сезонов в мониторинге показывает спад, многолетний ряд MODIS его не подтверждает', () => {
  const scene = sceneCheck(datasets.scenes, 2026)
  assert.deepEqual([scene.change, scene.lastChange, scene.drop], [-0.168, 0.119, true])
  const vegetation = vegetationCheck(datasets.modis, 2026)
  assert.deepEqual(vegetation.baselineYears, [2000, 2025])
  assert.equal(vegetation.anomaly, false)
  assert.equal(vegetation.z, 1.24)
  assert.equal(vegetation.yearsWithDeeperDrop, 13)
  // Контрольный расчёт среднего августа напрямую по файлу.
  const august = datasets.modis.rows.filter(row => row.date >= '2026-08-01' && row.date <= '2026-08-31').map(row => row.ndvi)
  assert.equal(Math.round(august.reduce((a, b) => a + b, 0) / august.length * 1000) / 1000, vegetation.august)
  // Ряд находит засушливый 2010 год, где август ниже среднего больше чем на полтора отклонения.
  assert.equal(vegetationCheck(datasets.modis, 2010).anomaly, true)
  const result = monitor(datasets, 2026)
  assert.equal(result.verdict, 'mixed')
  assert.deepEqual(result.votes.map(vote => [vote.source, vote.says]), [['hydromet', 'yes'], ['era5', 'yes'], ['spei', 'yes'],
    ['stations', 'partly'], ['weather', 'partly'], ['modis', 'no'], ['satellite', 'partly']])
  // Явление подтверждено большинством источников о погоде и почве, гибель посевов растительность не показывает.
  assert.deepEqual(result.event, { confirmed: 3, of: 5 })
  assert.deepEqual(result.damage, { confirmed: 0, of: 2 })
})

test('Документы описывают маршруты, продукты, пункты правил и число таблиц из кода', () => {
  const api = read('../docs/api.md')
  for (const [method, route] of routes) assert.ok(api.includes('`' + method + ' ' + route + '`'), method + ' ' + route)
  const text = read('../docs/products.md')
  for (const product of products) assert.ok(text.includes(product.title), product.title)
  for (const rule of nsaRules) assert.ok(text.includes(rule.clause.replace(' и ', ', ')), rule.clause)
  const architecture = read('../docs/architecture.md')
  assert.ok(architecture.includes(Object.keys(schema).length + ' таблиц'))
  assert.ok(architecture.includes(routes.length + ' маршрут'))
  assert.ok(architecture.includes(rules.length + ' правил'))
  const catalogue = read('../docs/data.md')
  for (const fact of ['16 770 дней', '297 композитов', datasets.acts.items.length + ' актов', '21,5 мм', '54 дня жарче', datasets.regions.items.length + ' акт 2026']) {
    assert.ok(catalogue.includes(fact), fact)
  }
  for (const [, file] of catalogue.matchAll(/\]\(\.\.\/([^)#]+)\)/g)) assert.ok(existsSync(new URL('../' + file, import.meta.url)), file)
  const solidity = JSON.parse(read('../solidity/results.json')).summary
  assert.equal(solidity.inputs, solidity.matched)
  assert.ok(architecture.includes('сверка ' + solidity.inputs + ' входов'))
})

test('По девяти рядам осадков июнь сухой по ERA5 и CPC, станции Татарск и Омск показывают норму, июль без дефицита', () => {
  const check = rainCheck(datasets.rain, 2026)
  const by = Object.fromEntries(check.sources.map(source => [source.id, source]))
  assert.equal(check.sources.length, 9)
  assert.deepEqual([by.era5.june.mm, by.era5.june.share, by.era5.dryJune], [21.5, 43, true])
  assert.deepEqual([by.cpc.june.mm, by.cpc.june.share, by.cpc.dryJune], [27.9, 67, true])
  assert.deepEqual([by.weather.june.mm, by.weather.june.share, by.weather.dryJune], [60.7, 117, false])
  assert.deepEqual([by['station-29605'].june.mm, by['station-29605'].june.share], [49, 101])
  assert.deepEqual([by['station-28698'].june.mm, by['station-28698'].july.mm], [55, 81.9])
  // У Черлака мало полных лет в базовом периоде, поэтому сумма есть, а вывода о норме нет.
  assert.deepEqual([by['station-28799'].june.mm, by['station-28799'].june.norm, by['station-28799'].dryJune], [16.1, null, null])
  assert.deepEqual([check.judged, check.dryJune, check.dryJuly, check.verdict], [5, 2, 0, 'split'])
  assert.deepEqual([check.spei.june, check.spei.level], [-1.592, 'severe'])
  // Контрольная сумма июня прямо по файлу станции Омск.
  const lines = read('../data/weather/stations/28698-omsk.csv').trim().split(/\r?\n/).filter(line => line.startsWith('2026-06'))
  assert.equal(Math.round(lines.reduce((sum, line) => sum + Number(line.split(',')[1]), 0) * 10) / 10, 55)
  const soil = soilCheck(datasets.rain, 2026)
  assert.deepEqual([soil.june.value, soil.june.rank, soil.june.rankOf, soil.dry], [0.292, 1, 46, true])
})

test('Свёртка суточного ряда считает пропуски и не делает вывод о норме по неполным годам', () => {
  const daily = {}
  for (let year = 1991; year <= 2026; year++) {
    for (let day = 1; day <= 30; day++) daily[year + '-06-' + String(day).padStart(2, '0')] = year === 2026 ? 0.5 : 2
    for (let day = 1; day <= 31; day++) daily[year + '-07-' + String(day).padStart(2, '0')] = day <= 3 && year === 2026 ? null : 1
  }
  const check = rainCheck({ sources: [summarizeRain({ id: 'x', name: 'x', kind: 'station', distanceKm: 1 }, daily, 2026)], spei: { data: [], cell: null }, soil: {} }, 2026)
  const [source] = check.sources
  assert.deepEqual([source.june.mm, source.june.norm, source.june.share, source.dryJune], [15, 60, 25, true])
  // В июле пропущено трое суток, поэтому сумма не показывается и в счёт не идёт.
  assert.deepEqual([source.july.mm, source.july.missing, source.dryJuly], [null, 3, null])
  assert.equal(source.strip.length, 61)
})

let sqlite = null
try { sqlite = await import('../server/sqlite-store.js') } catch { /* В Node.js без node:sqlite проверки базы пропускаются */ }
const withSqlite = sqlite ? test : test.skip

test('Ошибка внутри транзакции в памяти отменяет все записи', () => {
  const service = createService(datasets)
  const before = service.snapshot()
  assert.throws(() => service.store.transaction(() => {
    service.store.insert('farms', { id: 'F-X', name: 'x', region: 'r', district: 'd', simulated: true })
    throw new Error('стоп')
  }), /стоп/)
  assert.deepEqual(service.snapshot(), before)
})

withSqlite('SQLite и память дают одинаковый результат на всём пути заявки', () => {
  const run = service => {
    const id = full(service, 'damage').claim.id
    service.spend(id, { sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 18000000, batchId: 'SEED-2026-000184' })
    service.spend(id, { sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 100 })
    return { dossier: service.dossier(id), report: service.stateReport(), trace: service.trace(id), wallets: service.wallets() }
  }
  const memory = run(createService(datasets))
  const store = sqlite.createSqliteStore(schema)
  const disk = run(createService(datasets, undefined, { store }))
  assert.deepEqual(JSON.parse(JSON.stringify(disk)), JSON.parse(JSON.stringify(memory)))
  // Один запрос SQL связывает таблицы от заявки и полиса до перевода и оплаченной партии семян.
  const rows = store.query(`SELECT c.id AS claim, p.id AS policy, f.area_ha, t.amount_kopecks, b.id AS batch, s.system
    FROM claims c JOIN policies p ON p.id = c.policy_id JOIN fields f ON f.id = p.field_id
    JOIN transfers t ON t.claim_id = c.id LEFT JOIN batches b ON b.id = t.batch_id LEFT JOIN sources s ON s.id = b.source_id ORDER BY t.seq`)
  assert.deepEqual(rows.map(row => [row.amount_kopecks, row.batch, row.system]),
    [[60000000, null, null], [18000000, 'SEED-2026-000184', 'ФГИС «Семеноводство»']])
  assert.throws(() => store.query('DELETE FROM transfers'), /только запросы SELECT/)
  store.close()
})

withSqlite('Ограничения SQLite отклоняют второй аванс по заявке, нулевой перевод и запись со ссылкой в никуда', () => {
  const store = sqlite.createSqliteStore(schema)
  const service = createService(datasets, undefined, { store })
  const id = full(service, 'damage').claim.id
  const row = { seq: 99, from_wallet: 'W-INSURER', to_wallet: 'W-FARM-TARGET', amount_kopecks: 1, purpose: 'x', claim_id: id, at: '2026-08-20', prev_hash: 'x' }
  const insert = values => store.db.prepare('INSERT INTO transfers (id, seq, from_wallet, to_wallet, amount_kopecks, purpose, claim_id, at, prev_hash, hash) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)')
    .run(values.id, values.seq, values.from_wallet, values.to_wallet, values.amount_kopecks, values.purpose, values.claim_id, values.at, values.prev_hash, values.hash)
  assert.throws(() => insert({ ...row, id: 'TR-X1', hash: 'h1' }), /UNIQUE/)
  assert.throws(() => insert({ ...row, id: 'TR-X2', hash: 'h2', claim_id: null, amount_kopecks: 0 }), /CHECK/)
  assert.throws(() => insert({ ...row, id: 'TR-X3', hash: 'h3', claim_id: null, to_wallet: 'W-NOPE' }), /FOREIGN KEY/)
  // Ошибка посреди запроса откатывает все изменения, и после неудачного шага в базе нет половинчатых записей.
  const count = store.count('documents')
  assert.throws(() => store.transaction(() => { store.insert('farms', { id: 'F-X', name: 'x', region: 'r', district: 'd', simulated: true }); throw new Error('стоп') }))
  assert.equal(store.get('farms', 'F-X'), null)
  assert.equal(store.count('documents'), count)
  store.close()
})

withSqlite('Сервер на SQLite сохраняет данные после перезапуска, не даёт второго аванса и принимает изменения только по ключу', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'pole55-'))
  const db = join(dir, 'pole55.db')
  const open = async options => {
    const started = await start({ port: 0, db, key: 'demo-key', ...options })
    if (!started.server.listening) await once(started.server, 'listening')
    const base = 'http://127.0.0.1:' + started.server.address().port
    const call = async (method, path, body, key = 'demo-key') => {
      const response = await fetch(base + path, { method, headers: { 'content-type': 'application/json', ...(key ? { 'x-pole55-key': key } : {}) },
        body: body && JSON.stringify(body) })
      return { status: response.status, body: await response.json() }
    }
    return { ...started, call }
  }
  try {
    const first = await open()
    assert.deepEqual([(await first.call('GET', '/api/health')).body.storage, (await first.call('GET', '/api/health')).body.writable], ['sqlite', true])
    assert.equal((await first.call('GET', '/api/health', undefined, '')).body.writable, false)
    assert.equal((await first.call('POST', '/api/claims', {}, '')).status, 403)
    assert.equal((await first.call('POST', '/api/claims', {}, 'wrong-key')).status, 403)
    const { body } = await first.call('POST', '/api/claims', {})
    for (const step of ['acts', 'policy', 'monitoring']) await first.call('POST', '/api/claims/' + body.claim.id + '/steps/' + step)
    assert.equal((await first.call('POST', '/api/claims/' + body.claim.id + '/steps/survey', { finding: 'damage' })).body.decisions.at(-1).decision, 'PAY_ADVANCE')
    await new Promise(resolve => first.server.close(resolve))

    const second = await open({ postsPerMinute: 5 })
    assert.equal((await second.call('GET', '/api/claims')).body.length, 1)
    assert.equal((await second.call('GET', '/api/ledger')).body.chain.ok, true)
    const again = (await second.call('POST', '/api/claims', {})).body.claim.id
    for (const step of ['acts', 'policy', 'monitoring']) await second.call('POST', '/api/claims/' + again + '/steps/' + step)
    const repeat = await second.call('POST', '/api/claims/' + again + '/steps/survey', { finding: 'damage' })
    assert.equal(repeat.body.decisions.at(-1).rule, 'DOUBLE_CLAIM')
    assert.equal((await second.call('GET', '/api/report/state')).body.advanceKopecks, 60000000)
    // Шестой запрос на изменение за минуту с одного адреса отклоняется.
    assert.equal((await second.call('POST', '/api/reset', {})).status, 429)
    await new Promise(resolve => second.server.close(resolve))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
