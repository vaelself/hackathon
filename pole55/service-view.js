import { h, fill, money, date, plural, pause, countUp, reduced } from './dom.js'
import { decisions, rules, walletRules, conditions } from './labels.js'

// Раздел «Сервис»: путь одной заявки от заявления до отчёта для государства.
// Все числа приходят из сервиса через client. До первой заявки список шагов и порог источников
// берутся из продукта сервиса, после неё из досье заявки.

// Учебное опоздание: уведомление подано на день позже срока.
const LATE_NOTICE = '2026-07-16'

const stepText = {
  notice: { idle: 'Заявление фермера' },
  acts: { idle: 'Режим ЧС', action: 'проверить режим ЧС' },
  policy: { idle: 'Полис и субсидия', action: 'проверить полис' },
  monitoring: { idle: 'Мониторинг сезона', action: 'запросить мониторинг' },
  survey: { idle: 'Выезд эксперта' },
}

// Результат шага: тон, значок и подпись. Зелёная галочка ставится, только если шаг прошёл без оговорок.
const stepResults = {
  ok: { tone: 'pay', icon: 'check', label: null, said: 'выполнен' },
  signal: { tone: 'pay', icon: 'check', label: 'признаки засухи есть', said: 'выполнен, признаки засухи есть' },
  late: { tone: 'no', icon: 'alert', label: 'срок пропущен', said: 'выполнен, срок уведомления пропущен' },
  mixed: { tone: 'wait', icon: 'differ', label: 'нет акта по полю', said: 'выполнен, ожидается акт по полю' },
  unverified: { tone: 'wait', icon: 'dash', label: 'снимок нескольких полей', said: 'выполнен, ожидается акт по полю' },
  no_signal: { tone: 'mute', icon: 'dash', label: 'признаков засухи нет', said: 'выполнен, признаков засухи нет' },
  no_damage: { tone: 'review', icon: 'cross', label: 'ущерб не найден', said: 'выполнен, ущерб не найден' },
}

const modeText = { real: 'настоящие данные', simulated: 'учебные записи' }

// Примеры покупок для показа. Это ввод покупателя, а не данные сервиса. Решение по каждой покупке принимает кошелёк.
const purchases = [
  { sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 18000000, batchId: 'SEED-2026-000184' },
  { sellerId: 'DEMO-SELLER-02', category: 'Удобрения', amountKopecks: 7000000, batchId: 'SAT-2026-004417' },
  { sellerId: 'DEMO-SELLER-03', category: 'Топливо', amountKopecks: 12000000 },
  { sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 5000000 },
  { sellerId: 'DEMO-SELLER-01', category: 'Семена', amountKopecks: 18000000, batchId: 'SEED-2026-000184', again: true },
  { sellerId: 'DEMO-SELLER-01', category: 'Электроника', amountKopecks: 9000000 },
]

// Схема потока денег слева направо: владельцы кошельков по колонкам и переводы между соседними колонками.
const flowColumns = [
  { title: 'Государство', kinds: ['emission', 'budget'] },
  { title: 'Страховщик', kinds: ['insurer'] },
  { title: 'Хозяйство', kinds: ['target', 'farm'] },
  { title: 'Продавцы', kinds: ['seller'] },
]
const flowLinks = [
  { from: 'budget', to: 'insurer', label: 'Субсидия на премию', empty: 'Субсидии нет' },
  { from: 'insurer', to: 'target', label: 'Аванс', empty: 'Аванса пока нет' },
  { from: 'target', to: 'seller', label: 'Покупки', empty: 'Покупок пока нет' },
]
const balanceLabel = { emission: 'выпущено', budget: 'выделено' }

const icons = {
  check: 'M5 12.5l4.5 4.5L19 7.5',
  alert: 'M12 6v7.5M12 17.6v.4',
  differ: 'M6 9.5h12M6 14.5h12M15 5.5l-6 13',
  cross: 'M7 7l10 10M17 7L7 17',
  dash: 'M7 12h10',
}
const icon = name => h('svg', { class: 'svc-icon', viewBox: '0 0 24 24', 'aria-hidden': 'true' }, h('path', { d: icons[name] ?? icons.dash }))
const arrow = () => h('svg', { class: 'svc-arrow', viewBox: '0 0 64 16', 'aria-hidden': 'true' }, h('path', { d: 'M1 8h60M55 2.5L61.5 8 55 13.5' }))

const day = iso => typeof iso === 'string' && /^\d{4}-\d{2}-\d{2}/.test(iso) ? iso.slice(0, 10).split('-').reverse().join('.') : '—'
const ruleLabel = code => rules.find(([id]) => id === code)?.[1] ?? walletRules[code] ?? code
const decisionMeta = code => decisions[code] ?? { title: String(code), tone: 'mute' }
const sourcesWord = count => plural(count, ['независимый источник', 'независимых источника', 'независимых источников'])
const lower = text => text.charAt(0).toLowerCase() + text.slice(1)

