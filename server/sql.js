// Выполняет запрос к базе сервиса только на чтение. На сервере: docker compose exec app node server/sql.js "SELECT …"
// Без аргумента выполняется пример, который прослеживает путь каждого рубля от заявки и полиса до перевода и партии.
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'

const example = `SELECT c.id AS заявка, c.status AS состояние, p.id AS полис, f.area_ha AS гектаров,
  d.decision AS решение, d.independent_count AS источников, t.id AS перевод, t.amount_kopecks / 100 AS рублей,
  w.owner AS кому, b.id AS партия, s.system AS система_учёта
FROM claims c
JOIN policies p ON p.id = c.policy_id
JOIN fields f ON f.id = p.field_id
LEFT JOIN decisions d ON d.claim_id = c.id AND d.after_step = 'survey'
LEFT JOIN transfers t ON t.claim_id = c.id
LEFT JOIN wallets w ON w.id = t.to_wallet
LEFT JOIN batches b ON b.id = t.batch_id
LEFT JOIN sources s ON s.id = b.source_id
ORDER BY c.id, t.seq`

const sql = process.argv[2] || example
const path = process.argv[3] ?? process.env.POLE55_DB ?? fileURLToPath(new URL('../var/pole55.db', import.meta.url))
const db = new DatabaseSync(path, { readOnly: true })
try {
  const rows = db.prepare(sql).all()
  if (!process.argv[2]) console.log(sql + '\n')
  if (rows.length) console.table(rows.map(row => ({ ...row })))
  else console.log('Строк нет')
} catch (error) {
  console.error('Запрос не выполнен: ' + error.message)
  process.exitCode = 1
} finally {
  db.close()
}
