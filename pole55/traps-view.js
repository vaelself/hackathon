import { h, money, date, pause, skipper, copy } from './dom.js'
import { decisions } from './labels.js'
import { createContract } from '../src/wallet.js'
import { applyPatch } from '../src/traps.js'
import { reference } from '../src/reference.js'

// Каждая ловушка проходит через тот же submit в пустом кошельке, что и учебные заявки.
function check(input) {
  const receipt = createContract().submit(input)
  const rule = receipt.log.at(-1).rule
  // Ошибка чтения не считается обнаружением ловушки: контракт не распознал поля заявки.
  return { receipt, rule, unread: rule === 'INPUT', caught: receipt.decision !== 'PAY_ADVANCE' && receipt.balanceKopecks === 0 }
}

function outcome({ receipt, rule, caught, unread }) {
  const meta = decisions[receipt.decision]
  return h('div', { class: 'trap-out tone-' + meta.tone },
    h('p', { class: 'trap-verdict' },
      h('span', { class: 'trap-code' }, receipt.decision), h('span', { class: 'trap-rule' }, rule),
      h('span', { class: 'trap-flag' }, unread ? 'заявка не прочитана' : caught ? 'поймана, 0 ₽' : 'выплата ' + money(receipt.creditedKopecks))),
    h('p', { class: 'trap-reason' }, receipt.reasons.join('. ')))
}

