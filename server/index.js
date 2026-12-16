// HTTP-сервер сервиса. Запуск: npm run api. Хранилище сохраняется в var/pole55-db.json.
// Сервер слушает только 127.0.0.1 и отдаёт интерфейс с того же адреса, поэтому запросы с чужих страниц не разрешены.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { createService } from '../service/claims.js'
import { handle, routes } from '../service/api.js'
import { loadDatasets } from './datasets.js'

export function start({ port = 5525, file = null } = {}) {
  const snapshot = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
  const service = createService(loadDatasets(), snapshot)
  const page = new URL('../pole55.html', import.meta.url)

  // Снимок пишется во временный файл и переименовывается: обрыв записи не портит базу.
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
    let path
    try {
      path = new URL(request.url, 'http://localhost').pathname
    } catch {
      return send(400, { error: 'Адрес запроса не разобран' })
    }
    if (request.method === 'GET' && (path === '/' || path === '/pole55.html')) return send(200, readFileSync(page), 'text/html; charset=utf-8')
    if (request.method === 'GET' && path === '/favicon.ico') return send(204, '')
    if (request.method === 'GET' && path === '/api') return send(200, routes.map(([method, route, about]) => ({ method, route, about })))
    let body = {}
    if (request.method === 'POST') {
      // Только JSON: форма или текст с чужой страницы не пройдут без предварительного запроса, а его сервер не разрешает.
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
    const result = handle(service, request.method, path, body)
    if (file && request.method === 'POST' && result.status < 400) save()
    send(result.status, result.body)
  }

  const server = createServer((request, response) => {
    serve(request, response).catch(() => {
      if (!response.headersSent) response.writeHead(500, { 'content-type': 'application/json; charset=utf-8' })
      response.end(JSON.stringify({ error: 'Внутренняя ошибка сервиса' }))
    })
  })
  server.listen(port, '127.0.0.1')
  return { server, service }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const port = Number(process.env.PORT) || 5525
  const memory = process.argv.includes('--memory')
  start({ port, file: memory ? null : new URL('../var/pole55-db.json', import.meta.url).pathname })
  console.log('Поле 55 · сервис http://127.0.0.1:' + port + '/ · маршруты http://127.0.0.1:' + port + '/api' +
    (memory ? ' · без сохранения' : ' · база var/pole55-db.json'))
}
