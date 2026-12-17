import { h, number, date, reduced } from './dom.js'

// Шкала NDVI от голой почвы к плотной растительности.
const ramp = [
  [0.0, [122, 62, 28]], [0.2, [196, 124, 54]], [0.35, [233, 196, 106]], [0.5, [214, 222, 110]],
  [0.65, [126, 190, 92]], [0.8, [30, 122, 68]], [1.0, [9, 58, 40]],
]

export function color(value) {
  const v = Math.max(0, Math.min(1, value))
  for (let i = 1; i < ramp.length; i++) {
    if (v <= ramp[i][0]) {
      const [a, ca] = ramp[i - 1]
      const [b, cb] = ramp[i]
      const t = (v - a) / (b - a)
      return ca.map((channel, index) => Math.round(channel + (cb[index] - channel) * t))
    }
  }
  return ramp.at(-1)[1]
}

export const rampCss = 'linear-gradient(90deg, ' +
  ramp.map(([stop, rgb]) => 'rgb(' + rgb.join(' ') + ') ' + stop * 100 + '%').join(', ') + ')'

function unpack(base64, Type) {
  const bytes = Uint8Array.from(atob(base64), char => char.charCodeAt(0))
  return new Type(bytes.buffer)
}

// Считает индекс по каналам сцены: (B08 − B04) / (B08 + B04), затем медиану по окну.
export function decode(scene, size) {
  const red = unpack(scene.b04, Uint16Array)
  const nir = unpack(scene.b08, Uint16Array)
  const scl = unpack(scene.scl, Uint8Array)
  const ndvi = new Float32Array(red.length)
  let clouds = 0
  for (let i = 0; i < red.length; i++) {
    ndvi[i] = (nir[i] - red[i]) / (nir[i] + red[i])
    if (scl[i] >= 8 && scl[i] <= 10) clouds++
  }
  const sorted = Float32Array.from(ndvi).sort()
  const middle = sorted.length / 2
  const median = sorted.length % 2 ? sorted[Math.floor(middle)] : (sorted[middle - 1] + sorted[middle]) / 2
  return { ...scene, ...size, ndvi, median, cloudsInWindow: clouds / red.length * 100 }
}

function paint(canvas, scene, columns = scene.width) {
  const context = canvas.getContext('2d')
  const image = context.createImageData(scene.width, scene.height)
  for (let i = 0; i < scene.ndvi.length; i++) {
    if (i % scene.width >= columns) continue
    const [r, g, b] = color(scene.ndvi[i])
    image.data.set([r, g, b, 255], i * 4)
  }
  context.putImageData(image, 0, 0)
}

