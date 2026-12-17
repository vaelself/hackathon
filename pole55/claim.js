import { h, fill, money, date, pause, skipper, countUp, plural } from './dom.js'
import { decisions, states, stateTone, rules, walletRules, conditions, conditionResults, evidenceResults, methods, scenarios, documents } from './labels.js'
import { evaluate } from '../src/contract.js'
import { createContract } from '../src/wallet.js'

const railNodes = {
  POLICY_ACTIVE: [84, 66], EVENT_REPORTED: [262, 66], CHECKING: [440, 66],
  ADVANCE_PAID: [668, 17], REJECTED: [668, 50], MANUAL_REVIEW: [668, 83], WAITING_DATA: [668, 116],
}
const railHalf = code => railNodes[code][0] < 600 ? 76 : 86

function rail() {
  const svg = h('svg', { class: 'rail', viewBox: '0 0 760 146', role: 'img', 'aria-label': 'Семь состояний заявки' })
  const edge = (from, to) => {
    const [x1, y1] = railNodes[from]
    const [x2, y2] = railNodes[to]
    const start = x1 + railHalf(from)
    const end = x2 - railHalf(to)
    const path = y1 === y2
      ? 'M' + start + ' ' + y1 + 'L' + end + ' ' + y2
      : 'M' + start + ' ' + y1 + 'C' + (start + 40) + ' ' + y1 + ' ' + (end - 44) + ' ' + y2 + ' ' + end + ' ' + y2
    return h('path', { class: 'rail-edge', d: path })
  }
  svg.append(edge('POLICY_ACTIVE', 'EVENT_REPORTED'), edge('EVENT_REPORTED', 'CHECKING'))
  for (const outcome of ['ADVANCE_PAID', 'REJECTED', 'MANUAL_REVIEW', 'WAITING_DATA']) svg.append(edge('CHECKING', outcome))
  svg.append(
    h('path', { class: 'rail-edge rail-back', d: 'M582 124C548 136 500 124 492 82' }),
    h('text', { class: 'rail-caption', x: 486, y: 140, 'text-anchor': 'middle' }, 'пришли данные, проверка повторяется'))
  for (const [code, [x, y]] of Object.entries(railNodes)) {
    const half = railHalf(code)
    svg.append(h('g', { class: 'rail-node' + (stateTone[code] ? ' tone-' + stateTone[code] : ''), 'data-state': code },
      h('rect', { x: x - half, y: y - 13.5, width: half * 2, height: 27, rx: 13.5 }),
      h('text', { x, y: y + 4, 'text-anchor': 'middle' }, code),
      half === 76 ? h('text', { class: 'rail-caption', x, y: y + 31, 'text-anchor': 'middle' }, states[code]) : null))
  }
  const home = [railNodes.POLICY_ACTIVE[0] - 76, railNodes.POLICY_ACTIVE[1]]
  const marker = h('circle', { class: 'rail-marker', r: 6, cx: home[0], cy: home[1] })
  svg.append(marker)

  let at = null
  function settle(history) {
    for (const node of svg.querySelectorAll('.rail-node')) {
      node.classList.toggle('is-visited', history.includes(node.dataset.state))
      node.classList.toggle('is-current', history.at(-1) === node.dataset.state)
    }
  }
  function anchor(code) {
    const [x, y] = railNodes[code]
    return [x - railHalf(code), y]
  }
  async function move(code, visited, skip) {
    const [x2, y2] = anchor(code)
    const x1 = Number(marker.getAttribute('cx'))
    const y1 = Number(marker.getAttribute('cy'))
    marker.classList.add('is-live')
    if (!skip.now && at !== code) {
      await new Promise(resolve => {
        const start = performance.now()
        const frame = now => {
          if (skip.cancelled) return resolve()
          const t = skip.now ? 1 : Math.min(1, (now - start) / 280)
          const eased = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2
          marker.setAttribute('cx', x1 + (x2 - x1) * eased)
          marker.setAttribute('cy', y1 + (y2 - y1) * eased)
          if (t < 1) requestAnimationFrame(frame)
          else resolve()
        }
        requestAnimationFrame(frame)
      })
    }
    if (skip.cancelled) return
    marker.setAttribute('cx', x2)
    marker.setAttribute('cy', y2)
    at = code
    settle(visited)
  }
  function reset() {
    at = null
    marker.classList.remove('is-live')
    marker.setAttribute('cx', home[0])
    marker.setAttribute('cy', home[1])
    settle([])
  }
  return { svg, move, reset }
}

