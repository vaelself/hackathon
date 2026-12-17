import { createStore } from './store.js'
import { schema } from './schema.js'
import { sources, traceability } from './connectors.js'
import { createLedger } from './ledger.js'
import { crossCheck } from './weather.js'
import { monitor } from './monitoring.js'
import { nsaRules } from './nsa.js'
import { products } from './products.js'
import { hazardHistory, emergencyHistory } from './hazards.js'
import { sha256 } from './sha256.js'
import { createContract } from '../src/wallet.js'
import { reference } from '../src/reference.js'
import { addWorkingDays } from '../src/calendar.js'
import { targetRules } from '../src/target-wallet.js'

// Продукт «аванс после выезда эксперта» использует те же правила контракта, но требует три независимых источника.
export const product = { ...reference, minIndependentSources: 3 }

// Доля премии, которую платит бюджет за малое хозяйство по программе страхования на случай ЧС.
export const subsidyShare = 0.6

// Шаги заявки по порядку. Каждый шаг запрашивает свои источники и ставит одну галочку.
export const steps = [
  { id: 'notice', title: 'Заявление принято', sources: ['insurer'] },
  { id: 'acts', title: 'Режим ЧС подтверждён', sources: ['acts', 'mchs'] },
  { id: 'policy', title: 'Полис подтверждён', sources: ['insurer', 'subsidy', 'land'] },
  { id: 'monitoring', title: 'Мониторинг выполнен', sources: ['hydromet', 'stations', 'era5', 'cpc', 'spei', 'weather', 'modis', 'satellite'] },
  { id: 'survey', title: 'Эксперт обследовал поле', sources: ['survey'] },
]

const dayOf = iso => iso.split('-').reverse().join('.')

// Ошибка запроса с кодом ответа. Код 400 означает неверные данные, 404 отсутствие записи, 409 повтор шага или нарушение порядка шагов.
export const fail = (status, message) => Object.assign(new Error(message), { status })
const isDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  new Date(value + 'T00:00:00Z').toISOString().slice(0, 10) === value
function needDate(value, name) {
  if (!isDate(value)) throw fail(400, 'Поле ' + name + ' должно быть датой в формате ГГГГ-ММ-ДД')
  if (value > reference.asOf) throw fail(400, 'Дата ' + name + ' позже дня рассмотрения ' + dayOf(reference.asOf))
  return value
}

