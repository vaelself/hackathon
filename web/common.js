const $ = selector => document.querySelector(selector)
const $$ = selector => [...document.querySelectorAll(selector)]
const rubles = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', minimumFractionDigits: 0 })
const money = kopecks => rubles.format(kopecks / 100)
const day = iso => iso.split('-').reverse().join('.')
const formatDates = text => text.replace(/\b\d{4}-\d{2}-\d{2}\b/g, day)

const names = { U1: 'Зона ЧС', U2: 'Страховое покрытие', U3: 'Ущерб на поле' }
const statuses = {
  confirmed: ['✓', 'Подтверждено'], negative: ['×', 'Не выполнено'],
  missing: ['…', 'Нет подтверждения'], conflict: ['!', 'Противоречие'], not_checked: ['–', 'Не проверено'],
}

function element(tag, content, className) {
  const el = document.createElement(tag)
  if (className) el.className = className
  if (content != null) el.textContent = content
  return el
}

function download(file, data, markdown = false) {
  const link = element('a')
  const content = markdown ? data : JSON.stringify(data, null, 2)
  const type = markdown ? 'text/markdown;charset=utf-8' : 'application/json'
  link.href = URL.createObjectURL(new Blob([content], { type }))
  link.download = file + (markdown ? '.md' : '.json')
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 1000)
}

export { $, $$, money, day, formatDates, names, statuses, element, download }
