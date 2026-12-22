import { DatabaseSync } from 'node:sqlite'
import { readFileSync } from 'node:fs'

// SQLite exercises the actual application SQL. This shim deliberately only
// covers the D1 APIs in use and doesn't simulate edge latency or replication.
export function database(initialize=true) {
  const sqlite = new DatabaseSync(':memory:')
  sqlite.exec('PRAGMA foreign_keys = ON')
  if(initialize) sqlite.exec(readFileSync(new URL('../database/schema.sql', import.meta.url), 'utf8'))

  function prepare(sql, params = []) {
    function execute() {
      const results = sqlite.prepare(sql).all(...params)
      const meta = sqlite.prepare('SELECT changes() AS changes, last_insert_rowid() AS last_row_id').get()
      return { results, meta, success: true }
    }
    return {
      bind(...values) {
        if (values.length > 100) throw new Error('D1 parameter limit')
        return prepare(sql, values)
      },
      async first(column) {
        const row = sqlite.prepare(sql).get(...params)
        if (!row) return null
        return column === undefined ? row : row[column]
      },
      async all() { return execute() },
      async run() { return execute() },
      async raw() { return sqlite.prepare(sql).all(...params).map(Object.values) },
      execute
    }
  }
  return {
    prepare,
    async batch(statements) {
      sqlite.exec('BEGIN')
      try {
        const result = statements.map(statement => statement.execute())
        sqlite.exec('COMMIT')
        return result
      } catch (error) {
        sqlite.exec('ROLLBACK')
        throw error
      }
    },
    async exec(sql) { sqlite.exec(sql) },
    close() { sqlite.close() }
  }
}

export function update(text, id = 1234567890123, update_id = 80) {
  const from = { id, is_bot: false, username: 'tester' + id }
  return { update_id, message: {
    message_id: update_id, from, chat: { id, type: 'private' }, text
  } }
}

export function callback(data, id, number) {
  const { message, update_id } = update('', id, number)
  return { update_id, callback_query: {
    id: String(update_id), from: message.from, data,
    message: { ...message, from: { id: 321, is_bot: true } }
  } }
}
