import { createContract } from '../src/wallet.js'

// Сценарии изолированы. Внутри сценария все обращения используют один кошелёк.
export function openClaim(input) {
  const contract = createContract()
  const steps = []

  function send(request) {
    const receipt = contract.submit(request)
    const previous = steps.at(-1)?.receipt
    // Контракт возвращает накопленный журнал, в интерфейсе группируем его по обращениям.
    const entries = receipt.log.slice(previous?.log.length ?? 0)
    steps.push({ request, receipt, entries, before: previous?.balanceKopecks ?? 0 })
  }

  function pendingField() {
    const { request, receipt } = steps.at(-1)
    if (receipt.state !== 'WAITING_DATA' || !receipt.missing.includes('U3')) return
    return request.evidence.find(e => e.condition === 'U3' && e.simulated && e.status === 'unverified')
  }

  send(input)
  return {
    steps,
    get current() { return steps.at(-1) },
    get canConfirm() { return Boolean(pendingField()) },
    confirmField() {
      const field = pendingField()
      if (!field) return
      const updated = structuredClone(this.current.request)
      updated.evidence.find(e => e.id === field.id).status = 'verified'
      send(updated)
    },
    repeat() { send(this.current.request) },
  }
}

export function runSuite(inputs, expected) {
  return Object.entries(inputs).map(([id, input]) => {
    const actual = createContract().submit(input)
    const target = expected[id]
    const passed = actual.decision === target.decision && actual.state === target.state &&
      actual.amountKopecks === target.amountKopecks && actual.creditedKopecks === target.amountKopecks &&
      actual.balanceKopecks === target.amountKopecks && !actual.duplicate
    return { id, input, expected: target, actual, balanceBeforeKopecks: 0, passed }
  })
}
