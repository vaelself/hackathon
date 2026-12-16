import { h } from './dom.js'

// Заготовка раздела «Сервис».
export function serviceView(DATA, client) {
  const node = h('section', { class: 'view', hidden: true }, h('h1', {}, 'Сервис'))
  return { node, show() {} }
}
