export const isText = value => typeof value === 'string' && value.trim().length > 0
export const isList = value => Array.isArray(value) && value.length > 0 && value.every(isText)

export function isDate(value) {
  if (!isText(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)
}

const day = iso => iso.split('-').reverse().join('.')

function checkRecord(record, policy, event, context) {
  const { condition, status, finding, date } = record
  if (status !== 'verified') return ['unverified', 'Подтверждение ещё не проверено']
  const fields = ['id', 'issuer', 'method', 'origin', 'url', 'region', 'finding']
  const missing = fields.filter(key => !isText(record[key]))
  if (missing.length) return ['excluded', 'Не заполнены поля ' + missing.join(', ')]
  if (!isDate(date) || !isList(record.districts)) return ['excluded', 'Нужны дата и территория документа']
  if (date > context.asOf) return ['excluded', 'Дата документа ' + day(date) + ' позже даты рассмотрения заявки']
  // Реквизиты известного акта берём из официальной публикации, а не из заявки.
  const origin = record.origin.trim()
  const known = condition === 'U1' && record.method === 'legal_act' && Object.hasOwn(context.acts, origin)
    ? context.acts[origin] : undefined
  if (condition === 'U1' && record.method === 'legal_act' && !known &&
      Object.values(context.acts).some(act => act.url === record.url.trim())) {
    return ['excluded', 'Номер публикации не совпадает со ссылкой на акт']
  }
  if (known && (known.date !== date || known.region !== record.region)) {
    return ['excluded', 'Реквизиты акта расходятся с официальной публикацией № ' + known.number]
  }
  const districts = known ? known.districts : record.districts
  if (record.eventId !== undefined && record.eventId !== event.id) {
    return ['excluded', 'Документ относится к другому событию']
  }
  const local = record.region === policy.region && (districts.includes('*') || districts.includes(policy.district))
  const sameSeason = date.slice(0, 4) === event.date.slice(0, 4)
  if (condition === 'U1') {
    if (!sameSeason || finding !== 'emergency' || (known ?? record).landUse !== 'agricultural_production') {
      return ['excluded', 'Нужно подтверждение ЧС на сельхозземлях за сезон события']
    }
    if (record.method === 'official_notice') return ['notice', 'Сообщение требует сверки с актом']
    if (record.method !== 'legal_act') return ['excluded', 'Территорию ЧС определяет акт']
    if (!local) {
      const act = record.simulated ? 'учебного акта' : 'акта'
      return ['outside_zone', policy.district + ' вне зоны действия ' + act + ' о ЧС']
    }
    if (!policy.agriculturalUse) return ['outside_zone', 'Земля не используется в сельхозпроизводстве']
    const revokedAt = known ? known.revokedAt : record.revokedAt
    if (isDate(revokedAt) && event.date > revokedAt) {
      const order = known?.revokedNumber ? ' распоряжением № ' + known.revokedNumber : ''
      return ['outside_period', 'Событие ' + day(event.date) + ' позже отмены режима ЧС ' + day(revokedAt) + order]
    }
    return ['accepted', 'Земли хозяйства входят в зону ЧС']
  }
  if (!local) return ['excluded', 'Территория не совпадает с полисом']
  if (condition === 'U2') {
    if (finding !== 'policy_record' || record.policyId !== policy.id) {
      return ['excluded', 'Нет записи об этом полисе']
    }
    if (policy.issuedAt > event.date) return ['not_covered', 'Полис оформлен после события']
    if (event.date < policy.start || event.date > policy.end) {
      return ['not_covered', 'Событие ' + event.date + ' вне периода страхования ' + policy.start + ' — ' + policy.end]
    }
    if (policy.program !== 'ЧС') return ['not_covered', 'Полис не относится к программе ЧС']
    if (!policy.risks.includes(event.risk)) return ['not_covered', 'Полис не покрывает риск «' + event.risk + '»']
    return ['accepted', 'Полис покрывает событие на указанную дату']
  }
  if (condition === 'U3') {
    if (record.fieldId !== policy.fieldId || record.eventId !== event.id) {
      return ['excluded', 'Нужно заключение по данному полю и событию']
    }
    if (context.actOrigins.has(origin) || context.actUrls.has(record.url.trim())) {
      return ['excluded', 'Пересказ акта о ЧС не подтверждает ущерб на конкретном поле']
    }
    if (!context.damageMethods.includes(record.method.trim())) {
      return ['excluded', 'Ущерб на поле подтверждает обследование или мониторинг, а не «' + record.method.trim() + '»']
    }
    if (!sameSeason || date < event.date) return ['excluded', 'Дата наблюдения вне периода проверки ущерба']
    if (finding === 'no_damage') return ['no_damage', 'Обследование не выявило ущерба по полю']
    if (finding === 'damage') return ['accepted', 'Ущерб по данному полю подтверждён']
    return ['excluded', 'Нет вывода о наличии ущерба']
  }
  return ['excluded', 'Неизвестное условие']
}

export function checkEvidence(records, policy, event, { asOf, acts = {}, damageMethods = [] }) {
  const actOrigins = new Set(Object.keys(acts))
  const actUrls = new Set(Object.values(acts).map(act => act.url))
  for (const record of records) {
    if (record?.condition === 'U1' && isText(record.origin)) actOrigins.add(record.origin.trim())
    if (record?.condition === 'U1' && isText(record.url)) actUrls.add(record.url.trim())
  }
  const context = { asOf, acts, actOrigins, actUrls, damageMethods }
  const checks = records.map(record => {
    const [result, reason] = checkRecord(record, policy, event, context)
    return { record, result, reason }
  })
  // Режим ЧС уже введён к моменту оформления полиса. Риск известен, покрытия нет.
  const introduced = checks
    .filter(({ record, result }) => record.condition === 'U1' && record.method === 'legal_act' && result === 'accepted')
    .map(({ record }) => record.date).sort()[0]
  if (introduced && policy.issuedAt >= introduced) {
    for (const check of checks) {
      if (check.record.condition !== 'U2' || check.result !== 'accepted') continue
      check.result = 'not_covered'
      check.reason = 'Полис оформлен ' + day(policy.issuedAt) + ', режим ЧС введён ' + day(introduced) + '. Риск уже наступил'
    }
  }
  for (const check of checks) {
    if (check.result !== 'notice') continue
    const notice = check.record
    const act = checks.find(({ record, result }) =>
      record.condition === 'U1' && record.method === 'legal_act' &&
      result === 'accepted' && record.origin === notice.origin)
    if (act && notice.region === policy.region &&
        (notice.districts.includes('*') || notice.districts.includes(policy.district))) {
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
    if (record.condition === 'U1' && record.method === 'official_notice') continue
    const origin = record.origin.trim()
    if (!groups.has(origin)) groups.set(origin, [])
    groups.get(origin).push({
      id: record.id,
      act: record.condition === 'U1',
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
