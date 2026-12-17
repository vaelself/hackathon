export const isText = value => typeof value === 'string' && value.trim().length > 0
export const isList = value => Array.isArray(value) && value.length > 0 && value.every(isText)

export function isDate(value) {
  if (!isText(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)
}

export const day = iso => iso.split('-').reverse().join('.')

// Сравнение названий без учёта регистра, лишних пробелов, «ё», знака номера и вида символов.
// Применяется там, где опечатка в заявке могла бы скрыть отрицательный вывод.
export const norm = value => isText(value)
  ? value.replace(/[№#]/g, ' ').normalize('NFKC').trim().toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ')
  : ''
export const same = (a, b) => norm(a) !== '' && norm(a) === norm(b)
const code = value => norm(value).replace(/[\s-]+/g, '_')

// Ищет акт в справочнике по номеру опубликования или по номеру самого акта.
export function findAct(acts, record) {
  const origin = norm(record?.origin)
  for (const [key, act] of Object.entries(acts)) {
    if (origin.includes(norm(key))) return act
    for (const alias of act.aliases ?? []) {
      const token = new RegExp('(^|[^0-9a-zа-я])' + norm(alias).replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '($|[^0-9a-zа-я])')
      if (token.test(origin)) return act
    }
  }
  return undefined
}

// Ссылка ведёт на публикацию одного из известных актов.
const citesAct = (acts, record) => Object.entries(acts).some(([key, act]) =>
  norm(record?.url).includes(norm(key)) || (isText(act.url) && same(act.url, record?.url)))

function inZone(region, districts, policy) {
  return same(region, policy.region) && districts.some(name => name === '*' || same(name, policy.district))
}

function checkRecord(record, policy, event, context) {
  const { date } = record
  const condition = code(record.condition).toUpperCase()
  const finding = code(record.finding)
  const method = code(record.method)
  if (norm(record.status) !== 'verified') return ['unverified', 'Подтверждение ещё не проверено']
  const fields = ['id', 'issuer', 'method', 'origin', 'url', 'region', 'finding']
  const missing = fields.filter(key => !isText(record[key]))
  if (missing.length) return ['excluded', 'Не заполнены поля ' + missing.join(', ')]
  if (!isDate(date) || !isList(record.districts)) return ['excluded', 'Нужны дата и территория документа']
  if (date > context.asOf) return ['excluded', 'Дата документа ' + day(date) + ' позже даты рассмотрения заявки']
  if (record.eventId !== undefined && record.eventId !== event.id) {
    return ['excluded', 'Документ относится к другому событию']
  }
  const sameSeason = date.slice(0, 4) === event.date.slice(0, 4)
  if (condition === 'U1') {
    // Реквизиты, зону и срок действия акта берём из официальной публикации, а не из заявки.
    const known = method === 'legal_act' ? findAct(context.acts, record) : undefined
    if (method === 'legal_act' && !known && citesAct(context.acts, record)) {
      return ['excluded', 'Номер публикации не совпадает со ссылкой на акт']
    }
    if (known && isText(known.url) && !citesAct(context.acts, record)) {
      return ['excluded', 'Ссылка не ведёт на публикацию акта № ' + known.number]
    }
    if (known && (known.date !== date || !same(known.region, record.region))) {
      return ['excluded', 'Реквизиты акта расходятся с официальной публикацией № ' + known.number]
    }
    // По п. 4.3.1 правил НСА локальные, муниципальные и межмуниципальные режимы не покрываются.
    if (known?.level && !['regional', 'interregional', 'federal'].includes(known.level)) {
      return ['excluded', 'Режим ЧС не регионального уровня. П. 4.3.1 правил страхования такие события исключает']
    }
    if (!sameSeason || finding !== 'emergency' || code((known ?? record).landUse) !== 'agricultural_production') {
      return ['excluded', 'Нужно подтверждение ЧС на сельхозземлях за сезон события']
    }
    if (method === 'official_notice') return ['notice', 'Сообщение требует сверки с актом']
    if (method !== 'legal_act') return ['excluded', 'Территорию ЧС определяет акт']
    if (!inZone((known ?? record).region, (known ?? record).districts, policy)) {
      const act = (known ?? record).simulated ? 'учебного акта' : 'акта'
      return ['outside_zone', policy.district + ' вне зоны действия ' + act + ' о ЧС']
    }
    if (!known) return ['excluded', 'Акта нет в справочнике официальных публикаций. Его нужно сверить с первоисточником']
    if (!policy.agriculturalUse) return ['outside_zone', 'Земля не используется в сельхозпроизводстве']
    if (isDate(known.revokedAt) && event.date > known.revokedAt) {
      const order = known.revokedNumber ? ' распоряжением № ' + known.revokedNumber : ''
      return ['outside_period', 'Событие ' + day(event.date) + ' позже отмены режима ЧС ' + day(known.revokedAt) + order]
    }
    return ['accepted', 'Земли хозяйства входят в зону ЧС', known]
  }
  if (!inZone(record.region, record.districts, policy)) return ['excluded', 'Территория не совпадает с полисом']
  if (condition === 'U2') {
    if (finding !== 'policy_record' || record.policyId !== policy.id) {
      return ['excluded', 'Нет записи об этом полисе']
    }
    if (policy.issuedAt > event.date) return ['not_covered', 'Полис оформлен после события']
    if (event.date < policy.start || event.date > policy.end) {
      return ['not_covered', 'Событие ' + day(event.date) + ' вне периода страхования ' + day(policy.start) + ' — ' + day(policy.end)]
    }
    if (!same(policy.program, 'ЧС')) return ['not_covered', 'Полис не относится к программе ЧС']
    if (!policy.risks.some(risk => same(risk, event.risk))) {
      return ['not_covered', 'Полис не покрывает риск «' + event.risk + '»']
    }
    return ['accepted', 'Полис покрывает событие на указанную дату']
  }
  if (condition === 'U3') {
    if (record.fieldId !== policy.fieldId || record.eventId !== event.id) {
      return ['excluded', 'Нужно заключение по данному полю и событию']
    }
    if (context.actOrigins.has(norm(record.origin)) || context.actUrls.has(norm(record.url)) ||
        findAct(context.acts, record) || citesAct(context.acts, record)) {
      return ['excluded', 'Пересказ акта о ЧС не подтверждает ущерб на конкретном поле']
    }
    if (!context.damageMethods.includes(method)) {
      return ['excluded', 'Ущерб на поле подтверждает обследование или мониторинг, а не «' + record.method.trim() + '»']
    }
    if (!sameSeason || date < event.date) return ['excluded', 'Дата наблюдения вне периода проверки ущерба']
    // В observedAt записан день самой съёмки или осмотра, если он отличается от даты документа.
    const { observedAt } = record
    if (observedAt !== undefined && (!isDate(observedAt) || observedAt < event.date || observedAt > date ||
        observedAt.slice(0, 4) !== event.date.slice(0, 4))) {
      return ['excluded', 'Наблюдение сделано вне периода проверки ущерба']
    }
    // В имени сцены Sentinel зашита дата съёмки. Она должна попадать в тот же период.
    const stamp = /(?<!\d)(20\d{2})(0[1-9]|1[0-2])([0-2]\d|3[01])T\d{6}/.exec(record.url + ' ' + String(record.product ?? ''))
    const shot = stamp ? stamp[1] + '-' + stamp[2] + '-' + stamp[3] : null
    if (shot && (shot < event.date || shot.slice(0, 4) !== event.date.slice(0, 4))) {
      return ['excluded', 'Снимок по ссылке сделан ' + day(shot) + ', вне периода проверки ущерба']
    }
    if (finding === 'no_damage') return ['no_damage', 'Обследование не выявило ущерба по полю']
    if (finding === 'damage') return ['accepted', 'Ущерб по данному полю подтверждён']
    return ['excluded', 'Нет вывода о наличии ущерба']
  }
  return ['excluded', 'Неизвестное условие']
}

export function checkEvidence(records, policy, event, { asOf, acts = {}, damageMethods = [] }) {
  const actOrigins = new Set()
  const actUrls = new Set()
  for (const record of records) {
    if (code(record?.condition) !== 'u1') continue
    if (isText(record.origin)) actOrigins.add(norm(record.origin))
    if (isText(record.url)) actUrls.add(norm(record.url))
  }
  const context = { asOf, acts, actOrigins, actUrls, damageMethods }
  const checks = records.map(record => {
    const [result, reason, act] = checkRecord(record, policy, event, context)
    return { record, condition: code(record.condition).toUpperCase(), result, reason, act }
  })
  // Если покрытие началось в день введения режима ЧС или позже, риск уже известен и покрытия нет.
  const introduced = checks.filter(check => check.act).map(check => check.act.date).sort()[0]
  const issuedLate = introduced && policy.issuedAt >= introduced
  if (issuedLate || (introduced && policy.start >= introduced)) {
    for (const check of checks) {
      if (check.condition !== 'U2' || check.result !== 'accepted') continue
      check.result = 'not_covered'
      check.reason = (issuedLate ? 'Полис оформлен ' + day(policy.issuedAt) : 'Покрытие начинается ' + day(policy.start)) +
        ', режим ЧС введён ' + day(introduced) + '. Риск уже наступил'
    }
  }
  for (const check of checks) {
    if (check.result !== 'notice') continue
    const notice = check.record
    const cited = findAct(acts, notice)
    const act = checks.find(other => other.act && (other.act === cited || same(other.record.origin, notice.origin)))
    if (act && inZone(notice.region, notice.districts, policy)) {
      check.result = 'accepted'
      check.reason = 'Ссылается на ' + act.record.id + ' и не добавляет независимый источник'
    } else {
      check.result = 'excluded'
      check.reason = 'Нет подходящего акта для этого сообщения'
    }
  }
  return checks
}

// Сначала определяем автора и метод первоисточника. Если разные документы
// ссылаются на один акт, его реквизиты имеют приоритет над реквизитами пересказа.
function primarySources(records) {
  const groups = new Map()
  for (const record of records) {
    if (code(record.condition) === 'u1' && code(record.method) === 'official_notice') continue
    const origin = norm(record.origin)
    if (!groups.has(origin)) groups.set(origin, [])
    groups.get(origin).push({
      id: record.id,
      act: code(record.condition) === 'u1',
      issuer: record.issuer.trim().toLowerCase(),
      method: record.method.trim().toLowerCase(),
    })
  }
  const sources = []
  for (const group of groups.values()) {
    const acts = group.filter(source => source.act)
    const candidates = acts.length ? acts : group
    const first = candidates[0]
    // Не используем спорное авторство для обоснования независимости.
    if (candidates.every(s => s.issuer === first.issuer && s.method === first.method)) sources.push(first)
  }
  return sources
}

// Ищем максимальное паросочетание организаций и методов, чтобы не зависеть
// от первого попавшегося сочетания при выборе независимых подтверждений.
export function independentIds(records) {
  const byIssuer = new Map()
  for (const source of primarySources(records)) {
    if (!byIssuer.has(source.issuer)) byIssuer.set(source.issuer, [])
    byIssuer.get(source.issuer).push(source)
  }
  const byMethod = new Map()
  function pair(issuer, seen) {
    for (const source of byIssuer.get(issuer)) {
      const { method } = source
      if (seen.has(method)) continue
      seen.add(method)
      const previous = byMethod.get(method)
      if (!previous || pair(previous.issuer, seen)) {
        byMethod.set(method, source)
        return true
      }
    }
    return false
  }
  for (const issuer of byIssuer.keys()) pair(issuer, new Set())
  return [...byMethod.values()].map(source => source.id)
}
