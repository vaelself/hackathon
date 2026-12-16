import { h } from './dom.js'

// Заготовка раздела «Правила».
export function rulesView(DATA, client) {
  const node = h('section', { class: 'view', hidden: true }, h('h1', {}, 'Правила'))
  return { node, show() {} }
}
