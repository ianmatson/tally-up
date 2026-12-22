import { expect, it } from 'vitest'
import { migratedDatabase } from './harness'

type Row = Record<string, string | number>

// Deleting a row looks for others that point at it. Without an index, that reads the whole table for every row deleted.
it('has an index for every foreign key', () => {
  const db = migratedDatabase()
  const rows = (sql: string) => db.prepare(sql).all() as Row[]
  const missing = rows("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").flatMap(({ name: table }) => {
    const keyColumn = rows(`PRAGMA table_info(${table})`).find((column) => column.pk === 1)?.name
    // A partial index does not count: it leaves out rows the delete has to find.
    const indexed = rows(`PRAGMA index_list(${table})`).filter((index) => !index.partial).map((index) => rows(`PRAGMA index_info(${index.name})`)[0].name)
    const leading = new Set([keyColumn, ...indexed])
    const keys = Object.values(Object.groupBy(rows(`PRAGMA foreign_key_list(${table})`), (row) => String(row.id)))
    return keys.map((key) => key!.map((row) => row.from)).filter((columns) => !columns.some((column) => leading.has(column))).map((columns) => `${table}(${columns})`)
  })
  expect(missing).toEqual([])
})
