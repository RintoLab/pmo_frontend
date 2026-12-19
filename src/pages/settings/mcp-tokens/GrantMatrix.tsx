import { useId, type ReactNode, type Ref } from 'react'
import { useT } from '@/i18n/context'
import './grant-matrix.css'

const states = ['existing', 'absent', 'adding', 'removing'] as const
type TrackState = typeof states[number]

function Track({ state }: { state: TrackState }) {
  return (
    <span className="grant-track" data-state={state} aria-hidden="true">
      {state === 'adding' ? '＋' : state === 'removing' ? '−' : null}
    </span>
  )
}

export function GrantLegend() {
  const t = useT()
  return (
    <ul className="grant-legend flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs">
      {states.map(state => (
        <li key={state} className="flex items-center gap-1.5">
          <Track state={state} />{t(`mcpTokens.matrix.${state}`)}
        </li>
      ))}
    </ul>
  )
}

export interface GrantControl {
  checked: boolean
  changed: boolean
  /** The original subset, not an indeterminate or all-on switch. */
  partial: boolean
  description: string
  disabled?: boolean
  onToggle: () => void
  ref?: Ref<HTMLButtonElement>
}

function GrantSwitch({ control, label }: { control: GrantControl; label: string }) {
  const t = useT()
  const descriptionId = useId()
  const { checked, changed, partial, description, disabled, onToggle, ref } = control
  const state = checked ? (changed ? 'adding' : 'existing') : (changed ? 'removing' : 'absent')
  const meaning = partial
    ? t(checked ? 'mcpTokens.matrix.keepPartial' : 'mcpTokens.matrix.removePartial')
    : t(`mcpTokens.matrix.${state}`)
  return (
    <>
      <button ref={ref} type="button" role="switch" aria-checked={checked} aria-label={label}
        aria-describedby={descriptionId} disabled={disabled} onClick={onToggle} className="grant-switch">
        <Track state={state} />
      </button>
      <span className="sr-only" id={descriptionId}>{meaning} {description}</span>
      {partial && (
        <span aria-hidden="true" className={checked ? 'grant-partial' : 'grant-partial invisible'}>
          {t('mcpTokens.matrix.partial')}
        </span>
      )}
    </>
  )
}

interface MatrixRow {
  id: string
  name: string
  /** One slot per column in display order; null is unavailable, not unchecked. */
  controls: readonly (GrantControl | string | null)[]
  cellLabels?: readonly string[]
  detail?: ReactNode
}

/** Presentation only: the caller owns filtering, focus targets, scope and draft intent. */
export function GrantMatrix({ columns, rows }: {
  columns: readonly string[]
  rows: readonly MatrixRow[]
}) {
  const t = useT()
  return (
    <div className="grant-matrix">
      <div className="grant-grid grant-head" aria-hidden="true">
        <span>{t('mcpTokens.matrix.resource')}</span>
        {columns.map(name => <span key={name}>{name}</span>)}
      </div>
      {rows.map(row => (
        <section key={row.id} className="grant-row" aria-label={row.name}>
          <div className="grant-grid">
            <h4 className="font-sans text-[13px] font-semibold">{row.name}</h4>
            {columns.map((name, index) => {
              const control = row.controls[index]
              const cellName = row.cellLabels?.[index] ?? name
              const label = `${row.name} · ${cellName}`
              return (
                <div key={name} className="grant-cell">
                  <span aria-hidden="true" className="grant-column" data-explicit={Boolean(row.cellLabels && control !== null)}>{cellName}</span>
                  {typeof control === 'string' ? (
                    <span className="text-xs"><span className="sr-only">{label} · </span>{control}</span>
                  ) : control ? <GrantSwitch label={label} control={control} /> : (
                    <span className="text-muted-foreground">
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">{label} · {t('mcpTokens.matrix.none')}</span>
                    </span>
                  )}
                </div>
              )
            })}
          </div>
          {row.detail}
        </section>
      ))}
    </div>
  )
}
