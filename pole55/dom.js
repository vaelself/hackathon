// Мелкие помощники для разметки, чисел и анимации.
export function h(tag, attrs = {}, ...children) {
  const svg = ['svg', 'path', 'circle', 'line', 'rect', 'text', 'g', 'polyline', 'tspan', 'defs', 'clipPath'].includes(tag)
  const node = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag)
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value === false || value === null || value === undefined) continue
    if (key === 'class') node.setAttribute('class', value)
    else if (key === 'text') node.textContent = value
    else if (key === 'html') node.innerHTML = value
    else if (key.startsWith('on')) node.addEventListener(key.slice(2), value)
    else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value)
    else node.setAttribute(key, value === true ? '' : value)
  }
  for (const child of children.flat(Infinity)) {
    if (child === false || child === null || child === undefined) continue
    node.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
  return node
}

// Встроенный replaceChildren превращает null в текст, поэтому пустые значения отбрасываются.
export function fill(node, ...children) {
  node.replaceChildren(...children.flat(Infinity).filter(child => child !== null && child !== undefined && child !== false))
  return node
}

const months = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря']
const rubles = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 2 })

export const money = kopecks => rubles.format(kopecks / 100) + ' ₽'
export const number = (value, digits = 3) => value.toFixed(digits).replace('.', ',').replace('-', '−')
export const signed = (value, digits = 3) => (value > 0 ? '+' : '') + number(value, digits)

export function date(iso, { year = false } = {}) {
  // В чужой заявке дата может быть в любом виде. Нераспознанное значение выводится как есть.
  if (typeof iso !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return String(iso)
  const [y, m, d] = iso.split('-').map(Number)
  return d + ' ' + months[m - 1] + (year ? ' ' + y : '')
}

export function plural(count, [one, few, many]) {
  const tail = Math.abs(count) % 100
  if (tail >= 11 && tail <= 14) return many
  return [many, one, few, few, few][tail % 10] ?? many
}

export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches

// Пауза, которую можно пропустить: при skip.now все ожидания завершаются сразу.
export function pause(ms, skip) {
  if (reduced() || skip?.now) return Promise.resolve()
  return new Promise(resolve => {
    const timer = setTimeout(done, ms)
    function done() {
      clearTimeout(timer)
      skip?.waiters.delete(done)
      resolve()
    }
    skip?.waiters.add(done)
  })
}

export function skipper() {
  const skip = { now: false, waiters: new Set(), finish() {
    skip.now = true
    for (const done of [...skip.waiters]) done()
  } }
  return skip
}

export function countUp(node, from, to, ms, format, skip) {
  if (reduced() || skip?.now || from === to) {
    node.textContent = format(to)
    return Promise.resolve()
  }
  return new Promise(resolve => {
    const start = performance.now()
    function frame(now) {
      const t = skip?.now ? 1 : Math.min(1, (now - start) / ms)
      const eased = 1 - Math.pow(1 - t, 3)
      node.textContent = format(Math.round((from + (to - from) * eased) / 100) * 100)
      if (t < 1) requestAnimationFrame(frame)
      else {
        node.textContent = format(to)
        resolve()
      }
    }
    requestAnimationFrame(frame)
  })
}

export function copy(text, button) {
  const done = () => {
    button.dataset.label ??= button.textContent
    button.textContent = 'Скопировано'
    clearTimeout(button.timer)
    button.timer = setTimeout(() => { button.textContent = button.dataset.label }, 1400)
  }
  if (navigator.clipboard?.writeText) navigator.clipboard.writeText(text).then(done, fallback)
  else fallback()
  function fallback() {
    const area = h('textarea', { style: { position: 'fixed', opacity: 0 } }, text)
    document.body.append(area)
    area.select()
    try { document.execCommand('copy'); done() } catch { /* буфер недоступен */ }
    area.remove()
  }
}

// В распакованном комплекте PDF и слайды лежат рядом с приложением.
export function material(path) {
  return location.protocol === 'file:' ? path : 'https://vaelself.github.io/hackathon/' + path
}
