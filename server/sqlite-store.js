// Хранилище сервиса в SQLite. Тот же интерфейс, что у хранилища в памяти (service/store.js),
// поэтому код сервиса не зависит от места хранения данных. Таблицы создаются по docs/schema.sql, ограничения
// CHECK, UNIQUE и внешние ключи проверяет сама база. Нужен Node.js 22.13 или новее, в более ранних версиях модуль node:sqlite закрыт флагом.
import { readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import { lastNumber } from '../service/store.js'

const ddl = readFileSync(new URL('../docs/schema.sql', import.meta.url), 'utf8')

export function createSqliteStore(schema, path = ':memory:', { readOnly = false } = {}) {
  const db = new DatabaseSync(path, readOnly ? { readOnly: true } : {})
  db.exec('PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;')
  if (path !== ':memory:' && !readOnly) db.exec('PRAGMA journal_mode = WAL;')
  const exists = db.prepare("SELECT count(*) AS n FROM sqlite_master WHERE type = 'table' AND name = 'sources'").get().n > 0
  if (!exists) db.exec(ddl)

  const statements = new Map()
  const prepare = sql => {
    if (!statements.has(sql)) statements.set(sql, db.prepare(sql))
    return statements.get(sql)
  }
  const kind = (table, column) => schema[table].json?.includes(column) ? 'json' : schema[table].bool?.includes(column) ? 'bool' : 'plain'
  const toSql = (table, column, value) => {
    if (value === undefined || value === null) return null
    const type = kind(table, column)
    if (type === 'json') return JSON.stringify(value)
    if (type === 'bool') return value ? 1 : 0
    if (typeof value === 'boolean') return value ? 1 : 0
    return value
  }
  const fromSql = (table, row) => {
    if (!row) return null
    const out = {}
    for (const column of schema[table].columns) {
      const value = row[column]
      const type = kind(table, column)
      out[column] = value === null || value === undefined ? null : type === 'json' ? JSON.parse(value) : type === 'bool' ? value === 1 : value
    }
    return out
  }

  // Те же проверки, что в памяти, чтобы сообщения об ошибках не зависели от хранилища.
  function validate(table, row) {
    const definition = schema[table]
    if (!definition) throw new Error('Нет таблицы ' + table)
    for (const key of Object.keys(row)) {
      if (!definition.columns.includes(key)) throw new Error('В таблице ' + table + ' нет столбца ' + key)
    }
    for (const [column, target] of Object.entries(definition.refs)) {
      const value = row[column]
      if (value !== null && value !== undefined && !prepare('SELECT 1 FROM ' + target + ' WHERE id = ?').get(value)) {
        throw new Error('Внешний ключ ' + table + '.' + column + ' → ' + target + ': нет записи ' + value)
      }
    }
  }

  let depth = 0
  const api = {
    db,
    nextId(table, prefix) {
      const ids = prepare('SELECT id FROM ' + table + ' WHERE id LIKE ?').all(prefix + '-%').map(row => row.id)
      return prefix + '-' + String(lastNumber(ids, prefix) + 1).padStart(4, '0')
    },
    insert(table, row) {
      validate(table, row)
      if (typeof row.id !== 'string' || row.id === '') throw new Error('Нужен первичный ключ id в таблице ' + table)
      if (prepare('SELECT 1 FROM ' + table + ' WHERE id = ?').get(row.id)) throw new Error('В таблице ' + table + ' уже есть запись ' + row.id)
      const columns = Object.keys(row)
      prepare('INSERT INTO ' + table + ' (' + columns.join(', ') + ') VALUES (' + columns.map(() => '?').join(', ') + ')')
        .run(...columns.map(column => toSql(table, column, row[column])))
      return api.get(table, row.id)
    },
    update(table, id, patch) {
      const current = api.get(table, id)
      if (!current) throw new Error('В таблице ' + table + ' нет записи ' + id)
      const next = { ...current, ...patch, id }
      validate(table, next)
      const columns = Object.keys(patch).filter(column => column !== 'id')
      if (columns.length) {
        prepare('UPDATE ' + table + ' SET ' + columns.map(column => column + ' = ?').join(', ') + ' WHERE id = ?')
          .run(...columns.map(column => toSql(table, column, patch[column])), id)
      }
      return api.get(table, id)
    },
    get: (table, id) => fromSql(table, prepare('SELECT * FROM ' + table + ' WHERE id = ?').get(id)),
    all: table => prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all().map(row => fromSql(table, row)),
    find: (table, test) => api.all(table).filter(test),
    count: table => prepare('SELECT count(*) AS n FROM ' + table).get().n,
    clear() {
      api.transaction(() => {
        for (const table of Object.keys(schema).reverse()) prepare('DELETE FROM ' + table).run()
      })
    },
    // Вложенные вызовы идут внутри одной транзакции, и откат отменяет их все.
    transaction(fn) {
      if (depth > 0) return fn()
      db.exec('BEGIN IMMEDIATE')
      depth++
      try {
        const result = fn()
        db.exec('COMMIT')
        return result
      } catch (error) {
        db.exec('ROLLBACK')
        throw error
      } finally {
        depth--
      }
    },
    snapshot: () => ({ counters: {}, tables: Object.fromEntries(Object.keys(schema).map(table => [table, api.all(table)])) }),
    // Разрешены только запросы на чтение, запрос с изменением данных отклоняется.
    query(sql, ...params) {
      const statement = db.prepare(sql)
      if (!statement.sourceSQL.trim().toUpperCase().startsWith('SELECT') && !statement.sourceSQL.trim().toUpperCase().startsWith('WITH')) {
        throw new Error('Разрешены только запросы SELECT')
      }
      return statement.all(...params)
    },
    close: () => db.close(),
  }
  return api
}
