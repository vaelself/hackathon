import { h, money, pause, skipper, plural } from './dom.js'
import { decisions, documents, stateTone } from './labels.js'
import { createContract } from '../src/wallet.js'
import { createOracle, settle } from '../src/oracle.js'
import { createTargetWallet, targetRules } from '../src/target-wallet.js'

function oracleCard(data) {
  const input = data.scenarios['01']
  const outages = Object.fromEntries(input.evidence.map(record => [record.id, record.id === 'FIELD' ? 2 : 0]))
  const timeline = h('ol', { class: 'attempts' })
  const sources = h('div', { class: 'oracle-sources' }, input.evidence.map(record => {
    const value = h('output', {}, String(outages[record.id]))
    const step = delta => () => {
      outages[record.id] = Math.max(0, Math.min(3, outages[record.id] + delta))
      value.textContent = String(outages[record.id])
    }
    return h('div', { class: 'oracle-source', title: record.issuer },
      h('div', {}, h('strong', {}, documents[record.id] ?? record.id)),
      h('div', { class: 'stepper', role: 'group', 'aria-label': 'Число попыток без ответа источника ' + record.id },
        h('button', { type: 'button', onclick: step(-1), 'aria-label': 'Меньше' }, '−'), value,
        h('button', { type: 'button', onclick: step(1), 'aria-label': 'Больше' }, '+')))
  }))
  let running = null
  async function run() {
    running?.finish()
    const skip = running = skipper()
    // Весь расчёт выполняет ядро. Здесь только показ шагов по очереди.
    const steps = settle(createContract(), createOracle({ outages }), structuredClone(input), { maxAttempts: 4 })
    timeline.replaceChildren()
    for (const [index, step] of steps.entries()) {
      const meta = decisions[step.receipt.decision]
      const item = h('li', { class: 'attempt tone-' + meta.tone },
        h('p', { class: 'attempt-head' }, h('b', {}, 'Попытка ' + step.attempt),
          step.oracleLog.filter(entry => entry.result !== 'received').map(entry =>
            h('span', { class: 'chip is-' + entry.result, title: entry.reason },
              entry.evidenceIds[0], { unavailable: ' не отвечает', withheld: ' придержан' }[entry.result])),
          step.unavailable.length ? null : h('span', { class: 'chip is-received' }, 'все источники ответили'),
          h('span', { class: 'tag tone-' + (stateTone[step.receipt.state] ?? 'mute') }, step.receipt.state)),
        h('p', { class: 'attempt-text' }, step.receipt.state === 'WAITING_DATA'
          ? 'Заявка ждёт данных. ' + step.receipt.reasons[0] + '. Аванс не перечислен, отказа нет.'
          : meta.title + '. Зачислено ' + money(step.receipt.creditedKopecks) + ', баланс ' + money(step.receipt.balanceKopecks) + '.'))
      timeline.append(item)
      if (index < steps.length - 1) {
        const wait = h('li', { class: 'attempt-wait' }, 'Оракул повторяет запрос')
        timeline.append(wait)
        await pause(900, skip)
        if (skip !== running) return
      }
    }
    const last = steps.at(-1)
    if (last.receipt.state === 'WAITING_DATA') {
      timeline.append(h('li', { class: 'attempt-wait is-final' },
        'Лимит ' + steps.length + ' ' + plural(steps.length, ['попытка', 'попытки', 'попыток']) + ' исчерпан. Заявка остаётся в WAITING_DATA и ждёт источник.'))
    }
  }
  return h('section', { class: 'card extra' },
    h('h2', {}, 'Источник не отвечает'),
    h('p', { class: 'lead' }, 'Оракул запрашивает документы перед каждой проверкой. Пока не ответил хотя бы один источник условия, условие остаётся открытым, заявка ждёт в WAITING_DATA, а запрос повторяется. Сбой источника не приводит ни к отказу, ни к выплате.'),
    h('p', { class: 'fine' }, 'Число первых попыток, на которые источник не отвечает'),
    sources,
    h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn btn-primary', onclick: run }, 'Запросить документы')),
    timeline)
}

