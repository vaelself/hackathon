// Один клиент сервиса с двумя транспортами. Если страницу отдаёт сервер (npm run api), запросы идут по HTTP.
// Если открыт файл pole55.html, тот же обработчик маршрутов работает внутри страницы на встроенных данных.
import { DATA } from './data.js'
import { createService } from '../service/claims.js'
import { handle, routes } from '../service/api.js'
import { unpackWeather } from '../service/weather.js'

function datasets() {
  const bytes = Uint8Array.from(atob(DATA.weather.values), char => char.charCodeAt(0))
  return {
    card: DATA.card,
    scenario: DATA.scenarios['01'],
    scenes: DATA.scenes.map(scene => ({ date: scene.date, median: scene.median, stac: scene.stac })),
    weather: unpackWeather({ ...DATA.weather, values: Array.from(new Int16Array(bytes.buffer)) }),
    acts: DATA.acts,
    modis: DATA.modis,
    rain: DATA.rain,
    regions: DATA.regions,
    eonet: DATA.eonet,
  }
}

export function createClient() {
  let mode = 'embedded'
  let service = null
  let ready = null

  // Ключ для изменений приходит в ссылке (?key=…) и хранится до закрытия вкладки.
  let key = ''
  try {
    const fromLink = new URLSearchParams(location.search).get('key')
    if (fromLink) {
      sessionStorage.setItem('pole55-key', fromLink)
      // Ключ убирается из адресной строки, чтобы его не было видно на проекторе и в снимках экрана.
      const url = new URL(location.href)
      url.searchParams.delete('key')
      history.replaceState(null, '', url)
    }
    key = sessionStorage.getItem('pole55-key') ?? ''
  } catch { /* хранилище вкладки недоступно, страница работает без ключа */ }

  // Проверка сервера выполняется один раз и только когда страница открыта по HTTP.
  // Если сервер не принимает изменения от этой вкладки, страница работает в своей песочнице и общую базу не трогает.
  function init() {
    ready ??= (async () => {
      if (location.hostname.endsWith('.github.io')) return mode
      if (location.protocol === 'http:' || location.protocol === 'https:') {
        try {
          const response = await fetch('api/health', { cache: 'no-store', headers: key ? { 'x-pole55-key': key } : {} })
          const health = response.ok ? await response.json() : null
          if (health?.status === 'ok' && health.writable !== false) mode = 'http'
        } catch { /* сервер недоступен, запросы обрабатываются на встроенных данных */ }
      }
      return mode
    })()
    return ready
  }

  async function call(method, path, body) {
    await init()
    if (mode === 'http') {
      const headers = { ...(body ? { 'content-type': 'application/json' } : {}), ...(key ? { 'x-pole55-key': key } : {}) }
      const response = await fetch(path.replace(/^\//, ''), { method, cache: 'no-store', headers, body: body ? JSON.stringify(body) : undefined })
      const data = await response.json()
      if (!response.ok) throw new Error(data.error ?? 'Сервис ответил кодом ' + response.status)
      return data
    }
    service ??= createService(datasets())
    const result = handle(service, method, path, body ?? {})
    if (result.status >= 400) throw new Error(result.body.error)
    return structuredClone(result.body)
  }

  return { init, call, routes, mode: () => mode, get: path => call('GET', path), post: (path, body) => call('POST', path, body ?? {}) }
}
