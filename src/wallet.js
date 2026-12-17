import { evaluate } from './contract.js'
import { reference as defaults } from './reference.js'
import { isText } from './evidence.js'

// Один экземпляр на учебный кошелёк. Нет сети и постоянного хранилища.
// Параметр reference задаёт справочник и параметры продукта. По умолчанию действуют условия кейса.
export function createContract({ reference = defaults } = {}) {
  const claims = new Map()
  const fields = new Map()
  let balanceKopecks = 0

  function submit(input) {
    const policyId = input?.policy?.id
    const eventId = input?.event?.id
    const key = isText(policyId) && isText(eventId) ? JSON.stringify([policyId.trim(), eventId.trim()]) : null
    const prior = claims.get(key)
    if (prior && prior.state !== 'WAITING_DATA') {
      prior.log.push({ rule: 'DUPLICATE', evidenceIds: [], result: prior.state,
        reason: 'Заявка завершена. Повторное начисление исключено' })
      return structuredClone({ ...prior, duplicate: true, creditedKopecks: 0, balanceKopecks })
    }

    let result = evaluate(input, reference)
    // Одно поле получает аванс один раз за сезон. Новый номер события или второй полис
    // на то же поле не открывают вторую выплату. Страховщик проверяет обе заявки.
    const fieldId = input?.policy?.fieldId
    const field = isText(fieldId) && isText(input?.event?.date) ? fieldId.trim() + ' ' + input.event.date.slice(0, 4) : null
    const earlier = result.decision === 'PAY_ADVANCE' && field ? fields.get(field) : null
    if (earlier && earlier.key !== key) {
      const reason = earlier.state === 'ADVANCE_PAID'
        ? 'По полю ' + fieldId.trim() + ' в этом сезоне уже перечислен аванс по другой заявке'
        : 'По полю ' + fieldId.trim() + ' в этом сезоне другая заявка ждёт проверки страховщика'
      result = { ...result, decision: 'MANUAL_REVIEW', state: 'MANUAL_REVIEW', amountKopecks: 0, reasons: [reason],
        log: [...result.log, { rule: 'DOUBLE_CLAIM', evidenceIds: [], result: 'MANUAL_REVIEW', reason }] }
    }
    if (field && key && !earlier && ['ADVANCE_PAID', 'MANUAL_REVIEW'].includes(result.state)) {
      fields.set(field, { key, state: result.state })
    }
    const creditedKopecks = result.amountKopecks
    if (!Number.isSafeInteger(balanceKopecks + creditedKopecks)) {
      throw new RangeError('Сумма в кошельке превышает допустимое число копеек')
    }
    balanceKopecks += creditedKopecks
    const history = prior?.history ?? ['POLICY_ACTIVE', 'EVENT_REPORTED']
    history.push('CHECKING', result.state)
    const claim = { ...result, history, log: [...(prior?.log ?? []), ...result.log] }
    if (key) claims.set(key, claim)
    return structuredClone({ ...claim, duplicate: false, creditedKopecks, balanceKopecks })
  }
  return { submit }
}
