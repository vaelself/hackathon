// Раздел «Проверка заявки»: страховщик вводит настоящую заявку, сервис собирает из неё вход контракта и принимает
// решение по тем же 14 правилам. Погода у поля загружается из архива Open-Meteo. Заявки сохраняются через API:
// на сервере в SQLite, в автономном файле в памяти вкладки.
import { h, fill, money, number, date } from './dom.js'
import { decisions, rules } from './labels.js'
import { emptyForm, exampleForm } from './check-form.js'
import { fetchArchive, analyze } from './openmeteo.js'

const conditionNames = {
  U1: 'Режим ЧС введён, хозяйство в зоне акта',
  U2: 'Полис действует и покрывает риск',
  U3: 'Ущерб этому полю подтверждён',
}
const methods = [
  ['commission_act', 'Акт комиссии'], ['field_survey', 'Обследование поля'], ['insurer_monitoring', 'Мониторинг страховщика'],
  ['satellite_assessment', 'Спутниковая оценка специалиста'],
]
const documentResults = {
  accepted: 'принят', unverified: 'не проверен', excluded: 'исключён', notice: 'учтён как сообщение', outside_zone: 'вне зоны ЧС',
  outside_period: 'вне срока режима', not_covered: 'не покрывает событие', no_damage: 'ущерб не найден',
}
const levels = [['regional', 'Региональный'], ['interregional', 'Межрегиональный'], ['federal', 'Федеральный'],
  ['municipal', 'Муниципальный'], ['intermunicipal', 'Межмуниципальный'], ['local', 'Локальный']]

// Пакет заявок: CSV с разделителем «;» и строкой заголовков из ключей формы или JSON-массив форм.
const truthy = value => ['1', 'true', 'да', 'yes'].includes(String(value).trim().toLowerCase())
const booleans = ['program', 'policyVerified', 'actVerified', 'surveyVerified']
function parseBatch(text) {
  const trimmed = text.trim()
  if (trimmed.startsWith('[')) return JSON.parse(trimmed).map(row => ({ ...emptyForm, ...row }))
  const lines = trimmed.split(/\r?\n/).filter(line => line.trim())
  const split = line => line.split(';').map(cell => cell.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"'))
  const head = split(lines[0])
  return lines.slice(1).map(line => {
    const cells = split(line)
    const row = { ...emptyForm }
    head.forEach((key, i) => { if (key in emptyForm) row[key] = booleans.includes(key) ? truthy(cells[i]) : (cells[i] ?? '') })
    return row
  })
}
const csvCell = value => /[;"\n]/.test(String(value)) ? '"' + String(value).replace(/"/g, '""') + '"' : String(value)
const csv = rows => '\ufeff' + rows.map(row => row.map(csvCell).join(';')).join('\r\n')
function download(name, text, type) {
  const link = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name })
  document.body.append(link); link.click(); link.remove()
}

