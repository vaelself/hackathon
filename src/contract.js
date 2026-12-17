import { checkEvidence, day, independentIds, isDate, isList, isText, norm, same } from './evidence.js'
import { reference } from './reference.js'
import { addWorkingDays } from './calendar.js'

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
  // Необязательные даты для срока уведомления: когда фермер узнал о событии и когда сообщил письменно.
  for (const key of ['knownAt', 'reportedAt']) {
    if (event[key] !== undefined && (!isDate(event[key]) || event[key] > asOf)) fields.push('event.' + key)
  }
  if (!Array.isArray(evidence)) fields.push('evidence')
  else if (evidence.some(record => !isText(record?.id)) ||
           new Set(evidence.map(record => record.id)).size !== evidence.length) fields.push('evidence.id')
  return fields
}

// Расчёт без побочных эффектов. Поле state содержит целевое состояние, запись в кошелёк выполняется отдельно.
// Дата рассмотрения ограничена датой среза, поэтому входной файл не переносит проверку в будущее.
export function evaluate(input, ref = reference) {
  const policy = input?.policy ?? {}
  const event = input?.event ?? {}
  const evidence = input?.evidence
  const asOf = isDate(input?.asOf) && input.asOf <= ref.asOf ? input.asOf : ref.asOf
  const fields = invalidFields(policy, event, evidence, asOf)
  if (input?.asOf !== undefined && input.asOf !== asOf) fields.push('asOf')
  const checks = fields.length ? [] : checkEvidence(evidence, policy, event,
    { asOf, acts: ref.acts, damageMethods: ref.damageMethods })
  const log = checks.map(({ record, condition, result, reason }) => ({
    rule: 'EVIDENCE', condition, evidenceIds: [record.id], result, reason,
  }))
  const accepted = checks.filter(check => check.result === 'accepted')
  const evidenceByCondition = { U1: [], U2: [], U3: [] }
  for (const check of accepted) evidenceByCondition[check.condition].push(check.record.id)

  const missing = []
  for (const condition of Object.keys(required)) {
    const related = checks.filter(check => check.condition === condition)
    const positive = evidenceByCondition[condition].length > 0
    const negative = related.some(check => ['outside_zone', 'outside_period', 'not_covered', 'no_damage'].includes(check.result))
    let result = positive ? 'confirmed' : 'missing'
    if (negative) result = positive ? 'conflict' : 'negative'
    if (fields.length) result = 'not_checked'
    if (result === 'missing') missing.push(condition)
    log.push({ rule: condition, evidenceIds: related.map(check => check.record.id), result })
  }
  const sources = independentIds(accepted.map(check => check.record))
  const independentCount = sources.length
  log.push({ rule: 'INDEPENDENCE', evidenceIds: sources, result: independentCount })

  function decide(decision, rule, reasons, gaps = []) {
    // Аванс 30 % по условиям кейса в целых копейках, половина копейки округляется вверх.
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
      return decide('MANUAL_REVIEW', 'ACT_CONFLICT', ['В актах указаны разные границы зоны ЧС или сроки её действия'])
    }
    return decide('NO_PAY', outside.result === 'outside_zone' ? 'ZONE' : 'PERIOD', [outside.reason])
  }
  // В одном распоряжении для разных районов могут быть указаны разные явления.
  const local = ref.hazards.filter(entry => same(entry.region, policy.region) && same(entry.district, policy.district) &&
    entry.from.slice(0, 4) === event.date.slice(0, 4))
  const hazard = local.find(entry => [entry.risk, ...(entry.aliases ?? [])].some(name => same(name, event.risk)))
  if (local.length && !hazard && evidenceByCondition.U1.length) {
    return decide('MANUAL_REVIEW', 'HAZARD', ['В заявке указан риск «' + event.risk + '». В сводке УГМС по району указано «' +
      local.map(entry => entry.risk).join('», «') + '». Страховщик должен сверить причину ущерба с актом комиссии'])
  }
  // Для остальных районов ориентиром служит начало явлений по преамбуле принятого акта.
  const act = checks.find(check => check.act?.phenomenaFrom)?.act
  if (!hazard && act && policy.issuedAt >= act.phenomenaFrom) {
    return decide('MANUAL_REVIEW', 'HAZARD', ['Полис оформлен ' + day(policy.issuedAt) +
      ', а по распоряжению № ' + act.number + ' опасные явления в области наблюдались ' + act.phenomenaNote])
  }
  if (hazard && policy.issuedAt > hazard.from) {
    return decide('MANUAL_REVIEW', 'HAZARD', ['Полис оформлен ' + day(policy.issuedAt) + ', а ' +
      hazard.risk.toLowerCase() + ' в районе наблюдается с ' + day(hazard.from) + '. ' + hazard.source])
  }
  if (hazard && event.date < hazard.from) {
    return decide('MANUAL_REVIEW', 'HAZARD', ['Событие ' + day(event.date) + ' раньше начала явления в районе ' +
      day(hazard.from) + '. ' + hazard.source])
  }
  const territory = Object.entries(ref.districtAreaHa ?? {}).find(([name]) => same(name, policy.district))
  if (territory && policy.areaHa > territory[1].value) {
    return decide('MANUAL_REVIEW', 'AREA', ['Площадь поля ' + hectares.format(policy.areaHa) +
      ' га больше всей территории района (' + territory[0] + ', ' + hectares.format(territory[1].value) + ' га)'])
  }
  const areas = Object.entries(ref.sownAreaHa)
  const [areaKey, limit] = areas.find(([name]) => same(name, policy.district)) ??
    areas.find(([name]) => same(name, policy.region)) ?? []
  if (limit && policy.areaHa > limit.value) {
    return decide('MANUAL_REVIEW', 'AREA', ['Площадь поля ' + hectares.format(policy.areaHa) +
      ' га больше всей посевной площади (' + areaKey +
      ', ' + hectares.format(limit.value) + ' га, ' + limit.year + ' год)'])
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
  const needed = ref.minIndependentSources ?? 2
  if (independentCount < needed) {
    return decide('NOT_ENOUGH_DATA', 'SOURCES_MISSING',
      [needed === 2 ? 'Нужны два первоисточника от разных организаций с разными методами проверки'
        : 'Нужно независимых первоисточников: ' + needed + '. Сейчас ' + independentCount], ['independentSources'])
  }
  // П. 8.6.3.1 правил НСА. Опоздание с письменным уведомлением не ведёт к отказу, причину задержки проверяет страховщик.
  if (event.knownAt !== undefined && event.reportedAt !== undefined) {
    const deadline = addWorkingDays(event.knownAt, ref.noticeWorkingDays ?? 3)
    if (event.reportedAt > deadline) {
      return decide('MANUAL_REVIEW', 'NOTICE', ['Письменное уведомление подано ' + day(event.reportedAt) +
        ', срок по п. 8.6.3.1 правил страхования истёк ' + day(deadline)])
    }
  }
  // Последняя проверка перед выплатой ищет проверенные документы, которые расчёт не учёл.
  const positive = ['emergency', 'policy_record', 'damage']
  const stray = checks.find(check => check.result === 'excluded' && norm(check.record.status) === 'verified' &&
    !positive.includes(norm(check.record.finding).replace(/[\s-]+/g, '_')))
  if (stray) {
    return decide('MANUAL_REVIEW', 'DOUBT', ['Проверенный документ ' + stray.record.id + ' с выводом «' +
      String(stray.record.finding ?? 'не указан') + '» не учтён автоматически. ' + stray.reason])
  }
  const registry = accepted.find(check => check.condition === 'U2' && check.record.date !== policy.issuedAt)
  if (registry) {
    return decide('MANUAL_REVIEW', 'DOUBT', ['Запись о полисе датирована ' + day(registry.record.date) +
      ', а в заявке полис оформлен ' + day(policy.issuedAt)])
  }
  // Условия договора подтверждает реестр страховщика. Сумма, срок и площадь в заявке должны совпасть с его записью.
  const terms = { sumKopecks: 'страховую сумму', start: 'начало страхования', end: 'окончание страхования', areaHa: 'площадь' }
  for (const check of accepted.filter(item => item.condition === 'U2')) {
    const differs = Object.keys(terms).find(key => check.record[key] !== policy[key])
    if (differs) {
      return decide('MANUAL_REVIEW', 'DOUBT', ['Запись реестра ' + check.record.id + ' не подтверждает ' +
        terms[differs] + ' из заявки'])
    }
  }
  // Дату события устанавливает обследование, а не заявитель.
  const dated = accepted.find(check => check.condition === 'U3' && check.record.damageDate !== event.date)
  if (dated) {
    return decide('MANUAL_REVIEW', 'DOUBT', ['Заключение ' + dated.record.id + ' не подтверждает дату события ' +
      day(event.date) + ' из заявки'])
  }
  return decide('PAY_ADVANCE', 'ALL_CONFIRMED', ['Три условия подтверждены независимыми источниками'])
}