function territory(record) {
  const districts = Array.isArray(record.districts) ? record.districts : []
  if (districts.includes('*')) return (record.region ?? '') + ', все районы'
  return [record.region, districts.join(', ')].filter(Boolean).join(', ')
}

function documentCard(record) {
  // Документ считается настоящим только при simulated: false. Одной ссылки для этого недостаточно.
  const link = /^https?:/.test(record.url ?? '')
  const real = record.simulated === false && link
  const result = h('p', { class: 'doc-result', hidden: true })
  const name = documents[record.id] ?? methods[record.method] ?? 'Документ'
  const details = [methods[record.method] ?? record.method, record.date ? date(record.date, { year: true }) : null, territory(record)]
    .filter(Boolean).join(' · ')
  const node = h('article', { class: 'doc', 'data-id': record.id },
    h('div', { class: 'doc-facts' },
      h('header', {},
        h('span', { class: 'doc-id' }, String(record.id)),
        real
          ? h('a', { class: 'doc-title', href: record.url, target: '_blank', rel: 'noopener', title: 'Открыть первоисточник' }, name)
          : h('strong', { class: 'doc-title' }, name),
        record.simulated === true ? h('span', { class: 'tag tag-demo', title: 'Учебная запись. Настоящего документа нет' }, 'учебный') : null,
        !real && link ? h('a', { class: 'doc-link', href: record.url, target: '_blank', rel: 'noopener' }, 'ссылка из заявки') : null),
      h('p', { class: 'doc-issuer', title: String(record.issuer ?? '') }, String(record.issuer ?? 'Организация не указана')),
      h('p', { class: 'doc-meta', title: details }, details)),
    h('div', { class: 'doc-check' },
      h('span', { class: 'tag ' + (String(record.status).trim().toLowerCase() === 'verified' ? 'tag-ok' : 'tag-wait') },
        [record.status ?? 'нет статуса', record.finding].filter(Boolean).join(' · ')),
      result))
  return { node, result }
}

