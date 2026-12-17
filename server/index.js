// HTTP-сервер сервиса, запускается командой npm run api.
// Данные хранятся в SQLite в var/pole55.db (Node.js 22.13+), без SQLite в снимке var/pole55-db.json, с ключом --memory только в памяти.
// Интерфейс отдаётся с того же адреса, поэтому запросы с чужих страниц не разрешены.
// Переменная POLE55_KEY задаёт ключ для изменений. Если он задан, заявки и покупки принимаются только с заголовком x-pole55-key;
// без ключа страница работает в своей песочнице внутри браузера и общую базу не трогает.
import { createServer } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createService } from '../service/claims.js'
import { handle, routes } from '../service/api.js'
import { loadDatasets } from './datasets.js'
import { schema } from '../service/schema.js'

export async function openStore(db) {
  if (!db) return null
  if (db !== ':memory:') mkdirSync(dirname(db), { recursive: true })
  const { createSqliteStore } = await import('./sqlite-store.js')
  return createSqliteStore(schema, db)
}

export async function start({ port = 5525, host = '127.0.0.1', file = null, db = null, key = '', postsPerMinute = 120 } = {}) {
  const store = await openStore(db)
  const snapshot = !store && file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
  const service = createService(loadDatasets(), snapshot, { store: store ?? undefined })
  const persist = !store && file
  const page = new URL('../pole55.html', import.meta.url)

  const allowed = request => {
    if (!key) return true
    const given = Buffer.from(String(request.headers['x-pole55-key'] ?? ''))
    const wanted = Buffer.from(key)
    return given.length === wanted.length && timingSafeEqual(given, wanted)
  }
  // Частота изменений с одного адреса ограничена, чтобы случайный перебор или зацикленный скрипт не забили базу.
  const hits = new Map()
  function tooOften(request) {
    const ip = request.socket.remoteAddress ?? ''
    const now = Date.now()
    const recent = (hits.get(ip) ?? []).filter(time => now - time < 60000)
    recent.push(now)
    hits.set(ip, recent)
    if (hits.size > 5000) hits.clear()
    return recent.length > postsPerMinute
  }

  // Снимок пишется во временный файл и переименовывается, поэтому обрыв записи не портит базу.
  function save() {
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file + '.tmp', JSON.stringify(service.snapshot()))
    renameSync(file + '.tmp', file)
  }

  async function serve(request, response) {
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      response.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' })
      response.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
    }
    let path, search
    try {
      const url = new URL(request.url, 'http://localhost')
      path = url.pathname
      search = url.search
    } catch {
      return send(400, { error: 'Адрес запроса не разобран' })
    }
    if (request.method === 'GET' && (path === '/' || path === '/pole55.html')) return send(200, readFileSync(page), 'text/html; charset=utf-8')
    if (request.method === 'GET' && path === '/favicon.ico') return send(204, '')
    if (request.method === 'GET' && path === '/api') return send(200, routes.map(([method, route, about]) => ({ method, route, about })))
    if (request.method === 'GET' && path === '/api/health') {
      return send(200, { ...handle(service, 'GET', path).body, storage: store ? 'sqlite' : persist ? 'json' : 'memory', writable: allowed(request) })
    }
    let body = {}
    if (request.method === 'POST') {
      if (!allowed(request)) return send(403, { error: 'Изменения в общей базе доступны по ссылке с ключом. Без ключа страница работает в своей песочнице' })
      if (tooOften(request)) return send(429, { error: 'Слишком много изменений за минуту, подождите' })
      // Принимается только JSON. Такой запрос с чужой страницы требует предварительного запроса CORS, а сервер его не разрешает.
      if (!/^application\/json\b/i.test(request.headers['content-type'] ?? '')) {
        return send(415, { error: 'Тело запроса передаётся с заголовком content-type: application/json' })
      }
      let text = ''
      for await (const chunk of request) {
        text += chunk
        if (text.length > 1e6) return send(413, { error: 'Слишком большой запрос' })
      }
      try {
        body = text ? JSON.parse(text) : {}
      } catch {
        return send(400, { error: 'Тело запроса должно быть объектом JSON' })
      }
    }
    const result = handle(service, request.method, path + search, body)
    if (persist && request.method === 'POST' && result.status < 400) save()
    send(result.status, result.body)
  }

  const server = createServer((request, response) => {
    serve(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ error: 'Внутренняя ошибка сервиса' }))
    })
  })
  server.listen(port, host)
  server.on('close', () => store?.close())
  return { server, service, store }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 5525
  const host = process.env.HOST || '127.0.0.1'
  const argument = name => { const index = process.argv.indexOf(name); return index > 0 ? process.argv[index + 1] : null }
  const memory = process.argv.includes('--memory')
  let sqlite = true
  try { await import('node:sqlite') } catch { sqlite = false }
  const db = memory ? null : argument('--db') ?? process.env.POLE55_DB ?? (sqlite ? fileURLToPath(new URL('../var/pole55.db', import.meta.url)) : null)
  const file = memory || db ? null : fileURLToPath(new URL('../var/pole55-db.json', import.meta.url))
  const { server } = await start({ port, host, db, file, key: process.env.POLE55_KEY ?? '' })
  server.on('listening', () => console.log('Поле 55 · сервис http://' + host + ':' + port + '/ · маршруты /api · ' +
    (db ? 'база SQLite ' + db : file ? 'снимок ' + file : 'без сохранения') + (process.env.POLE55_KEY ? ' · изменения по ключу' : '')))
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => server.close(() => process.exit(0)))
}
