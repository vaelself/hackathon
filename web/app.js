import { openClaim, runSuite } from './session.js'

const $ = selector => document.querySelector(selector)
const $$ = selector => [...document.querySelectorAll(selector)]
const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 })
const money = kopecks => rubles.format(kopecks / 100)
const day = iso => iso.split('-').reverse().join('.')
const formatDates = text => text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, day)
const label = iso => new Date(iso).toLocaleDateString('ru-RU', { month: 'long', day: 'numeric', timeZone: 'UTC' })
const decisions = {
  PAY_ADVANCE: 'Аванс перечислен',
  NO_PAY: 'В выплате отказано',
  NOT_ENOUGH_DATA: 'Недостаточно данных',
  MANUAL_REVIEW: 'Нужна ручная проверка',
}
const names = { U1: 'Зона ЧС', U2: 'Страховое покрытие', U3: 'Ущерб на поле' }
const statuses = {
  confirmed: ['✓', 'Подтверждено'], negative: ['×', 'Не выполнено'],
  missing: ['…', 'Нет подтверждения'], conflict: ['!', 'Противоречие'], not_checked: ['–', 'Не проверено'],
}
const methods = {
  legal_act: 'Правовой акт', official_notice: 'Ведомственное сообщение',
  policy_register: 'Реестр полисов', satellite_assessment: 'Заключение по снимкам',
}
const scenarios = Object.fromEntries($$('#scenario option').map(el => [el.value, el.textContent]))
let inputs, card, imagery, expected, claim, report

function element(tag, content, className) {
  const el = document.createElement(tag)
  if (className) el.className = className
  if (content != null) el.textContent = content
  return el
}

async function load(path) {
  const response = await fetch(path)
  if (!response.ok) throw new Error('Не удалось открыть ' + path)
  return response.json()
}

