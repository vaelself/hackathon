// Учебный оракул. Он запрашивает документы у источников перед каждой проверкой.
// Отказ источника не становится ни отказом, ни выплатой по заявке: условие остаётся
// без документов, контракт отвечает WAITING_DATA, а оракул повторяет запрос.
export function createOracle({ outages = {} } = {}) {
  // outages: { идентификатор документа: сколько первых попыток источник не отвечает }
  let attempt = 0
  function collect(input) {
    attempt += 1
    const down = input.evidence.filter(record => (outages[record.id] ?? 0) >= attempt)
    // Условие нельзя закрыть, пока молчит хотя бы один его источник: у него может быть
    // отрицательный документ. Остальные документы этого условия придерживаются до ответа.
    const open = new Set(down.map(record => record.condition))
    const log = []
    const evidence = []
    for (const record of input.evidence) {
      const result = down.includes(record) ? 'unavailable' : open.has(record.condition) ? 'withheld' : 'received'
      if (result === 'received') evidence.push(record)
      log.push({
        rule: 'ORACLE', evidenceIds: [record.id], attempt, result,
        reason: { unavailable: 'Источник «' + record.issuer + '» не ответил',
          withheld: 'Документ получен и придержан до ответа всех источников по ' + record.condition,
          received: 'Документ получен' }[result],
      })
    }
    return { attempt, unavailable: down.map(record => record.id), log, input: { ...input, evidence } }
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
