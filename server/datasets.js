// Загружает выгрузки источников с диска. Автономная страница получает те же данные из pole55/data.js.
import { readFileSync } from 'node:fs'
import { parsePower } from '../service/weather.js'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const json = path => JSON.parse(read(path))

export function loadDatasets() {
  return {
    card: json('data/case24/event.json'),
    scenario: json('data/scenarios/01.json'),
    scenes: json('data/sentinel/scenes.json').scenes.map(scene => ({ date: scene.date, median: scene.ndviMedian, stac: scene.stac })),
    weather: parsePower(read('data/weather/nasa-power-daily.csv')),
    acts: json('data/emergency/pravo-omsk-governor.json'),
    modis: json('data/vegetation/modis-ndvi-point.json'),
  }
}
