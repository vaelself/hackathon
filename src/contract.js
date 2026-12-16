import { checkEvidence, independentIds, isDate, isList, isText } from './evidence.js'
import { reference } from './reference.js'

const states = {
  PAY_ADVANCE: 'ADVANCE_PAID',
  NO_PAY: 'REJECTED',
  NOT_ENOUGH_DATA: 'WAITING_DATA',
  MANUAL_REVIEW: 'MANUAL_REVIEW',
}

const required = {
  U1: 'Нужен действующий акт о ЧС с территорией хозяйства',
  U2: 'Нужна проверенная запись о полисе',
  U3: 'Нужно проверенное заключение об ущербе по полю',
}

const hectares = new Intl.NumberFormat('ru-RU')
const day = iso => iso.split('-').reverse().join('.')

function invalidFields(policy, event, evidence, asOf) {
  const fields = []
  for (const key of ['id', 'fieldId', 'region', 'district', 'program', 'crop']) {
    if (!isText(policy[key])) fields.push('policy.' + key)
  }
  for (const key of ['start', 'end', 'issuedAt']) {
    if (!isDate(policy[key])) fields.push('policy.' + key)
  }
  if (isDate(policy.start) && isDate(policy.end) && policy.start > policy.end) fields.push('policy.end')
  if (!isList(policy.risks)) fields.push('policy.risks')
  if (typeof policy.agriculturalUse !== 'boolean') fields.push('policy.agriculturalUse')
  if (!Number.isFinite(policy.areaHa) || policy.areaHa <= 0) fields.push('policy.areaHa')
  if (!Number.isSafeInteger(policy.sumKopecks) || policy.sumKopecks < 2) fields.push('policy.sumKopecks')
  if (policy.advanceShare !== 0.30) fields.push('policy.advanceShare')
  if (!isText(event.id)) fields.push('event.id')
  if (!isText(event.risk)) fields.push('event.risk')
  if (!isDate(event.date) || event.date > asOf) fields.push('event.date')
  if (!Array.isArray(evidence)) fields.push('evidence')
  else if (evidence.some(record => !isText(record?.id)) ||
           new Set(evidence.map(record => record.id)).size !== evidence.length) fields.push('evidence.id')
  return fields
}

