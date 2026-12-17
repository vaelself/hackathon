// Загружает выгрузки источников с диска. Автономная страница получает те же данные из pole55/data.js.
import { readFileSync } from 'node:fs'
import { parsePower } from '../service/weather.js'
import { summarizeRain } from '../service/rain.js'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const json = path => JSON.parse(read(path))

// Читает суточные осадки из CSV с заголовком. Дата стоит в первом столбце, миллиметры в столбце name.
function column(path, name) {
  const [head, ...lines] = read(path).trim().split(/\r?\n/)
  const index = head.split(',').indexOf(name)
  return Object.fromEntries(lines.map(line => {
    const cells = line.split(',')
    return [cells[0], cells[index] === '' || cells[index] === undefined ? null : Number(cells[index])]
  }))
}

export function loadRain(weather, year = 2026) {
  const stations = json('data/weather/stations/stations.json').stations
  const sources = [
    [{ id: 'weather', name: 'NASA POWER, реанализ MERRA-2', kind: 'reanalysis', distanceKm: 0 },
      Object.fromEntries(weather.map(row => [row.date, row.PRECTOTCORR]))],
    [{ id: 'era5', name: 'ERA5, реанализ ECMWF', kind: 'reanalysis', distanceKm: 0 }, column('data/weather/era5-open-meteo-daily.csv', 'precip_mm')],
    [{ id: 'cpc', name: 'NOAA CPC, анализ по осадкомерам', kind: 'gauge-grid', distanceKm: 0 }, column('data/emergency/cpc-global-daily-point.csv', 'precip_mm')],
    ...stations.filter(station => station.jun_jul_2026).map(station => [
      { id: 'station-' + station.wmo, name: 'Метеостанция ' + station.name, kind: 'station', distanceKm: station.distance_km },
      column('data/weather/stations/' + station.file, 'prcp_mm')]),
  ]
  // Влажность верхнего слоя почвы по ERA5-Land: среднее за июнь и июль каждого года.
  const moisture = column('data/weather/era5-open-meteo-daily.csv', 'sm_0_7_land')
  const soil = {}
  for (const [date, value] of Object.entries(moisture)) {
    const month = date.slice(5, 7)
    if (value === null || (month !== '06' && month !== '07')) continue
    const item = soil[date.slice(0, 7)] ??= [0, 0]
    item[0] += value
    item[1]++
  }
  const spei = json('data/emergency/spei-point.json')
  return { sources: sources.map(([meta, daily]) => summarizeRain(meta, daily, year)),
    spei: { cell: spei.cell, data: spei.data.filter(row => row[0] >= '2000-01') },
    soil: Object.fromEntries(Object.entries(soil).map(([month, [sum, days]]) => [month, Math.round(sum / days * 1000) / 1000])) }
}

export function loadDatasets() {
  const weather = parsePower(read('data/weather/nasa-power-daily.csv'))
  return {
    card: json('data/case24/event.json'),
    scenario: json('data/scenarios/01.json'),
    scenes: json('data/sentinel/scenes.json').scenes.map(scene => ({ date: scene.date, median: scene.ndviMedian, stac: scene.stac })),
    weather,
    rain: loadRain(weather),
    regions: json('data/emergency/pravo-drought-2026-regions.json'),
    eonet: json('data/emergency/eonet-omsk-2015-2026.json'),
    acts: json('data/emergency/pravo-omsk-governor.json'),
    modis: json('data/vegetation/modis-ndvi-point.json'),
  }
}
