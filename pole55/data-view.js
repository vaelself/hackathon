import { h } from './dom.js'

// Заготовка раздела «Данные».
export function dataView(DATA, client) {
  const node = h('section', { class: 'view', hidden: true }, h('h1', {}, 'Данные'))
  return { node, show() {} }
}
