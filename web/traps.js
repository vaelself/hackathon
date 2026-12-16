import { createContract } from '../src/wallet.js'
import { reference } from '../src/reference.js'
import { $, day, download, element, formatDates, money, names, statuses } from './common.js'

const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const headings = {
  PAY_ADVANCE: 'Контракт разрешил выплату',
  NO_PAY: 'В выплате отказано',
  NOT_ENOUGH_DATA: 'Не хватает подтверждений',
  MANUAL_REVIEW: 'Нужна ручная проверка',
}

// Сравниваем содержимое заявки, а не имя файла, отступы или порядок документов.
function signature({ policy, event, evidence }) {
  const sorted = [...evidence].sort((a, b) => String(a.id).localeCompare(String(b.id)))
  return JSON.stringify([policy, event, sorted], (_, value) =>
    isObject(value) ? Object.fromEntries(Object.keys(value).sort().map(key => [key, value[key]])) : value)
}

async function readClaim(file) {
  if (!/\.json$/i.test(file.name)) throw new Error('Выберите файл с расширением .json.')
  if (file.size > 512 * 1024) throw new Error('Файл превышает 512 КБ. Нужна одна заявка без вложений.')
  let input
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(await file.arrayBuffer())
    input = JSON.parse(text)
  } catch {
    throw new Error('Не удалось прочитать JSON. Проверьте синтаксис и кодировку UTF-8.')
  }
  if (!isObject(input) || !isObject(input.policy) || !isObject(input.event) || !Array.isArray(input.evidence)) {
    throw new Error('Нужны объекты policy и event и массив evidence. Сверьте файл с образцом JSON.')
  }
  if (input.evidence.length > 256) throw new Error('В одной заявке допускается до 256 подтверждений.')
  if (input.evidence.some(item => !isObject(item) || typeof item.id !== 'string' ||
      !['U1', 'U2', 'U3'].includes(item.condition) || !['verified', 'unverified'].includes(item.status))) {
    throw new Error('Проверьте evidence. У каждого документа нужны id, условие U1–U3 и статус verified или unverified.')
  }
  // В формате обмена нет вложенных объектов внутри документа, события или договора.
  for (const record of [input.policy, input.event, ...input.evidence]) {
    if (Object.values(record).some(v => isObject(v) || (Array.isArray(v) && !v.every(s => typeof s === 'string')))) {
      throw new Error('Для полей заявки допустимы простые значения и списки строк. Сверьтесь с образцом.')
    }
  }
  return input
}

function run(input, fileName, source) {
  const receipt = createContract().submit(input)
  return { fileName, source, input, receipt, rule: receipt.log.at(-1).rule }
}

function renderReceipt(container, { receipt, rule, source }) {
  const box = element('div', null, 'trap-receipt')
  box.dataset.decision = receipt.decision
  const meta = element('div', null, 'row')
  meta.append(element('b', receipt.decision, 'eyebrow'), element('code', rule))
  const heading = rule === 'INPUT' ? 'Проверьте поля заявки' : headings[receipt.decision]
  box.append(meta, element('h3', heading), element('p', formatDates(receipt.reasons.join('. '))))
  if (source === 'own-copy' || source.startsWith('scenario-')) {
    const label = source === 'own-copy' ? 'Копия нашей ловушки' : 'Учебный сценарий № ' + source.slice(-2)
    box.append(element('p', label + '. Этот прогон не подтверждает обмен.', 'known-file'))
  }
  const balance = element('div', null, 'row')
  balance.append(element('span', 'Баланс кошелька'), element('b', money(0) + ' → ' + money(receipt.balanceKopecks)))
  box.append(balance)

  const log = element('details', null, 'trap-details')
  const toggle = element('summary', 'Журнал проверки')
  toggle.append(element('i'))
  log.append(toggle, element('p', receipt.history.join(' → '), 'history'))
  for (const [key, name] of Object.entries(names)) {
    const check = receipt.log.find(item => item.rule === key)
    log.append(element('b', key + ' · ' + name + ' · ' + statuses[check.result][1]))
    for (const item of receipt.log.filter(e => e.condition === key)) {
      log.append(element('p', item.evidenceIds.join(', ') + ' — ' + formatDates(item.reason)))
    }
  }
  const ids = receipt.log.find(item => item.rule === 'INDEPENDENCE').evidenceIds
  log.append(element('b', 'Независимых источников — ' + receipt.independentCount),
    element('p', ids.join(' · ') || 'Нет подходящих источников'),
    element('b', 'Зачислено ' + money(receipt.creditedKopecks)))
  if (receipt.missing.length) log.append(element('p', 'Не хватает данных · ' + receipt.missing.join(', ')))
  container.replaceChildren(box, log)
}

