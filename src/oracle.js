// Учебный оракул. Он запрашивает документы у источников перед каждой проверкой.
// Отказ источника не становится отказом по заявке: документ не попадает в пакет,
// контракт отвечает WAITING_DATA, а оракул повторяет запрос.
export function createOracle({ outages = {} } = {}) {
  // outages: { идентификатор документа: сколько первых попыток источник не отвечает }
  let attempt = 0
  function collect(input) {
    attempt += 1
    const log = []
    const evidence = []
    const unavailable = []
    for (const record of input.evidence) {
      const down = (outages[record.id] ?? 0) >= attempt
      if (down) unavailable.push(record.id)
      else evidence.push(record)
      log.push({
        rule: 'ORACLE', evidenceIds: [record.id], attempt,
        result: down ? 'unavailable' : 'received',
        reason: down ? 'Источник «' + record.issuer + '» не ответил' : 'Документ получен',
      })
    }
    return { attempt, unavailable, log, input: { ...input, evidence } }
  }
  return { collect }
}

// Проводит заявку через оракул и контракт. Повторяет запрос, пока контракт ждёт данные,
// а у оракула остаются недоступные источники. Лимит попыток задаёт вызывающая сторона.
export function settle(contract, oracle, input, { maxAttempts = 3 } = {}) {
  const steps = []
  for (;;) {
    const request = oracle.collect(input)
    const receipt = contract.submit(request.input)
    steps.push({ attempt: request.attempt, unavailable: request.unavailable, oracleLog: request.log, receipt })
    const retry = receipt.state === 'WAITING_DATA' && request.unavailable.length > 0
    if (!retry || request.attempt >= maxAttempts) return steps
  }
}
