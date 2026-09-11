import { Clock3, Gauge, Loader2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { WbsEstimation } from '@/hooks/useWbsEstimation'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { EstimationKind } from '@/types/tasks'
import type { WbsNode } from '@/types/wbs'

const KINDS: EstimationKind[] = ['time', 'difficulty']

export function WbsEstimationActions({ node, estimation }: {
  node: WbsNode
  estimation: WbsEstimation
}) {
  const { t } = useI18n()
  if (!estimation.enabled) return null
  const actions = KINDS
    .map((kind) => ({ kind, state: estimation.state(node, kind) }))
    .filter(({ state }) => state.available || state.running)
  if (actions.length === 0) return null

  return (
    <div className="flex shrink-0 flex-wrap items-center gap-1" aria-live="polite">
      {actions.map(({ kind, state }) => {
        const Icon = kind === 'time' ? Clock3 : Gauge
        const label = node.isContainer
          ? t(kind === 'time' ? 'wbs.estimateTimeBatch' : 'wbs.estimateDifficultyBatch')
          : t(kind === 'time' ? 'wbs.estimateTime' : 'wbs.estimateDifficulty')
        const detail = state.running
          ? t('task.estimation.running')
          : state.error
            ? `${t('task.estimation.retry')}: ${state.error}`
            : t(node.isContainer ? 'wbs.estimateSubtreeHint' : 'wbs.estimateTaskHint')
        return (
          <Button
            key={kind}
            size="icon"
            variant={state.error ? 'danger' : 'secondary'}
            className={cn(
              'size-7 shrink-0 rounded-md p-0',
              node.isContainer && !state.error &&
                'border-primary/25 bg-primary-soft text-primary hover:bg-primary/15',
              state.running && 'disabled:opacity-100',
            )}
            title={`${label} · ${detail}`}
            aria-label={`${label}：${node.title}`}
            aria-busy={state.running}
            disabled={state.running || !state.available}
            onClick={() => estimation.start(node, kind)}
          >
            {state.running
              ? <Loader2 className="size-3.5 animate-spin" aria-hidden />
              : <Icon className="size-3.5" aria-hidden />}
          </Button>
        )
      })}
    </div>
  )
}
