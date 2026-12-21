import type { ReactNode } from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { useT } from '@/i18n/context'
import type { TriggerSummary } from '@/types/notifications'

export function ReadState({ state }: { state: { loading: boolean; error: string; reload: () => void } }) {
  const t = useT()
  if (state.error)
    return (
      <div role="alert" className="flex flex-wrap items-center gap-2 text-destructive">
        {state.error === 'unauthorized' ? t('notifications.persistent.unauthorized') : `${t('notifications.loadError')} · ${state.error}`}
        <Button size="sm" onClick={state.reload}>
          {t('notifications.retryRead')}
        </Button>
      </div>
    )
  return state.loading ? <p role="status">{t('common.loading')}</p> : null
}
export function Status({
  value,
}: {
  value:
    | TriggerSummary['state']
    | 'unknown'
    | 'enabled'
    | 'disabled'
    | 'idle'
    | 'ready'
    | 'unavailable'
    | 'success'
    | 'enqueued'
    | 'retrying'
}) {
  const t = useT()
  return (
    <Badge
      className="rounded-full"
      variant={
        ['succeeded', 'success', 'enqueued', 'ready', 'enabled'].includes(value)
          ? 'success'
          : ['partial', 'failed'].includes(value)
            ? 'danger'
            : ['pending', 'unknown', 'unavailable', 'retrying'].includes(value)
              ? 'warning'
              : 'muted'
      }
    >
      {t(`notifications.${value}`)}
    </Badge>
  )
}
export function EnqueuedHint() {
  const t = useT()
  return <p className={`${small} border-l-2 border-primary/60 pl-2 leading-relaxed`}>
    {t('notifications.persistent.enqueueHint')}
  </p>
}

export function Section({
  id,
  title,
  children,
  action,
}: {
  id?: string
  title: string
  children: ReactNode
  action?: ReactNode
}) {
  return (
    <section id={id} className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="m-0 text-base">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  )
}
export const panel = 'min-w-0 rounded-md border border-border bg-card p-4'
export const small = 'text-xs text-muted-foreground'
export const modalClass =
  'sm:max-w-[880px] max-sm:fixed max-sm:inset-0 max-sm:h-dvh max-sm:max-h-dvh max-sm:max-w-none max-sm:rounded-none sm:[@media(max-height:460px)]:max-h-[calc(100dvh-2rem)]'
