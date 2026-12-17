import { h, fill, plural } from './dom.js'
import { rules, walletRules, conditions, decisions } from './labels.js'

// Раздел «Правила»: пункты НСА и проверки, которые их исполняют, порядок правил контракта,
// продукты и архитектура со связями таблиц. Содержимое приходит из сервиса и из labels.js.

const day = iso => iso.split('-').reverse().join('.')
const short = system => system.split(',')[0]

function icon(kind) {
  const svg = h('svg', { class: 'rl-icon', viewBox: '0 0 16 16', 'aria-hidden': 'true' })
  if (kind === 'built') svg.append(h('path', { d: 'M3 8.6l3.2 3.1L13 4.6' }))
  else if (kind === 'key') svg.append(h('circle', { cx: 5.4, cy: 8, r: 2.6 }), h('path', { d: 'M8 8h6M12 8v2.6' }))
  else svg.append(h('circle', { cx: 8, cy: 8, r: 5.2, 'stroke-dasharray': '2.4 2.2' }))
  return svg
}

const arrow = () => h('span', { class: 'rl-arrow', 'aria-hidden': 'true' },
  h('svg', { viewBox: '0 0 30 16' }, h('path', { d: 'M3 8h24M8 3L3 8l5 5M22 3l5 5-5 5' })))

function decisionTag(code) {
  const meta = decisions[code]
  return h('span', { class: 'tag tone-' + (meta?.tone ?? 'mute'), title: meta?.title ?? code }, meta?.short ?? code)
}

// Для каждой проверки собирает пункты НСА, которые она исполняет.
function clausesByCheck(nsa) {
  const map = {}
  for (const item of nsa) for (const code of item.checks) (map[code] ??= []).push(item.clause)
  return map
}

function nsaCard(nsa, card) {
  const scan = card.evidence.find(record => record.issuer.includes('агростраховщиков'))
  const auto = nsa.filter(item => item.checks.length).length
  const params = item => Object.entries(item.params ?? {}).map(([key, value]) => key === 'workingDays'
    ? 'Параметр: ' + value + ' ' + plural(value, ['рабочий день', 'рабочих дня', 'рабочих дней'])
    : 'Параметр ' + key + ': ' + value)
  const check = code => {
    const condition = conditions[code]
    const rule = rules.find(([id]) => id === code)
    return h('li', { class: 'rl-check' },
      h('span', { class: 'mono' }, code),
      h('span', {}, condition ? 'условие «' + condition.name + '»' : rule ? rule[1] : walletRules[code] ?? 'нет подписи'),
      rule ? decisionTag(rule[2]) : null)
  }
  const heads = ['Пункт', 'Суть пункта', 'Способ исполнения', 'Проверки контракта']
  const cell = (index, ...children) => h('td', { 'data-label': heads[index] }, children)
  return h('section', { class: 'card rl-card' },
    h('h1', {}, 'Правила НСА, переведённые в проверки'),
    h('p', { class: 'lead' }, 'Из ' + nsa.length + ' ' + plural(nsa.length, ['пункта', 'пунктов', 'пунктов']) + ' правил ' + auto + ' ' +
      plural(auto, ['исполняется', 'исполняются', 'исполняются']) + ' проверками контракта, ещё ' + (nsa.length - auto) + ' исполняет человек на выезде. ' +
      'Суть каждого пункта пересказана. Точный текст приведён в скане правил на указанной странице.'),
    scan ? h('p', { class: 'fine' }, 'Источник: ', h('a', { href: scan.url, target: '_blank', rel: 'noopener' },
      scan.issuer + '. ' + scan.type.replace(/, пп\..*$/, '') + ' от ' + day(scan.date))) : null,
    h('div', { class: 'rl-scroll' }, h('table', { class: 'rl-table' },
      h('thead', {}, h('tr', {}, heads.map(name => h('th', { scope: 'col' }, name)))),
      h('tbody', {}, nsa.map(item => h('tr', {},
        cell(0, h('strong', { class: 'rl-clause' }, 'п. ' + item.clause), h('span', { class: 'fine' }, 'страница ' + item.page + ' скана')),
        cell(1, h('p', {}, item.gist), h('p', { class: 'fine' }, 'Пересказ. Точный текст приведён в скане правил, страница ' + item.page)),
        cell(2, h('p', {}, item.how), params(item).map(text => h('p', { class: 'fine' }, text))),
        cell(3, item.checks.length
          ? h('ul', { class: 'rl-checks' }, item.checks.map(check))
          : h('span', { class: 'tag tone-mute' }, 'вне автоматики, проверяет эксперт'))))))))
}