// Сравнение двух дат одного сезона со сдвигаемой границей.
export function comparator(scenes, { onPair } = {}) {
  const years = [...new Set(scenes.map(scene => scene.date.slice(0, 4)))].sort()
  let year = years.at(-1)
  let split = 0.5
  let revealed = false

  const before = h('canvas', { class: 'cmp-layer', width: scenes[0].width, height: scenes[0].height })
  const after = h('canvas', { class: 'cmp-layer cmp-after', width: scenes[0].width, height: scenes[0].height })
  const tagBefore = h('span', { class: 'cmp-tag cmp-tag-left' })
  const tagAfter = h('span', { class: 'cmp-tag cmp-tag-right' })
  const probe = h('span', { class: 'cmp-probe', hidden: true })
  const handle = h('button', {
    class: 'cmp-handle', type: 'button', role: 'slider', 'aria-label': 'Граница между двумя датами',
    'aria-valuemin': 0, 'aria-valuemax': 100,
  }, h('span', { class: 'cmp-grip', 'aria-hidden': 'true' }))
  const stage = h('div', { class: 'cmp-stage' }, before, after, tagBefore, tagAfter, handle, probe)

  const medianBefore = h('strong', { class: 'cmp-median' })
  const medianAfter = h('strong', { class: 'cmp-median' })
  const captionBefore = h('span', { class: 'cmp-caption' })
  const captionAfter = h('span', { class: 'cmp-caption' })
  const delta = h('p', { class: 'cmp-delta' })
  const toggle = h('div', { class: 'seg', role: 'group', 'aria-label': 'Сезон' }, years.map(value =>
    h('button', { type: 'button', class: 'seg-item', 'data-year': value, onclick: () => setYear(value) }, value)))

  function pair() {
    return scenes.filter(scene => scene.date.startsWith(year)).sort((a, b) => a.date.localeCompare(b.date))
  }

  function place() {
    stage.style.setProperty('--split', split * 100 + '%')
    handle.setAttribute('aria-valuenow', Math.round(split * 100))
  }

  function render() {
    const [first, second] = pair()
    paint(before, first)
    paint(after, second)
    tagBefore.textContent = date(first.date)
    tagAfter.textContent = date(second.date)
    captionBefore.textContent = 'Медиана ' + date(first.date)
    captionAfter.textContent = 'Медиана ' + date(second.date)
    medianBefore.textContent = number(first.median)
    medianAfter.textContent = number(second.median)
    const change = second.median - first.median
    delta.replaceChildren(
      h('span', { class: 'cmp-delta-value ' + (change < 0 ? 'is-down' : 'is-up') }, (change > 0 ? '+' : '') + number(change)),
      ' за ' + Math.round((new Date(second.date) - new Date(first.date)) / 864e5) + ' дней. Облака на тайле ' +
        number(first.cloudTile, 1) + ' % и ' + number(second.cloudTile, 1) + ' %, в окне по маске SCL ' +
        number(Math.max(first.cloudsInWindow, second.cloudsInWindow), 0) + ' %.')
    for (const button of toggle.children) button.classList.toggle('is-on', button.dataset.year === year)
    onPair?.(first, second)
  }

  function setYear(value) {
    year = value
    render()
  }

  // При первом показе снимок прорисовывается по столбцам слева направо.
  function reveal() {
    if (revealed) return
    revealed = true
    if (reduced()) return
    const start = performance.now()
    const duration = 1100
    function frame(now) {
      // Пару берём на каждом кадре: год могли переключить, пока снимок проявляется.
      const [first, second] = pair()
      const t = Math.min(1, (now - start) / duration)
      const columns = Math.ceil(first.width * (1 - Math.pow(1 - t, 2)))
      paint(before, first, columns)
      paint(after, second, columns)
      stage.style.setProperty('--scan', columns / first.width * 100 + '%')
      if (t < 1) requestAnimationFrame(frame)
      else stage.classList.remove('is-scanning')
    }
    stage.classList.add('is-scanning')
    requestAnimationFrame(frame)
  }

  function drag(event) {
    const box = stage.getBoundingClientRect()
    split = Math.max(0.04, Math.min(0.96, (event.clientX - box.left) / box.width))
    place()
  }
  stage.addEventListener('pointerdown', event => {
    if (event.button !== 0) return
    stage.setPointerCapture(event.pointerId)
    stage.classList.add('is-dragging')
    drag(event)
  })
  stage.addEventListener('pointermove', event => {
    if (stage.hasPointerCapture(event.pointerId)) drag(event)
    const box = stage.getBoundingClientRect()
    const x = (event.clientX - box.left) / box.width
    const y = (event.clientY - box.top) / box.height
    if (x < 0 || x >= 1 || y < 0 || y >= 1) return
    const [first, second] = pair()
    const scene = x < split ? first : second
    const column = Math.floor(x * scene.width)
    const row = Math.floor(y * scene.height)
    probe.hidden = false
    probe.textContent = 'NDVI ' + number(scene.ndvi[row * scene.width + column], 2) + ' · пиксель 10 × 10 м'
    probe.style.left = Math.min(x * 100, 62) + '%'
    probe.style.top = Math.max(y * 100 - 12, 2) + '%'
  })
  stage.addEventListener('pointerup', event => {
    stage.releasePointerCapture(event.pointerId)
    stage.classList.remove('is-dragging')
  })
  stage.addEventListener('pointerleave', () => { probe.hidden = true })
  handle.addEventListener('keydown', event => {
    const step = { ArrowLeft: -0.04, ArrowRight: 0.04 }[event.key]
    if (!step) return
    event.preventDefault()
    split = Math.max(0.04, Math.min(0.96, split + step))
    place()
  })

  place()
  render()
  const node = h('div', { class: 'cmp' },
    stage,
    h('div', { class: 'cmp-scale' }, h('span', {}, '0'), h('i', { style: { background: rampCss } }), h('span', {}, '1')),
    h('div', { class: 'cmp-readout' },
      h('div', {}, captionBefore, medianBefore),
      h('div', { class: 'cmp-readout-right' }, captionAfter, medianAfter)),
    delta)
  return { node, toggle, reveal, setYear }
}