function targetCard(data) {
  // Аванс приходит из настоящего прогона заявки № 01 через контракт.
  const receipt = createContract().submit(structuredClone(data.scenarios['01']))
  const total = receipt.creditedKopecks
  let wallet
  function open() {
    wallet = createTargetWallet()
    wallet.credit(total, 'Аванс по заявке ' + data.scenarios['01'].policy.id)
  }
  open()
  const balance = h('strong', { class: 'target-balance' }, money(wallet.balance()))
  const bar = h('i', { style: { width: '100%' } })
  const list = h('ol', { class: 'ops' })
  const seller = id => targetRules.sellers.find(entry => entry.id === id)?.name ?? 'Продавец вне списка'
  const payments = [
    { sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 18000000 },
    { sellerId: 'DEMO-SELLER-03', category: 'Топливо', amountKopecks: 12000000 },
    { sellerId: 'DEMO-SELLER-01', category: 'Электроника', amountKopecks: 9000000 },
    { sellerId: 'DEMO-SELLER-99', category: 'Удобрения', amountKopecks: 7000000 },
  ]
  function pay(payment) {
    const result = wallet.spend(payment)
    balance.textContent = money(wallet.balance())
    bar.style.width = wallet.balance() / total * 100 + '%'
    list.prepend(h('li', { class: result.ok ? 'is-ok' : 'is-refused' },
      h('b', {}, result.ok ? 'Оплачено ' + money(result.amountKopecks) : 'Отказ, списано 0 ₽'),
      h('span', {}, payment.category + ', ' + seller(payment.sellerId) + '. ' + result.reason + '.'),
      h('span', { class: 'ops-balance' }, 'Остаток ' + money(result.balanceKopecks))))
  }
  return h('section', { class: 'card extra' },
    h('h2', {}, 'Целевой кошелёк аванса'),
    h('p', { class: 'lead' }, 'Аванс можно потратить только на товары разрешённых категорий и только у продавцов из списка банка. Отказ не меняет остаток.'),
    h('div', { class: 'target-top' }, h('span', {}, 'Остаток аванса'), balance, h('div', { class: 'meter' }, bar)),
    h('p', { class: 'fine' }, 'Разрешено: ' + targetRules.categories.join(', ').toLowerCase() + '. Продавцы учебные. Здесь проверяются только категория и продавец. Целевой кошелёк в разделе «Сервис» дополнительно требует партию для семян и агрохимии.'),
    h('div', { class: 'pay-grid' }, payments.map(payment =>
      h('button', { type: 'button', class: 'btn btn-quiet pay', onclick: () => pay(payment) },
        h('b', {}, payment.category + ' · ' + money(payment.amountKopecks)), h('span', {}, seller(payment.sellerId))))),
    list,
    h('button', { type: 'button', class: 'ghost', onclick: () => {
      open()
      list.replaceChildren()
      balance.textContent = money(wallet.balance())
      bar.style.width = '100%'
    } }, 'Вернуть аванс и начать заново'))
}

function solidityCard(data) {
  const result = data.solidity
  const equal = result && result.matched === result.total
  const body = result
    ? [
      h('p', { class: 'parity' + (equal ? '' : ' is-partial') }, h('strong', {}, result.matched + ' из ' + result.total),
        h('span', {}, equal
          ? plural(result.total, ['заявка дала', 'заявки дали', 'заявок дали']) + ' одинаковый ответ в JS и в EVM'
          : 'совпало. Расхождения перечислены в solidity/results.md')),
      h('dl', { class: 'passport' },
        h('dt', {}, 'Компилятор'), h('dd', {}, result.compiler),
        h('dt', {}, 'Среда исполнения'), h('dd', {}, result.evm),
        h('dt', {}, 'Размер байткода'), h('dd', {}, result.bytecodeBytes.toLocaleString('ru-RU') + ' байт из 24 576'),
        h('dt', {}, 'Газ на заявку № 01'), h('dd', {}, Number(result.gasScenario01).toLocaleString('ru-RU'))),
      h('p', { class: 'fine' }, 'Сверяются: ' + result.compared.join(', ') + '.'),
      h('p', { class: 'fine' }, 'Файл solidity/Pole55.sol открывается в Remix. Деньги и подписи в обеих версиях учебные.'),
    ]
    : [h('p', { class: 'fine' }, 'Сверка с EVM ещё не выполнялась. Запустите npm run check в каталоге solidity и пересоберите интерфейс.')]
  return h('section', { class: 'card extra' },
    h('h2', {}, 'Тот же контракт на Solidity'),
    h('p', { class: 'lead' }, 'Правила перенесены в Solidity. Для проверки одни и те же заявки проходят через JS-ядро и через контракт в EVM.'),
    body)
}

export function extrasView(data) {
  return { node: h('div', { class: 'extras' }, oracleCard(data), targetCard(data), solidityCard(data)) }
}
