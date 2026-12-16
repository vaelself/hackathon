// Небольшое табличное хранилище с первичными и внешними ключами. Работает в памяти,
// сервер сохраняет снимок в файл. Схема совместима с PostgreSQL и SQLite: docs/schema.sql.
export function createStore(schema, snapshot) {
  const tables = Object.fromEntries(Object.keys(schema).map(name => [name, new Map()]))
  const counters = {}
  let depth = 0

  function validate(table, row) {
    const definition = schema[table]
    if (!definition) throw new Error('Нет таблицы ' + table)
    for (const key of Object.keys(row)) {
      if (!definition.columns.includes(key)) throw new Error('В таблице ' + table + ' нет столбца ' + key)
    }
    for (const [column, target] of Object.entries(definition.refs)) {
      const value = row[column]
      if (value !== null && value !== undefined && !tables[target].has(value)) {
        throw new Error('Внешний ключ ' + table + '.' + column + ' → ' + target + ': нет записи ' + value)
      }
    }
  }

  const api = {
    // Следующий номер не меньше уже занятого: снимок без счётчиков не даст повторов.
    nextId(table, prefix) {
      counters[table] = Math.max(counters[table] ?? 0, lastNumber([...tables[table].keys()], prefix)) + 1
      return prefix + '-' + String(counters[table]).padStart(4, '0')
    },
    insert(table, row) {
      validate(table, row)
      if (typeof row.id !== 'string' || row.id === '') throw new Error('Нужен первичный ключ id в таблице ' + table)
      if (tables[table].has(row.id)) throw new Error('В таблице ' + table + ' уже есть запись ' + row.id)
      tables[table].set(row.id, structuredClone(row))
      return structuredClone(row)
    },
    update(table, id, patch) {
      const current = tables[table]?.get(id)
      if (!current) throw new Error('В таблице ' + table + ' нет записи ' + id)
      const next = { ...current, ...patch, id }
      validate(table, next)
      tables[table].set(id, structuredClone(next))
      return structuredClone(next)
    },
    get: (table, id) => structuredClone(tables[table]?.get(id) ?? null),
    all: table => [...tables[table].values()].map(row => structuredClone(row)),
    find: (table, test) => [...tables[table].values()].filter(test).map(row => structuredClone(row)),
    count: table => tables[table].size,
    // Всё или ничего: при ошибке внутри fn хранилище возвращается к состоянию до вызова.
    transaction(fn) {
      if (depth > 0) return fn()
      const before = api.snapshot()
      depth++
      try {
        return fn()
      } catch (error) {
        for (const rows of Object.values(tables)) rows.clear()
        for (const key of Object.keys(counters)) delete counters[key]
        Object.assign(counters, before.counters)
        for (const [name, rows] of Object.entries(before.tables)) for (const row of rows) tables[name].set(row.id, row)
        throw error
      } finally {
        depth--
      }
    },
    clear() {
      for (const rows of Object.values(tables)) rows.clear()
      for (const key of Object.keys(counters)) delete counters[key]
    },
    snapshot: () => structuredClone({ counters, tables: Object.fromEntries(
      Object.entries(tables).map(([name, rows]) => [name, [...rows.values()]])) }),
  }
  if (snapshot) {
    Object.assign(counters, snapshot.counters)
    // Порядок таблиц в схеме — от справочников к зависимым, поэтому ключи проверяются при восстановлении.
    for (const name of Object.keys(schema)) for (const row of snapshot.tables[name] ?? []) api.insert(name, row)
  }
  return api
}

// Наибольший номер среди ключей вида ПРЕФИКС-0001.
export function lastNumber(ids, prefix) {
  let max = 0
  for (const id of ids) {
    if (id.startsWith(prefix + '-')) {
      const number = Number(id.slice(prefix.length + 1))
      if (Number.isInteger(number) && number > max) max = number
    }
  }
  return max
}