export function checkView(client) {
  const form = { ...emptyForm }
  const inputs = {}
  let weather = null
  let registry = []
  let currentId = null
  let currentHistory = []
  const registrySelect = h('select', { 'aria-label': 'Акт из реестра pravo.gov.ru' })
  const registryNote = h('p', { class: 'fine ck-wide' })
  function renderRegistry() {
    const region = String(form.region ?? '').trim().toLowerCase()
    const rows = region ? registry.filter(row => row.region.toLowerCase() === region) : registry
    fill(registrySelect, h('option', { value: '' }, rows.length ? 'Выберите акт, ' + rows.length + ' в реестре' : 'Для этого региона актов в реестре нет'),
      rows.map(row => h('option', { value: row.pub }, row.region + ' · № ' + row.number + ' от ' + date(row.date, { year: true }))))
  }
  registrySelect.addEventListener('change', () => {
    const row = registry.find(item => item.pub === registrySelect.value)
    if (!row) return
    Object.assign(form, {
      region: form.region || row.region, actNumber: row.number, actPub: row.pub, actDate: row.date, actSigner: row.issuer || 'Высшее должностное лицо: ' + row.region,
      actLevel: row.level, actZone: 'all', actRevokedAt: row.revokedAt ?? '', actVerified: true,
    })
    sync()
    registryNote.textContent = row.name + '. ' + (row.revokedAt
      ? 'Отмена найдена в реестре: № ' + row.revokedNumber + ' от ' + date(row.revokedAt, { year: true }) + '. Сверьте её с публикацией.'
      : 'Акт об отмене в реестре не найден. Если режим отменён, укажите дату отмены.') + ' Зона ЧС по умолчанию вся область, уточните по тексту акта.'
  })

  function bind(key, node) {
    inputs[key] = node
    const read = () => { form[key] = node.type === 'checkbox' ? node.checked : node.value }
    node.addEventListener('input', read)
    node.addEventListener('change', read)
    return node
  }
  const field = (label, key, attrs = {}) => h('label', { class: 'ck-field' + (attrs.wide ? ' is-wide' : '') },
    h('span', {}, label), bind(key, h('input', { type: attrs.type ?? 'text', ...(attrs.placeholder ? { placeholder: attrs.placeholder } : {}),
      ...(attrs.step ? { step: attrs.step } : {}), ...(attrs.inputmode ? { inputmode: attrs.inputmode } : {}) })))
  const tick = (label, key) => h('label', { class: 'ck-tick' }, bind(key, h('input', { type: 'checkbox' })), h('span', {}, label))
  const choose = (label, key, options) => h('label', { class: 'ck-field' }, h('span', {}, label),
    bind(key, h('select', {}, options.map(([value, title]) => h('option', { value }, title)))))

  function sync() {
    for (const [key, node] of Object.entries(inputs)) {
      if (node.type === 'checkbox') node.checked = Boolean(form[key])
      else node.value = form[key] ?? ''
    }
  }

  const groups = h('div', { class: 'ck-groups' },
    h('fieldset', { class: 'ck-group' }, h('legend', {}, 'Хозяйство и поле'),
      field('Регион', 'region', { placeholder: 'Омская область' }), field('Район', 'district', { placeholder: 'Оконешниковский район' }),
      field('Культура', 'crop', { placeholder: 'Яровая пшеница' }), field('Площадь поля, га', 'areaHa', { inputmode: 'decimal' }),
      field('Широта центра поля', 'lat', { inputmode: 'decimal', placeholder: '54.7666' }), field('Долгота центра поля', 'lon', { inputmode: 'decimal', placeholder: '75.1815' }),
      field('Номер поля', 'fieldId', { placeholder: 'кадастровый или внутренний' })),
    h('fieldset', { class: 'ck-group' }, h('legend', {}, 'Полис'),
      field('Номер полиса', 'policyId'), field('Страховщик', 'insurer'),
      field('Оформлен', 'issuedAt', { type: 'date' }), field('Действует с', 'start', { type: 'date' }), field('Действует по', 'end', { type: 'date' }),
      field('Страховая сумма, ₽', 'sumRub', { inputmode: 'decimal' }), field('Риск', 'risk'),
      tick('Программа на случай ЧС', 'program'), tick('Полис сверен с реестром страховщика', 'policyVerified')),
    h('fieldset', { class: 'ck-group' }, h('legend', {}, 'Событие и уведомление'),
      field('Дата гибели посевов', 'eventDate', { type: 'date' }), field('Хозяйство узнало о событии', 'knownAt', { type: 'date' }),
      field('Письменное уведомление страховщику', 'reportedAt', { type: 'date' })),
    h('fieldset', { class: 'ck-group' }, h('legend', {}, 'Акт о режиме ЧС'),
      h('label', { class: 'ck-field is-wide' }, h('span', {}, 'Акт из реестра pravo.gov.ru'), registrySelect), registryNote,
      field('Номер распоряжения', 'actNumber', { placeholder: '108-р' }), field('Номер опубликования на pravo.gov.ru', 'actPub', { placeholder: '5500202608040002' }),
      field('Дата акта', 'actDate', { type: 'date' }), field('Кто подписал', 'actSigner'),
      choose('Уровень режима', 'actLevel', levels), choose('Зона ЧС', 'actZone', [['all', 'Вся территория региона'], ['list', 'Перечисленные районы']]),
      field('Районы в зоне через запятую', 'actDistricts', { wide: true }), field('Режим отменён', 'actRevokedAt', { type: 'date' }),
      field('Явление наблюдается с', 'actFrom', { type: 'date' }), tick('Акт сверен с официальной публикацией', 'actVerified')),
    h('fieldset', { class: 'ck-group' }, h('legend', {}, 'Обследование поля'),
      choose('Результат', 'surveyState', [['none', 'Обследования ещё не было'], ['damage', 'Гибель посевов подтверждена'], ['no_damage', 'Ущерб не найден']]),
      field('Дата акта обследования', 'surveyDate', { type: 'date' }), field('Кто обследовал', 'surveyBy'),
      choose('Способ', 'surveyMethod', methods), tick('Акт обследования проверен страховщиком', 'surveyVerified'),
      choose('Нужно независимых источников', 'threshold', [['3', 'Три: аванс после выезда эксперта'], ['2', 'Два: условие кейса']])))

  const result = h('div', { class: 'ck-result', 'aria-live': 'polite' })
  const batchOut = h('div', { class: 'ck-batch-out', 'aria-live': 'polite' })
  let batchRows = []
  async function runBatch(text) {
    let forms
    try { forms = parseBatch(text) } catch (error) { fill(batchOut, h('p', { class: 'ck-warn' }, 'Файл не прочитан: ' + error.message)); return }
    if (!forms.length) { fill(batchOut, h('p', { class: 'ck-warn' }, 'В файле нет заявок.')); return }
    batchRows = []
    for (const item of forms) {
      try {
        const out = await client.post('/api/assessments/evaluate', { form: item })
        batchRows.push({ form: item, out })
      } catch (error) {
        batchRows.push({ form: item, error: error.message })
      }
    }
    const counts = {}
    for (const row of batchRows) { const key = row.error ? 'ошибка' : decisions[row.out.decision].short; counts[key] = (counts[key] ?? 0) + 1 }
    const total = batchRows.reduce((sum, row) => sum + (row.out?.amountKopecks ?? 0), 0)
    fill(batchOut,
      h('p', {}, 'Проверено заявок: ' + batchRows.length + '. ' + Object.entries(counts).map(([key, n]) => key + ': ' + n).join(', ') + '. Авансы к выплате: ' + money(total) + '.'),
      h('div', { class: 'dv-scroll' }, h('table', { class: 'ck-table' },
        h('thead', {}, h('tr', {}, ['Полис', 'Район', 'Решение', 'Правило', 'Аванс', 'Основание'].map(title => h('th', {}, title)))),
        h('tbody', {}, batchRows.map(row => h('tr', {},
          h('td', {}, row.form.policyId || '—'), h('td', {}, row.form.district || '—'),
          h('td', {}, row.error ? 'Ошибка' : decisions[row.out.decision].short), h('td', {}, row.error ? '—' : row.out.rule),
          h('td', {}, row.error ? '—' : money(row.out.amountKopecks)), h('td', {}, row.error ?? row.out.reasons.join('; '))))))),
      h('div', { class: 'row ck-actions' },
        h('button', { type: 'button', class: 'btn btn-quiet', onclick() {
          download('pole55-paket-resheniya.csv', csv([['Полис', 'Регион', 'Район', 'Дата события', 'Решение', 'Правило', 'Аванс, ₽', 'Основание'],
            ...batchRows.map(row => [row.form.policyId, row.form.region, row.form.district, row.form.eventDate, row.error ? 'ERROR' : row.out.decision,
              row.error ? '' : row.out.rule, row.error ? '' : (row.out.amountKopecks / 100).toFixed(2).replace('.', ','), row.error ?? row.out.reasons.join('; ')])]), 'text/csv')
        } }, 'Скачать решения CSV'),
        h('button', { type: 'button', class: 'btn btn-quiet', async onclick(event) {
          const button = event.currentTarget; button.disabled = true
          let saved = 0
          for (const row of batchRows.filter(item => !item.error)) {
            try { await client.post('/api/assessments', { form: row.form }); saved++ } catch { /* заявка с ошибкой пропускается */ }
          }
          await renderSaved(); button.textContent = 'Сохранено: ' + saved
        } }, 'Сохранить все')))
  }
  const batchFile = h('input', { type: 'file', accept: '.csv,.json,text/csv,application/json', 'aria-label': 'Файл с заявками' })
  batchFile.addEventListener('change', async () => { const file = batchFile.files[0]; if (file) await runBatch(await file.text()); batchFile.value = '' })
  const weatherBox = h('div', { class: 'ck-weather', 'aria-live': 'polite' })
  const savedList = h('ol', { class: 'ck-saved' })
  const status = h('p', { class: 'fine ck-status' })
  const savedNote = h('p', { class: 'fine' })

  async function decide({ keep = false } = {}) {
    let out
    const path = !keep ? '/api/assessments/evaluate' : currentId ? '/api/assessments/' + currentId : '/api/assessments'
    try {
      out = await client.post(path, keep ? { form, weather } : { form })
      if (out.id) { currentId = out.id; currentHistory = out.history ?? [] }
    } catch (error) {
      fill(result, h('div', { class: 'ck-verdict tone-wait' }, h('b', {}, 'Заявку не удалось проверить'), h('p', {}, error.message)))
      return null
    }
    const label = decisions[out.decision]
    const rule = out.rule
    const ruleTitle = rules.find(([code]) => code === rule)?.[1] ?? rule
    const need = out.required
    fill(result,
      h('div', { class: 'ck-verdict tone-' + label.tone },
        h('span', { class: 'ck-code' }, out.decision + ' · ' + rule),
        h('b', {}, label.title + (out.amountKopecks ? ', ' + money(out.amountKopecks) : '')),
        h('p', {}, ruleTitle)),
      h('ul', { class: 'ck-conditions' }, Object.entries(conditionNames).map(([code, name]) => {
        const ok = out.evidenceByCondition[code].length > 0
        return h('li', { class: ok ? 'is-ok' : 'is-gap' }, h('span', { class: 'ck-mark' }, ok ? '✓' : '·'), h('span', {}, code + '. ' + name))
      })),
      h('p', {}, 'Независимых источников: ' + out.independentCount + ' из ' + need + '.'),
      currentId ? h('p', { class: 'fine' }, 'Заявка ' + currentId + (currentHistory.length > 1 ? '. История решений: ' +
        currentHistory.map(step => new Date(step.at).toLocaleDateString('ru-RU') + ' ' + (decisions[step.decision]?.short ?? step.decision)).join(' → ') : '') + '.') : '',
      out.notice ? h('p', { class: out.notice.late ? 'ck-warn' : '' }, 'Срок письменного уведомления по п. 8.6.3.1: ' + date(out.notice.deadline, { year: true }) +
        (out.notice.late ? '. Уведомление подано позже срока.' : '.')) : '',
      h('h3', {}, 'Проверка документов'),
      h('ul', { class: 'ck-docs' }, out.documents.map(doc => h('li', { class: doc.result === 'accepted' ? 'is-ok' : 'is-gap' },
        h('b', {}, doc.id + ' · ' + doc.condition + ' · ' + (documentResults[doc.result] ?? doc.result)), doc.reason ? h('span', {}, '. ' + doc.reason) : ''))),
      out.reasons.length ? h('div', {}, h('h3', {}, 'Основание'), h('ul', {}, out.reasons.map(reason => h('li', {}, reason)))) : '',
      out.missing.length ? h('div', {}, h('h3', {}, 'Чего не хватает'), h('ul', {}, out.missing.map(item => h('li', {}, String(item))))) : '',
      weather?.signal === false && out.decision === 'PAY_ADVANCE'
        ? h('p', { class: 'ck-warn' }, 'Погода у поля не показывает засухи в окне перед датой гибели посевов. Перед выплатой сверьте дату и причину ущерба с актом обследования.') : '')
    return { input: out.input, out }
  }

  async function loadWeather() {
    const lat = Number(String(form.lat).replace(',', '.')), lon = Number(String(form.lon).replace(',', '.'))
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180 || !form.eventDate) {
      fill(weatherBox, h('p', { class: 'ck-warn' }, 'Укажите широту, долготу центра поля и дату гибели посевов.'))
      return
    }
    fill(weatherBox, h('p', { class: 'fine' }, 'Загружаем суточный архив Open-Meteo с 1991 года…'))
    try {
      const body = await fetchArchive(lat, lon, form.eventDate)
      weather = analyze(body.daily, form.eventDate)
      if (!weather) throw new Error('В архиве мало данных для сравнения с прошлыми годами')
      const w = weather
      fill(weatherBox,
        h('div', { class: 'ck-verdict ' + (w.signal ? 'tone-pay' : 'tone-review') },
          h('b', {}, w.signal ? 'Погода подтверждает засуху у поля' : 'Погода не показывает засухи у поля'),
          h('p', {}, 'Окно ' + date(w.from) + ' – ' + date(w.to, { year: true }) + ', ' + w.days + ' дней.')),
        h('dl', { class: 'ck-numbers' },
          h('div', {}, h('dt', {}, 'Осадки'), h('dd', {}, number(w.rain, 1) + ' мм')),
          h('div', {}, h('dt', {}, 'Средние осадки за ' + (w.years - 1) + ' лет'), h('dd', {}, number(w.normRain, 1) + ' мм')),
          h('div', {}, h('dt', {}, 'Доля от средних'), h('dd', {}, w.share === null ? 'нет данных' : Math.round(w.share * 100) + ' %')),
          h('div', {}, h('dt', {}, 'Водный баланс, осадки минус испарение'), h('dd', {}, number(w.balance, 1) + ' мм')),
          h('div', {}, h('dt', {}, 'Место по сухости'), h('dd', {}, w.rank + ' из ' + w.years))),
        h('p', { class: 'fine' }, h('a', { href: 'https://www.openstreetmap.org/?mlat=' + lat + '&mlon=' + lon + '#map=13/' + lat + '/' + lon, target: '_blank', rel: 'noopener' }, 'Точка поля на карте'), '. Источник: архив Open-Meteo, реанализ ERA5, точка ' + lat + ', ' + lon + '. Признак засухи: осадки не больше 70 % от средних или водный баланс среди 10 % самых сухих лет с ' + w.firstYear + ' года.'))
    } catch (error) {
      weather = null
      fill(weatherBox, h('p', { class: 'ck-warn' }, 'Не удалось загрузить погоду: ' + error.message + '. Проверьте подключение к интернету и повторите.'))
    }
  }

  async function renderSaved() {
    let list = []
    try { list = await client.get('/api/assessments') } catch { /* список недоступен, раздел работает без него */ }
    fill(savedList, list.length ? list.map(item => h('li', {},
      h('button', { type: 'button', class: 'btn btn-quiet', onclick() {
        Object.assign(form, emptyForm, item.form); currentId = item.id; currentHistory = item.history ?? []; weather = item.weather ?? null
        sync(); decide(); status.textContent = 'Открыта заявка ' + item.id + '. «Сохранить» запишет новую версию с пересчётом решения.'
      } },
        item.id + ' · ' + item.policy_id + ' · ' + item.district + ' · ' + (decisions[item.decision]?.short ?? item.decision)),
      h('span', { class: 'fine' }, ' ' + new Date(item.saved_at).toLocaleString('ru-RU')))) : h('li', { class: 'fine' }, 'Сохранённых заявок пока нет.'))
    savedNote.textContent = client.mode() === 'http'
      ? 'Заявки хранятся в базе SQLite на сервере.'
      : 'Автономный режим: заявки хранятся в этой вкладке до перезагрузки. Чтобы сохранить файл, нажмите «Скачать JSON».'
  }

  const actions = h('div', { class: 'row ck-actions' },
    h('button', { type: 'button', class: 'btn btn-primary', onclick: decide }, 'Принять решение'),
    h('button', { type: 'button', class: 'btn btn-quiet', onclick: loadWeather }, 'Проверить погоду у поля'),
    h('button', { type: 'button', class: 'btn btn-quiet', async onclick() {
      const done = await decide({ keep: true }); if (!done) return
      await renderSaved(); status.textContent = (done.out.history?.length > 1 ? 'Заявка ' + done.out.id + ' обновлена, решение пересчитано.' : 'Заявка сохранена под номером ' + done.out.id + '.')
    } }, 'Сохранить'),
    h('button', { type: 'button', class: 'btn btn-quiet', async onclick() {
      const done = await decide(); if (!done) return
      const blob = new Blob([JSON.stringify({ ...done.input, decision: done.out, weather }, null, 2)], { type: 'application/json' })
      const link = h('a', { href: URL.createObjectURL(blob), download: 'zayavka-' + (form.policyId || 'pole55') + '.json' })
      document.body.append(link); link.click(); link.remove()
    } }, 'Скачать JSON'))

  const node = h('section', { class: 'ck' },
    h('div', { class: 'card' },
      h('div', { class: 'card-head' },
        h('div', {}, h('h2', {}, 'Проверка заявки'),
          h('p', { class: 'lead' }, 'Введите данные поля, полиса, акта о ЧС и обследования. Контракт примет решение по тем же 14 правилам, что и в демо. Погода у поля загружается из открытого архива Open-Meteo.')),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn btn-quiet', onclick() { Object.assign(form, exampleForm); currentId = null; sync(); fill(result); fill(weatherBox); weather = null; status.textContent = '' } }, 'Заполнить примером'),
          h('button', { type: 'button', class: 'btn btn-quiet', onclick() { Object.assign(form, emptyForm); currentId = null; sync(); fill(result); fill(weatherBox); weather = null; status.textContent = '' } }, 'Новая заявка'))),
      groups, actions, status),
    h('div', { class: 'ck-side' },
      h('div', { class: 'card' }, h('h2', {}, 'Решение контракта'), result),
      h('div', { class: 'card' }, h('h2', {}, 'Погода у поля'), weatherBox),
      h('div', { class: 'card' }, h('h2', {}, 'Сохранённые заявки'), savedNote, savedList)),
    h('div', { class: 'card ck-batch' },
      h('h2', {}, 'Пакетная проверка'),
      h('p', { class: 'lead' }, 'После введения режима ЧС страховщику приходят десятки заявок. Загрузите их одним файлом: CSV с разделителем «;» и строкой заголовков из ключей формы или JSON-массив форм. Контракт примет решение по каждой.'),
      h('div', { class: 'row' },
        h('label', { class: 'btn btn-primary ck-file' }, 'Загрузить файл', batchFile),
        h('button', { type: 'button', class: 'btn btn-quiet', onclick() {
          const keys = Object.keys(emptyForm)
          const other = { ...exampleForm, policyId: 'DEMO-55-002', fieldId: 'DEMO-FIELD-02', end: '2026-06-30' }
          const third = { ...exampleForm, policyId: 'DEMO-55-003', fieldId: 'DEMO-FIELD-03', surveyState: 'none', surveyDate: '' }
          download('pole55-shablon-zayavok.csv', csv([keys, ...[exampleForm, other, third].map(row => keys.map(key => booleans.includes(key) ? (row[key] ? 'да' : 'нет') : row[key]))]), 'text/csv')
        } }, 'Скачать шаблон CSV')),
      batchOut))

  sync()
  async function show() {
    renderSaved()
    if (registry.length) return
    try { registry = await client.get('/api/registry/emergency'); renderRegistry() } catch { /* реестр недоступен, акт вводится вручную */ }
  }
  inputs.region.addEventListener('change', renderRegistry)
  return { node, show }
}
