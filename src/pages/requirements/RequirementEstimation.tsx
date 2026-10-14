import type { ReactNode } from 'react'
import { Loader2, Sparkles } from 'lucide-react'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useRequirementCards } from '@/hooks/RequirementCardsContext'
import { useI18n } from '@/i18n/context'

export function RequirementEstimation({ ids, disabled = false, heading }: { ids: string[]; disabled?: boolean; heading: ReactNode }) {
  const { t } = useI18n()
  const { estimation } = useRequirementCards()
  const running = estimation.entries.some((entry) => entry.job?.status === 'running')
  const busy = estimation.submitting || running
  const label = t(busy ? 'requirements.estimation.running' : 'requirements.estimation.overall')

  return <section className="w-full space-y-3" aria-label={t('requirements.estimation.title')}>
    <div className="flex flex-wrap items-center justify-between gap-3">
      {heading}
      <Button size="sm" variant="ghost" className="gap-1.5 px-2 text-xs"
        title={busy ? label : t('requirements.estimation.overallHint')} aria-label={label} aria-busy={busy}
        disabled={disabled || ids.length === 0 || ids.length > 100 || busy} onClick={() => void estimation.start(ids)}>
        {busy ? <Loader2 aria-hidden className="size-3.5 animate-spin" /> : <Sparkles aria-hidden className="size-3.5" />}
        {label}
      </Button>
    </div>
    {estimation.error ? <Alert variant="error">{estimation.error}</Alert> : null}
    {estimation.entries.length > 0 ? <div className="max-h-36 space-y-2 overflow-y-auto rounded-lg border border-border bg-muted/30 p-3 text-xs" aria-live="polite">
      <div className="flex items-center justify-between gap-3"><span className="font-medium">{t('requirements.estimation.batch')}</span>{!running ? <Button size="sm" variant="ghost" onClick={estimation.dismiss}>{t('common.close')}</Button> : null}</div>
      {estimation.entries.map((entry) => <div key={entry.requirement_id} className="flex flex-wrap justify-between gap-x-4 gap-y-1">
        <span>{entry.title}</span>
        <span className={entry.job?.status === 'failed' ? 'text-destructive' : 'text-muted-foreground'}>
          {entry.reason ? t(`requirements.estimation.${entry.reason}`) : entry.job?.status === 'failed' ? entry.job.error || t('common.unknownError') : t(entry.job?.status === 'running' ? 'requirements.estimation.running' : 'requirements.estimation.finished')}
        </span>
      </div>)}
    </div> : null}
  </section>
}
