import { useCallback, useState } from 'react'
import { getDb, withWriteLock } from '../lib/db'
import { useSettingsStore, parseSettings, type SettingsKey } from '../store/settingsStore'

export async function loadSettings() {
  const db = await getDb()
  const rows = await db.select<Array<{ key: string; value: string }>>('SELECT key, value FROM user_settings')
  useSettingsStore.getState().setRaw(Object.fromEntries(rows.map(row => [row.key, row.value])))
}

export function useSettings() {
  const { raw, loaded, updateSetting } = useSettingsStore()
  const [saveError, setSaveError] = useState<string | null>(null)

  const setSetting = useCallback(
    async (key: SettingsKey, value: string) => {
      try {
        await withWriteLock(async () => {
          const db = await getDb()
          await db.execute('INSERT OR REPLACE INTO user_settings (key, value) VALUES (?, ?)', [key, value])
          updateSetting(key, value)
        })
        setSaveError(null)
      } catch (error) {
        setSaveError(`Could not save setting: ${error instanceof Error ? error.message : String(error)}`)
        throw error
      }
    },
    [updateSetting],
  )

  return {
    settings: parseSettings(raw),
    loaded,
    setSetting,
    saveError,
  }
}
