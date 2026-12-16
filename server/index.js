// HTTP-сервер сервиса. Запуск: npm run api. Хранилище сохраняется в var/pole55-db.json.
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import { createService } from '../service/claims.js'
import { handle, routes } from '../service/api.js'
import { loadDatasets } from './datasets.js'

export function start({ port = 5525, file = null } = {}) {
  const snapshot = file && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : undefined
  const service = createService(loadDatasets(), snapshot)
  const page = new URL('../pole55.html', import.meta.url)
  const server = createServer(async (request, response) => {
    const send = (status, body, type = 'application/json; charset=utf-8') => {
      response.writeHead(status, { 'content-type': type, 'access-control-allow-origin': '*',
        'access-control-allow-headers': 'content-type', 'cache-control': 'no-store' })
      response.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body))
    }
    if (request.method === 'OPTIONS') return send(204, '')
    const path = new URL(request.url, 'http://localhost').pathname
    if (request.method === 'GET' && (path === '/' || path === '/pole55.html')) return send(200, readFileSync(page), 'text/html; charset=utf-8')
    if (request.method === 'GET' && path === '/api') return send(200, routes.map(([method, route, about]) => ({ method, route, about })))
    let text = ''
    for await (const chunk of request) {
      text += chunk
      if (text.length > 1e6) return send(413, { error: 'Слишком большой запрос' })
    }
    let body = {}
    try {
      if (text) body = JSON.parse(text)
      if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Error('не объект')
    } catch {
      return send(400, { error: 'Тело запроса должно быть объектом JSON' })
    }
    const result = handle(service, request.method, path, body)
    if (file && request.method === 'POST' && result.status < 400) {
      mkdirSync(new URL('.', pathToFileURL(file)), { recursive: true })
      writeFileSync(file, JSON.stringify(service.snapshot()))
    }
    send(result.status, result.body)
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
