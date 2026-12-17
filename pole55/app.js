import { h } from './dom.js'
import { DATA } from './data.js'
import { eventView } from './event.js'
import { claimView } from './claim.js'
import { trapsView } from './traps-view.js'
import { extrasView } from './extras.js'
import { createClient } from './client.js'
import { serviceView } from './service-view.js'
import { dataView } from './data-view.js'
import { rulesView } from './rules-view.js'
import { checkView } from './check-view.js'

const root = document.getElementById('app')
const tabs = [...document.querySelectorAll('[data-view]')]
const views = {}
const client = createClient()

function go(name) {
  if (!Object.hasOwn(views, name)) name = 'event'
  for (const tab of tabs) {
    const on = tab.dataset.view === name
    tab.classList.toggle('is-on', on)
    tab.setAttribute('aria-selected', on)
  }
  for (const [key, view] of Object.entries(views)) view.node.hidden = key !== name
  views[name].show?.()
  if (location.hash.slice(1) !== name) {
    try { history.replaceState(null, '', '#' + name) } catch { location.hash = name }
  }
  root.scrollTop = 0
  window.scrollTo(0, 0)
}

views.claim = claimView(DATA)
views.event = eventView(DATA, { goClaim: () => go('claim'), goService: () => go('service') })
views.traps = trapsView(DATA, {
  openInClaim(input, label) {
    views.claim.setInput(input, label, label + '. Заявка открыта из раздела «Ловушки».')
    go('claim')
    views.claim.run()
  },
})
views.extras = extrasView(DATA)
views.data = dataView(DATA, client)
views.service = serviceView(DATA, client)
views.rules = rulesView(DATA, client)
views.check = checkView(client)
root.replaceChildren(...tabs.map(tab => views[tab.dataset.view].node))

for (const tab of tabs) tab.addEventListener('click', () => go(tab.dataset.view))
addEventListener('hashchange', () => go(location.hash.slice(1)))
addEventListener('keydown', event => {
  if (event.ctrlKey || event.metaKey || event.altKey) return
  if (event.target.closest?.('textarea, input, select, dialog')) return
  const current = tabs.findIndex(tab => tab.classList.contains('is-on'))
  if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
    if (event.target.closest?.('[role="slider"]')) return
    const next = (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length
    go(tabs[next].dataset.view)
    return
  }
  if (tabs[current].dataset.view === 'claim' && views.claim.key(event)) event.preventDefault()
})

// Файл, брошенный мимо поля загрузки, не должен открыться вместо страницы.
for (const type of ['dragover', 'drop']) addEventListener(type, event => event.preventDefault())

document.documentElement.dataset.ready = 'true'
go(location.hash.slice(1) || 'event')