export function serviceView(DATA, client) {
  const state = {
    ready: false, busy: false, sources: new Map(), product: null,
    dossier: null, wallets: [], ledger: null, report: null, sellers: [], batches: [],
    late: false, attempts: [], error: null, moneyError: null,
    fresh: null, freshAttempt: false, verified: false, seenSeq: null,
  }
  let loads = 0

  const lead = h('p', { class: 'lead svc-lead' })
  const modeTag = h('span', { class: 'tag svc-mode' })
  const resetButton = h('button', { type: 'button', class: 'btn btn-quiet', 'data-focus': 'reset', onclick: reset }, 'Начать заново')
  const pathCard = h('section', { class: 'card svc-path', 'aria-label': 'Путь заявки' })
  const outcome = h('section', { class: 'svc-outcome', 'aria-label': 'Итог пути', tabindex: '-1', hidden: true })
  const moneyBox = h('section', { class: 'svc-money', 'aria-label': 'Цифровой рубль' })
  const node = h('section', { class: 'svc', hidden: true },
    h('header', { class: 'svc-head' },
      h('div', {}, h('h1', {}, 'Путь выплаты от заявления до отчёта'), lead),
      h('div', { class: 'svc-tools' }, modeTag, resetButton)),
    pathCard, outcome, moneyBox)

  // Данные

  const walletOf = id => state.wallets.find(wallet => wallet.id === id)
  const ownerOf = id => walletOf(id)?.owner ?? id
  const kindOf = id => walletOf(id)?.kind
  const sellerOf = id => state.sellers.find(seller => seller.id === id)
  const batchOf = id => state.batches.find(batch => batch.id === id)
  const systemOf = id => state.sources.get(id)?.system ?? id
  const advanceOf = dossier => dossier?.transfers.find(transfer => kindOf(transfer.to_wallet) === 'target') ?? null
  // Шаги и порог источников приходят из API вместе с продуктом «аванс». Интерфейс не импортирует код сервиса.
  const required = () => state.dossier?.requiredSources ?? state.product?.minIndependentSources ?? 0
  const claimPath = () => '/api/claims/' + encodeURIComponent(state.dossier.claim.id)

  async function moneyData(dossier = state.dossier) {
    const [wallets, ledger, report, registry, trace] = await Promise.all([client.get('/api/wallets'), client.get('/api/ledger'),
      client.get('/api/report/state'), client.get('/api/traceability'),
      dossier ? client.get('/api/claims/' + encodeURIComponent(dossier.claim.id) + '/trace') : null])
    return { wallets, ledger, report, sellers: registry.sellers, batches: registry.batches, trace }
  }

  async function load() {
    if (state.busy) return
    const turn = ++loads
    try {
      if (!state.ready) {
        const [sources, products] = await Promise.all([client.get('/api/sources'), client.get('/api/products')])
        state.sources = new Map(sources.map(source => [source.id, source]))
        state.product = products.find(item => item.id === 'advance') ?? null
      }
      const claims = await client.get('/api/claims')
      const dossier = claims.length ? await client.get('/api/claims/' + encodeURIComponent(claims.at(-1).id)) : null
      const fresh = await moneyData(dossier)
      if (turn !== loads || state.busy) return
      // Если заявку сменили или сбросили в другом окне, попытки покупок прежней заявки не показываются.
      if (dossier?.claim.id !== state.dossier?.claim.id) state.attempts = []
      Object.assign(state, fresh, { dossier, ready: true, error: null })
    } catch (error) {
      if (turn !== loads) return
      state.error = error.message
    }
    render()
  }

  // Один шаг пути: запрос, короткая пауза для галочки, свежие кошельки и журнал.
  async function advance(stepId, request) {
    if (state.busy) return
    state.busy = true
    loads++
    state.error = null
    const row = pathCard.querySelector('[data-step="' + stepId + '"]')
    row?.classList.add('is-running')
    row?.setAttribute('aria-busy', 'true')
    for (const button of node.querySelectorAll('button')) button.disabled = true
    let done = false
    try {
      const [dossier] = await Promise.all([request(), pause(420)])
      state.dossier = dossier
      state.fresh = stepId
      done = true
      Object.assign(state, await moneyData())
    } catch (error) {
      state.error = error.message
      // Обычно ошибка возникает, когда заявку продвинули в другом окне. Тогда показываем её нынешнее состояние.
      if (!done && state.dossier) {
        try {
          state.dossier = await client.get(claimPath())
          state.error += '. Показано нынешнее состояние заявки.'
        } catch { state.dossier = null }
      }
    }
    state.busy = false
    render()
    focus('action')
    if (done && !state.dossier.nextStep && !outcome.hidden) {
      // Когда путь пройден, фокус и прокрутка переходят к итогу, чтобы его можно было прочитать и с клавиатуры.
      outcome.focus({ preventScroll: true })
      outcome.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' })
    }
    state.fresh = null
  }

  const openClaim = () => advance('notice', () => client.post('/api/claims', state.late ? { reportedAt: LATE_NOTICE } : {}))
  const runStep = (stepId, body) => advance(stepId, () => client.post(claimPath() + '/steps/' + stepId, body ?? {}))

  async function reset() {
    if (state.busy) return
    state.busy = true
    loads++
    try {
      await client.post('/api/reset')
      Object.assign(state, { dossier: null, attempts: [], late: false, error: null, moneyError: null, seenSeq: null })
      Object.assign(state, await moneyData())
    } catch (error) {
      state.error = error.message
    }
    state.busy = false
    render()
    window.scrollTo(0, 0)
    focus('action')
  }

  async function buy(index) {
    if (state.busy || !state.dossier) return
    state.busy = true
    loads++
    state.moneyError = null
    const { again, ...payment } = purchases[index]
    try {
      const result = await client.post(claimPath() + '/spend', payment)
      state.attempts.unshift({ payment, result })
      state.freshAttempt = true
      Object.assign(state, await moneyData())
    } catch (error) {
      state.moneyError = error.message
    }
    state.busy = false
    renderMoney()
    focus('buy-' + index)
    // На узком экране ответы стоят под кнопками, поэтому страница прокручивается к свежему ответу.
    if (state.freshAttempt) moneyBox.querySelector('.ops li')?.scrollIntoView({ block: 'nearest', behavior: reduced() ? 'auto' : 'smooth' })
    state.freshAttempt = false
  }

  async function verify() {
    if (state.busy) return
    state.moneyError = null
    try {
      Object.assign(state, await moneyData())
      state.verified = true
    } catch (error) {
      state.moneyError = error.message
    }
    renderMoney()
    focus('verify')
    state.verified = false
  }

  function focus(key) {
    node.querySelector('[data-focus="' + key + '"]:not(:disabled)')?.focus({ preventScroll: true })
  }

  // Шапка

  function renderHead() {
    const count = required()
    lead.textContent = 'Для аванса нужны ' + count + ' ' + sourcesWord(count) +
      '. УГМС и областные распоряжения дают сведения о засухе. Полис, акт осмотра и платежи учебные.'
    const http = client.mode() === 'http'
    modeTag.textContent = http ? 'Сервер по HTTP' : 'Встроенный сервис'
    modeTag.title = http
      ? 'Запросы идут на сервер проекта, состояние хранится на нём'
      : 'Заявки и покупки хранятся в памяти этой вкладки'
    modeTag.classList.toggle('is-http', http)
  }

  // Путь заявки

  function sourceChips(ids) {
    const groups = new Map()
    for (const id of ids) {
      const source = state.sources.get(id) ?? { id, system: id }
      if (!groups.has(source.mode)) groups.set(source.mode, [])
      groups.get(source.mode).push(source)
    }
    return h('div', { class: 'svc-sources' }, [...groups].map(([mode, list]) =>
      h('p', { class: 'svc-source-group is-' + (mode === 'real' ? 'real' : 'simulated') },
        h('span', { class: 'svc-source-mode' }, modeText[mode] ?? 'режим не указан'),
        list.map(source => h('span', { class: 'svc-chip',
          title: [source.owner, source.holds, source.access].filter(Boolean).join('. ') }, source.system)))))
  }

  function meter(count, before, fresh) {
    const total = required()
    return h('p', { class: 'svc-meter' },
      h('span', { class: 'svc-meter-bars', 'aria-hidden': 'true' }, Array.from({ length: total }, (_, index) =>
        h('i', { class: (index < count ? 'is-on' : '') + (fresh && index < count && index >= before ? ' is-fresh' : '') }))),
      'Независимых источников ' + Math.min(count, total) + ' из ' + total)
  }

  function decisionBox(decision, before, fresh) {
    const meta = decisionMeta(decision.decision)
    return h('div', { class: 'svc-decision tone-' + meta.tone },
      h('b', {}, meta.title),
      h('span', {}, ruleLabel(decision.rule)),
      decision.missing?.length
        ? h('span', { class: 'svc-missing' }, 'Осталось проверить ' + decision.missing.map(key => lower(conditions[key]?.name ?? key)).join(', '))
        : null,
      meter(decision.independent_count, before, fresh))
  }

  function stepActions(step) {
    const button = (label, handler, kind = 'primary', key = null) =>
      h('button', { type: 'button', class: 'btn btn-' + kind, 'data-focus': key, onclick: handler }, label)
    if (!state.dossier) {
      const box = h('input', { type: 'checkbox', checked: state.late, onchange: event => { state.late = event.target.checked } })
      return [
        button('Принять заявление', openClaim, 'primary', 'action'),
        h('label', { class: 'svc-late' }, box, 'Подать с опозданием, ' + date(LATE_NOTICE)),
      ]
    }
    if (step.id === 'survey') {
      return [
        button('Эксперт подтвердил гибель посевов', () => runStep('survey', { finding: 'damage' }), 'primary', 'action'),
        button('Эксперт не нашёл ущерба', () => runStep('survey', { finding: 'no_damage' }), 'quiet'),
      ]
    }
    return [button('Следующий шаг: ' + (stepText[step.id]?.action ?? lower(step.title)), () => runStep(step.id), 'primary', 'action')]
  }

  function stepRow(step, index, list) {
    const dossier = state.dossier
    const check = step.check ?? null
    const current = !check && (dossier ? dossier.nextStep === step.id : index === 0)
    const fresh = state.fresh === step.id
    const result = check ? stepResults[check.result] ?? { tone: 'mute', icon: 'dash', label: String(check.result), said: 'выполнен' } : null
    const decision = dossier?.decisions.filter(entry => entry.after_step === step.id).at(-1)
    // Выделяем только те подтверждения, которые добавились на этом шаге.
    const earlier = list.slice(0, index).map(item => item.id)
    const before = dossier?.decisions.filter(entry => earlier.includes(entry.after_step)).at(-1)?.independent_count ?? 0
    let side = null
    if (decision) side = decisionBox(decision, before, fresh)
    else if (check) side = h('p', { class: 'svc-side-note' }, 'Заявление зарегистрировано. Срок уведомления проверен')
    else if (current) side = stepActions(step)
    return h('li', { class: 'svc-step' + (check ? ' is-done tone-' + result.tone : current ? ' is-current' : '') + (fresh ? ' is-fresh' : ''),
      'data-step': step.id },
    h('span', { class: 'svc-mark', role: 'img', 'aria-label': 'Шаг ' + (index + 1) + (check ? ' ' + result.said : ' ещё не выполнен') },
      check ? icon(result.icon) : String(index + 1)),
    h('div', { class: 'svc-step-body' },
      h('p', { class: 'svc-step-title' },
        h('strong', {}, check ? step.title : stepText[step.id]?.idle ?? step.title),
        result?.label ? h('span', { class: 'tag' }, result.label) : null),
      sourceChips(step.sources),
      check ? h('p', { class: 'svc-note' }, check.note) : null),
    h('div', { class: 'svc-step-side' }, side))
  }

  // Счётчик на первом экране: отметки независимых источников и итог по авансу.
  function score() {
    const dossier = state.dossier
    const total = required()
    const all = dossier?.decisions ?? []
    const last = all.at(-1)
    const count = Math.min(total, last?.independent_count ?? 0)
    const before = state.fresh ? all.at(-2)?.independent_count ?? 0 : count
    const paid = advanceOf(dossier)
    const finished = Boolean(dossier) && !dossier.nextStep
    const meta = last ? decisionMeta(last.decision) : null
    const end = paid ? { tone: 'pay', text: 'Аванс переведён' }
      : finished && meta ? { tone: meta.tone, text: meta.title + ', аванса нет' }
        : { tone: null, text: 'Аванс не перечислен' }
    return h('div', { class: 'svc-score' },
      h('p', { class: 'svc-score-text' }, h('strong', {}, count + ' из ' + total), ' ', plural(total, ['независимого источника', 'независимых источников', 'независимых источников'])),
      h('span', { class: 'svc-score-ticks', 'aria-hidden': 'true' }, Array.from({ length: total }, (_, index) =>
        h('i', { class: 'svc-tick' + (index < count ? ' is-on' : '') + (index < count && index >= before ? ' is-fresh' : '') }, icon('check')))),
      h('span', { class: 'svc-score-line', 'aria-hidden': 'true' }),
      h('span', { class: 'svc-score-end' + (end.tone ? ' is-set tone-' + end.tone : '') + (state.fresh && end.tone ? ' is-fresh' : '') }, end.text))
  }

  function passport() {
    const { claim, policy, farm, field } = state.dossier
    return 'Заявка ' + claim.id + ', полис ' + policy.id + '. ' + farm.name + ': ' + lower(field.crop) + ', ' +
      field.area_ha.toLocaleString('ru-RU') + ' га, ' + field.district + '. Событие ' + date(claim.event_date, { year: true }) + ', ' +
      lower(claim.risk) + '. Страховая сумма ' + money(policy.sum_kopecks).replace(' ₽', '\u00a0₽') + '.'
  }

  function renderPath() {
    if (!state.ready) {
      fill(pathCard,
        h('h2', {}, 'Путь заявки'),
        state.error
          ? [h('p', { class: 'svc-error', role: 'alert' }, 'Сервис не ответил: ' + state.error),
            h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn btn-quiet', onclick: load }, 'Запросить снова'))]
          : h('p', { class: 'fine' }, 'Сервис отвечает…'))
      return
    }
    const list = state.dossier?.steps ?? state.product?.steps ?? []
    fill(pathCard,
      h('header', { class: 'svc-path-head' },
        h('div', {},
          h('h2', {}, 'Путь заявки'),
          h('p', { class: 'svc-passport' }, state.dossier ? passport() : 'Начните с заявления фермера. Затем проверьте режим ЧС, полис и акт комиссии.')),
        score()),
      state.error ? h('p', { class: 'svc-error', role: 'alert' }, state.error) : null,
      h('ol', { class: 'svc-steps' }, list.map(stepRow)))
  }

  // Итог пути

  function renderOutcome() {
    const dossier = state.dossier
    const last = dossier?.decisions.at(-1)
    const paid = advanceOf(dossier)
    if (!dossier || !last || (dossier.nextStep && !paid)) {
      outcome.hidden = true
      fill(outcome)
      return
    }
    const fresh = Boolean(state.fresh)
    const meta = decisionMeta(last.decision)
    const code = h('p', { class: 'svc-outcome-code mono' }, last.decision + ', правило ' + last.rule)
    outcome.hidden = false
    if (paid) {
      const amount = h('span', { class: 'svc-amount' }, money(paid.amount_kopecks))
      const share = Math.round(dossier.policy.advance_share * 100)
      outcome.className = 'svc-outcome is-paid tone-pay' + (fresh ? ' is-fresh' : '')
      fill(outcome,
        h('span', { class: 'svc-outcome-mark', 'aria-hidden': 'true' }, icon('check')),
        h('div', { class: 'svc-outcome-body' },
          code,
          h('h2', {}, 'Аванс ', amount, ' переведён цифровыми рублями на целевой кошелёк'),
          h('p', {}, last.reasons.join('. ') + '. Это ' + share + ' % страховой суммы ' + money(dossier.policy.sum_kopecks) + '.')),
        h('dl', { class: 'svc-receipt' },
          h('dt', {}, 'Перевод'), h('dd', {}, paid.id + ' от ' + day(paid.at)),
          h('dt', {}, 'Отправитель'), h('dd', {}, ownerOf(paid.from_wallet)),
          h('dt', {}, 'Получатель'), h('dd', {}, ownerOf(paid.to_wallet)),
          h('dt', {}, 'Назначение'), h('dd', {}, paid.purpose),
          h('dt', {}, 'Хэш записи'), h('dd', {}, h('code', { class: 'mono', title: paid.hash }, paid.hash.slice(0, 10)))))
      if (fresh) countUp(amount, 0, paid.amount_kopecks, 600, money)
      return
    }
    outcome.className = 'svc-outcome tone-' + meta.tone + (fresh ? ' is-fresh' : '')
    fill(outcome,
      h('div', { class: 'svc-outcome-body' },
        code,
        h('h2', {}, meta.title + '. Деньги не переводились'),
        h('p', { class: 'svc-outcome-rule' }, ruleLabel(last.rule)),
        h('ul', { class: 'svc-reasons' }, last.reasons.map(reason => h('li', {}, reason))),
        last.missing?.length
          ? h('p', {}, 'Не хватает: ' + last.missing.map(key => lower(conditions[key]?.name ?? key)).join(', ') + '.')
          : null,
        h('p', { class: 'fine' }, dossier.transfers.length
          ? 'Переводов по заявке: ' + dossier.transfers.length + '.'
          : 'По заявке нет ни одного перевода. Целевой кошелёк пуст.')))
  }

  // Цифровой рубль

  function walletCard(wallet, paidNow) {
    const seller = state.sellers.find(entry => entry.wallet_id === wallet.id)
    const issued = balanceLabel[wallet.kind] && wallet.balance_kopecks <= 0
    return h('li', { class: 'svc-wallet is-' + wallet.kind + (paidNow && wallet.kind === 'target' ? ' is-fresh' : ''), title: wallet.id },
      h('span', { class: 'svc-wallet-owner' }, wallet.owner),
      seller ? h('span', { class: 'svc-wallet-note' }, seller.categories.map(lower).join(', ')) : null,
      h('span', { class: 'svc-wallet-sum' },
        h('span', {}, issued ? balanceLabel[wallet.kind] : 'остаток'),
        h('strong', {}, money(issued ? -wallet.balance_kopecks : wallet.balance_kopecks))))
  }

  function flowCard(active) {
    const transfers = state.ledger?.transfers ?? []
    const moved = (from, to) => transfers.filter(row => kindOf(row.from_wallet) === from && kindOf(row.to_wallet) === to)
      .reduce((sum, row) => sum + row.amount_kopecks, 0)
    const paidNow = state.fresh && active
    const parts = []
    flowColumns.forEach((column, index) => {
      const link = flowLinks[index - 1]
      if (link) {
        const sum = moved(link.from, link.to)
        parts.push(h('div', { class: 'svc-link' + (sum ? '' : ' is-empty') },
          h('span', {}, sum ? link.label : link.empty), sum ? h('strong', {}, money(sum)) : null, arrow()))
      }
      parts.push(h('div', { class: 'svc-flow-col' },
        h('h3', {}, column.title),
        h('ul', {}, column.kinds.flatMap(kind => state.wallets.filter(wallet => wallet.kind === kind)).map(wallet => walletCard(wallet, paidNow)))))
    })
    return h('section', { class: 'card svc-flow-card' },
      h('h2', {}, 'Кошельки'),
      h('p', { class: 'fine' }, 'Деньги идут слева направо. У Банка России и бюджета показано, сколько выпущено и выделено, у остальных владельцев показан остаток.'),
      h('div', { class: 'svc-flow' }, parts))
  }

  function describe(payment) {
    const batch = payment.batchId ? batchOf(payment.batchId) : null
    return [payment.category, sellerOf(payment.sellerId)?.name ?? payment.sellerId,
      payment.batchId ? 'партия ' + payment.batchId + (batch ? ', ' + systemOf(batch.source_id) : '') : 'без партии'].join(', ')
  }

  function spendCard() {
    const { report } = state
    const share = report.advanceKopecks ? Math.max(0, Math.min(1, report.remainderKopecks / report.advanceKopecks)) : 0
    const buttons = purchases.map((payment, index) => {
      const batch = payment.batchId ? batchOf(payment.batchId) : null
      const used = batch?.used_by_transfer
      const locked = payment.again && !used
      const title = payment.again ? 'Та же партия семян ещё раз' : payment.category
      const third = payment.again
        ? used ? 'партия уже оплачена переводом ' + used : 'сначала оплатите эту партию'
        : payment.batchId ? 'партия ' + payment.batchId + (batch ? ', ' + systemOf(batch.source_id) : '') : 'без партии'
      return h('button', { type: 'button', class: 'btn btn-quiet pay', 'data-focus': 'buy-' + index, disabled: locked, onclick: () => buy(index) },
        h('b', {}, title + ', ' + money(payment.amountKopecks)),
        h('span', {}, sellerOf(payment.sellerId)?.name ?? payment.sellerId),
        h('span', {}, third))
    })
    // Показываются только последние ответы. Полный список покупок и отказов есть в отчёте ниже.
    const shown = 4
    const attempts = state.attempts.slice(0, shown).map(({ payment, result }, index) => {
      const fresh = state.freshAttempt && index === 0
      return h('li', { class: (result.ok ? 'is-ok' : 'is-refused') + (fresh ? '' : ' is-old') },
        h('b', {}, result.ok ? 'Оплачено ' + money(result.transfer.amount_kopecks) + ', перевод ' + result.transfer.id : 'Отказ, списано 0 ₽'),
        h('span', {}, describe(payment) + (result.ok ? '' : '. ' + result.reason) + '.'),
        h('span', { class: 'ops-balance' }, (result.ok ? 'Новый остаток ' : 'Остаток не изменился: ') + money(result.wallet.balance_kopecks)))
    })
    return h('section', { class: 'card svc-spend-card' },
      h('h2', {}, 'Покупки с целевого кошелька'),
      h('p', { class: 'lead' }, 'Кошелёк платит только продавцу из списка банка и только за нужное для сева. Семена и агрохимия проходят с партией из системы прослеживаемости, одна партия оплачивается один раз.'),
      h('div', { class: 'svc-spend' },
        h('div', { class: 'svc-spend-left' },
          h('div', { class: 'target-top' }, h('span', {}, 'Остаток аванса из ' + money(report.advanceKopecks)),
            h('strong', { class: 'target-balance' }, money(report.remainderKopecks)),
            h('div', { class: 'meter' }, h('i', { style: { width: share * 100 + '%' } }))),
          state.moneyError ? h('p', { class: 'svc-error', role: 'alert' }, state.moneyError) : null,
          h('div', { class: 'svc-buys' }, buttons)),
        h('div', { class: 'svc-spend-right', 'aria-live': 'polite' },
          h('h3', {}, 'Ответы кошелька'),
          attempts.length ? h('ol', { class: 'ops' }, attempts)
            : h('p', { class: 'fine' }, 'Выберите покупку слева. Кошелёк сразу проведёт оплату или откажет с указанием причины.'),
          state.attempts.length > shown
            ? h('p', { class: 'fine' }, 'Показаны последние ' + shown + ' из ' + state.attempts.length + '. Все покупки и отказы есть в отчёте ниже.')
            : null)))
  }

  function chainLine(chain) {
    if (!chain) return null
    const records = plural(chain.checked, ['записи', 'записей', 'записей'])
    return h('p', { class: 'svc-chain tone-' + (chain.ok ? 'pay' : 'no') + (state.verified ? ' is-fresh' : '') },
      icon(chain.ok ? 'check' : 'alert'),
      chain.ok
        ? 'Цепочка из ' + chain.checked + ' ' + records + ' сходится'
        : 'Сверка не пройдена. ' + chain.problem,
      state.verified ? h('span', { class: 'svc-chain-when' }, 'проверено сейчас') : null)
  }

  function ledgerCard() {
    const { transfers, chain } = state.ledger
    const seen = state.seenSeq
    const rows = transfers.map(row => h('tr', { class: seen !== null && row.seq > seen ? 'is-fresh' : null },
      h('td', { class: 'num' }, row.seq),
      h('td', { class: 'svc-nowrap' }, day(row.at)),
      h('td', {}, ownerOf(row.from_wallet), h('span', { class: 'svc-to' }, ' → '), ownerOf(row.to_wallet)),
      h('td', { class: 'num' }, money(row.amount_kopecks)),
      h('td', {}, row.purpose),
      h('td', { class: 'mono' }, row.batch_id ?? '—'),
      h('td', {}, h('code', { class: 'mono', title: row.hash }, row.hash.slice(0, 10)))))
    state.seenSeq = transfers.at(-1)?.seq ?? 0
    return h('section', { class: 'card svc-ledger-card' },
      h('header', { class: 'card-head' },
        h('div', {},
          h('h2', {}, 'Журнал переводов'),
          h('p', { class: 'fine' }, 'Каждая запись хранит хэш предыдущей, поэтому правку задним числом видно при сверке.')),
        h('button', { type: 'button', class: 'btn btn-quiet', 'data-focus': 'verify', onclick: verify }, 'Проверить цепочку')),
      chainLine(chain),
      h('div', { class: 'svc-scroll', tabindex: '0', role: 'region', 'aria-label': 'Таблица переводов' },
        h('table', { class: 'log svc-ledger' },
          h('thead', {}, h('tr', {}, ['№', 'Дата', 'Отправитель → получатель', 'Сумма', 'Назначение', 'Партия', 'Хэш'].map((name, index) =>
            h('th', { class: index === 0 || index === 3 ? 'num' : null }, name)))),
          h('tbody', {}, rows))))
  }

  function exportReport() {
    const payload = { simulated: true, trace: state.trace, stateReport: state.report }
    const url = URL.createObjectURL(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }))
    h('a', { href: url, download: 'pole55-' + state.trace.claim.id + '.json' }).click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  function reportCard() {
    const { report } = state
    const total = report.advanceKopecks
    const percent = kopecks => total ? Math.round(kopecks / total * 100) + ' %' : ''
    const bar = (label, kopecks, rest = false) => h('li', { class: 'svc-bar' + (rest ? ' is-rest' : ''),
      title: label + ': ' + money(kopecks) + ', ' + percent(kopecks) + ' аванса' },
    h('span', { class: 'svc-bar-name' }, label),
    h('span', { class: 'svc-bar-track' }, h('i', { style: { width: (total ? Math.min(100, kopecks / total * 100) : 0) + '%' } })),
    h('span', { class: 'svc-bar-value' }, money(kopecks), h('small', {}, percent(kopecks))))
    const categories = Object.entries(report.byCategory)
    // Одинаковые причины отказа складываются в одну строку со счётчиком.
    const reasons = new Map()
    for (const refusal of report.refusals) reasons.set(refusal.reason, (reasons.get(refusal.reason) ?? 0) + 1)
    const count = report.refusals.length
    return h('section', { class: 'card svc-report-card' },
      h('header', { class: 'card-head' }, h('h2', {}, 'Отчёт для государства'),
        h('button', { type: 'button', class: 'btn btn-quiet', onclick: exportReport }, 'Скачать отчёт JSON')),
      h('p', { class: 'svc-trace' }, ['Полис ' + state.trace.policy.id, 'Поле ' + state.trace.field.id,
        'Заявка ' + state.trace.claim.id, 'Решение ' + state.trace.decision.id, ...state.trace.transfers.map(t =>
          t.id + ' · ' + (t.category ?? 'Аванс') + (t.batch ? ' · ' + t.batch.id : ''))].map(item => h('span', {}, item))),
      h('p', { class: 'lead' }, 'Бюджет субсидировал страховую премию. Страховщик перечислил аванс на восстановление производства.'),
      h('dl', { class: 'svc-kpis' },
        h('div', {}, h('dt', {}, 'Субсидия на премию'), h('dd', {}, money(report.subsidyKopecks))),
        h('div', {}, h('dt', {}, 'Аванс на целевой кошелёк'), h('dd', {}, money(report.advanceKopecks))),
        h('div', {}, h('dt', {}, 'Потрачено по назначению'), h('dd', {}, money(report.spentKopecks))),
        h('div', {}, h('dt', {}, 'Остаток аванса'), h('dd', {}, money(report.remainderKopecks)))),
      h('div', { class: 'svc-report' },
        h('div', {},
          h('h3', {}, 'Расходы аванса по категориям'),
          h('ul', { class: 'svc-bars' },
            categories.map(([category, kopecks]) => bar(category, kopecks)),
            bar('Не потрачено', report.remainderKopecks, true)),
          h('h3', {}, 'Отказы кошелька: ' + count),
          count
            ? h('ul', { class: 'svc-refusals' }, [...reasons].map(([reason, times]) =>
              h('li', {}, times > 1 ? h('b', {}, times + ' ' + plural(times, ['раз', 'раза', 'раз']) + '. ') : null, reason)))
            : h('p', { class: 'fine' }, 'Кошелёк пока ничего не отклонял.')),
        h('div', {},
          h('h3', {}, 'Покупки и партии'),
          report.purchases.length
            ? h('div', { class: 'svc-scroll', tabindex: '0', role: 'region', 'aria-label': 'Таблица покупок' },
              h('table', { class: 'log svc-purchases' },
                h('thead', {}, h('tr', {}, ['Дата', 'Категория и продавец', 'Сумма', 'Партия', 'Система прослеживаемости'].map((name, index) =>
                  h('th', { class: index === 2 ? 'num' : null }, name)))),
                h('tbody', {}, report.purchases.map(row => h('tr', {},
                  h('td', { class: 'svc-nowrap' }, day(row.at), h('small', {}, row.claimId + ' · ' + row.transfer)),
                  h('td', {}, row.category, h('small', {}, row.seller ?? '')),
                  h('td', { class: 'num' }, money(row.amountKopecks)),
                  h('td', {}, row.batch ? [h('span', { class: 'mono' }, row.batch.id), h('small', {}, row.batch.product)] : '—'),
                  h('td', {}, row.system ? systemOf(row.system) : 'партия не требуется'))))))
            : h('p', { class: 'fine' }, 'Покупок пока нет.'))),
      h('p', { class: 'fine svc-honest' }, (report.chain.ok ? 'Цепочка переводов сходится. ' : 'Цепочка переводов нарушена. ') +
        'Отчёт остаётся в демо. Банк России и ведомства его не получают.'))
  }

  function renderMoney() {
    if (!state.ready || !state.report) {
      fill(moneyBox)
      return
    }
    const active = state.report.advanceKopecks > 0
    const finished = Boolean(state.dossier) && !state.dossier.nextStep
    moneyBox.className = 'svc-money ' + (active ? 'is-active' : 'is-idle')
    fill(moneyBox,
      h('header', { class: 'svc-money-head' },
        h('h2', {}, 'Цифровой рубль · учебные операции'),
        h('p', { class: 'lead' }, active
          ? 'Аванс лежит на целевом кошельке. Потратить его можно только на восстановление производства, и каждая покупка попадает в журнал и в отчёт.'
          : finished
            ? 'По этой заявке аванс не перечислен. Покупки за его счёт недоступны.'
            : 'Целевой кошелёк пока пуст. Покупки, журнал и отчёт откроются, когда контракт переведёт аванс.'),
        h('p', { class: 'fine' }, 'Учебный кошелёк. Переводы и проверка партий выполняются без подключения к платформе Банка России и ФГИС.')),
      flowCard(active),
      active ? [spendCard(), ledgerCard(), reportCard()] : null)
  }

  function render() {
    resetButton.disabled = false
    renderHead()
    renderPath()
    renderOutcome()
    renderMoney()
  }

  render()
  return { node, show() { load() } }
}