// Решения в дательном падеже для фразы «к выплате ведёт 1, к отказу 3».
const leadsTo = { PAY_ADVANCE: 'к выплате', NO_PAY: 'к отказу', NOT_ENOUGH_DATA: 'к ожиданию данных', MANUAL_REVIEW: 'к эксперту' }

function ladderCard(nsa) {
  const clauses = clausesByCheck(nsa)
  const count = code => rules.filter(([, , decision]) => decision === code).length
  const [[firstTo, firstCount], ...rest] = Object.entries(decisions).map(([code, meta]) => [leadsTo[code] ?? meta.short.toLowerCase(), count(code)])
  return h('section', { class: 'card rl-card' },
    h('h2', {}, 'Порядок правил контракта'),
    h('p', { class: 'lead' }, 'Правила проверяются по очереди, и первое сработавшее определяет решение. Из ' + rules.length + ' правил ' +
      firstTo + ' ' + plural(firstCount, ['ведёт', 'ведут', 'ведут']) + ' ' + firstCount + ', ' + rest.map(([to, number]) => to + ' ' + number).join(', ') + '.'),
    h('ol', { class: 'rl-ladder', style: { gridTemplateRows: 'repeat(' + Math.ceil(rules.length / 2) + ', auto)' } },
      rules.map(([code, title, decision], index) => h('li', {},
        h('span', { class: 'rl-n' }, index + 1),
        h('div', {},
          h('p', {}, h('span', { class: 'mono rl-code' }, code), ' ', title),
          clauses[code] ? h('p', { class: 'fine' }, 'НСА: п. ' + clauses[code].join('; п. ')) : null),
        decisionTag(decision)))),
    h('h3', {}, 'Правила кошелька после решения контракта'),
    h('ul', { class: 'rl-wallet' }, Object.entries(walletRules).map(([code, title]) =>
      h('li', {}, h('span', { class: 'mono rl-code' }, code), ' ', title))))
}

const statuses = {
  built: ['работает в сервисе', 'tag-ok', 'built', 'Работают в сервисе'],
  proposal: ['предложение', 'tone-review', 'proposal', 'Предложения'],
}

function productsCard(products, sources) {
  const system = id => sources.find(source => source.id === id)
  const count = status => products.filter(product => product.status === status).length
  return h('section', { class: 'card rl-card' },
    h('h2', {}, 'Продукты для агрострахования'),
    h('p', { class: 'lead' }, 'Из оцифрованных правил и связанных данных следует ' + products.length + ' ' +
      plural(products.length, ['продукт', 'продукта', 'продуктов']) + '. ' + count('built') + ' ' +
      plural(count('built'), ['работает', 'работают', 'работают']) + ' в сервисе, ' + count('proposal') + ' ' +
      plural(count('proposal'), ['остаётся предложением', 'остаются предложениями', 'остаются предложениями']) +
      ', для них нужны изменения правил или доступ к данным.'),
    Object.keys(statuses).filter(count).map(status => [
      h('h3', {}, statuses[status][3] + ', ' + count(status)),
      h('div', { class: 'rl-products' }, products.filter(product => product.status === status).map(product => {
        const [text, cls, kind] = statuses[status]
        return h('article', { class: 'rl-product is-' + product.status },
          h('header', {}, h('span', { class: 'tag rl-status ' + cls }, icon(kind), text), h('h4', {}, product.title)),
          h('p', {}, product.idea),
          h('dl', {},
            h('dt', {}, 'Условие срабатывания'), h('dd', {}, product.trigger),
            h('dt', {}, 'Источники'), h('dd', {}, h('ul', { class: 'rl-chips' }, product.sources.map(id => {
              const source = system(id)
              return h('li', { title: source ? source.system + '. ' + source.owner : id },
                source ? short(source.system) : id, source?.mode === 'simulated' ? h('small', {}, ' · учебные записи') : null)
            }))),
            h('dt', {}, 'Выплата'), h('dd', {}, product.payout),
            h('dt', {}, 'Основание'), h('dd', {}, product.basis),
            h('dt', {}, 'Условия запуска'), h('dd', {}, product.needs)))
      })),
    ]))
}

