// Погода у поля из открытого архива Open-Meteo (реанализ ERA5). Запрос идёт из браузера, сервер не нужен.
// Сервис сравнивает осадки и водный баланс за окно перед датой гибели посевов с тем же окном в прошлые годы.
const ARCHIVE = 'https://archive-api.open-meteo.com/v1/archive'
const FIRST_YEAR = 1991

const shift = (iso, days) => {
  const date = new Date(iso + 'T00:00:00Z')
  date.setUTCDate(date.getUTCDate() + days)
  return date.toISOString().slice(0, 10)
}

export function archiveUrl(lat, lon, eventDate) {
  const params = new URLSearchParams({
    latitude: String(lat), longitude: String(lon), start_date: FIRST_YEAR + '-01-01', end_date: eventDate,
    daily: 'precipitation_sum,et0_fao_evapotranspiration', timezone: 'auto',
  })
  return ARCHIVE + '?' + params
}

export async function fetchArchive(lat, lon, eventDate, { timeoutMs = 25000 } = {}) {
  // Без ответа за 25 секунд запрос прерывается, страница сообщает об ошибке и не зависает.
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let response
  try {
    response = await fetch(archiveUrl(lat, lon, eventDate), { signal: controller.signal })
  } catch (error) {
    throw new Error(error.name === 'AbortError' ? 'архив Open-Meteo не ответил за ' + timeoutMs / 1000 + ' секунд' : 'нет связи с архивом Open-Meteo')
  } finally {
    clearTimeout(timer)
  }
  if (!response.ok) throw new Error('Open-Meteo ответил кодом ' + response.status)
  const body = await response.json()
  if (!body?.daily?.time?.length) throw new Error('Open-Meteo не вернул суточных данных для этой точки')
  return body
}

// Окно в 60 дней, которое заканчивается датой гибели посевов. Для каждого года берутся те же календарные дни.
export function analyze(daily, eventDate, days = 60) {
  const index = new Map(daily.time.map((day, i) => [day, i]))
  const year = Number(eventDate.slice(0, 4))
  const monthDay = eventDate.slice(5)
  const rows = []
  for (let y = FIRST_YEAR; y <= year; y++) {
    const end = y + '-' + monthDay
    if (!index.has(end)) continue
    let rain = 0, et0 = 0, filled = 0
    for (let k = 0; k < days; k++) {
      const i = index.get(shift(end, -k))
      if (i === undefined) continue
      const p = daily.precipitation_sum[i], e = daily.et0_fao_evapotranspiration[i]
      if (p === null || e === null || p === undefined || e === undefined) continue
      rain += p; et0 += e; filled++
    }
    if (filled >= days * 0.9) rows.push({ year: y, rain, et0, balance: rain - et0 })
  }
  const now = rows.find(row => row.year === year)
  const past = rows.filter(row => row.year !== year)
  if (!now || past.length < 10) return null
  const normRain = past.reduce((sum, row) => sum + row.rain, 0) / past.length
  const normBalance = past.reduce((sum, row) => sum + row.balance, 0) / past.length
  const rank = [...rows].sort((a, b) => a.balance - b.balance).findIndex(row => row.year === year) + 1
  const share = normRain > 0 ? now.rain / normRain : null
  const driest = Math.max(1, Math.round(rows.length * 0.1))
  const signal = (share !== null && share <= 0.7) || rank <= driest
  return {
    from: shift(eventDate, -(days - 1)), to: eventDate, days, years: rows.length, firstYear: rows[0].year,
    rain: now.rain, normRain, share, et0: now.et0, balance: now.balance, normBalance, rank, signal,
  }
}
