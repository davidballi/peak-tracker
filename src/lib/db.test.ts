import { beforeEach, describe, it, expect, vi } from 'vitest'
import Database from '@tauri-apps/plugin-sql'
import { invoke } from '@tauri-apps/api/core'
import { getDb, withTransaction, withWriteLock } from './db'

vi.mock('@tauri-apps/api/core', () => ({ invoke: vi.fn() }))

describe('withTransaction', () => {
  beforeEach(() => {
    vi.mocked(invoke).mockReset()
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === 'plugin:sql|load') return 'sqlite:forge.db'
      if (command === 'transaction_begin') return 'private-token'
      if (command === 'transaction_select') return [{ n: 1 }]
      if (command === 'transaction_execute') return { rowsAffected: 1, lastInsertId: 7 }
    })
  })

  it('retries a rejected plugin load before beginning', async () => {
    const load = vi.spyOn(Database, 'load')
      .mockRejectedValueOnce(new Error('load failed'))
    await expect(getDb()).rejects.toThrow('load failed')
    expect(await getDb()).toBeInstanceOf(Database)
    load.mockRestore()
  })

  it('commits conditional reads/writes and returns the callback result', async () => {
    const result = await withTransaction(async (db) => {
      expect(db.path).toBe('sqlite:forge.db')
      const rows = await db.select<{ n: number }[]>('SELECT ?', [1])
      if (rows[0].n) expect(await db.execute('INSERT INTO t VALUES (?)', [1]))
        .toEqual({ rowsAffected: 1, lastInsertId: 7 })
      return 42
    })
    expect(result).toBe(42)
    expect(invoke).toHaveBeenLastCalledWith('transaction_commit', { token: 'private-token' })
  })

  it('rolls back callback and commit errors, preserving the original error', async () => {
    const error = new Error('callback failed')
    await expect(withTransaction(async () => { throw error })).rejects.toBe(error)
    expect(invoke).toHaveBeenLastCalledWith('transaction_rollback', { token: 'private-token' })
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === 'transaction_begin') return 'private-token'
      throw error
    })
    await expect(withTransaction(async () => 1)).rejects.toBe(error)
    expect(invoke).toHaveBeenLastCalledWith('transaction_rollback', { token: 'private-token' })
  })

  it('rejects escaped handles and pool close', async () => {
    let escaped!: Database
    await withTransaction(async (db) => {
      escaped = db
      await expect(db.close()).rejects.toThrow('close')
    })
    await expect(escaped.select('SELECT 1')).rejects.toThrow('closed')
    await expect(escaped.execute('DELETE FROM t')).rejects.toThrow('closed')
  })

  it('does not run callback or rollback when begin fails', async () => {
    vi.mocked(invoke).mockRejectedValueOnce(new Error('busy'))
    const callback = vi.fn()
    await expect(withTransaction(callback)).rejects.toThrow('busy')
    expect(callback).not.toHaveBeenCalled()
    expect(invoke).toHaveBeenCalledTimes(1)
  })

  it('rolls back a query failure even if the callback catches it', async () => {
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === 'transaction_begin') return 'private-token'
      if (command === 'transaction_execute') throw new Error('constraint')
    })
    await expect(withTransaction(async (db) => {
      await db.execute('bad').catch(() => undefined)
    })).rejects.toThrow('constraint')
    expect(invoke).toHaveBeenLastCalledWith('transaction_rollback', { token: 'private-token' })
  })

  it('shares the FIFO mutex with participating writes', async () => {
    const order: string[] = []
    await Promise.all([
      withWriteLock(async () => { order.push('before') }),
      withTransaction(async () => {
        order.push('transaction')
        await new Promise((resolve) => setTimeout(resolve, 5))
        order.push('callback done')
      }),
      withWriteLock(async () => { order.push('after') }),
    ])
    expect(order).toEqual(['before', 'transaction', 'callback done', 'after'])
  })

  it('waits for in-flight queries before committing', async () => {
    let resolveQuery!: (value: unknown) => void
    vi.mocked(invoke).mockImplementation(async (command) => {
      if (command === 'transaction_begin') return 'private-token'
      if (command === 'transaction_execute') return new Promise((resolve) => { resolveQuery = resolve })
    })
    const transaction = withTransaction(async (db) => { void db.execute('INSERT INTO t VALUES (1)') })
    await vi.waitFor(() => expect(resolveQuery).toBeTypeOf('function'))
    expect(invoke).not.toHaveBeenCalledWith('transaction_commit', expect.anything())
    resolveQuery({ rowsAffected: 1 })
    await transaction
    expect(invoke).toHaveBeenLastCalledWith('transaction_commit', { token: 'private-token' })
  })

  it('finishes plugin initialization before native begin', async () => {
    vi.resetModules()
    const { withTransaction: freshTransaction } = await import('./db')
    const { default: FreshDatabase } = await import('@tauri-apps/plugin-sql')
    let finishLoad!: (db: Database) => void
    const load = vi.spyOn(FreshDatabase, 'load').mockImplementationOnce(() => new Promise((resolve) => { finishLoad = resolve }))
    const transaction = freshTransaction(async () => 1)
    await vi.waitFor(() => expect(finishLoad).toBeTypeOf('function'))
    expect(invoke).not.toHaveBeenCalled()
    finishLoad(new Database('sqlite:forge.db'))
    await expect(transaction).resolves.toBe(1)
    load.mockRestore()
  })
})

describe('withWriteLock', () => {
  it('single function returns result', async () => {
    const result = await withWriteLock(() => Promise.resolve(42))
    expect(result).toBe(42)
  })

  it('two concurrent calls resolve in order', async () => {
    const order: number[] = []
    const a = withWriteLock(async () => {
      await new Promise((r) => setTimeout(r, 20))
      order.push(1)
      return 'a'
    })
    const b = withWriteLock(async () => {
      order.push(2)
      return 'b'
    })
    const [ra, rb] = await Promise.all([a, b])
    expect(ra).toBe('a')
    expect(rb).toBe('b')
    expect(order).toEqual([1, 2])
  })

  it('releases lock on error so subsequent call succeeds', async () => {
    const failed = withWriteLock(() => Promise.reject(new Error('fail')))
    await expect(failed).rejects.toThrow('fail')
    const result = await withWriteLock(() => Promise.resolve('ok'))
    expect(result).toBe('ok')
  })

  it('propagates errors', async () => {
    await expect(
      withWriteLock(() => Promise.reject(new Error('boom'))),
    ).rejects.toThrow('boom')
  })

  it('three concurrent calls resolve in FIFO order', async () => {
    const order: number[] = []
    const a = withWriteLock(async () => {
      await new Promise((r) => setTimeout(r, 10))
      order.push(1)
    })
    const b = withWriteLock(async () => {
      await new Promise((r) => setTimeout(r, 5))
      order.push(2)
    })
    const c = withWriteLock(async () => {
      order.push(3)
    })
    await Promise.all([a, b, c])
    expect(order).toEqual([1, 2, 3])
  })
})