// Чистый расчёт. state — целевое состояние, запись в кошелёк выполняется отдельно.
// Дата рассмотрения ограничена датой среза. Файл не может перенести проверку в будущее.
export function evaluate(input, ref = reference) {
  const policy = input?.policy ?? {}
  const event = input?.event ?? {}
  const evidence = input?.evidence
  const asOf = isDate(input?.asOf) && input.asOf <= ref.asOf ? input.asOf : ref.asOf
  const fields = invalidFields(policy, event, evidence, asOf)
  if (input?.asOf !== undefined && input.asOf !== asOf) fields.push('asOf')
  const checks = fields.length ? [] : checkEvidence(evidence, policy, event,
    { asOf, acts: ref.acts, damageMethods: ref.damageMethods })
  const log = checks.map(({ record, result, reason }) => ({
    rule: 'EVIDENCE', condition: record.condition, evidenceIds: [record.id], result, reason,
  }))
  const accepted = checks.filter(check => check.result === 'accepted').map(check => check.record)
  const evidenceByCondition = { U1: [], U2: [], U3: [] }
  for (const record of accepted) evidenceByCondition[record.condition].push(record.id)

  const missing = []
  for (const condition of Object.keys(required)) {
    const related = checks.filter(check => check.record.condition === condition)
    const positive = evidenceByCondition[condition].length > 0
    const negative = related.some(check => ['outside_zone', 'outside_period', 'not_covered', 'no_damage'].includes(check.result))
    let result = positive ? 'confirmed' : 'missing'
    if (negative) result = positive ? 'conflict' : 'negative'
    if (fields.length) result = 'not_checked'
    if (result === 'missing') missing.push(condition)
    log.push({ rule: condition, evidenceIds: related.map(check => check.record.id), result })
  }
  const sources = independentIds(accepted)
  const independentCount = sources.length
  log.push({ rule: 'INDEPENDENCE', evidenceIds: sources, result: independentCount })

  function decide(decision, rule, reasons, gaps = []) {
    // 30% по условиям кейса. Целые копейки, половину округляем вверх.
    const amountKopecks = decision === 'PAY_ADVANCE' ? Number((BigInt(policy.sumKopecks) * 3n + 5n) / 10n) : 0
    log.push({ rule, evidenceIds: checks.filter(c => c.result !== 'excluded' && c.result !== 'unverified')
      .map(c => c.record.id), result: decision })
    return { decision, state: states[decision], amountKopecks, reasons, missing: gaps,
      evidenceByCondition, independentCount, log }
  }

  if (fields.length) {
    return decide('NOT_ENOUGH_DATA', 'INPUT', ['Проверьте поля ' + fields.join(', ')], fields)
  }
  const uncovered = checks.find(check => check.result === 'not_covered')
  if (uncovered) return decide('NO_PAY', 'COVERAGE', [uncovered.reason])
  const outside = checks.find(check => check.result === 'outside_zone') ??
    checks.find(check => check.result === 'outside_period')
  if (outside) {
    if (evidenceByCondition.U1.length) {
      return decide('MANUAL_REVIEW', 'ACT_CONFLICT', ['Акты расходятся по зоне или сроку действия ЧС'])
    }
    return decide('NO_PAY', outside.result === 'outside_zone' ? 'ZONE' : 'PERIOD', [outside.reason])
  }
  const hazard = ref.hazards.find(entry => entry.region === policy.region &&
    entry.district === policy.district && entry.risk === event.risk)
  if (hazard && policy.issuedAt > hazard.from) {
    return decide('MANUAL_REVIEW', 'HAZARD', ['Полис оформлен ' + day(policy.issuedAt) + ', а ' +
      hazard.risk.toLowerCase() + ' в районе наблюдается с ' + day(hazard.from) + '. ' + hazard.source])
  }
  if (hazard && event.date < hazard.from) {
    return decide('MANUAL_REVIEW', 'HAZARD', ['Событие ' + day(event.date) + ' раньше начала явления в районе ' +
      day(hazard.from) + '. ' + hazard.source])
  }
  const areaKey = Object.hasOwn(ref.sownAreaHa, policy.district) ? policy.district : policy.region
  const limit = Object.hasOwn(ref.sownAreaHa, areaKey) ? ref.sownAreaHa[areaKey] : null
  if (limit && policy.areaHa > limit.value) {
    return decide('MANUAL_REVIEW', 'AREA', ['Площадь поля ' + hectares.format(policy.areaHa) +
      ' га больше всей посевной площади · ' + areaKey +
      ', ' + hectares.format(limit.value) + ' га, ' + limit.year + ' год'])
  }
  if (checks.some(check => check.result === 'no_damage')) {
    if (evidenceByCondition.U3.length) {
      return decide('MANUAL_REVIEW', 'FIELD_CONFLICT', ['Заключения об ущербе противоречат друг другу'])
    }
    if (evidenceByCondition.U1.length) {
      return decide('MANUAL_REVIEW', 'NO_DAMAGE', ['ЧС объявлена, но обследование поля не выявило ущерба'])
    }
  }
  if (missing.length) {
    // К запросу добавляем причины, по которым проверенные документы не подошли.
    const rejected = checks.filter(check => check.result === 'excluded' && missing.includes(check.record.condition))
    return decide('NOT_ENOUGH_DATA', 'EVIDENCE_MISSING',
      [...missing.map(key => required[key]), ...new Set(rejected.map(check => check.reason))], missing)
  }
  if (independentCount < 2) {
    return decide('NOT_ENOUGH_DATA', 'SOURCES_MISSING',
      ['Нужны два первоисточника от разных организаций с разными методами проверки'], ['independentSources'])
  }
  return decide('PAY_ADVANCE', 'ALL_CONFIRMED', ['Три условия подтверждены независимыми источниками'])
}
