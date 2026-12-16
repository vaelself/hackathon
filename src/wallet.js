import { evaluate } from './contract.js'
import { isText } from './evidence.js'

// Один экземпляр на учебный кошелёк. Нет сети и постоянного хранилища.
export function createContract() {
  const claims = new Map()
  let balanceKopecks = 0

  function submit(input) {
    const policyId = input?.policy?.id
    const eventId = input?.event?.id
    const key = isText(policyId) && isText(eventId) ? JSON.stringify([policyId, eventId]) : null
    const prior = claims.get(key)
    if (prior && prior.state !== 'WAITING_DATA') {
      prior.log.push({ rule: 'DUPLICATE', evidenceIds: [], result: prior.state,
        reason: 'Заявка завершена. Повторное начисление исключено' })
      return structuredClone({ ...prior, duplicate: true, creditedKopecks: 0, balanceKopecks })
    }

    const result = evaluate(input)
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
