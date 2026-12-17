import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname } from 'node:path'
import { pathToFileURL } from 'node:url'

const types = {
  '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript',
  '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml',
  '.pdf': 'application/pdf',
  '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
}

// Раздаём только ресурсы демонстрации. В корне также есть локальные материалы команды.
export const files = new Set([
  'index.html', 'pole55.html', 'web/style.css', 'web/app.js', 'web/session.js', 'web/logo.svg',
  'src/wallet.js', 'src/contract.js', 'src/evidence.js', 'tests/expected.json',
  'src/reference.js', 'src/calendar.js', 'web/traps.js', 'web/common.js', 'data/traps/own.json',
  'data/case24/sources/5500202609250014.pdf',
  'data/case24/event.json', 'data/sentinel/scenes.json', 'data/case24/ndvi/season.png',
  'output/pdf/okoneshnikovo-2026.pdf', 'output/pdf/pole55-slides.pdf', 'output/presentation/pole55.pptx',
  'data/case24/sources/nsa-2021-09-24.pdf', 'docs/architecture.svg',
  ...['01', '02', '03', '04', '05'].map(id => 'data/scenarios/' + id + '.json'),
  ...['2025-06-27', '2025-08-06', '2026-06-27', '2026-08-06'].map(day => 'data/case24/ndvi/' + day + '.png'),
])

export function serve(port) {
  return createServer(async (req, res) => {
    const path = req.url.split('?')[0].slice(1) || 'index.html'
    if (path === 'api/health' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ status: 'ok', writable: false }))
      return
    }
    if (!files.has(path) || !['GET','HEAD'].includes(req.method)) {
      res.writeHead(404).end()
      return
    }
    try {
      const data = await readFile(new URL('../' + path, import.meta.url))
      res.writeHead(200, { 'Content-Type': types[extname(path)], 'Cache-Control': 'no-store' })
      res.end(data)
    } catch {
      res.writeHead(500).end()
    }
  }).listen(port, '127.0.0.1')
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const server = serve(Number(process.env.PORT || 5524))
  server.on('listening', () => console.log('Поле 55 · http://127.0.0.1:' + server.address().port + '/'))
}
