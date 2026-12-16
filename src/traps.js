// Собирает вариант заявки из базового входа и набора замен. null удаляет документ.
export function applyPatch(base, patch = {}) {
  const input = structuredClone(base)
  Object.assign(input.policy, patch.policy)
  Object.assign(input.event, patch.event)
  for (const [id, change] of Object.entries(patch.evidence ?? {})) {
    const index = input.evidence.findIndex(record => record.id === id)
    if (change === null) {
      if (index >= 0) input.evidence.splice(index, 1)
    } else if (index >= 0) Object.assign(input.evidence[index], change)
    else input.evidence.push({ id, ...change })
  }
  return input
}