export function claimView(data, { onReceipt } = {}) {
  let input = null
  let original = null
  let title = ''
  let wallet = createContract()
  let receipt = null
  let busy = null
  const track = rail()

  // Левая колонка: выбор заявки и её паспорт.
  const picker = h('div', { class: 'picker', role: 'radiogroup', 'aria-label': 'Учебная заявка' },
    Object.entries(scenarios).map(([id, label]) => h('button', {
      type: 'button', class: 'pick', role: 'radio', 'data-id': id, onclick: () => choose(id),
    }, h('span', { class: 'pick-id' }, id), h('span', {}, label))))
  const passport = h('dl', { class: 'passport' })
  const custom = h('p', { class: 'custom-note', hidden: true })

  // Центр: путь по состояниям, три условия, независимость, правила.
  const lanes = h('div', { class: 'lanes' })
  const sources = h('div', { class: 'sources' })
  const ladder = h('ol', { class: 'ladder' }, rules.map(([code, label, decision], index) =>
    h('li', { 'data-rule': code, class: 'tone-' + decisions[decision].tone, title: label + ' → ' + decision },
      h('span', { class: 'ladder-n' }, index + 1), h('span', { class: 'ladder-code' }, code))))
  const ladderIdle = 'Правила идут по порядку. Срабатывает первое подходящее.'
  const ladderNote = h('p', { class: 'ladder-note' }, ladderIdle)

  // Правая колонка: решение, деньги, действия.
  const verdict = h('section', { class: 'verdict is-idle', 'aria-live': 'polite' })
  const actions = h('div', { class: 'actions' })
  const journal = h('dialog', { class: 'sheet' })

  const node = h('div', { class: 'claim' },
    h('aside', { class: 'claim-side' },
      h('h2', {}, 'Заявка'), picker, custom,
      h('h3', {}, 'Сведения о заявке'), passport,
      h('p', { class: 'fine' }, 'Полис, поле и заключения учебные. Подчёркнутые документы настоящие и открываются по ссылке.')),
    h('section', { class: 'claim-stage' },
      h('header', { class: 'stage-head' },
        h('h2', {}, 'Путь заявки'),
        h('button', { type: 'button', class: 'ghost', onclick: openJournal }, 'Журнал и вход')),
      track.svg, lanes, sources),
    h('aside', { class: 'claim-result' }, verdict, actions,
      h('section', { class: 'ladder-wrap' }, h('h3', {}, 'Правила решения'), ladder, ladderNote)),
    journal)

  function choose(id) {
    setInput(structuredClone(data.scenarios[id]), id)
  }

  function setInput(next, label, note) {
    if (busy) {
      busy.cancelled = true
      busy.finish()
    }
    busy = null
    input = original = next
    title = label
    wallet = createContract()
    receipt = null
    for (const button of picker.children) {
      const on = button.dataset.id === label
      button.classList.toggle('is-on', on)
      button.setAttribute('aria-checked', on)
    }
    custom.hidden = !note
    custom.textContent = note ?? ''
    renderInput()
    renderIdle()
  }

  function renderInput() {
    const { policy = {}, event = {}, evidence = [] } = input
    const row = (term, value) => [h('dt', {}, term), h('dd', {}, value ?? '—')]
    passport.replaceChildren(...[
      row('Поле', [policy.crop, policy.areaHa ? policy.areaHa.toLocaleString('ru-RU') + ' га' : null].filter(Boolean).join(', ')),
      row('Район', policy.district),
      row('Страховая сумма', Number.isSafeInteger(policy.sumKopecks) ? money(policy.sumKopecks) : null),
      row('Полис действует', policy.start && policy.end ? date(policy.start) + ' — ' + date(policy.end, { year: true }) : null),
      row('Оформлен', policy.issuedAt ? date(policy.issuedAt, { year: true }) : null),
      row('Событие', event.date ? date(event.date, { year: true }) + ', ' + String(event.risk ?? '').toLowerCase() : null),
    ].flat())
    track.reset()
    lanes.replaceChildren(...Object.entries(conditions).map(([code, meta]) => {
      const cards = (Array.isArray(evidence) ? evidence : []).filter(record => record?.condition === code).map(documentCard)
      return h('div', { class: 'lane', 'data-condition': code },
        h('div', { class: 'lane-head' }, h('span', { class: 'lane-code' }, code), h('strong', {}, meta.name),
          h('span', { class: 'lane-question' }, meta.question)),
        h('div', { class: 'lane-docs' }, cards.length ? cards.map(card => card.node) : h('p', { class: 'lane-empty' }, 'Документов нет')),
        h('div', { class: 'stamp', 'data-stamp': code }, 'ждёт проверки'))
    }))
    sources.replaceChildren(
      h('span', { class: 'sources-label' }, 'Независимые источники'),
      h('span', { class: 'sources-dots' }, h('i'), h('i'), h('i')),
      h('span', { class: 'sources-text' }, 'нужно не меньше двух: разные организации и разные способы'))
    for (const item of ladder.children) item.classList.remove('is-passed', 'is-hit')
    ladderNote.textContent = ladderIdle
    node.classList.remove('is-done')
  }

  function button(label, handler, kind = 'primary') {
    return h('button', { type: 'button', class: 'btn btn-' + kind, onclick: handler }, label)
  }

  function renderIdle() {
    verdict.className = 'verdict is-idle'
    fill(verdict,
      h('p', { class: 'verdict-code' }, 'Решения пока нет'),
      h('h2', {}, 'Можно ли перечислить аванс?'),
      h('p', { class: 'verdict-reason' }, 'Контракт проверит три условия по документам заявки и выведет причины решения.'),
      walletBox())
    actions.replaceChildren(button('Проверить заявку', () => run()))
    if (!node.hidden && node.isConnected) actions.firstChild.focus({ preventScroll: true })
  }

  function walletBox(credited = null, balance = 0) {
    return h('div', { class: 'wallet' },
      h('div', {}, h('span', {}, 'Учебный кошелёк фермера'), h('strong', { class: 'wallet-balance' }, money(balance))),
      credited === null ? null : h('div', {}, h('span', {}, 'Зачислено этой проверкой'), h('strong', { class: 'wallet-credit' }, money(credited))))
  }

  async function run(nextInput = input) {
    if (busy) {
      busy.finish()
      return
    }
    const skip = busy = skipper()
    input = nextInput
    const before = receipt?.balanceKopecks ?? 0
    const shown = receipt?.history.length ?? 0
    const detail = evaluate(input)
    receipt = wallet.submit(input)
    onReceipt?.(receipt, input, title)
    actions.replaceChildren(button('Показать сразу', () => skip.finish(), 'quiet'))

    if (receipt.duplicate) {
      await pause(250, skip)
      if (skip.cancelled) return
    } else {
      if (shown) renderLanesFresh()
      const steps = receipt.history.slice(shown, -1)
      for (const [index, state] of steps.entries()) {
        await track.move(state, receipt.history.slice(0, shown + index + 1), skip)
        await pause(70, skip)
        if (skip.cancelled) return
      }
      await playChecks(detail, skip)
      if (skip.cancelled) return
      await track.move(receipt.state, receipt.history, skip)
    }
    if (skip.cancelled) return
    await showVerdict(detail, before, skip)
    if (skip.cancelled) return
    node.classList.add('is-done')
    busy = null
    renderActions()
  }

  function renderLanesFresh() {
    const history = receipt.history
    renderInput()
    track.move(history.at(-3) ?? 'WAITING_DATA', history.slice(0, -2), { now: true })
  }

  async function playChecks(detail, skip) {
    const entries = detail.log
    for (const entry of entries.filter(item => item.rule === 'EVIDENCE')) {
      const card = lanes.querySelector('.doc[data-id="' + CSS.escape(entry.evidenceIds[0]) + '"]')
      if (!card) continue
      card.classList.add('is-checking')
      await pause(230, skip)
      if (skip.cancelled) return
      card.classList.remove('is-checking')
      const [label, tone] = evidenceResults[entry.result] ?? [entry.result, 'mute']
      card.classList.add('is-' + tone)
      const line = card.querySelector('.doc-result')
      line.hidden = false
      line.replaceChildren(h('b', { class: 'tone-' + tone }, label), ' ', entry.reason ?? '')
    }
    for (const code of Object.keys(conditions)) {
      const entry = entries.find(item => item.rule === code)
      const [label, tone] = conditionResults[entry?.result] ?? ['—', 'mute']
      const stamp = lanes.querySelector('[data-stamp="' + code + '"]')
      stamp.className = 'stamp is-set tone-' + tone
      stamp.textContent = label
      await pause(170, skip)
      if (skip.cancelled) return
    }
    const independence = entries.find(item => item.rule === 'INDEPENDENCE')
    const dots = [...sources.querySelectorAll('i')]
    for (const [index, dot] of dots.entries()) {
      if (index < detail.independentCount) {
        dot.classList.add('is-on')
        await pause(110, skip)
      }
    }
    for (const id of independence?.evidenceIds ?? []) {
      lanes.querySelector('.doc[data-id="' + CSS.escape(id) + '"]')?.classList.add('is-independent')
    }
    sources.querySelector('.sources-text').textContent = detail.independentCount + ' ' +
      plural(detail.independentCount, ['источник', 'источника', 'источников']) +
      (independence?.evidenceIds.length ? ': ' + independence.evidenceIds.join(', ') : '') + '. Нужно не меньше двух.'
    sources.classList.toggle('is-enough', detail.independentCount >= 2)
    const hit = entries.at(-1).rule
    for (const item of ladder.children) {
      if (item.dataset.rule === hit) {
        item.classList.add('is-hit')
        const [, label, decision] = rules.find(([code]) => code === hit)
        ladderNote.textContent = (rules.findIndex(([code]) => code === hit) + 1) + ' · ' + label + ' → ' + decision
        break
      }
      item.classList.add('is-passed')
      await pause(75, skip)
      if (skip.cancelled) return
    }
    await pause(200, skip)
  }

  async function showVerdict(detail, before, skip) {
    const meta = decisions[receipt.decision]
    const duplicate = receipt.duplicate
    const lastRule = receipt.log.at(-1).rule
    const amount = h('strong', { class: 'verdict-amount' }, money(0))
    const sum = input.policy?.sumKopecks
    verdict.className = 'verdict tone-' + meta.tone + (duplicate ? ' is-duplicate' : '')
    fill(verdict,
      h('p', { class: 'verdict-code' }, receipt.decision, h('span', {}, 'правило ' + lastRule +
        (walletRules[lastRule] ? ', кошелёк' : ''))),
      h('h2', {}, duplicate ? 'Повтор не оплачен' : meta.title),
      duplicate
        ? h('p', { class: 'verdict-reason' }, receipt.log.at(-1).reason + '. Решение по заявке осталось прежним: ' + meta.title.toLowerCase() + '.')
        : h('ul', { class: 'verdict-reasons' }, receipt.reasons.map(reason => h('li', {}, reason))),
      !duplicate && receipt.missing.length
        ? h('p', { class: 'verdict-missing' }, 'Не хватает: ', receipt.missing.map(key =>
          h('span', { class: 'tag tag-wait' }, conditions[key] ? key + ' · ' + conditions[key].name : key)))
        : null,
      receipt.decision === 'PAY_ADVANCE' && !duplicate
        ? h('p', { class: 'verdict-money' }, amount, h('span', {}, '30 % от страховой суммы ' + money(sum)))
        : null,
      walletBox(receipt.creditedKopecks, before))
    const balance = verdict.querySelector('.wallet-balance')
    if (receipt.creditedKopecks > 0) {
      await Promise.all([
        countUp(amount, 0, receipt.amountKopecks, 900, money, skip),
        countUp(balance, before, receipt.balanceKopecks, 900, money, skip),
      ])
      if (!skip.cancelled) verdict.classList.add('is-paid')
    } else {
      amount.textContent = money(receipt.amountKopecks)
      balance.textContent = money(receipt.balanceKopecks)
    }
  }

  function renderActions() {
    const list = []
    // Учебное подтверждение эксперта есть только у встроенных заявок. Чужой файл так не меняется.
    const pending = Boolean(scenarios[title]) && receipt.state === 'WAITING_DATA' &&
      input.evidence.filter(record => record.status === 'unverified')
    if (pending?.length) {
      list.push(button('Эксперт проверил заключение. Подать снова', () => {
        const next = structuredClone(input)
        for (const record of next.evidence) if (record.status === 'unverified') record.status = 'verified'
        run(next)
      }))
    } else if (receipt.state === 'WAITING_DATA') {
      list.push(button('Подать заявку снова', () => run()))
    } else {
      list.push(button('Подать ту же заявку ещё раз', () => run(), receipt.duplicate ? 'quiet' : 'primary'))
    }
    list.push(button('Начать с пустого кошелька', () => setInput(original, title, custom.hidden ? undefined : custom.textContent), 'quiet'))
    actions.replaceChildren(...list)
    list[0].focus({ preventScroll: true })
  }

  function openJournal() {
    const rows = (receipt?.log ?? []).map((entry, index) => h('tr', {},
      h('td', {}, index + 1), h('td', { class: 'mono' }, entry.rule), h('td', { class: 'mono' }, (entry.evidenceIds ?? []).join(', ')),
      h('td', { class: 'mono' }, String(entry.result)), h('td', {}, entry.reason ?? '')))
    fill(journal,
      h('header', {},
        h('h2', {}, 'Журнал решения'),
        h('button', { type: 'button', class: 'ghost', onclick: () => journal.close() }, 'Закрыть')),
      receipt
        ? h('div', { class: 'sheet-body' },
          h('p', { class: 'history' }, receipt.history.map((state, index) => [index ? h('span', { class: 'history-arrow' }, '→') : null,
            h('span', { class: 'tag ' + (stateTone[state] ? 'tone-' + stateTone[state] : '') }, state)])),
          h('table', { class: 'log' },
            h('thead', {}, h('tr', {}, ['№', 'Правило', 'Документы', 'Результат', 'Пояснение'].map(name => h('th', {}, name)))),
            h('tbody', {}, rows)))
        : h('p', { class: 'sheet-empty' }, 'Журнал появится после проверки заявки.'),
      h('details', {}, h('summary', {}, 'Вход заявки в формате JSON'), h('pre', { class: 'code' }, JSON.stringify(input, null, 2))))
    journal.showModal()
  }
  journal.addEventListener('click', event => { if (event.target === journal) journal.close() })

  function key(event) {
    if (journal.open) return false
    if (scenarios['0' + event.key]) {
      choose('0' + event.key)
      return true
    }
    return false
  }

  choose('04')
  return { node, key, setInput, run: () => run() }
}
