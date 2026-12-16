// Учебные параметры целевого кошелька. Категории и продавцов задаёт банк.
export const targetRules = {
  categories: ['Семена', 'Удобрения', 'Средства защиты растений', 'Топливо'],
  sellers: [
    { id: 'DEMO-SELLER-01', name: 'Поставщик семян (учебный)', categories: ['Семена'] },
    { id: 'DEMO-SELLER-02', name: 'Агрохимия (учебная)', categories: ['Удобрения', 'Средства защиты растений'] },
    { id: 'DEMO-SELLER-03', name: 'Нефтебаза (учебная)', categories: ['Топливо'] },
  ],
  simulated: true,
}

// Целевой кошелёк аванса. Деньги можно потратить только у продавца из списка банка
// и только на разрешённую категорию. Отказ не меняет баланс.
export function createTargetWallet({ categories, sellers } = targetRules) {
  let balanceKopecks = 0
  const operations = []

  function record(operation) {
    operations.push({ ...operation, balanceKopecks })
    return structuredClone(operations.at(-1))
  }

  function credit(amountKopecks, memo = 'Аванс по заявке') {
    if (!Number.isSafeInteger(amountKopecks) || amountKopecks <= 0) {
      return record({ type: 'credit', ok: false, amountKopecks: 0, reason: 'Сумма зачисления некорректна' })
    }
    balanceKopecks += amountKopecks
    return record({ type: 'credit', ok: true, amountKopecks, reason: memo })
  }

  function spend({ sellerId, category, amountKopecks, purpose = '' }) {
    const refuse = reason => record({ type: 'spend', ok: false, sellerId, category, purpose, amountKopecks: 0,
      requestedKopecks: amountKopecks, reason })
    const seller = sellers.find(entry => entry.id === sellerId)
    if (!Number.isSafeInteger(amountKopecks) || amountKopecks <= 0) return refuse('Сумма платежа некорректна')
    if (!categories.includes(category)) return refuse('Категория «' + category + '» не входит в целевые расходы')
    if (!seller) return refuse('Продавца нет в списке банка')
    if (!seller.categories.includes(category)) {
      return refuse('Продавец «' + seller.name + '» не подтверждён для категории «' + category + '»')
    }
    if (amountKopecks > balanceKopecks) return refuse('На целевом кошельке недостаточно средств')
    balanceKopecks -= amountKopecks
    return record({ type: 'spend', ok: true, sellerId, category, purpose, amountKopecks,
      reason: 'Оплата у «' + seller.name + '»' })
  }

  return { credit, spend, balance: () => balanceKopecks, history: () => structuredClone(operations) }
}
