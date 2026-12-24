import { withTransaction } from './db'

export async function resetAllData(): Promise<void> {
  await withTransaction(async (db) => {
    // Notes can have two null parents. All other program data, including
    // training max history, belongs to the program through ON DELETE CASCADE.
    await db.execute('DELETE FROM exercise_notes')
    await db.execute('DELETE FROM programs')
    await db.execute('DELETE FROM body_weight_log')
    await db.execute('DELETE FROM user_settings')
  })

  // Timers and choices are in-memory only when the WebView blocks storage.
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (key?.startsWith('forge:timer:') || key?.startsWith('forge:choices:')) {
        localStorage.removeItem(key)
      }
    }
  } catch (error) {
    if (!(error instanceof DOMException && error.name === 'SecurityError')) throw error
  }
}
