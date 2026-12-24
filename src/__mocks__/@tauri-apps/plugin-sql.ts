import type DatabasePlugin from '@tauri-apps/plugin-sql'
import type { QueryResult } from '@tauri-apps/plugin-sql'

export default class Database implements DatabasePlugin {
  constructor(public path: string) {}

  static async load(path: string) {
    return new Database(path)
  }

  static get(path: string) {
    return new Database(path)
  }

  async execute(_sql: string, _params?: unknown[]): Promise<QueryResult> {
    return { rowsAffected: 0, lastInsertId: 0 }
  }

  async select<T>(_sql: string, _params?: unknown[]): Promise<T> {
    return [] as unknown as T
  }

  async close(_db?: string): Promise<boolean> {
    return true
  }
}
