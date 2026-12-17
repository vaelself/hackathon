import { sha256 } from './sha256.js'
import { traceability } from './connectors.js'

// Учебная модель платформы цифрового рубля: кошельки и переводы с назначением.
// Каждая запись хранит хэш предыдущей, поэтому правку задним числом видно при сверке цепочки.
export function createLedger(store, { categories }) {
  const body = t => JSON.stringify([t.seq, t.from_wallet, t.to_wallet, t.amount_kopecks, t.purpose,
    t.category, t.claim_id, t.batch_id, t.at])

  function transfer({ from, to, amountKopecks, purpose, category = null, claimId = null, batchId = null, at }) {
    const source = store.get('wallets', from)
    const target = store.get('wallets', to)
    if (!source || !target) throw new Error('Кошелёк не найден')
    if (!Number.isSafeInteger(amountKopecks) || amountKopecks <= 0) throw new Error('Сумма перевода некорректна')
    // Эмиссионный кошелёк Банка России и бюджет не ограничены остатком.
    if (!['emission', 'budget'].includes(source.kind) && source.balance_kopecks < amountKopecks) {
      throw new Error('Недостаточно средств на кошельке ' + from)
    }
    const last = store.all('transfers').at(-1)
    const row = { id: store.nextId('transfers', 'TR'), seq: store.count('transfers') + 1, from_wallet: from, to_wallet: to,
      amount_kopecks: amountKopecks, purpose, category, claim_id: claimId, batch_id: batchId, at,
      prev_hash: last?.hash ?? '0'.repeat(64) }
    row.hash = sha256(row.prev_hash + body(row))
    // Сначала строка пишется в журнал, при вставке проверяются внешние ключи. Если запись не прошла, остатки не меняются.
    const saved = store.insert('transfers', row)
    store.update('wallets', from, { balance_kopecks: source.balance_kopecks - amountKopecks })
    store.update('wallets', to, { balance_kopecks: store.get('wallets', to).balance_kopecks + amountKopecks })
    return saved
  }

  // Покупка с целевого кошелька. Отказ записывается отдельно и не меняет остаток.
  function spend({ walletId, sellerId, category, amountKopecks, batchId = null, claimId = null, at }) {
    const refuse = reason => ({ ok: false, reason, refusal: store.insert('refusals', { id: store.nextId('refusals', 'RF'),
      wallet_id: walletId, seller_id: sellerId ?? null, category: category ?? null,
      amount_kopecks: Number.isSafeInteger(amountKopecks) ? amountKopecks : 0, batch_id: batchId, reason, at }) })
    const wallet = store.get('wallets', walletId)
    if (!wallet || wallet.kind !== 'target') throw new Error('Нужен целевой кошелёк')
    if (!Number.isSafeInteger(amountKopecks) || amountKopecks <= 0) return refuse('Сумма платежа некорректна')
    if (!categories.includes(category)) return refuse('Категория «' + category + '» не входит в целевые расходы')
    const seller = store.get('sellers', sellerId)
    if (!seller) return refuse('Продавца нет в списке банка')
    if (!seller.categories.includes(category)) return refuse('Продавец не подтверждён для категории «' + category + '»')
    const system = traceability[category]
    if (system) {
      const batch = batchId ? store.get('batches', batchId) : null
      if (!batch) return refuse('Нет партии в системе прослеживаемости. Покупка в категории «' + category + '» без неё не оплачивается')
      if (batch.source_id !== system || batch.category !== category) return refuse('Партия ' + batchId + ' зарегистрирована для другой категории')
      if (batch.seller_id !== sellerId) return refuse('Партия ' + batchId + ' числится за другим продавцом')
      if (batch.used_by_transfer) return refuse('Партия ' + batchId + ' уже оплачена переводом ' + batch.used_by_transfer)
    }
    if (wallet.balance_kopecks < amountKopecks) return refuse('На целевом кошельке недостаточно средств')
    const row = transfer({ from: walletId, to: seller.wallet_id, amountKopecks, category, claimId, at,
      batchId: system ? batchId : null, purpose: 'Целевая покупка · ' + category })
    if (system) store.update('batches', batchId, { used_by_transfer: row.id })
    return { ok: true, transfer: row }
  }

  // Сверка в три слоя: цепочка хэшей, остатки по журналу, отметки об оплате партий.
  // У цепочки нет внешней опоры, поэтому полный пересчёт всех хэшей сверка не обнаружит. В настоящей системе
  // последний хэш фиксирует платформа цифрового рубля, в модели этого нет.
  function verify() {
    let prev = '0'.repeat(64)
    const transfers = store.all('transfers')
    for (const row of transfers) {
      if (row.prev_hash !== prev || row.hash !== sha256(prev + body(row))) {
        return { ok: false, brokenAt: row.id, checked: row.seq - 1, problem: 'Цепочка хэшей нарушена на записи ' + row.id }
      }
      prev = row.hash
    }
    const expected = {}
    for (const row of transfers) {
      expected[row.from_wallet] = (expected[row.from_wallet] ?? 0) - row.amount_kopecks
      expected[row.to_wallet] = (expected[row.to_wallet] ?? 0) + row.amount_kopecks
    }
    for (const wallet of store.all('wallets')) {
      if (wallet.balance_kopecks !== (expected[wallet.id] ?? 0)) {
        return { ok: false, brokenAt: null, checked: transfers.length, problem: 'Остаток кошелька ' + wallet.id + ' не сходится с журналом' }
      }
    }
    for (const batch of store.all('batches')) {
      const paid = transfers.find(row => row.batch_id === batch.id)?.id ?? null
      if ((batch.used_by_transfer ?? null) !== paid) {
        return { ok: false, brokenAt: null, checked: transfers.length, problem: 'Отметка об оплате партии ' + batch.id + ' не сходится с журналом' }
      }
    }
    return { ok: true, brokenAt: null, checked: transfers.length, problem: null }
  }

  return { transfer, spend, verify }
}
