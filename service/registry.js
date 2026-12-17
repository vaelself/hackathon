// Реестр актов о режиме ЧС из выгрузок портала publication.pravo.gov.ru: Омская область с 2015 года и регионы 2026 года.
// Акт об отмене связывается с последним незакрытым актом о введении режима того же региона и органа.
// Это допущение: в заголовке акта об отмене номер отменяемого акта не указан, связь проверяет страховщик.
const intro = /^\s*(о введении режима чрезвычайной ситуации|об установлении (регионального|межмуниципального|муниципального|федерального|межрегионального)?.{0,40}уровня реагирования)/i
const cancel = /^\s*об отмене режима чрезвычайной ситуации/i

function levelOf(name) {
  const text = name.toLowerCase()
  if (text.includes('федеральн')) return 'federal'
  if (text.includes('межрегиональн')) return 'interregional'
  if (text.includes('регионального')) return 'regional'
  if (text.includes('межмуниципальн')) return 'intermunicipal'
  if (text.includes('муниципальн')) return 'municipal'
  return 'regional'
}

const days = (from, to) => (Date.parse(to) - Date.parse(from)) / 86400000
const issuerOf = title => String(title ?? '').split(/\s+от\s+\d/)[0].trim()

export function emergencyRegistry({ acts, regions }) {
  const rows = new Map()
  for (const item of acts?.items ?? []) rows.set(item.eoNumber, { ...item, region: 'Омская область' })
  for (const item of regions?.items ?? []) if (!rows.has(item.eoNumber)) rows.set(item.eoNumber, item)
  const all = [...rows.values()].map(item => ({
    region: item.region, number: item.number, date: item.documentDate, pub: item.eoNumber,
    name: String(item.name ?? '').replace(/\s+/g, ' ').trim(), issuer: issuerOf(item.title),
    url: item.url ?? 'http://publication.pravo.gov.ru/document/' + item.eoNumber,
  })).sort((a, b) => a.date.localeCompare(b.date))
  const intros = all.filter(row => intro.test(row.name)).map(row => ({ ...row, level: levelOf(row.name) }))
  // Каждый акт об отмене закрывает самый поздний ещё не закрытый режим того же региона и органа не старше года.
  for (const end of all.filter(row => cancel.test(row.name))) {
    const open = intros.filter(row => !row.revokedAt && row.region === end.region && row.issuer === end.issuer && row.date <= end.date && days(row.date, end.date) <= 366).at(-1)
    if (open) Object.assign(open, { revokedAt: end.date, revokedNumber: end.number, revokedPub: end.pub })
  }
  return intros.reverse()
}