// В datasets передаются выгрузки источников: карточка события, погода, сцены, акты, учебный полис.
// В store можно передать готовое хранилище (например, SQLite на сервере). Без него хранилище создаётся в памяти из снимка.
export function createService(datasets, snapshot, { store: given } = {}) {
  const store = given ?? createStore(schema, snapshot)
  const ledger = createLedger(store, { categories: targetRules.categories })
  let contract = createContract({ reference: product })
  const act = Object.entries(reference.acts)[0]

  if (store.count('sources') === 0) store.transaction(seed)
  // После перезапуска память контракта восстанавливается из базы. Заявки подаются заново в прежнем порядке.
  else replay()

  function replay() {
    contract = createContract({ reference: product })
    for (const claim of store.all('claims')) contract.submit(packageOf(claim.id))
  }

  // Запрос на запись выполняется целиком или не выполняется. При откате память контракта собирается заново из базы.
  const atomic = fn => (...args) => {
    try {
      return store.transaction(() => fn(...args))
    } catch (error) {
      replay()
      throw error
    }
  }

  function seed() {
    for (const source of sources) store.insert('sources', source)
    const { policy } = datasets.scenario
    store.insert('farms', { id: 'FARM-01', name: 'КФХ «Учебное»', region: policy.region, district: policy.district, simulated: true })
    store.insert('fields', { id: policy.fieldId, farm_id: 'FARM-01', source_id: 'land', cadastral: 'учебный участок без кадастрового номера',
      crop: policy.crop, area_ha: policy.areaHa, region: policy.region, district: policy.district })
    // Учебная премия 4 % страховой суммы. По программе страхования на случай ЧС бюджет платит
    // 60 % премии за малые и средние хозяйства и 50 % за остальных (поддержка по закону № 260-ФЗ).
    const premium = Math.round(policy.sumKopecks * 0.04)
    const subsidy = Math.round(premium * subsidyShare)
    store.insert('policies', { id: policy.id, farm_id: 'FARM-01', field_id: policy.fieldId, source_id: 'insurer',
      insurer: 'Страховщик (учебный)', program: policy.program, risk: policy.risks[0], issued_at: policy.issuedAt,
      start_date: policy.start, end_date: policy.end, sum_kopecks: policy.sumKopecks, advance_share: policy.advanceShare,
      premium_kopecks: premium, subsidy_kopecks: subsidy })
    for (const [id, owner, kind] of [['W-CBR', 'Банк России, эмиссия', 'emission'], ['W-BUDGET', 'Бюджет, Минсельхоз России', 'budget'],
      ['W-INSURER', 'Страховщик (учебный)', 'insurer'], ['W-FARM', 'КФХ «Учебное», обычный кошелёк', 'farm'],
      ['W-FARM-TARGET', 'КФХ «Учебное», целевой кошелёк аванса', 'target']]) {
      store.insert('wallets', { id, owner, kind, balance_kopecks: 0 })
    }
    for (const seller of targetRules.sellers) {
      store.insert('wallets', { id: 'W-' + seller.id, owner: seller.name, kind: 'seller', balance_kopecks: 0 })
      store.insert('sellers', { id: seller.id, name: seller.name, wallet_id: 'W-' + seller.id, categories: seller.categories, simulated: true })
    }
    for (const [id, source, seller, category, productName] of [
      ['SEED-2026-000184', 'fgis-seeds', 'DEMO-SELLER-01', 'Семена', 'Семена яровой пшеницы, учебная партия'],
      ['SEED-2026-000185', 'fgis-seeds', 'DEMO-SELLER-01', 'Семена', 'Семена ячменя, учебная партия'],
      ['SAT-2026-004417', 'fgis-saturn', 'DEMO-SELLER-02', 'Удобрения', 'Аммиачная селитра, учебная партия'],
      ['SAT-2026-004902', 'fgis-saturn', 'DEMO-SELLER-02', 'Средства защиты растений', 'Гербицид, учебная партия']]) {
      store.insert('batches', { id, source_id: source, seller_id: seller, category, product: productName, used_by_transfer: null })
    }
    // Деньги до события: резерв страховщика, оплата премии фермером и субсидия из бюджета.
    ledger.transfer({ from: 'W-CBR', to: 'W-INSURER', amountKopecks: policy.sumKopecks, purpose: 'Стартовый остаток модели: резерв страховщика', at: policy.issuedAt })
    ledger.transfer({ from: 'W-CBR', to: 'W-FARM', amountKopecks: premium - subsidy, purpose: 'Стартовый остаток модели: средства хозяйства на премию', at: policy.issuedAt })
    ledger.transfer({ from: 'W-FARM', to: 'W-INSURER', amountKopecks: premium - subsidy, purpose: 'Страховая премия, доля хозяйства · ' + policy.id, at: policy.issuedAt })
    ledger.transfer({ from: 'W-BUDGET', to: 'W-INSURER', amountKopecks: subsidy, purpose: 'Субсидия на уплату страховой премии · ' + policy.id, at: policy.issuedAt })
  }

  const check = (claimId, step, result, note, at) => store.insert('checks', { id: store.nextId('checks', 'CH'), claim_id: claimId,
    step, source_ids: steps.find(item => item.id === step).sources, result, note, at })

  function document(claimId, sourceId, record) {
    return store.insert('documents', { id: claimId + ':' + record.id, claim_id: claimId, source_id: sourceId, condition: record.condition,
      external_id: record.origin, issuer: record.issuer, method: record.method, doc_date: record.date, status: record.status,
      finding: record.finding, url: record.url, simulated: record.simulated, payload: record,
      payload_hash: sha256(JSON.stringify(record)) })
  }

  // Заявление фермера. Срок письменного уведомления проверяет контракт, здесь он показан заранее.
  function openClaim({ policyId = datasets.scenario.policy.id, eventDate = datasets.scenario.event.date,
    knownAt = eventDate, reportedAt = '2026-07-13' } = {}) {
    // Поля проверяются до записи, поэтому неверное заявление не оставляет в базе пустой заявки.
    if (typeof policyId !== 'string') throw fail(400, 'Поле policyId должно быть строкой')
    needDate(eventDate, 'eventDate')
    needDate(knownAt, 'knownAt')
    needDate(reportedAt, 'reportedAt')
    if (knownAt < eventDate) throw fail(400, 'Дата knownAt раньше eventDate. О событии не могли узнать раньше, чем оно произошло')
    if (reportedAt < knownAt) throw fail(400, 'Дата reportedAt раньше knownAt. Уведомление не может быть раньше, чем стало известно о событии')
    const policy = store.get('policies', policyId)
    if (!policy) throw fail(404, 'Полис ' + policyId + ' не найден в реестре страховщика')
    const id = store.nextId('claims', 'CL')
    store.insert('claims', { id, policy_id: policyId, event_id: 'EVENT-' + id, event_date: eventDate, risk: policy.risk,
      known_at: knownAt, reported_at: reportedAt, status: 'OPEN', opened_at: reportedAt })
    const deadline = addWorkingDays(knownAt, reference.noticeWorkingDays)
    check(id, 'notice', reportedAt <= deadline ? 'ok' : 'late',
      'Письменное уведомление подано ' + dayOf(reportedAt) + ', срок по п. 8.6.3.1 ' + (reportedAt <= deadline ? 'истекает ' : 'истёк ') + dayOf(deadline), reportedAt)
    return dossier(id)
  }

  function runStep(claimId, step, options = {}) {
    const claim = store.get('claims', claimId)
    if (!claim) throw fail(404, 'Заявка ' + claimId + ' не найдена')
    const order = steps.map(item => item.id)
    const done = store.find('checks', row => row.claim_id === claimId).map(row => row.step)
    if (!order.includes(step) || step === 'notice') throw fail(404, 'Неизвестный шаг ' + step + '. Шаги: ' + order.filter(item => item !== 'notice').join(', '))
    const title = id => '«' + steps.find(item => item.id === id).title + '»'
    if (done.includes(step)) throw fail(409, 'Шаг ' + title(step) + ' уже выполнен')
    const before = order.slice(0, order.indexOf(step)).find(item => !done.includes(item))
    if (before) throw fail(409, 'Сначала нужен шаг ' + title(before))
    // Акт обследования проверяется до записи, чтобы неверный запрос не заклинил шаг.
    let survey = null
    if (step === 'survey') {
      const finding = typeof options.finding === 'string' ? options.finding.trim().toLowerCase() : options.finding
      if (finding !== 'damage' && finding !== 'no_damage') throw fail(400, 'Поле finding должно быть damage или no_damage')
      const date = needDate(options.date ?? '2026-08-12', 'date')
      if (date < claim.event_date) throw fail(400, 'Обследование не может быть раньше события')
      // Дату гибели устанавливает комиссия. Если она расходится с датой из заявления, контракт передаст заявку человеку.
      const damageDate = needDate(options.damageDate ?? claim.event_date, 'damageDate')
      survey = { finding, date, damageDate }
    }
    const policy = store.get('policies', claim.policy_id)
    const field = store.get('fields', policy.field_id)
    const place = { region: field.region, districts: [field.district] }

    if (step === 'acts') {
      const [origin, entry] = act
      document(claimId, 'acts', { id: 'ACT', condition: 'U1', issuer: 'Губернатор Омской области', method: 'legal_act', origin,
        url: entry.url, date: entry.date, region: entry.region, districts: entry.districts, landUse: entry.landUse,
        status: 'verified', finding: 'emergency', simulated: false })
      document(claimId, 'mchs', { id: 'MCHS', condition: 'U1', issuer: 'ГУ МЧС России по Омской области', method: 'official_notice', origin,
        url: 'https://55.mchs.gov.ru/deyatelnost/press-centr/operativnaya-informaciya/5805841', date: '2026-08-05',
        region: entry.region, districts: entry.districts, landUse: entry.landUse, status: 'verified', finding: 'emergency', simulated: false })
      const history = emergencyHistory(datasets.acts)
      const introduced = history.reduce((sum, year) => sum + year.introduced, 0)
      check(claimId, 'acts', 'ok', 'Распоряжение № ' + entry.number + ' от ' + dayOf(entry.date) + ', отменено ' + dayOf(entry.revokedAt) +
        '. В реестре портала ' + introduced + ' распоряжений о введении режима или уровня реагирования на ЧС с ' + history[0].year + ' года', entry.date)
    }
    if (step === 'policy') {
      document(claimId, 'insurer', { id: 'POLICY', condition: 'U2', issuer: policy.insurer, method: 'policy_register',
        origin: 'REGISTRY-' + policy.id, url: 'urn:demo:policy:' + policy.id, date: policy.issued_at, ...place, policyId: policy.id,
        sumKopecks: policy.sum_kopecks, start: policy.start_date, end: policy.end_date, areaHa: field.area_ha,
        status: 'verified', finding: 'policy_record', simulated: true })
      check(claimId, 'policy', 'ok', 'Полис ' + policy.id + ' действует с ' + dayOf(policy.start_date) + ' по ' + dayOf(policy.end_date) +
        '. Бюджет оплатил ' + Math.round(policy.subsidy_kopecks / policy.premium_kopecks * 100) + ' % премии, поэтому аванс идёт на целевой кошелёк', policy.issued_at)
    }
    if (step === 'monitoring') {
      const result = monitor(datasets, Number(claim.event_date.slice(0, 4)))
      const { scene, vegetation, weather } = result
      const fmt = (value, digits = 3) => (value > 0 ? '+' : '−') + Math.abs(value).toFixed(digits).replace('.', ',')
      // Запись мониторинга остаётся неподтверждённой. Она служит поводом для выезда и не доказывает ущерб.
      document(claimId, 'satellite', { id: 'MONITOR', condition: 'U3', issuer: 'Служба агромониторинга страховщика (учебная)',
        method: 'satellite_assessment', origin: 'MONITOR-' + claimId, url: scene.stac, date: scene.to, observedAt: scene.to, ...place,
        fieldId: field.id, eventId: claim.event_id, damageDate: claim.event_date,
        status: 'unverified', finding: result.verdict === 'signal' ? 'damage' : 'inconclusive', simulated: true })
      const verdicts = { signal: 'Источники подтверждают признаки засухи', mixed: 'Данные источников не совпадают',
        no_signal: 'Источники не показывают признаков засухи' }
      const { rain, soil } = result
      const short = { hydromet: 'УГМС', era5: 'влажность почвы ERA5-Land', spei: 'индекс SPEI', stations: 'осадки июня', weather: 'реанализ MERRA-2' }
      const confirming = result.votes.filter(vote => vote.says === 'yes' && short[vote.source]).map(vote => short[vote.source])
      check(claimId, 'monitoring', result.verdict, verdicts[result.verdict] + '. Засуху как явление подтверждают ' + result.event.confirmed +
        ' из ' + result.event.of + ' источников о погоде и почве' + (confirming.length ? ' (' + confirming.join(', ') + ')' : '') +
        '. В июне почва по ERA5-Land оказалась на ' + soil.june.rank + '-м месте по сухости из ' + soil.june.rankOf + ', SPEI составил ' + fmt(rain.spei.june, 2) +
        ', осадки были ниже 70 % нормы в ' + rain.dryJune + ' из ' + rain.judged + ' рядов. В июле ' +
        (rain.dryJuly ? 'осадки были ниже 70 % нормы в ' + rain.dryJuly + ' из ' + rain.judged + ' рядов' : 'дефицита осадков нет') +
        '. Растительность не показывает гибели посевов. По MODIS за ' + vegetation.baselineYears.join('–') +
        ' август отклонился от среднего на ' + fmt(vegetation.z, 2) + ' σ. Спад NDVI по Sentinel-2 с ' + dayOf(scene.from) + ' по ' + dayOf(scene.to) +
        ' составил ' + fmt(scene.change) + ', но по ряду MODIS такой спад к августу обычен, потому что зерновые созревают. Дней жарче 25 °C было ' +
        weather.season.hotDays + ' при прежнем максимуме ' + weather.hotDaysMaxBefore + '. Ущерб на поле подтверждает только выезд эксперта', scene.to)
    }
    if (step === 'survey') {
      const { finding, date, damageDate } = survey
      document(claimId, 'survey', { id: 'SURVEY', condition: 'U3', issuer: 'Комиссия по обследованию посевов (учебная)', method: 'field_survey',
        origin: 'SURVEY-' + claimId, url: 'urn:demo:survey:' + claimId, date, ...place, fieldId: field.id, eventId: claim.event_id,
        damageDate, status: 'verified', finding, simulated: true })
      check(claimId, 'survey', finding === 'damage' ? 'ok' : 'no_damage',
        finding === 'damage' ? 'Акт обследования от ' + dayOf(date) + ' подтверждает гибель посевов' : 'По акту обследования от ' + dayOf(date) + ' ущерб не выявлен', date)
    }
    decide(claimId, step)
    return dossier(claimId)
  }

  // Собирает пакет в формате контракта из записей базы.
  function packageOf(claimId) {
    const claim = store.get('claims', claimId)
    if (!claim) throw fail(404, 'Заявка ' + claimId + ' не найдена')
    const policy = store.get('policies', claim.policy_id)
    const field = store.get('fields', policy.field_id)
    return {
      policy: { id: policy.id, fieldId: field.id, region: field.region, district: field.district, agriculturalUse: true, crop: field.crop,
        areaHa: field.area_ha, program: policy.program, risks: [policy.risk], issuedAt: policy.issued_at, start: policy.start_date,
        end: policy.end_date, sumKopecks: policy.sum_kopecks, advanceShare: policy.advance_share },
      event: { id: claim.event_id, date: claim.event_date, risk: claim.risk, knownAt: claim.known_at, reportedAt: claim.reported_at },
      evidence: store.find('documents', row => row.claim_id === claimId).map(row => row.payload),
    }
  }

  function decide(claimId, step) {
    const claim = store.get('claims', claimId)
    const paid = store.find('transfers', row => row.claim_id === claimId && row.to_wallet === 'W-FARM-TARGET').length > 0
    const receipt = contract.submit(packageOf(claimId))
    const at = store.find('checks', row => row.claim_id === claimId).at(-1).at
    store.insert('decisions', { id: store.nextId('decisions', 'DC'), claim_id: claimId, after_step: step, decision: receipt.decision,
      state: receipt.state, rule: receipt.log.at(-1).rule, amount_kopecks: receipt.amountKopecks,
      independent_count: receipt.independentCount, reasons: receipt.reasons, missing: receipt.missing, at })
    store.update('claims', claimId, { status: receipt.state })
    // Аванс уходит цифровыми рублями на целевой кошелёк. Прежний перевод ищется в базе, поэтому второй перевод по заявке невозможен.
    if (receipt.decision === 'PAY_ADVANCE' && !paid) {
      ledger.transfer({ from: 'W-INSURER', to: 'W-FARM-TARGET', amountKopecks: receipt.amountKopecks, claimId, at,
        purpose: 'Аванс 30 % по заявке ' + claimId + ', полис ' + claim.policy_id + '. Целевой: восстановление производства' })
    }
    return receipt
  }

  function spend(claimId, payment) {
    const claim = store.get('claims', claimId)
    if (!claim) throw fail(404, 'Заявка ' + claimId + ' не найдена')
    if (!store.find('transfers', row => row.claim_id === claimId && row.to_wallet === 'W-FARM-TARGET').length) {
      throw fail(409, 'По заявке ' + claimId + ' аванса не было, тратить нечего')
    }
    // Из тела берутся только поля покупки. Кошелёк и заявку задаёт сервис, а не запрос.
    const { sellerId, category, amountKopecks, batchId = null } = payment
    const at = needDate(payment.at ?? '2026-08-20', 'at')
    const result = ledger.spend({ walletId: 'W-FARM-TARGET', claimId, at, sellerId, category, amountKopecks, batchId })
    return { ...result, wallet: store.get('wallets', 'W-FARM-TARGET') }
  }

  function dossier(claimId) {
    const claim = store.get('claims', claimId)
    if (!claim) throw fail(404, 'Заявка ' + claimId + ' не найдена')
    const policy = store.get('policies', claim.policy_id)
    const checks = store.find('checks', row => row.claim_id === claimId)
    const done = checks.map(row => row.step)
    return {
      claim, policy, farm: store.get('farms', policy.farm_id), field: store.get('fields', policy.field_id),
      steps: steps.map(step => ({ ...step, check: checks.find(row => row.step === step.id) ?? null })),
      nextStep: steps.find(step => !done.includes(step.id))?.id ?? null,
      documents: store.find('documents', row => row.claim_id === claimId),
      decisions: store.find('decisions', row => row.claim_id === claimId),
      transfers: store.find('transfers', row => row.claim_id === claimId),
      requiredSources: product.minIndependentSources,
    }
  }

  // Отчёт для государства показывает, на что ушёл аванс, какие партии куплены и сколько осталось.
  function stateReport() {
    const policies = store.all('policies')
    const target = store.get('wallets', 'W-FARM-TARGET')
    const advances = store.find('transfers', row => row.to_wallet === 'W-FARM-TARGET')
    const purchases = store.find('transfers', row => row.from_wallet === 'W-FARM-TARGET')
    const byCategory = {}
    for (const row of purchases) byCategory[row.category] = (byCategory[row.category] ?? 0) + row.amount_kopecks
    return {
      subsidyKopecks: policies.reduce((sum, row) => sum + row.subsidy_kopecks, 0),
      advanceKopecks: advances.reduce((sum, row) => sum + row.amount_kopecks, 0),
      spentKopecks: purchases.reduce((sum, row) => sum + row.amount_kopecks, 0),
      remainderKopecks: target.balance_kopecks, byCategory,
      purchases: purchases.map(row => ({ transfer: row.id, at: row.at, category: row.category, amountKopecks: row.amount_kopecks,
        seller: store.find('sellers', seller => seller.wallet_id === row.to_wallet)[0]?.name,
        batch: row.batch_id ? store.get('batches', row.batch_id) : null, system: traceability[row.category] })),
      refusals: store.all('refusals'), chain: ledger.verify(),
    }
  }

  // Сезоны, для которых есть снимки Sentinel-2 за этот и прошлый год и ряд погоды.
  function seasonYear(year) {
    const years = [...new Set(datasets.scenes.map(scene => Number(scene.date.slice(0, 4))))].filter(y => datasets.scenes.some(scene => scene.date.startsWith(String(y - 1))))
    if (!years.includes(year)) throw fail(404, 'Нет данных за сезон ' + year + '. Доступен: ' + years.join(', '))
    return year
  }

  // Для сверки погоды нужен хотя бы один прежний сезон и июль выбранного года в ряду.
  function weatherYear(year) {
    const first = Number(datasets.weather[0].date.slice(0, 4))
    const last = datasets.weather.at(-1).date >= datasets.weather.at(-1).date.slice(0, 4) + '-07-31' ? Number(datasets.weather.at(-1).date.slice(0, 4)) : 0
    if (!Number.isInteger(year) || year <= first || year > last) throw fail(404, 'Нет погоды за сезон ' + year + '. Доступны ' + (first + 1) + '–' + last)
    return year
  }

  // След заявки через все связанные таблицы: от акта о ЧС и полиса до перевода и оплаченной партии.
  function trace(claimId) {
    const claim = store.get('claims', claimId)
    if (!claim) throw fail(404, 'Заявка ' + claimId + ' не найдена')
    const policy = store.get('policies', claim.policy_id)
    const field = store.get('fields', policy.field_id)
    const transfers = store.find('transfers', row => row.claim_id === claimId)
    const sourceName = id => store.get('sources', id)?.system ?? id
    return {
      claim: { id: claim.id, status: claim.status, event_date: claim.event_date },
      policy: { id: policy.id, source: sourceName(policy.source_id), sum_kopecks: policy.sum_kopecks, subsidy_kopecks: policy.subsidy_kopecks },
      field: { id: field.id, area_ha: field.area_ha, district: field.district, farm: store.get('farms', field.farm_id).name },
      documents: store.find('documents', row => row.claim_id === claimId)
        .map(row => ({ id: row.id, source: sourceName(row.source_id), mode: store.get('sources', row.source_id)?.mode, status: row.status, finding: row.finding })),
      decision: store.find('decisions', row => row.claim_id === claimId).at(-1) ?? null,
      transfers: transfers.map(row => {
        const batch = row.batch_id ? store.get('batches', row.batch_id) : null
        return { id: row.id, from: store.get('wallets', row.from_wallet).owner, to: store.get('wallets', row.to_wallet).owner,
          amount_kopecks: row.amount_kopecks, category: row.category, hash: row.hash,
          batch: batch && { id: batch.id, product: batch.product, system: sourceName(batch.source_id) } }
      }),
    }
  }

  // Возвращает показ к начальному состоянию с пустыми заявками и исходными остатками.
  function reset() {
    store.clear()
    seed()
    contract = createContract({ reference: product })
    return { status: 'ok', claims: 0 }
  }

  return {
    store, ledger, dossier, stateReport, packageOf,
    openClaim: atomic(openClaim), runStep: atomic(runStep), spend: atomic(spend), reset: atomic(reset),
    trace: claimId => trace(claimId),
    claims: () => store.all('claims'), sources: () => store.all('sources'), rules: () => nsaRules,
    // Работающий продукт «аванс» отдаёт свои шаги и порог источников, чтобы интерфейс брал их из API, а не из кода сервиса.
    products: () => products.map(item => item.id === 'advance'
      ? { ...item, steps: steps.map(step => ({ ...step, sources: [...step.sources] })), minIndependentSources: product.minIndependentSources }
      : item),
    schema: () => schema,
    wallets: () => store.all('wallets'), transfers: () => store.all('transfers'), batches: () => store.all('batches'),
    sellers: () => store.all('sellers'), weather: year => crossCheck(datasets.weather, weatherYear(year)),
    emergencyActs: () => ({ ...datasets.acts, years: emergencyHistory(datasets.acts) }),
    hazards: () => hazardHistory(datasets.weather),
    monitoring: year => monitor(datasets, seasonYear(year)), vegetation: () => datasets.modis,
    neighbours: () => ({ acts: datasets.regions, events: datasets.eonet }), snapshot: () => store.snapshot(),
  }
}