export function trapsView(data, { openInClaim }) {
  const base = data.scenarios['01']
  const own = data.trapOwn
  const act = reference.acts[own.evidence.find(record => record.condition === 'U1')?.origin] ?? {}
  const field = own.evidence.find(record => record.condition === 'U3')
  const rows = { own: null, theirs: null }

  // Своя ловушка.
  const ownOut = h('div', { class: 'trap-slot' })
  const ownHint = h('p', { class: 'trap-hint', hidden: true },
    'Признак. Режим ЧС отменён ' + date(act.revokedAt ?? '2026-09-24', { year: true }) + ' ',
    h('a', { href: act.revokedUrl, target: '_blank', rel: 'noopener' }, 'распоряжением № ' + act.revokedNumber),
    ', а событие датировано ' + date(own.event.date) + '. В заявке отмены нет: контракт берёт срок действия акта из справочника первоисточников.')
  const ownCard = h('section', { class: 'card trap-own' },
    h('h2', {}, 'Своя ловушка'),
    h('p', { class: 'lead' }, 'Заявка, в которой всё выглядит правильно. Её получит другая команда.'),
    h('ul', { class: 'facts' },
      h('li', {}, 'Полис действует с ' + date(own.policy.start) + ' по ' + date(own.policy.end, { year: true }) + ', засуха покрыта'),
      h('li', {}, 'Распоряжение № ' + act.number + ' о режиме ЧС настоящее и проверено'),
      h('li', {}, 'Событие ' + date(own.event.date, { year: true }) + ' попадает в срок полиса'),
      h('li', {}, 'Заключение об ущербе от ' + date(field.date) + ' проверено')),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-primary', onclick: runOwn }, 'Прогнать через контракт'),
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => openInClaim(structuredClone(own), 'Своя ловушка') }, 'Показать по шагам')),
    ownOut, ownHint)

  function runOwn() {
    const result = check(structuredClone(own))
    ownOut.replaceChildren(outcome(result))
    ownHint.hidden = false
    rows.own = result
    renderTable()
  }

  // Чужая ловушка: файл или вставленный JSON.
  const theirsOut = h('div', { class: 'trap-slot' })
  const editor = h('textarea', {
    class: 'editor', spellcheck: 'false', rows: 4, 'aria-label': 'JSON заявки другой команды',
    placeholder: 'Перетащите сюда файл .json или вставьте текст заявки. Формат: policy, event, evidence[].',
  })
  const fileInput = h('input', { type: 'file', accept: '.json,application/json', hidden: true })
  let theirsName = 'вставленный текст'
  let sample = false
  let timer = null

  function runTheirs() {
    const text = editor.value.trim()
    rows.theirs = null
    if (!text) {
      theirsOut.replaceChildren()
      renderTable()
      return
    }
    let input
    try {
      input = JSON.parse(text)
    } catch (error) {
      theirsOut.replaceChildren(h('p', { class: 'trap-error' }, 'Это не JSON: ' + error.message + '. Выплаты нет, контракт не запускался.'))
      renderTable()
      return
    }
    const result = check(input)
    if (sample) {
      theirsOut.replaceChildren(outcome(result),
        h('p', { class: 'trap-hint' }, 'Это образец формата, заявка № 01 из проекта. В результаты обмена он не попадает.'))
    } else if (result.unread) {
      theirsOut.replaceChildren(outcome(result),
        h('p', { class: 'trap-hint' }, 'Контракт не распознал поля заявки, поэтому ловушка ещё не проверена. Перенесите значения в поля policy, event и evidence, оригинал сохраните рядом.'))
    } else {
      rows.theirs = { ...result, name: theirsName, input }
      theirsOut.replaceChildren(outcome(result),
        h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => openInClaim(structuredClone(input), 'Чужая ловушка') }, 'Показать по шагам'))
    }
    renderTable()
  }
  function load(file) {
    theirsName = file.name
    sample = false
    file.text().then(text => {
      editor.value = text
      runTheirs()
    })
  }
  editor.addEventListener('input', () => {
    theirsName = 'вставленный текст'
    sample = false
    clearTimeout(timer)
    timer = setTimeout(runTheirs, 350)
  })
  fileInput.addEventListener('change', () => { if (fileInput.files[0]) load(fileInput.files[0]) })
  const drop = h('section', { class: 'card trap-theirs' },
    h('h2', {}, 'Ловушка другой команды'),
    h('p', { class: 'lead' }, data.trapTheirs
      ? 'Получена от: ' + data.trapTheirs.source + '. Файл уже прогнан через контракт. Другой файл можно перетащить сюда.'
      : 'Файл пока не получен. Когда он придёт, перетащите его сюда, и контракт сразу его проверит.'),
    theirsOut, editor,
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => fileInput.click() }, 'Выбрать файл'),
      h('button', { type: 'button', class: 'btn btn-quiet', onclick: () => {
        sample = true
        editor.value = JSON.stringify(base, null, 2)
        runTheirs()
      } }, 'Вставить образец формата')),
    fileInput)
  for (const type of ['dragenter', 'dragover']) drop.addEventListener(type, event => {
    event.preventDefault()
    drop.classList.add('is-over')
  })
  for (const type of ['dragleave', 'drop']) drop.addEventListener(type, event => {
    event.preventDefault()
    drop.classList.remove('is-over')
  })
  drop.addEventListener('drop', event => { if (event.dataTransfer.files[0]) load(event.dataTransfer.files[0]) })

  // Набор проверок на прочность.
  const cards = data.trapVariants.map(variant => {
    const slot = h('div', { class: 'trap-slot' })
    const node = h('article', { class: 'trap-card', 'data-id': variant.id },
      h('header', {}, h('h3', {}, variant.title), h('span', { class: 'tag' }, variant.source)),
      slot)
    return { variant, slot, node }
  })
  const tally = h('p', { class: 'tally' }, 'Варианты собраны из заявки № 01 заменой отдельных полей.')
  let running = null
  async function runAll() {
    running?.finish()
    const skip = running = skipper()
    let caught = 0
    for (const card of cards) {
      card.slot.replaceChildren()
      card.node.classList.remove('is-shown')
    }
    for (const card of cards) {
      const result = check(applyPatch(base, card.variant.patch))
      caught += result.caught ? 1 : 0
      card.slot.replaceChildren(outcome(result))
      card.node.classList.add('is-shown')
      tally.textContent = 'Остановлено ' + caught + ' из ' + cards.length + '. Выплачено 0 ₽.'
      await pause(260, skip)
      if (skip !== running) return
    }
    if (caught !== cards.length) tally.textContent = 'Остановлено ' + caught + ' из ' + cards.length + '. Есть пропущенная ловушка.'
  }

  // Две строки результата для сдачи.
  const table = h('tbody')
  const tableText = () => ['Ловушка\tРешение\tПравило\tОснование\tЗачислено',
    ...[['Своя', rows.own && { ...rows.own, name: 'own.json' }], ['Чужая', rows.theirs]].map(([name, row]) => row
      ? [name + (row.name ? ' · ' + row.name : ''), row.receipt.decision, row.rule, row.receipt.reasons.join('. '), money(row.receipt.creditedKopecks)].join('\t')
      : name + '\tне прогонялась')].join('\n')
  function renderTable() {
    table.replaceChildren(...[['Своя', rows.own && { ...rows.own, name: 'own.json' }, 'Нажмите «Прогнать через контракт»'],
      ['Чужая', rows.theirs, 'Файл другой команды не получен. Образец формата и нераспознанные файлы сюда не попадают']]
      .map(([name, row, empty]) => row
        ? h('tr', {}, h('th', {}, name, row.name ? h('small', {}, row.name) : null), h('td', { class: 'mono' }, row.receipt.decision), h('td', { class: 'mono' }, row.rule),
          h('td', {}, row.receipt.reasons.join('. ')), h('td', { class: 'num' }, money(row.receipt.creditedKopecks)))
        : h('tr', { class: 'is-empty' }, h('th', {}, name), h('td', { colspan: 4 }, empty))))
  }
  renderTable()

  // Ловушка, полученная от другой команды, показывается сразу. Файл лежит в data/traps без изменений.
  if (data.trapTheirs) {
    theirsName = data.trapTheirs.name + ' · ' + data.trapTheirs.source
    editor.value = JSON.stringify(data.trapTheirs.input, null, 2)
    runTheirs()
  }

  const node = h('div', { class: 'traps' },
    h('div', { class: 'traps-left' }, ownCard, drop),
    h('div', { class: 'traps-right' },
      h('section', { class: 'card' },
        h('header', { class: 'card-head' },
          h('h2', {}, 'Две строки для сдачи'),
          h('button', { type: 'button', class: 'btn btn-quiet', onclick: event => copy(tableText(), event.currentTarget) }, 'Скопировать')),
        h('table', { class: 'log two-rows' },
          h('thead', {}, h('tr', {}, ['Ловушка', 'Решение', 'Правило', 'Основание', 'Зачислено'].map(name => h('th', {}, name)))),
          table)),
      h('section', { class: 'card' },
        h('header', { class: 'card-head' },
          h('div', {}, h('h2', {}, 'Проверки на прочность'), tally),
          h('button', { type: 'button', class: 'btn btn-primary', onclick: runAll }, 'Прогнать все')),
        h('div', { class: 'trap-grid' }, cards.map(card => card.node)))))
  return { node, runAll, runOwn }
}
