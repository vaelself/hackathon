// Рабочие дни для сроков из правил страхования. Нерабочие праздничные дни взяты из статьи 112
// Трудового кодекса. Переносы выходных, которые Правительство утверждает на каждый год, не учитываются.
export const holidays = ['01-01', '01-02', '01-03', '01-04', '01-05', '01-06', '01-07', '01-08',
  '02-23', '03-08', '05-01', '05-09', '06-12', '11-04']

export function isWorkingDay(iso) {
  const weekday = new Date(iso + 'T00:00:00Z').getUTCDay()
  return weekday !== 0 && weekday !== 6 && !holidays.includes(iso.slice(5))
}

// День, в который истекает срок из count рабочих дней после даты from.
export function addWorkingDays(from, count) {
  const date = new Date(from + 'T00:00:00Z')
  for (let left = count; left > 0;) {
    date.setUTCDate(date.getUTCDate() + 1)
    if (isWorkingDay(date.toISOString().slice(0, 10))) left -= 1
  }
  return date.toISOString().slice(0, 10)
}