function download(file, data) {
  const link = element('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }))
  link.download = file + '.json'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

// Снимки описывают район. Они не меняют заключения учебного эксперта по полю.
function splitImages() {
  const value = $('#split').valueAsNumber
  $('.raster').style.setProperty('--split', value + '%')
  $('#split').setAttribute('aria-valuetext', 'Июнь ' + value + '%, август ' + (100 - value) + '%')
  $('.date.left').hidden = value < 26
  $('.date.right').hidden = value > 74
}

function showYear(year) {
  const pair = imagery.scenes.filter(scene => scene.date.startsWith(year)).sort((a, b) => a.date.localeCompare(b.date))
  for (const [i, key] of ['june', 'aug'].entries()) {
    const scene = pair[i]
    const image = $('#' + key)
    const date = label(scene.date)
    image.alt = 'NDVI · ' + date + ' ' + year
    image.src = 'data/case24/ndvi/' + scene.date + '.png'
    $(i ? '.date.right' : '.date.left').textContent = date
    $('#' + key + '-label').textContent = 'Медиана · ' + date
    $('#' + key + '-value').textContent = scene.ndviMedian.toFixed(3).replace('.', ',')
  }
  const [x1, y1, x2, y2] = imagery.bbox
  const hectares = (x2 - x1) * (y2 - y1) / 10000
  $('#area').textContent = 'Участок наблюдения · ' + hectares.toLocaleString('ru-RU') + ' га'
  const cloud = scene => scene.windowCloudPercent.toLocaleString('ru-RU') + ' %'
  const values = [...new Set(pair.map(cloud))]
  $('#clouds').textContent = (values.length === 1 ? 'Облачность в обе даты · ' : 'Облачность на участке · ') + values.join(' / ')
  for (const button of $$('[data-year]')) button.setAttribute('aria-pressed', button.dataset.year === year)
  splitImages()
}

function evidenceDetail(record, entry) {
  const source = element('div', null, 'source')
  const type = card.evidence.find(e => e.url === record.url)?.type ?? methods[record.method] ?? record.method
  const territory = record.districts.includes('*') ? record.region + ' · все районы' : record.districts.join(', ')
  source.append(element('b', record.id + ' · ' + type),
    element('p', record.issuer + ' · ' + day(record.date)),
    element('p', territory + ' · ' + record.status),
    element('p', formatDates(entry.reason)))
  if (record.simulated) {
    source.append(element('small', 'Учебные данные · ' + record.url))
  } else if (/^https?:\/\//.test(record.url)) {
    const link = element('a', 'Первоисточник ↗')
    link.href = record.url
    link.target = '_blank'
    link.rel = 'noopener'
    source.append(link)
  }
  return source
}

function showConditions(request, receipt) {
  const { policy, event, evidence } = request
  const list = $('#conditions')
  list.replaceChildren()
  let count = 0
  for (const [key, name] of Object.entries(names)) {
    // При дозапросе в журнале есть несколько проверок одного условия.
    const check = receipt.log.findLast(row => row.rule === key)
    const [icon, status] = statuses[check.result]
    if (check.result === 'confirmed') count++
    const records = check.evidenceIds.map(id => evidence.find(e => e.id === id))
    const details = element('details')
    details.dataset.result = check.result
    const heading = element('summary')
    const flag = element('span', icon, 'flag')
    flag.setAttribute('aria-label', status)
    const text = element('span')
    const condition = element('b', name)
    condition.append(element('small', key))
    const act = records.find(r => r.method === 'legal_act')
    let description = status
    if (act) {
      const title = card.evidence.find(e => e.url === act.url)?.type.split(',')[0] ?? 'Учебный акт'
      description = title + ' · ' + (act.simulated ? act.districts.join(', ') : label(act.date))
    } else if (key === 'U2') {
      description = 'Полис до ' + label(policy.end) + ' · событие ' + label(event.date)
    } else if (key === 'U3') {
      const field = receipt.log.findLast(row => row.rule === 'EVIDENCE' && row.condition === key)
      description = field?.reason ?? status
    }
    text.append(condition, element('span', description))
    heading.append(flag, text, element('i'))
    const body = element('div', null, 'evidence')
    body.append(element('b', status))
    if (key === 'U1' && act) {
      const context = card.evidence.find(e => e.url === act.url)?.verified_fact
      body.append(element('p', context ?? 'Для этого примера границы зоны ЧС заданы учебным актом.'))
    } else if (key === 'U2') {
      body.append(element('p', policy.id + ' · программа ' + policy.program + ' · ' + policy.risks.join(', ')),
        element('p', 'Срок действия с ' + day(policy.start) + ' по ' + day(policy.end) + '. ' + event.dateBasis))
    } else if (key === 'U3') {
      body.append(element('p', 'Поле ' + policy.fieldId + ' · ' + policy.areaHa + ' га. Заключение по полю задано для демонстрации.'))
    }
    for (const record of records) {
      const entry = receipt.log.findLast(e => e.rule === 'EVIDENCE' && e.evidenceIds.includes(record.id))
      body.append(evidenceDetail(record, entry))
    }
    details.append(heading, body)
    list.append(details)
  }
  $('#confirmed').textContent = count + ' из ' + Object.keys(names).length
  $('#sources').textContent = receipt.independentCount + ' при минимуме 2 →'
}

function showClaim() {
  const { request, receipt } = claim.current
  const { policy, event } = request
  $('#region').textContent = [policy.region, event.risk, event.date.slice(0, 4)].join('   /   ')
  $('#district').textContent = policy.district
  $('#policy-summary').textContent = [policy.crop, policy.areaHa + ' га', 'Полис на ' + money(policy.sumKopecks)].join(' · ')
  $('#simulation').textContent = request.evidence.some(e => e.condition === 'U1' && e.simulated)
    ? 'Акт, полис и заключение учебные' : 'Полис, дата ущерба и заключение учебные'
  showConditions(request, receipt)
  $('.result').dataset.decision = receipt.decision
  $('#decision').textContent = receipt.decision
  $('#share').textContent = 'Аванс по полису ' + Math.round(policy.advanceShare * 100) + ' %'
  $('#title').textContent = receipt.duplicate ? 'Заявка уже обработана' : decisions[receipt.decision]
  $('#reason').textContent = formatDates(receipt.duplicate ? receipt.log.at(-1).reason : receipt.reasons.join('. '))
  $('#balance').textContent = money(receipt.balanceKopecks)
  $('#credit').textContent = 'Зачислено сейчас · ' + money(receipt.creditedKopecks)
  $('#action').textContent = claim.canConfirm ? 'Получить ответ эксперта'
    : receipt.creditedKopecks > 0 ? 'Повторить запрос' : 'Открыть журнал'
}

function logRow(key, title, detail) {
  const row = element('div', null, 'entry')
  const info = element('div')
  info.append(element('b', title), element('p', formatDates(detail)))
  row.append(element('span', key), info)
  return row
}

function showJournal() {
  const { receipt } = claim.current
  const trail = $('#trail')
  trail.replaceChildren()
  for (const state of receipt.history) {
    if (trail.childElementCount) trail.append(' → ')
    trail.append(element('span', state))
  }
  const steps = $('#steps')
  steps.replaceChildren()
  claim.steps.forEach(({ receipt, entries, before, request }, index) => {
    const block = element('article')
    const rule = entries.at(-1).rule
    block.append(element('h3', 'Запрос ' + (index + 1) + ' · ' + rule))
    for (const [key, name] of Object.entries(names)) {
      const check = entries.find(row => row.rule === key)
      if (!check) continue
      const details = entries.filter(e => e.rule === 'EVIDENCE' && e.condition === key).map(row => {
        const record = request.evidence.find(e => e.id === row.evidenceIds[0])
        return record.id + ' · ' + record.status + ' — ' + row.reason
      })
      block.append(logRow(key + ' · ' + name, statuses[check.result][1], details.join('\n')))
    }
    const sources = entries.find(e => e.rule === 'INDEPENDENCE')
    if (sources) block.append(logRow('Независимые источники', receipt.independentCount + ' при минимуме 2',
      sources.evidenceIds.join(' · ') + ' (с учётом учебных данных)'))
    const reasons = receipt.duplicate ? entries.at(-1).reason : receipt.reasons.join('. ')
    const missing = receipt.missing.length ? ' · Не хватает ' + receipt.missing.join(', ') : ''
    block.append(logRow('Решение', receipt.decision + ' → ' + receipt.state, reasons + missing))
    block.append(logRow('Кошелёк', money(before) + ' → ' + money(receipt.balanceKopecks),
      'Одобрено ' + money(receipt.amountKopecks) + ' · Зачислено сейчас ' + money(receipt.creditedKopecks)))
    steps.append(block)
  })
}

function showSuite() {
  report = runSuite(inputs, expected)
  const passed = report.filter(row => row.passed).length
  $('#total').textContent = passed + ' из ' + report.length
  $('#total').classList.toggle('failed', passed !== report.length)
  const rows = $('#results')
  rows.replaceChildren()
  for (const { id, expected, actual, passed } of report) {
    const row = element('tr')
    const name = element('th')
    const open = element('button', scenarios[id], 'text-link')
    open.addEventListener('click', () => start(id))
    name.append(open)
    const target = element('td', expected.decision)
    target.append(element('small', money(expected.amountKopecks)))
    const decision = element('td', actual.decision)
    decision.append(element('small', formatDates(actual.reasons.join('. '))))
    const balance = element('td', money(0) + ' → ' + money(actual.balanceKopecks))
    const result = element('td', passed ? '✓ Верно' : 'Ошибка', passed ? 'ok' : 'failed')
    row.append(name, target, decision, balance, result)
    rows.append(row)
  }
}

function show(page) {
  if (page === 'journal') showJournal()
  if (page === 'suite') showSuite()
  for (const b of $$('[data-page]')) {
    b.setAttribute('aria-pressed', b.dataset.page === page)
    $('#' + b.dataset.page).hidden = b.dataset.page !== page
  }
  $('#picker').hidden = page === 'suite'
  window.scrollTo(0, 0)
}

function start(id) {
  $('#scenario').value = id
  claim = openClaim(inputs[id])
  showClaim()
  show('claim')
}

async function init() {
  const files = Object.keys(scenarios).map(async id => [id, await load('data/scenarios/' + id + '.json')])
  const [pairs, eventCard, scenes, targets] = await Promise.all([
    Promise.all(files), load('data/case24/event.json'), load('data/sentinel/scenes.json'), load('tests/expected.json'),
  ])
  inputs = Object.fromEntries(pairs)
  card = eventCard
  imagery = scenes
  expected = targets
  for (const button of $$('[data-page]')) button.onclick = () => show(button.dataset.page)
  for (const button of $$('[data-year]')) button.onclick = () => showYear(button.dataset.year)
  $('#scenario').onchange = e => start(e.target.value)
  $('#split').oninput = splitImages
  $('#chart-open').onclick = () => $('#chart').showModal()
  $('#back').onclick = () => show('claim')
  $('#sources').onclick = () => show('journal')
  $('#action').onclick = () => {
    if (claim.canConfirm) claim.confirmField()
    else if (claim.current.receipt.creditedKopecks > 0) claim.repeat()
    else return show('journal')
    showClaim()
  }
  $('#run').onclick = showSuite
  $('#download-log').onclick = () => download('pole55-' + $('#scenario').value, claim.steps)
  $('#download-suite').onclick = () => download('pole55-scenarios', report)
  showYear(card.hazard_start_district.slice(0, 4))
  start('04')
  $('#loading').hidden = true
  $('main').hidden = false
}

init().catch(error => {
  $('#loading').textContent = 'Не удалось запустить проверку. Проверьте файлы проекта и обновите страницу. ' + error.message
})
