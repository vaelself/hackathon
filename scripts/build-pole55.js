// Собирает данные для интерфейса и один автономный файл pole55.html.
// node scripts/build-pole55.js          — пересобрать
// node scripts/build-pole55.js --check  — убедиться, что собранные файлы соответствуют исходникам
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const { parsePower, packWeather } = await import('../service/weather.js')
const { loadRain } = await import('../server/datasets.js')
const read = path => readFileSync(join(root, path), 'utf8')
const json = path => JSON.parse(read(path))

function grid(date) {
  const lines = read('data/sentinel/' + date + '.csv').trim().split(/\r?\n/).slice(1)
  const red = new Uint16Array(lines.length)
  const nir = new Uint16Array(lines.length)
  const scl = new Uint8Array(lines.length)
  lines.forEach((line, index) => {
    const [, , b04, b08, cls] = line.split(',').map(Number)
    red[index] = b04
    nir[index] = b08
    scl[index] = cls
  })
  const pack = array => Buffer.from(array.buffer).toString('base64')
  return { b04: pack(red), b08: pack(nir), scl: pack(scl) }
}

function season() {
  const [head, ...rows] = read('data/case24/ndvi/season.csv').replace(/^﻿/, '').trim().split(/\r?\n/)
  const names = head.split(',')
  return rows.map(row => {
    const cells = row.split(',')
    const pick = name => cells[names.indexOf(name)]
    return {
      date: pick('date'), platform: pick('platform'), median: Number(pick('ndvi_median')),
      p10: Number(pick('ndvi_p10')), p90: Number(pick('ndvi_p90')), cloudTile: Number(pick('cloud_tile_pct')),
    }
  })
}

function collect() {
  const { scenes } = json('data/sentinel/scenes.json')
  const area = json('data/case24/ndvi/area.geojson').properties
  const [, , width, height] = area.B04_B08_window_col_row_width_height
  // Из сверки с EVM интерфейсу нужна только сводка.
  let solidity = null
  if (existsSync(join(root, 'solidity/results.json'))) {
    const result = json('solidity/results.json')
    solidity = {
      total: result.summary.inputs, matched: result.summary.matched,
      compiler: 'solc ' + result.compiler.solc.split('+')[0] + ', optimizer runs ' + result.compiler.optimizer.runs,
      evm: result.evm, bytecodeBytes: result.bytecode.bytes, gasScenario01: result.gas.submitScenario01,
      compared: result.compared,
    }
  }
  return {
    card: json('data/case24/event.json'),
    scenarios: Object.fromEntries(['01', '02', '03', '04', '05'].map(id => [id, json('data/scenarios/' + id + '.json')])),
    trapOwn: json('data/traps/own.json'),
    trapTheirs: { name: 'theirs-case26.json', source: 'участник команды кейса 26', input: json('data/traps/theirs-case26.json') },
    trapVariants: json('data/traps/variants.json').variants,
    window: { width, height, areaHa: area.area_ha_grid, tile: area.tile, center: area.center_lon_lat },
    scenes: scenes.map(scene => ({
      date: scene.date, product: scene.product, cloudTile: scene.sceneCloudPercent,
      cloudWindow: scene.windowCloudPercent, median: scene.ndviMedian, stac: scene.stac, ...grid(scene.date),
    })),
    season: season(),
    solidity,
    // Данные для встроенного сервиса: погода 1 мая — 30 сентября за все годы ряда и реестр распоряжений о ЧС.
    weather: (() => {
      const packed = packWeather(parsePower(read('data/weather/nasa-power-daily.csv')))
      const values = new Int16Array(packed.values)
      return { ...packed, values: Buffer.from(values.buffer).toString('base64') }
    })(),
    acts: json('data/emergency/pravo-omsk-governor.json'),
    modis: json('data/vegetation/modis-ndvi-point.json'),
    // Осадки по девяти рядам, индекс засухи и влажность почвы — уже свёрнутые до месяцев.
    rain: loadRain(parsePower(read('data/weather/nasa-power-daily.csv'))),
    regions: json('data/emergency/pravo-drought-2026-regions.json'),
    eonet: json('data/emergency/eonet-omsk-2015-2026.json'),
  }
}

// Простейшая сборка модулей: каждый файл становится функцией, которая возвращает свои экспорты.
function bundle(entry) {
  const order = []
  const seen = new Set()
  function visit(file) {
    if (seen.has(file)) return
    seen.add(file)
    const source = readFileSync(file, 'utf8')
    const imports = [...source.matchAll(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)'\s*;?$/gm)]
    for (const [, , spec] of imports) visit(resolve(dirname(file), spec))
    const names = []
    let body = source.replace(/^import\s*\{([^}]*)\}\s*from\s*'([^']+)'\s*;?$/gm, (_, list, spec) =>
      'const {' + list.replace(/\s+as\s+/g, ': ') + '} = __modules[' + JSON.stringify(relative(root, resolve(dirname(file), spec))) + ']')
    body = body.replace(/^export\s+(async\s+function|function|const|let|class)\s+([A-Za-z_$][\w$]*)/gm, (_, kind, name) => {
      names.push(name)
      return kind + ' ' + name
    })
    if (/^\s*(import|export)\s/m.test(body)) throw new Error('Неподдерживаемая форма import или export в ' + file)
    order.push('__modules[' + JSON.stringify(relative(root, file)) + '] = (() => {\n' + body +
      '\nreturn { ' + names.join(', ') + ' }\n})()')
  }
  visit(join(root, entry))
  return 'const __modules = {}\n' + order.join('\n') + '\n'
}

function page() {
  const mime = { woff2: 'font/woff2' }
  const css = file => read('pole55/' + file).replace(/url\(['"]?(fonts\/[^'")]+)['"]?\)/g, (_, path) =>
    'url(data:' + mime[path.split('.').pop()] + ';base64,' + readFileSync(join(root, 'pole55', path)).toString('base64') + ')')
  const script = bundle('pole55/app.js').replace(/<\/script/gi, '<\\/script')
  return read('pole55/index.html')
    .replace(/<link rel="stylesheet" href="([\w-]+\.css)">/g, (_, file) => '<style>\n' + css(file) + '</style>')
    .replace('<script type="module" src="app.js"></script>', () => '<script type="module">\n' + script + '</script>')
}

const outputs = {
  'pole55/data.js': () => '// Собрано командой npm run build:pole55 из каталога data. Не редактировать вручную.\nexport const DATA = ' +
    JSON.stringify(collect()).replace(/</g, '\\u003c') + '\n',
  'pole55.html': page,
}

let stale = false
for (const [path, make] of Object.entries(outputs)) {
  const text = make()
  if (process.argv.includes('--check')) {
    if (!existsSync(join(root, path)) || read(path) !== text) {
      console.error('Устарел ' + path + '. Выполните npm run build:pole55')
      stale = true
    }
  } else {
    writeFileSync(join(root, path), text)
    console.log(path + ' · ' + Math.round(text.length / 1024) + ' КБ')
  }
}
if (stale) process.exit(1)