function table([own, other]) {
  const cell = value => value.replace(/\s+/gu, ' ').replace(/[&<>|\\[\]*_`]/gu, char => '&#' + char.charCodeAt(0) + ';')
  const line = (label, { rule, receipt }) => '| ' + [cell(label), receipt.decision, rule, cell(receipt.reasons.join('. ')),
    money(0) + ' → ' + money(receipt.balanceKopecks)].join(' | ') + ' |'
  const title = other.team ? 'Команда «' + other.team + '»' : 'Загруженный файл'
  return ['| Заявка | Решение | Правило | Основание | Баланс |', '|---|---|---|---|---:|',
    line('Наша · ' + own.fileName, own), line(title + ' · ' + other.fileName, other), ''].join('\n')
}

export function setupTraps(own, scenarios) {
  const known = new Map([[signature(own), 'own-copy']])
  for (const [id, input] of Object.entries(scenarios)) known.set(signature(input), 'scenario-' + id)
  const act = own.evidence.find(record => record.method === 'legal_act')
  $('#revoked-on').textContent = day(reference.acts[act.origin].revokedAt)
  $('#loss-on').textContent = day(own.event.date)
  $('#end-on').textContent = day(own.policy.end)
  $('#as-of').textContent = day(reference.asOf)
  let ours, incoming
  let revision = 0
  const picker = $('#trap-file')
  const drop = $('#dropzone')

  function checkOwn() {
    ours = run(own, $('#download-own').download, 'own')
    renderReceipt($('#own-result'), ours)
    $('#export-traps').disabled = false
  }

  function clear() {
    revision++
    incoming = null
    picker.value = ''
    $('#team').value = ''
    $('#file-name').textContent = ''
    $('#uploaded-result').replaceChildren()
    $('#upload-info').hidden = $('#file-error').hidden = $('.team-field').hidden = $('#export-table').hidden = true
    drop.classList.remove('compact')
  }

  async function upload(files) {
    const [file] = files
    if (!file) return
    const count = files.length
    clear()
    const current = revision
    try {
      if (count !== 1) throw new Error('Выберите одну заявку за раз.')
      const input = await readClaim(file)
      if (current !== revision) return
      const source = known.get(signature(input)) ?? 'upload'
      incoming = run(input, file.name, source)
      $('#file-name').textContent = file.name
      $('#upload-info').hidden = false
      drop.classList.add('compact')
      renderReceipt($('#uploaded-result'), incoming)
      const allowTable = source === 'upload' && incoming.rule !== 'INPUT'
      $('.team-field').hidden = $('#export-table').hidden = !allowTable
    } catch (error) {
      if (current !== revision) return
      clear()
      $('#file-error').textContent = error instanceof RangeError ? 'Слишком сложная структура JSON.' : error.message
      $('#file-error').hidden = false
    }
  }

  function results() {
    if (!incoming) return [ours]
    return [ours, { ...incoming, team: $('#team').value.trim() || null }]
  }

  picker.onchange = () => upload(picker.files)
  drop.ondragover = event => {
    event.preventDefault()
    drop.classList.add('dragging')
  }
  drop.ondragleave = () => drop.classList.remove('dragging')
  drop.ondrop = event => {
    event.preventDefault()
    drop.classList.remove('dragging')
    upload(event.dataTransfer.files)
  }
  $('#check-own').onclick = checkOwn
  $('#clear-file').onclick = clear
  $('#export-traps').onclick = () => download('pole55-traps', { asOf: reference.asOf, results: results() })
  $('#export-table').onclick = () => download('pole55-traps', table(results()), true)
  checkOwn()
}
