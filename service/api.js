// Маршруты сервиса. Один и тот же обработчик работает на сервере и внутри автономной страницы.
export const routes = [
  ['GET', '/api/health', 'Состояние сервиса'],
  ['GET', '/api/sources', 'Источники данных и режим каждого: настоящие данные или учебные записи'],
  ['GET', '/api/rules/nsa', 'Пункты правил НСА и проверки, которые их исполняют'],
  ['GET', '/api/products', 'Продукты для агрострахования: работающие и предложенные'],
  ['GET', '/api/schema', 'Таблицы хранилища и связи между ними'],
  ['GET', '/api/registry/emergency', 'Акты о введении режима ЧС по регионам с датой отмены, если она найдена'],
  ['GET', '/api/registry/acts', 'Распоряжения о режимах ЧС с портала правовой информации и счёт по годам'],
  ['GET', '/api/weather/:year', 'Сверка сезона с погодой по ряду NASA POWER'],
  ['GET', '/api/monitoring/:year', 'Мониторинг сезона: УГМС, осадки по девяти рядам, почва, индекс засухи, MODIS, Sentinel-2 и общий вывод'],
  ['GET', '/api/vegetation', 'Ряд NDVI MODIS в точке участка с 2000 года'],
  ['GET', '/api/neighbours', 'Акты 2026 года о ЧС в других регионах и природные события NASA EONET вокруг области'],
  ['GET', '/api/hazards', 'Опасные явления по годам, найденные в суточном ряду погоды'],
  ['GET', '/api/claims', 'Список заявок'],
  ['POST', '/api/claims', 'Принять заявление: policyId, eventDate, knownAt, reportedAt'],
  ['GET', '/api/claims/:id', 'Досье заявки: шаги, документы, решения, переводы'],
  ['POST', '/api/claims/:id/steps/:step', 'Выполнить шаг: acts, policy, monitoring, survey'],
  ['GET', '/api/claims/:id/package', 'Пакет заявки в формате контракта'],
  ['GET', '/api/claims/:id/trace', 'След заявки через связанные таблицы: акт, полис, поле, документы, решение, переводы, партии'],
  ['POST', '/api/claims/:id/spend', 'Покупка с целевого кошелька: sellerId, category, amountKopecks, batchId'],
  ['GET', '/api/wallets', 'Кошельки цифрового рубля'],
  ['GET', '/api/ledger', 'Переводы и сверка цепочки хэшей'],
  ['GET', '/api/traceability', 'Продавцы и партии в системах прослеживаемости'],
  ['POST', '/api/assessments/evaluate', 'Решение контракта по заявке из формы, без сохранения: form'],
  ['GET', '/api/assessments', 'Заявки, сохранённые в разделе «Проверка заявки»'],
  ['POST', '/api/assessments', 'Проверить и сохранить заявку из формы: form, weather'],
  ['GET', '/api/assessments/:id', 'Сохранённая заявка: форма, решение, погода, история решений'],
  ['POST', '/api/assessments/:id', 'Обновить сохранённую заявку, например после выезда эксперта: решение пересчитывается, история дописывается'],
  ['POST', '/api/reset', 'Вернуть учебную базу к начальному состоянию'],
  ['GET', '/api/report/state', 'Отчёт для государства: субсидия, аванс, покупки по категориям, остаток'],
]

export function handle(service, method, path, body = {}) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) {
    return { status: 400, body: { error: 'Тело запроса должно быть объектом JSON' } }
  }
  let parts
  try {
    parts = path.split('?')[0].split('/').filter(Boolean).map(decodeURIComponent)
  } catch {
    return { status: 400, body: { error: 'Путь запроса не разобран' } }
  }
  const is = (verb, ...pattern) => method === verb && parts.length === pattern.length &&
    pattern.every((part, index) => part.startsWith(':') || part === parts[index])
  try {
    if (is('GET', 'api', 'health')) return ok({ status: 'ok', claims: service.claims().length, transfers: service.transfers().length })
    if (is('GET', 'api', 'sources')) return ok(service.sources())
    if (is('GET', 'api', 'rules', 'nsa')) return ok(service.rules())
    if (is('GET', 'api', 'products')) return ok(service.products())
    if (is('GET', 'api', 'schema')) return ok(service.schema())
    if (is('GET', 'api', 'registry', 'acts')) return ok(service.emergencyActs())
    if (is('GET', 'api', 'registry', 'emergency')) return ok(service.emergencyRegistry())
    if (is('GET', 'api', 'monitoring', ':year')) {
      const date = new URLSearchParams(path.split('?')[1]).get('date')
      return ok(service.monitoring(year(parts[2]), date ?? undefined))
    }
    if (is('GET', 'api', 'vegetation')) return ok(service.vegetation())
    if (is('GET', 'api', 'neighbours')) return ok(service.neighbours())
    if (is('GET', 'api', 'hazards')) return ok(service.hazards())
    if (is('GET', 'api', 'weather', ':year')) return ok(service.weather(year(parts[2])))
    if (is('GET', 'api', 'claims')) return ok(service.claims())
    if (is('POST', 'api', 'claims')) return ok(service.openClaim(body), 201)
    if (is('GET', 'api', 'claims', ':id')) return ok(service.dossier(parts[2]))
    if (is('POST', 'api', 'claims', ':id', 'steps', ':step')) return ok(service.runStep(parts[2], parts[4], body))
    if (is('GET', 'api', 'claims', ':id', 'package')) return ok(service.packageOf(parts[2]))
    if (is('GET', 'api', 'claims', ':id', 'trace')) return ok(service.trace(parts[2]))
    if (is('POST', 'api', 'claims', ':id', 'spend')) return ok(service.spend(parts[2], body))
    if (is('GET', 'api', 'wallets')) return ok(service.wallets())
    if (is('GET', 'api', 'ledger')) return ok({ transfers: service.transfers(), chain: service.ledger.verify() })
    if (is('GET', 'api', 'traceability')) return ok({ sellers: service.sellers(), batches: service.batches() })
    if (is('POST', 'api', 'assessments', 'evaluate')) return ok(service.evaluateForm(body))
    if (is('GET', 'api', 'assessments')) return ok(service.assessments())
    if (is('POST', 'api', 'assessments')) return ok(service.saveAssessment(body), 201)
    if (is('GET', 'api', 'assessments', ':id')) return ok(service.assessment(parts[2]))
    if (is('POST', 'api', 'assessments', ':id')) return ok(service.updateAssessment(parts[2], body))
    if (is('POST', 'api', 'reset')) return ok(service.reset())
    if (is('GET', 'api', 'report', 'state')) return ok(service.stateReport())
    return { status: 404, body: { error: 'Нет такого маршрута: ' + method + ' ' + path } }
  } catch (error) {
    // Ошибки запроса несут свой код. Остальные ошибки считаются сбоем сервиса и дают ответ 500 без внутренних подробностей.
    if (error.status) return { status: error.status, body: { error: error.message } }
    return { status: 500, body: { error: 'Внутренняя ошибка сервиса' } }
  }
}

function year(text) {
  if (!/^\d{4}$/.test(text)) throw Object.assign(new Error('Год указывается четырьмя цифрами'), { status: 400 })
  return Number(text)
}

const ok = (body, status = 200) => ({ status, body })
