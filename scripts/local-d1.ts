import type { DatabaseSync, SQLInputValue } from 'node:sqlite'

// D1 surface used by investigation tools and SQLite integration tests.
export function localD1(sqlite: DatabaseSync) {
  function prepare(sql: string, args: SQLInputValue[] = []) {
    const statement = sqlite.prepare(sql)
    // Node SQLite treats numbered placeholders as named parameters.
    const params = /\?\d+/.test(sql)
      ? [Object.fromEntries(args.map((v, i) => ['?' + (i + 1), v]))]
      : args
    return {
      bind: (...values: SQLInputValue[]) => prepare(sql, values),
      first: () => statement.get(...params) ?? null,
      all: () => ({ results: statement.all(...params) }),
      run: () => ({ meta: statement.run(...params) }),
    }
  }
  function batch(items: ReturnType<typeof prepare>[]) {
    sqlite.exec('BEGIN')
    try {
      const results = items.map(s => s.all())
      sqlite.exec('COMMIT')
      return results
    } catch (error) {
      sqlite.exec('ROLLBACK')
      throw error
    }
  }
  return { prepare, batch } as unknown as D1Database
}
