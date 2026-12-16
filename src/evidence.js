export const isText = value => typeof value === 'string' && value.trim().length > 0
export const isList = value => Array.isArray(value) && value.length > 0 && value.every(isText)

export function isDate(value) {
  if (!isText(value) || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(value)
}

function checkRecord(record, policy, event) {
  const { condition, status, finding, date, districts } = record
  if (status !== 'verified') return ['unverified', 'Подтверждение ещё не проверено']
  const fields = ['id', 'issuer', 'method', 'origin', 'url', 'region', 'finding']
  const missing = fields.filter(key => !isText(record[key]))
  if (missing.length) return ['excluded', 'Не заполнены поля ' + missing.join(', ')]
  if (!isDate(date) || !isList(districts)) return ['excluded', 'Нужны дата и территория документа']
  if (record.eventId !== undefined && record.eventId !== event.id) {
    return ['excluded', 'Документ относится к другому событию']
  }
  const local = record.region === policy.region && (districts.includes('*') || districts.includes(policy.district))
  const sameSeason = date.slice(0, 4) === event.date.slice(0, 4)
  if (condition === 'U1') {
    if (!sameSeason || finding !== 'emergency' || record.landUse !== 'agricultural_production') {
      return ['excluded', 'Нужно подтверждение ЧС на сельхозземлях за сезон события']
    }
    if (record.method === 'official_notice') return ['notice', 'Сообщение требует сверки с актом']
    if (record.method !== 'legal_act') return ['excluded', 'Территорию ЧС определяет акт']
    if (!local) {
      const act = record.simulated ? 'учебного акта' : 'акта'
      return ['outside_zone', policy.district + ' вне зоны действия ' + act + ' о ЧС']
    }
    if (!policy.agriculturalUse) return ['outside_zone', 'Земля не используется в сельхозпроизводстве']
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
    if (!sameSeason || date < event.date) return ['excluded', 'Дата наблюдения вне периода проверки ущерба']
    if (finding === 'no_damage') return ['no_damage', 'Обследование не выявило ущерба по полю']
    if (finding === 'damage') return ['accepted', 'Ущерб по данному полю подтверждён']
    return ['excluded', 'Нет вывода о наличии ущерба']
  }
  return ['excluded', 'Неизвестное условие']
}

export function checkEvidence(records, policy, event) {
  const checks = records.map(record => {
    const [result, reason] = checkRecord(record, policy, event)
    return { record, result, reason }
  })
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
