import Database from '@tauri-apps/plugin-sql'
import { invoke } from '@tauri-apps/api/core'

const DB_PATH = 'sqlite:forge.db'

let dbPromise: Promise<Database> | null = null

export async function getDb(): Promise<Database> {
  if (!dbPromise) {
    dbPromise = Database.load(DB_PATH).catch((error) => {
      dbPromise = null
      throw error
    })
  }
  return dbPromise
}

/**
 * Runs an atomic callback on one native SQLite connection (60 second deadline).
 * Use only the supplied handle, await all queries, and do not nest this API or
 * withWriteLock. Any query error aborts the transaction, even if caught.
 * Each call accepts one SELECT/INSERT/UPDATE/DELETE/REPLACE/WITH statement.
 * Transaction control, DDL, connection PRAGMAs, and pool close are unsupported.
 * Direct getDb() writes are outside this JS mutex and may hit SQLite busy errors.
 */
export function withTransaction<T>(fn: (db: Database) => Promise<T>): Promise<T> {
  return withWriteLock(async () => {
    await getDb() // Plugin load completes migrations before native pool access.
    const token = await invoke<string>('transaction_begin')
    let closed = false
    let failed = false
    let failure: unknown
    const pending: Promise<unknown>[] = []
    const query = <R>(command: string, sql: string, bindValues: unknown[] = []): Promise<R> => {
      if (closed) return Promise.reject(new Error('Transaction is closed'))
      const result = invoke<R>(command, { token, query: sql, bindValues }).catch((error) => {
        if (!failed) failure = error
        failed = true
        throw error
      })
      // Observe even accidentally unawaited operations before committing.
      pending.push(result.catch(() => undefined))
      return result
    }
    const db: Database = {
      path: DB_PATH,
      execute: (sql, values) => query('transaction_execute', sql, values),
      select: <R>(sql: string, values?: unknown[]) => query<R>('transaction_select', sql, values),
      close: async () => { throw new Error('Cannot close a transaction database') },
    }
    try {
      const result = await fn(db)
      closed = true
      await Promise.all(pending)
      if (failed) throw failure
      await invoke('transaction_commit', { token })
      return result
    } catch (error) {
      closed = true
      await Promise.all(pending)
      // Native errors also abort; rollback is idempotent for an expired token.
      await invoke('transaction_rollback', { token }).catch(() => undefined)
      throw error
    } finally {
      closed = true
    }
  })
}

/**
 * FIFO mutex for participating JavaScript writers. This alone is not a SQL
 * transaction: use withTransaction for atomic multi-statement operations.
 */
let writeLock: Promise<void> = Promise.resolve()

export function withWriteLock<T>(fn: () => Promise<T>): Promise<T> {
  const prev = writeLock
  let resolve: () => void
  writeLock = new Promise<void>((r) => { resolve = r })
  return prev.then(fn).finally(() => resolve!())
}