function architectureCard(client, schema, sources, nsa, year) {
  const tables = Object.entries(schema)
  const keys = tables.reduce((sum, [, table]) => sum + Object.keys(table.refs).length, 0)
  const real = sources.filter(source => source.mode === 'real').length
  const box = (area, title, where, text) => h('div', { class: 'rl-box is-' + area, style: { gridArea: area } },
    h('strong', {}, title), where ? h('span', { class: 'mono' }, where) : null, h('p', {}, text))
  const scheme = h('div', { class: 'rl-scheme' },
    h('span', { class: 'rl-side', style: { gridArea: 'sf' } }, 'Фронт'),
    box('front', 'Интерфейс', 'pole55/, браузер', 'Показывает данные и заявку. К данным обращается только через клиент сервиса.'),
    h('span', { class: 'rl-link is-a1', style: { gridArea: 'a1' } }, arrow()),
    h('span', { class: 'rl-side', style: { gridArea: 'sb' } }, 'Бэк'),
    box('api', 'API', 'service/api.js', client.routes.length + ' ' + plural(client.routes.length, ['маршрут', 'маршрута', 'маршрутов']) +
      '. Сервер server/index.js по HTTP или тот же обработчик внутри страницы.'),
    h('span', { class: 'rl-link is-a2', style: { gridArea: 'a2' } }, arrow()),
    box('service', 'Сервис', 'service/', 'Шаги заявки, мониторинг сезона, реестр правил НСА: ' + nsa.length + ' ' + plural(nsa.length, ['пункт', 'пункта', 'пунктов']) + '.'),
    h('span', { class: 'rl-link is-a3', style: { gridArea: 'a3' } }, arrow()),
    box('contract', 'Контракт', 'src/', rules.length + ' ' + plural(rules.length, ['правило', 'правила', 'правил']) + ' и ' + Object.keys(walletRules).length + ' ' +
      plural(Object.keys(walletRules).length, ['правило', 'правила', 'правил']) + ' кошелька. Тот же расчёт на Solidity: solidity/Pole55.sol.'),
    h('span', { class: 'rl-link is-a4', style: { gridArea: 'a4' } }, arrow()),
    box('store', 'Хранилище', 'service/store.js, docs/schema.sql', tables.length + ' связанных таблиц, ' + keys + ' ' + plural(keys, ['внешний ключ', 'внешних ключа', 'внешних ключей']) + '.'),
    h('span', { class: 'rl-link is-a5', style: { gridArea: 'a5' } }, arrow()),
    box('connectors', 'Коннекторы к источникам', 'service/connectors.js', sources.length + ' ' + plural(sources.length, ['источник', 'источника', 'источников']) +
      ': ' + real + ' с настоящими данными, ' + (sources.length - real) + ' с учебными записями в формате системы.'))
  const mode = client.mode() === 'http'
    ? 'Сейчас страницу отдаёт сервер, запросы идут по HTTP.'
    : 'Сейчас страница открыта как файл, поэтому тот же обработчик маршрутов работает внутри страницы на встроенных данных.'

  // Маршруты. Запросы на чтение без идентификатора выполняются кнопкой в таблице.
  const out = h('div', { class: 'rl-try', 'aria-live': 'polite' })
  async function request(path) {
    try {
      const text = JSON.stringify(await client.get(path), null, 2)
      const lines = text.split('\n')
      const limit = 40
      fill(out,
        h('p', {}, h('span', { class: 'mono' }, 'GET ' + path), ', ответ ' + text.length.toLocaleString('ru-RU') + ' ' +
          plural(text.length, ['символ', 'символа', 'символов']) + (lines.length > limit ? ', показаны первые ' + limit + ' строк из ' + lines.length.toLocaleString('ru-RU') : '')),
        h('pre', { class: 'code', tabindex: 0 }, lines.slice(0, limit).join('\n')))
      out.scrollIntoView({ block: 'nearest' })
    } catch (error) {
      fill(out, h('p', { class: 'rl-error' }, 'GET ' + path + ': ' + error.message))
    }
  }
  const heads = ['Метод', 'Путь', 'Назначение', 'Проверить']
  const routes = h('table', { class: 'rl-table rl-routes' },
    h('thead', {}, h('tr', {}, heads.map(name => h('th', { scope: 'col' }, name)))),
    h('tbody', {}, client.routes.map(([method, path, text]) => {
      const ready = method === 'GET' && !path.includes(':id') ? path.replace(':year', year) : null
      return h('tr', {},
        h('td', { 'data-label': heads[0] }, h('span', { class: 'tag rl-method is-' + method.toLowerCase() }, method)),
        h('td', { 'data-label': heads[1], class: 'mono' }, path),
        h('td', { 'data-label': heads[2] }, text),
        h('td', { 'data-label': heads[3] }, ready
          ? h('button', { type: 'button', class: 'ghost', 'aria-label': 'Запросить ' + ready, onclick: () => request(ready) }, 'Запросить')
          : h('span', { class: 'fine' }, method === 'GET' ? 'нужен номер заявки' : 'меняет данные')))
    })))

  // Связи таблиц. Для каждой таблицы показаны исходящие и входящие внешние ключи.
  const incoming = name => tables.flatMap(([other, table]) => Object.entries(table.refs)
    .filter(([, target]) => target === name).map(([column]) => other + '.' + column))
  const status = h('p', { class: 'rl-schema-status', 'aria-live': 'polite' })
  const cards = new Map()
  function select(name) {
    const refs = Object.values(schema[name].refs)
    const users = incoming(name).map(text => text.split('.')[0])
    for (const [other, entry] of cards) {
      const on = other === name
      entry.node.classList.toggle('is-on', on)
      entry.node.classList.toggle('is-out', !on && refs.includes(other))
      entry.node.classList.toggle('is-in', !on && users.includes(other))
      entry.node.classList.toggle('is-dim', !on && !refs.includes(other) && !users.includes(other))
      entry.button.setAttribute('aria-pressed', on)
      entry.badge.textContent = on ? 'выбрана' : [refs.includes(other) ? name + ' ссылается на неё' : null,
        users.includes(other) ? 'ссылается на ' + name : null].filter(Boolean).join(', ')
    }
    const unique = list => [...new Set(list)]
    status.textContent = 'Таблица ' + name + ': ссылается на ' + (unique(refs).join(', ') || 'ни одну таблицу') +
      '; на неё ссылаются ' + (unique(users).join(', ') || 'ни одна таблица') + '.'
  }
  const grid = h('div', { class: 'rl-tables' }, tables.map(([name, table]) => {
    const used = incoming(name)
    const badge = h('span', { class: 'rl-badge' })
    const button = h('button', { type: 'button', class: 'rl-table-name', 'aria-pressed': 'false', onclick: () => select(name) },
      h('span', { class: 'mono' }, name), h('span', { class: 'fine' }, table.columns.length + ' ' + plural(table.columns.length, ['столбец', 'столбца', 'столбцов'])))
    const node = h('article', { class: 'rl-table-card' },
      h('header', {}, button, badge),
      h('ul', { class: 'rl-columns' }, table.columns.map(column => h('li', { class: table.refs[column] ? 'is-ref' : column === 'id' ? 'is-key' : null },
        column === 'id' ? icon('key') : null, column, table.refs[column] ? ' → ' + table.refs[column] : null))),
      h('dl', {},
        h('dt', {}, 'Ссылается на'),
        h('dd', {}, Object.keys(table.refs).length
          ? h('ul', { class: 'rl-refs' }, Object.entries(table.refs).map(([column, target]) => h('li', { class: 'mono' }, name + '.' + column + ' → ' + target)))
          : 'нет исходящих ссылок'),
        h('dt', {}, 'На неё ссылаются'),
        h('dd', {}, used.length
          ? h('ul', { class: 'rl-refs' }, used.map(text => h('li', { class: 'mono' }, text + ' → ' + name)))
          : 'нет входящих ссылок')))
    cards.set(name, { node, button, badge })
    return node
  }))
  const hub = tables.map(([name]) => [name, incoming(name).length]).sort((a, b) => b[1] - a[1]).filter(([, count], index, list) => count === list[0][1])
  const hubNames = hub.map(([name, count]) => name + ' (' + count + ')')
  const hubs = hubNames.length > 1 ? hubNames.slice(0, -1).join(', ') + ' и ' + hubNames.at(-1) : hubNames[0]
  select(schema.claims ? 'claims' : tables[0][0])

  return h('section', { class: 'card rl-card' },
    h('h2', {}, 'Архитектура'),
    h('p', { class: 'lead' }, 'Фронт и бэк разделены маршрутами API. Интерфейс не вычисляет решения и не читает таблицы напрямую. ' + mode),
    h('div', { class: 'rl-scroll' }, scheme),
    h('p', { class: 'fine' }, 'Стрелки обозначают обмен в обе стороны. Сервис обращается к контракту за решением, к хранилищу за записями и к коннекторам за данными источников.'),
    h('h3', {}, 'Маршруты API, ' + client.routes.length),
    h('div', { class: 'rl-scroll' }, routes),
    out,
    h('h3', {}, 'Связи таблиц: ' + tables.length + ' ' + plural(tables.length, ['таблица', 'таблицы', 'таблиц']) + ', ' + keys + ' ' + plural(keys, ['внешний ключ', 'внешних ключа', 'внешних ключей'])),
    h('p', { class: 'fine' }, 'Нажмите на таблицу, чтобы увидеть её связи. Больше всего ссылок ведёт на ' +
      hubs + '. Запись «claims.policy_id → policies» обозначает внешний ключ на первичный ключ id.'),
    status,
    grid)
}

export function rulesView(DATA, client) {
  const body = h('div', { class: 'rl-body' }, h('p', { class: 'fine' }, 'Данные сервиса загружаются'))
  const node = h('section', { class: 'view rl', hidden: true }, body)
  let state = 'idle'

  async function load() {
    state = 'loading'
    try {
      const [nsa, products, schema, sources] = await Promise.all([
        client.get('/api/rules/nsa'), client.get('/api/products'), client.get('/api/schema'), client.get('/api/sources'),
      ])
      const year = DATA.card.emergency_order_date.slice(0, 4)
      fill(body, nsaCard(nsa, DATA.card), ladderCard(nsa), productsCard(products, sources), architectureCard(client, schema, sources, nsa, year))
      state = 'ready'
    } catch (error) {
      state = 'idle'
      fill(body, h('section', { class: 'card rl-card' },
        h('h1', {}, 'Правила не загрузились'),
        h('p', { class: 'lead' }, error.message),
        h('button', { type: 'button', class: 'btn btn-primary', onclick: load }, 'Повторить')))
    }
  }

  return { node, show() { if (state === 'idle') load() } }
}
