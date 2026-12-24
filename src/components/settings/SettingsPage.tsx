import { useId, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { useSettings } from '../../hooks/useSettings'
import { useBodyWeight } from '../../hooks/useBodyWeight'
import { ConfirmModal } from '../ui/ConfirmModal'
import { ModalSheet } from '../ui/ModalSheet'
import { displayWeight, storedWeight } from '../../lib/units'
import { buildCsvString, buildJsonBackup, shareFile } from '../../lib/export'
import { flushWorkoutWrites } from '../../hooks/useWorkoutLog'
import type { SettingsKey, UnitSystem, Theme, TmRule } from '../../store/settingsStore'

interface SettingsPageProps {
  onClose: () => void
  onReset: () => Promise<void>
  programId: string
}

// ── Reusable row components ──────────────────────────────────────────────────

function SectionHeader({ title }: { title: string }) {
  return (
    <div className="text-[12px] uppercase tracking-wide text-muted font-semibold px-4 pt-6 pb-2">
      {title}
    </div>
  )
}

function SectionCard({ children }: { children: React.ReactNode }) {
  return (
    <div className="bg-card rounded-xl border border-border mx-4">
      {children}
    </div>
  )
}

function SettingRow({
  label,
  children,
  last = false,
  labelId,
}: {
  label: string
  children: React.ReactNode
  last?: boolean
  labelId?: string
}) {
  return (
    <div
      className={`px-4 py-3 flex justify-between items-center min-h-[48px] ${
        last ? '' : 'border-b border-border'
      }`}
    >
      <span id={labelId} className="text-[16px] text-text">{label}</span>
      {children}
    </div>
  )
}

function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { label: string; value: T }[]
  value: T
  onChange: (v: T) => void
}) {
  return (
    <div className="flex border border-border-elevated rounded-lg overflow-hidden">
      {options.map((opt) => (
        <button
          key={opt.value}
          onClick={() => onChange(opt.value)}
          aria-pressed={value === opt.value}
          className={`px-3 py-1.5 text-[15px] font-medium min-w-[48px] min-h-[44px] border-none cursor-pointer active:opacity-80 ${
            value === opt.value
              ? 'bg-accent text-bg'
              : 'bg-transparent text-muted'
          }`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  )
}

function Toggle({
  value,
  onChange,
  labelledBy,
}: {
  value: boolean
  onChange: (v: boolean) => void
  labelledBy: string
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={value}
      aria-labelledby={labelledBy}
      onClick={() => onChange(!value)}
      className="relative w-[50px] min-w-[44px] min-h-[44px] shrink-0 border-none bg-transparent cursor-pointer rounded-full focus-visible:outline-accent active:opacity-80"
    >
      <span aria-hidden="true" className={`absolute left-0 top-1/2 -translate-y-1/2 w-[50px] h-[28px] rounded-full transition-colors ${value ? 'bg-accent' : 'bg-border-elevated'}`}>
        <span
          className={`absolute left-0 top-[2px] w-[24px] h-[24px] bg-white rounded-full transition-transform ${
            value ? 'translate-x-[24px]' : 'translate-x-[2px]'
          }`}
        />
      </span>
    </button>
  )
}

function NumberSetting({
  label,
  value,
  unit,
  onSave,
  last = false,
}: {
  label: string
  value: number
  unit: UnitSystem | '%'
  onSave: (value: number) => void
  last?: boolean
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const [error, setError] = useState('')

  function save() {
    const next = Number(draft?.trim().replace(',', '.'))
    if (!Number.isFinite(next) || next <= 0 || (unit === '%' && next > 20)) {
      setError(unit === '%' ? 'Enter a percentage above 0 and up to 20%.' : 'Enter a positive weight.')
      return
    }
    // Accepting a rounded kg display must not change the original lb value.
    if (next !== value) onSave(next)
    setDraft(null)
  }

  return (
    <SettingRow label={label} last={last}>
      {draft === null ? (
        <button
          onClick={() => { setDraft(String(value)); setError('') }}
          className="bg-transparent border border-border-elevated rounded text-accent px-2.5 py-1.5 min-w-[44px] min-h-[44px] text-[16px] cursor-pointer font-mono active:border-accent"
        >
          {value}{unit === '%' ? '%' : ` ${unit}`}
        </button>
      ) : (
        <div className="max-w-[175px]">
          <div className="flex items-center gap-1">
            <input
              type="text"
              inputMode="decimal"
              aria-label={`${label} (${unit})`}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={(e) => e.currentTarget.select()}
              className="min-w-0 w-[80px] min-h-[44px] bg-bg border border-border-elevated rounded text-accent px-1.5 py-1.5 text-[16px] font-mono"
              autoFocus
              onKeyDown={(e) => {
                if (e.key === 'Enter') save()
                if (e.key === 'Escape') setDraft(null)
              }}
            />
            <span className="text-muted">{unit}</span>
            <button
              onClick={save}
              className="bg-success border-none rounded text-white px-3 py-1.5 min-h-[44px] text-[15px] cursor-pointer active:opacity-80"
            >
              Done
            </button>
          </div>
          {error && <div role="alert" className="pt-1 text-danger text-sm">{error}</div>}
        </div>
      )}
    </SettingRow>
  )
}

function errorMessage(error: unknown, action: string) {
  const detail = error instanceof Error || error instanceof DOMException ? error.message : typeof error === 'string' ? error : ''
  return detail ? `${action}: ${detail}` : `${action}. Please try again.`
}

const LB_PLATES = [45, 35, 25, 10, 5, 2.5]
const KG_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25]

const TM_RULES = {
  e1rm: 'Use the best completed Week 3 estimated max if it beats your training max. Otherwise add one rounding step.',
  fixed: 'Add the same weight to each training max for the next block.',
  percent: 'Increase each training max by the selected percentage for the next block.',
}

// ── Main component ───────────────────────────────────────────────────────────

export function SettingsPage({ onClose, onReset, programId }: SettingsPageProps) {
  const hapticsLabelId = useId()
  const autoAdvanceLabelId = useId()
  const { settings, setSetting: persistSetting, saveError } = useSettings()
  const { history: bwHistory, logWeight } = useBodyWeight()
  const [settingError, setSettingError] = useState('')
  const [showResetConfirm, setShowResetConfirm] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [resetError, setResetError] = useState('')
  const [exporting, setExporting] = useState<'CSV' | 'JSON' | null>(null)
  const [exportWarning, setExportWarning] = useState<'CSV' | 'JSON' | null>(null)
  const [exportError, setExportError] = useState('')
  const [showBwLog, setShowBwLog] = useState(false)
  const [bwLogValue, setBwLogValue] = useState('')
  const [loggingWeight, setLoggingWeight] = useState(false)
  const [weightError, setWeightError] = useState('')
  const unit = settings.unitSystem
  const roundingStep = unit === 'kg' ? `${displayWeight(5, unit)} kg (5 lb)` : '5 lb'

  async function setSetting(key: SettingsKey, value: string) {
    setSettingError('')
    try {
      await persistSetting(key, value)
    } catch (error) {
      setSettingError(errorMessage(error, 'Could not save settings'))
    }
  }

  async function handleLogWeight() {
    const value = Number(bwLogValue.trim().replace(',', '.'))
    if (!Number.isFinite(value) || value <= 0) {
      setWeightError('Enter a positive body weight.')
      return
    }
    setLoggingWeight(true)
    setWeightError('')
    try {
      await logWeight(value, unit)
      setShowBwLog(false)
    } catch (error) {
      setWeightError(errorMessage(error, 'Could not save body weight'))
    } finally {
      setLoggingWeight(false)
    }
  }

  async function handleReset() {
    setResetting(true)
    setResetError('')
    try {
      await onReset()
      setShowResetConfirm(false)
    } catch (error) {
      setResetError(errorMessage(error, 'Could not reset data'))
    } finally {
      setResetting(false)
    }
  }

  async function exportSavedData(format: 'CSV' | 'JSON') {
    setExporting(format)
    setExportError('')
    try {
      const date = new Date().toISOString().split('T')[0]
      if (format === 'CSV') {
        await shareFile(await buildCsvString(programId), `forge-export-${date}.csv`, 'text/csv')
      } else {
        await shareFile(await buildJsonBackup(programId), `forge-backup-${date}.json`, 'application/json')
      }
    } catch (error) {
      setExportError(errorMessage(error, `${format} export failed`))
    } finally {
      setExporting(null)
    }
  }

  async function handleExport(format: 'CSV' | 'JSON') {
    setExportError('')
    setExporting(format)
    try {
      await flushWorkoutWrites()
    } catch {
      setExporting(null)
      setExportWarning(format)
      return
    }
    await exportSavedData(format)
  }

  function togglePlate(plate: number) {
    const current = settings.availablePlates
    const next = current.includes(plate)
      ? current.filter((p) => p !== plate)
      : [...current, plate].sort((a, b) => b - a)
    setSetting(unit === 'kg' ? 'available_plates_kg' : 'available_plates', JSON.stringify(next))
  }

  return (
    <motion.div
      className="fixed inset-0 bg-bg z-[200] flex flex-col pt-[env(safe-area-inset-top)]"
      initial={{ y: '100%' }}
      animate={{ y: 0 }}
      exit={{ y: '100%' }}
      transition={{ type: 'spring', damping: 30, stiffness: 300 }}
    >
      {/* Header */}
      <div className="flex justify-between items-center px-4 py-3 border-b border-border-elevated">
        <button
          onClick={onClose}
          aria-label="Close settings"
          className="min-w-[44px] min-h-[44px] flex items-center justify-center bg-transparent border-none text-muted cursor-pointer active:text-accent"
        >
          <svg className="w-6 h-6" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M19 12H5"/><path d="M12 19l-7-7 7-7"/></svg>
        </button>
        <div className="text-[19px] font-bold text-accent">Settings</div>
        <div className="w-[44px]" />
      </div>

      {(settingError || saveError) && (
        <div role="alert" className="px-4 py-2 text-danger">{settingError || saveError}</div>
      )}
      <div className="flex-1 overflow-y-auto pb-[calc(32px+env(safe-area-inset-bottom))]">

        {/* ── UNITS ─────────────────────────────────────────── */}
        <SectionHeader title="Units" />
        <SectionCard>
          <SettingRow label="Weight Unit">
            <SegmentedControl
              options={[
                { label: 'lb', value: 'lb' as UnitSystem },
                { label: 'kg', value: 'kg' as UnitSystem },
              ]}
              value={settings.unitSystem}
              onChange={(v) => setSetting('unit_system', v)}
            />
          </SettingRow>
          <SettingRow label="Body Weight" last>
            <button
              onClick={() => {
                setBwLogValue(settings.bodyWeight > 0 ? String(displayWeight(settings.bodyWeight, unit)) : '')
                setWeightError('')
                setShowBwLog(true)
              }}
              className="bg-transparent border border-border-elevated rounded text-accent px-2.5 py-1.5 min-h-[44px] text-[16px] cursor-pointer font-mono active:border-accent"
            >
              {settings.bodyWeight > 0 ? `${displayWeight(settings.bodyWeight, unit)} ${unit}` : 'Not set'}
            </button>
          </SettingRow>
        </SectionCard>

        {/* ── PROGRESSION ───────────────────────────────────── */}
        <SectionHeader title="Progression" />
        <SectionCard>
          <SettingRow label="TM Strategy" last={settings.tmRuleDefault === 'e1rm'}>
            <SegmentedControl
              options={[
                { label: 'e1RM', value: 'e1rm' as TmRule },
                { label: 'Fixed', value: 'fixed' as TmRule },
                { label: '%', value: 'percent' as TmRule },
              ]}
              value={settings.tmRuleDefault}
              onChange={(v) => setSetting('tm_rule_default', v)}
            />
          </SettingRow>
          {settings.tmRuleDefault === 'fixed' && (
            <NumberSetting
              key={unit}
              label="Default Increment"
              value={displayWeight(settings.tmIncrementDefault, unit)}
              unit={unit}
              onSave={(value) => setSetting('tm_increment_default', String(storedWeight(value, unit)))}
              last
            />
          )}
          {settings.tmRuleDefault === 'percent' && (
            <NumberSetting
              label="Default Increase"
              value={settings.tmPercentDefault}
              unit="%"
              onSave={(value) => setSetting('tm_percent_default', String(value))}
              last
            />
          )}
          <div className="px-4 pb-3 text-sm text-muted space-y-2">
            <p>{TM_RULES[settings.tmRuleDefault]}</p>
            <p>New block training maxes round to the nearest {roundingStep}, never decrease and increase by at most 20%.</p>
            <p>5/3/1 Athletic always carries maxes forward unchanged. Adjust them manually.</p>
          </div>
        </SectionCard>

        {/* ── PLATE CALCULATOR ──────────────────────────────── */}
        <SectionHeader title="Plate Calculator" />
        <SectionCard>
          <NumberSetting
            key={unit}
            label="Bar Weight"
            value={Math.round(settings.barWeight * 100) / 100}
            unit={unit}
            onSave={(value) => setSetting(
              unit === 'kg' ? 'bar_weight_kg' : 'bar_weight',
              String(unit === 'kg' ? value : storedWeight(value, unit)),
            )}
          />
          <SettingRow label="Available Plates" last>
            <div className="flex gap-1.5 flex-wrap justify-end">
              {(unit === 'kg' ? KG_PLATES : LB_PLATES).map((plate) => (
                <button
                  key={plate}
                  type="button"
                  onClick={() => togglePlate(plate)}
                  aria-pressed={settings.availablePlates.includes(plate)}
                  className={`px-2 py-1 rounded-md text-[14px] font-mono cursor-pointer border transition-colors min-h-[44px] min-w-[44px] active:border-accent ${
                    settings.availablePlates.includes(plate)
                      ? 'bg-accent/[0.15] border-accent text-accent'
                      : 'bg-transparent border-border-elevated text-faint'
                  }`}
                >
                  {plate} {unit}
                </button>
              ))}
            </div>
          </SettingRow>
        </SectionCard>

        {/* ── PREFERENCES ───────────────────────────────────── */}
        <SectionHeader title="Preferences" />
        <SectionCard>
          <SettingRow label="Theme">
            <SegmentedControl
              options={[
                { label: 'Dark', value: 'dark' as Theme },
                { label: 'OLED', value: 'oled' as Theme },
              ]}
              value={settings.theme}
              onChange={(v) => setSetting('theme', v)}
            />
          </SettingRow>
          <SettingRow label="Haptic Feedback" labelId={hapticsLabelId}>
            <Toggle
              labelledBy={hapticsLabelId}
              value={settings.hapticsEnabled}
              onChange={(v) => setSetting('haptics_enabled', String(v))}
            />
          </SettingRow>
          <SettingRow label="Rest Timer">
            <div className="flex gap-1.5">
              {[60, 90, 120, 180].map((secs) => (
                <button
                  key={secs}
                  onClick={() => setSetting('rest_timer_seconds', String(secs))}
                  aria-pressed={settings.restTimerSeconds === secs}
                  className={`px-2 py-1 rounded-md text-[14px] font-mono cursor-pointer border min-h-[44px] min-w-[44px] active:border-accent ${
                    settings.restTimerSeconds === secs
                      ? 'bg-accent/[0.15] border-accent text-accent'
                      : 'bg-transparent border-border-elevated text-faint'
                  }`}
                >
                  {secs >= 60 ? `${secs / 60}m` : `${secs}s`}
                </button>
              ))}
            </div>
          </SettingRow>
          <SettingRow label="Auto-advance Week" labelId={autoAdvanceLabelId} last>
            <Toggle
              labelledBy={autoAdvanceLabelId}
              value={settings.autoAdvanceWeek}
              onChange={(v) => setSetting('auto_advance_week', String(v))}
            />
          </SettingRow>
          <p className="px-4 pb-3 text-sm text-muted">Advance to the next week after completing the final day.</p>
        </SectionCard>

        {/* ── DATA ──────────────────────────────────────────── */}
        <SectionHeader title="Data" />
        <SectionCard>
          <p className="px-4 pt-3 text-sm text-muted">
            Exports cover the active program only. Weights are in lb. JSON also includes global settings and body weight logs in their original units.
          </p>
          {(['CSV', 'JSON'] as const).map((format) => (
            <SettingRow key={format} label={format === 'CSV' ? 'Completed Sets (CSV)' : 'Program & History (JSON)'}>
              <button
                aria-label={`Export ${format}`}
                onClick={() => handleExport(format)}
                disabled={exporting !== null}
                className="bg-transparent border border-border-elevated rounded text-accent px-2.5 py-1.5 min-h-[44px] text-[16px] cursor-pointer disabled:opacity-50 active:border-accent"
              >
                {exporting === format ? 'Exporting...' : 'Export'}
              </button>
            </SettingRow>
          ))}
          {exportError && <div role="alert" className="px-4 pt-3 text-danger">{exportError}</div>}
          <div className="px-4 py-3 min-h-[48px]">
            <button
              disabled={exporting !== null || resetting}
              onClick={() => { setResetError(''); setShowResetConfirm(true) }}
              className="w-full py-2.5 min-h-[44px] bg-transparent border border-danger rounded-lg text-danger text-[16px] font-semibold cursor-pointer disabled:opacity-50 active:bg-danger/10"
            >
              Reset All Data
            </button>
          </div>
        </SectionCard>

        {/* ── ABOUT ─────────────────────────────────────────── */}
        <SectionHeader title="About" />
        <SectionCard>
          <SettingRow label="Version" last>
            <span className="text-[16px] text-muted font-mono">1.0.0</span>
          </SettingRow>
        </SectionCard>

        {/* Footer */}
        <div className="text-center text-faint text-[13px] pt-8 pb-4">
          Made with Forge
        </div>

      </div>

      <AnimatePresence>
        {showBwLog && (
          <ModalSheet
            title="Log Body Weight"
            onClose={() => setShowBwLog(false)}
            busy={loggingWeight}
          >
            <motion.div
              className="bg-card w-full max-w-md max-h-full overflow-y-auto overscroll-contain rounded-t-2xl p-4 pb-[calc(16px+env(safe-area-inset-bottom))]"
              initial={{ y: '100%' }}
              animate={{ y: 0 }}
              exit={{ y: '100%' }}
              transition={{ type: 'spring', damping: 30, stiffness: 300 }}
            >
              <div className="text-[17px] font-bold text-bright mb-3">Log Body Weight</div>
              <div className="flex gap-2 mb-4">
                <input
                  type="text"
                  inputMode="decimal"
                  value={bwLogValue}
                  onChange={(e) => setBwLogValue(e.target.value)}
                  onFocus={(e) => e.currentTarget.select()}
                  disabled={loggingWeight}
                  placeholder={unit}
                  aria-label={`Body Weight (${unit})`}
                  className="flex-1 min-w-0 min-h-[44px] bg-bg border border-border-elevated rounded-lg text-accent px-3 py-2.5 text-[18px] font-mono"
                  autoFocus
                />
                <span className="self-center text-muted">{unit}</span>
                <button
                  onClick={handleLogWeight}
                  disabled={loggingWeight}
                  className="bg-accent border-none rounded-lg text-bg px-4 py-2.5 text-[16px] font-semibold cursor-pointer min-h-[44px] active:opacity-80 disabled:opacity-50"
                >
                  {loggingWeight ? 'Saving...' : 'Log'}
                </button>
              </div>
              {weightError && <div role="alert" className="mb-2 text-danger">{weightError}</div>}
              {bwHistory.length > 0 && (
                <div>
                  <div className="text-[12px] text-muted uppercase tracking-wide mb-2">Recent</div>
                  {bwHistory.slice(0, 5).map((entry) => (
                    <div key={entry.id} className="flex justify-between py-1.5 text-[15px]">
                      <span className="text-dim">{entry.loggedAt}</span>
                      <span className="text-text font-mono">
                        {displayWeight(entry.unit === 'kg' ? storedWeight(entry.weight, 'kg') : entry.weight, unit)} {unit}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </motion.div>
          </ModalSheet>
        )}
      </AnimatePresence>

      <AnimatePresence>
        {exportWarning && (
          <ConfirmModal
            title="Export Saved Data?"
            message="Recent workout changes could not be saved. This export will contain only data already stored on this device."
            detail="Resolve the workout save error and retry for a complete export, or continue with saved data only."
            confirmLabel="Export Saved Data"
            onConfirm={() => {
              const format = exportWarning
              setExportWarning(null)
              void exportSavedData(format)
            }}
            onCancel={() => setExportWarning(null)}
          />
        )}
      </AnimatePresence>

      <AnimatePresence>
        {showResetConfirm && (
          <ConfirmModal
            title="Reset All Data?"
            message="Permanently delete ALL programs, workouts, training maxes, notes, goals, body weight logs, settings, timers and exercise choices?"
            detail={resetError || 'Only built-in templates will remain. Any unsaved workout changes will be discarded. This cannot be undone.'}
            loading={resetting}
            confirmLabel="Reset Everything"
            danger
            onConfirm={handleReset}
            onCancel={() => setShowResetConfirm(false)}
          />
        )}
      </AnimatePresence>
    </motion.div>
  )
}
