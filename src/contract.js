import { checkEvidence, independentIds, isDate, isList, isText } from './evidence.js'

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

function invalidFields(policy, event, evidence) {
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
  if (!isDate(event.date)) fields.push('event.date')
  if (!Array.isArray(evidence)) fields.push('evidence')
  else if (evidence.some(record => !isText(record?.id)) ||
           new Set(evidence.map(record => record.id)).size !== evidence.length) fields.push('evidence.id')
  return fields
}

// Чистый расчёт. state — целевое состояние, запись в кошелёк выполняется отдельно.
export function evaluate(input) {
  const policy = input?.policy ?? {}
  const event = input?.event ?? {}
  const evidence = input?.evidence
  const fields = invalidFields(policy, event, evidence)
  const checks = fields.length ? [] : checkEvidence(evidence, policy, event)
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
    const negative = related.some(check => ['outside_zone', 'not_covered', 'no_damage'].includes(check.result))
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
  const outside = checks.find(check => check.result === 'outside_zone')
  if (outside) {
    if (evidenceByCondition.U1.length) {
      return decide('MANUAL_REVIEW', 'ACT_CONFLICT', ['Акты по-разному определяют зону ЧС'])
    }
    return decide('NO_PAY', 'ZONE', [outside.reason])
  }
  if (checks.some(check => check.result === 'no_damage')) {
    if (evidenceByCondition.U3.length) {
      return decide('MANUAL_REVIEW', 'FIELD_CONFLICT', ['Заключения об ущербе противоречат друг другу'])
    }
    if (evidenceByCondition.U1.length) {
      return decide('MANUAL_REVIEW', 'NO_DAMAGE', ['ЧС объявлена, но обследование поля не выявило ущерба'])
    }
  }
  if (missing.length) return decide('NOT_ENOUGH_DATA', 'EVIDENCE_MISSING', missing.map(key => required[key]), missing)
  if (independentCount < 2) {
    return decide('NOT_ENOUGH_DATA', 'SOURCES_MISSING',
      ['Нужны два первоисточника от разных организаций с разными методами проверки'], ['independentSources'])
  }
  return decide('PAY_ADVANCE', 'ALL_CONFIRMED', ['Три условия подтверждены независимыми источниками'])
}
