import { createStore } from './store.js'
import { schema } from './schema.js'
import { sources, traceability } from './connectors.js'
import { createLedger } from './ledger.js'
import { crossCheck } from './weather.js'
import { monitor } from './monitoring.js'
import { rainAt } from './rain.js'
import { isDate } from '../src/evidence.js'
import { nsaRules } from './nsa.js'
import { products } from './products.js'
import { hazardHistory, emergencyHistory } from './hazards.js'
import { sha256 } from './sha256.js'
import { createContract } from '../src/wallet.js'
import { reference } from '../src/reference.js'
import { addWorkingDays } from '../src/calendar.js'
import { targetRules } from '../src/target-wallet.js'
import { evaluate } from '../src/contract.js'
import { buildCase, missingFields } from './intake.js'
import { emergencyRegistry } from './registry.js'

// Продукт «аванс после выезда эксперта» использует те же правила контракта, но требует три независимых источника.
export const product = { ...reference, minIndependentSources: 3 }

// В учебном полисе малого хозяйства субсидия покрывает 60 % премии.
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
  // При перезапуске из базы восстанавливаются решения и ограничения на повторный аванс.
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
    // Ставка премии по учебному договору составляет 4 % страховой суммы.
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
    if (eventDate.slice(0, 4) !== datasets.card.emergency_order_date.slice(0, 4)) {
      throw fail(400, 'В демо загружены документы только за сезон ' + datasets.card.emergency_order_date.slice(0, 4))
    }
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
    // После ошибки в дате акт можно подать повторно.
    let survey = null
    if (step === 'survey') {
      const finding = typeof options.finding === 'string' ? options.finding.trim().toLowerCase() : options.finding
      if (finding !== 'damage' && finding !== 'no_damage') throw fail(400, 'Поле finding должно быть damage или no_damage')
      const date = needDate(options.date ?? '2026-08-12', 'date')
      if (date < claim.event_date) throw fail(400, 'Обследование не может быть раньше события')
      // Комиссия указывает дату гибели отдельно от даты подписания акта.
      const damageDate = needDate(options.damageDate ?? claim.event_date, 'damageDate')
      if (damageDate > date) throw fail(400, 'Дата гибели посевов позже даты обследования')
      survey = { finding, date, damageDate }
    }
    const policy = store.get('policies', claim.policy_id)
    const field = store.get('fields', policy.field_id)
    // Проверка датируется получением последнего документа. Дату выдачи храним в documents.
    const checkedAt = () => [claim.reported_at,
      ...store.find('documents', row => row.claim_id === claimId).map(row => row.doc_date)].sort().at(-1)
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
        '. В реестре портала ' + introduced + ' распоряжений о введении режима или уровня реагирования на ЧС с ' + history[0].year + ' года', checkedAt())
    }
    if (step === 'policy') {
      document(claimId, 'insurer', { id: 'POLICY', condition: 'U2', issuer: policy.insurer, method: 'policy_register',
        origin: 'REGISTRY-' + policy.id, url: 'urn:demo:policy:' + policy.id, date: policy.issued_at, ...place, policyId: policy.id,
        sumKopecks: policy.sum_kopecks, start: policy.start_date, end: policy.end_date, areaHa: field.area_ha,
        status: 'verified', finding: 'policy_record', simulated: true })
      check(claimId, 'policy', 'ok', 'Полис ' + policy.id + ' действует с ' + dayOf(policy.start_date) + ' по ' + dayOf(policy.end_date) +
        '. Субсидия покрыла ' + Math.round(policy.subsidy_kopecks / policy.premium_kopecks * 100) + ' % премии. Аванс перечисляет страховщик', checkedAt())
    }
    if (step === 'monitoring') {
      const result = monitor(datasets, Number(claim.event_date.slice(0, 4)))
      const { scene, rain, soil } = result
      const fmt = (value, digits = 3) => (value > 0 ? '+' : '−') + Math.abs(value).toFixed(digits).replace('.', ',')
      // Снимок охватывает несколько полей. Для U3 требуется акт по конкретному участку.
      document(claimId, 'satellite', { id: 'MONITOR', condition: 'U3', issuer: 'Служба агромониторинга страховщика (учебная)',
        method: 'satellite_assessment', origin: 'MONITOR-' + claimId, url: scene.stac, date: scene.to, observedAt: scene.to, ...place,
        fieldId: field.id, eventId: claim.event_id, damageDate: claim.event_date,
        status: 'unverified', finding: 'inconclusive', simulated: true })
      const daily = rainAt(datasets.rain, claim.event_date)
      const gauges = daily.reporting ? ' Осадки за ' + dayOf(daily.date) + ' отмечены на ' + daily.wet + ' из ' + daily.reporting + ' станций.' : ' На дату события нет показаний метеостанций.'
      check(claimId, 'monitoring', 'unverified', 'УГМС отмечает почвенную засуху с ' + dayOf(result.hydromet.from) +
        '. В июне влажность почвы по ERA5-Land на ' + soil.june.rank + '-м месте по сухости из ' + soil.june.rankOf +
        ', индекс SPEI ' + fmt(rain.spei.june, 2) + '. Меньше 70 % нормы осадков в ' + rain.dryJune + ' из ' +
        rain.judged + ' рядов.' + gauges + ' Изменение NDVI за период с ' + dayOf(scene.from) + ' по ' + dayOf(scene.to) +
        ' составило ' + fmt(scene.change) + '. Для участка ' + field.id + ' требуется отдельный акт комиссии.', checkedAt())
    }
    if (step === 'survey') {
      const { finding, date, damageDate } = survey
      document(claimId, 'survey', { id: 'SURVEY', condition: 'U3', issuer: 'Комиссия по обследованию посевов (учебная)', method: 'field_survey',
        origin: 'SURVEY-' + claimId, url: 'urn:demo:survey:' + claimId, date, ...place, fieldId: field.id, eventId: claim.event_id,
        damageDate, status: 'verified', finding, simulated: true })
      check(claimId, 'survey', finding === 'damage' ? 'ok' : 'no_damage',
        finding === 'damage' ? 'Акт обследования от ' + dayOf(date) + ' подтверждает гибель посевов' : 'По акту обследования от ' + dayOf(date) + ' ущерб не выявлен', checkedAt())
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
    // Перед зачислением учебного аванса проверяем журнал переводов.
    if (receipt.decision === 'PAY_ADVANCE' && !paid) {
      ledger.transfer({ from: 'W-INSURER', to: 'W-FARM-TARGET', amountKopecks: receipt.amountKopecks, claimId, at,
        purpose: 'Аванс 30 % по заявке ' + claimId + ', полис ' + claim.policy_id + '. Целевой: восстановление производства' })
    }
    return receipt
  }

  function spend(claimId, payment) {
    const claim = store.get('claims', claimId)
    if (!claim) throw fail(404, 'Заявка ' + claimId + ' не найдена')
    const advance = store.find('transfers', row => row.claim_id === claimId && row.to_wallet === 'W-FARM-TARGET')[0]
    if (!advance) {
      throw fail(409, 'По заявке ' + claimId + ' аванса не было, тратить нечего')
    }
    // Из тела берутся только поля покупки. Кошелёк и заявку задаёт сервис, а не запрос.
    const { sellerId, category, amountKopecks, batchId = null } = payment
    const at = needDate(payment.at ?? (advance.at > '2026-08-20' ? advance.at : '2026-08-20'), 'at')
    if (at < advance.at) throw fail(400, 'Покупка датирована раньше зачисления аванса ' + dayOf(advance.at))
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
      purchases: purchases.map(row => ({ transfer: row.id, claimId: row.claim_id, at: row.at, category: row.category, amountKopecks: row.amount_kopecks,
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

  function monitoring(year, date = datasets.scenario.event.date) {
    seasonYear(year)
    if (!isDate(date) || date < year + '-05-01' || date > year + '-09-30') {
      throw fail(400, 'Выберите дату с 1 мая по 30 сентября ' + year + ' года')
    }
    return { ...monitor(datasets, year), rainAtDate: rainAt(datasets.rain, date) }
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
      simulated: true,
      rainAtEvent: rainAt(datasets.rain, claim.event_date),
      claim: { id: claim.id, status: claim.status, event_date: claim.event_date, reported_at: claim.reported_at, risk: claim.risk },
      policy: { id: policy.id, source: sourceName(policy.source_id), sum_kopecks: policy.sum_kopecks, subsidy_kopecks: policy.subsidy_kopecks },
      field: { id: field.id, area_ha: field.area_ha, district: field.district, farm: store.get('farms', field.farm_id).name },
      documents: store.find('documents', row => row.claim_id === claimId)
        .map(row => ({ id: row.id, condition: row.condition, externalId: row.external_id, date: row.doc_date,
          url: row.url, hash: row.payload_hash, source: sourceName(row.source_id), mode: store.get('sources', row.source_id)?.mode, status: row.status, finding: row.finding })),
      decision: store.find('decisions', row => row.claim_id === claimId).at(-1) ?? null,
      transfers: transfers.map(row => {
        const batch = row.batch_id ? store.get('batches', row.batch_id) : null
        return { id: row.id, at: row.at, purpose: row.purpose, from: store.get('wallets', row.from_wallet).owner, to: store.get('wallets', row.to_wallet).owner,
          amount_kopecks: row.amount_kopecks, category: row.category, hash: row.hash,
          batch: batch && { id: batch.id, product: batch.product, system: sourceName(batch.source_id) } }
      }),
    }
  }

  // Возвращает показ к начальному состоянию с пустыми заявками и исходными остатками.
  function reset() {
    // Заявки из раздела «Проверка заявки» не относятся к учебному показу и переживают сброс.
    const kept = store.all('assessments')
    store.clear()
    for (const row of kept) store.insert('assessments', row)
    seed()
    contract = createContract({ reference: product })
    return { status: 'ok', claims: 0 }
  }

  // Решение по заявке, введённой вручную. Сервис сам собирает вход контракта из формы и сам принимает решение.
  function assess(body, keep) {
    const form = body?.form
    if (!form || typeof form !== 'object' || Array.isArray(form)) throw fail(400, 'Нужна форма заявки в поле form')
    const gaps = missingFields(form)
    if (gaps.length) throw fail(400, 'Заполните поля: ' + gaps.join(', '))
    const { input, ref } = buildCase(form, new Date().toISOString().slice(0, 10))
    const result = evaluate(input, ref)
    // Срок письменного уведомления по п. 8.6.3.1 правил НСА: три рабочих дня со дня, когда хозяйство узнало о событии.
    const known = input.event.knownAt
    const deadline = known && isDate(known) ? addWorkingDays(known, ref.noticeWorkingDays ?? 3) : null
    const out = {
      decision: result.decision, state: result.state, rule: result.log.at(-1)?.rule, amountKopecks: result.amountKopecks,
      reasons: result.reasons, missing: result.missing, evidenceByCondition: result.evidenceByCondition,
      independentCount: result.independentCount, required: ref.minIndependentSources,
      documents: result.log.filter(entry => entry.rule === 'EVIDENCE')
        .map(entry => ({ id: entry.evidenceIds[0], condition: entry.condition, result: entry.result, reason: entry.reason ?? null })),
      conditions: result.log.filter(entry => ['U1', 'U2', 'U3'].includes(entry.rule)).map(entry => ({ code: entry.rule, result: entry.result })),
      notice: deadline ? { deadline, late: Boolean(input.event.reportedAt && input.event.reportedAt > deadline) } : null,
      input,
    }
    if (!keep) return out
    const weather = body.weather && typeof body.weather === 'object' && !Array.isArray(body.weather) ? body.weather : null
    const at = new Date().toISOString()
    const row = { policy_id: input.policy.id, region: input.policy.region, district: input.policy.district,
      event_date: input.event.date, decision: out.decision, rule: out.rule, amount_kopecks: out.amountKopecks, form, weather, saved_at: at }
    const step = { at, decision: out.decision, rule: out.rule, amountKopecks: out.amountKopecks }
    // Повторное сохранение той же заявки, например после выезда эксперта, пересчитывает решение и дописывает историю.
    if (typeof keep === 'string') {
      const earlier = assessmentOf(keep)
      store.update('assessments', keep, { ...row, history: [...earlier.history, step] })
      return { ...out, id: keep, history: [...earlier.history, step] }
    }
    const id = store.nextId('assessments', 'AS')
    store.insert('assessments', { id, ...row, history: [step] })
    return { ...out, id, history: [step] }
  }
  const assessmentOf = id => {
    const row = store.get('assessments', id)
    if (!row) throw fail(404, 'Заявка ' + id + ' не найдена')
    return row
  }

  return {
    store, ledger, dossier, stateReport, packageOf,
    evaluateForm: body => assess(body, false), saveAssessment: atomic(body => assess(body, true)),
    updateAssessment: atomic((id, body) => { assessmentOf(id); return assess(body, id) }),
    assessments: () => store.all('assessments').slice().reverse(), assessment: assessmentOf,
    emergencyRegistry: () => emergencyRegistry(datasets),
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
    monitoring, vegetation: () => datasets.modis,
    neighbours: () => ({ acts: datasets.regions, events: datasets.eonet }), snapshot: () => store.snapshot(),
  }
}
