import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, CircleCheck, Clock3, KeyRound, ShieldCheck } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { startConfirmationSession, type SourceAudit } from '@/api/knowledge'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useI18n, useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { useConfirmationSession } from './ConfirmationSessionContext'
import type { ConfirmationAction, ConfirmationActionState } from './useConfirmationAction'

export function KnowledgeError({ error, retry, back, title }: { error: ApiError; retry?: () => void; back?: string; title?: string }) {
  const t = useT()
  const searchTitle = error.code === 'fact_index_updating'
    ? t('knowledge.fact.indexUpdating')
    : error.code === 'ai_unavailable'
      ? t('knowledge.fact.aiUnavailable')
      : undefined

  return (
    <Alert variant="error" title={title ?? searchTitle}>
      <p className="m-0">{error.summary}</p>
      <p className="m-0 font-mono text-xs">{error.status > 0 ? `HTTP ${error.status} · ` : ''}{error.code}</p>
      {error.status === 401 && <p className="m-0">{t('knowledge.authenticate')}</p>}
      {back && error.status === 404
        ? <Link to={back}>{t('common.backToList')}</Link>
        : retry && <Button className="mt-2" size="sm" onClick={retry}>{t('common.retry')}</Button>}
    </Alert>
  )
}

export function KnowledgeLoading() {
  const t = useT()
  return (
    <div role="status" className="flex items-center gap-2 rounded-xl border border-border bg-card px-4 py-6 text-muted-foreground">
      <Spinner />{t('knowledge.loading')}
    </div>
  )
}

/** 卡片式内容区块：详情页正文、来源审计、历史等统一容器。 */
export function RecordSection({
  title, icon, children, className,
}: {
  title: ReactNode
  icon?: ReactNode
  children: ReactNode
  className?: string
}) {
  return (
    <section className={cn(
      'min-w-0 space-y-3 rounded-xl border border-border bg-card p-4 [overflow-wrap:anywhere] sm:p-5',
      className,
    )}>
      <h3 className="m-0 flex items-center gap-2 text-base [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground">
        {icon}{title}
      </h3>
      {children}
    </section>
  )
}

const referencePattern = /(\[[^\]\n]+\]\((?:https?:\/\/|rinto:\/\/)[^\s)]+\)|(?:https?:\/\/|rinto:\/\/)[^\s<>"\]]+)/gi

export function RecordText({ text }: { text: string | null }) {
  const t = useT()
  if (!text) return <p className="m-0 text-muted-foreground">{t('knowledge.notProvided')}</p>
  return (
    <div className="whitespace-pre-wrap text-[0.95rem] leading-relaxed [overflow-wrap:anywhere]">
      {text.split(referencePattern).map((part, index) => {
        if (index % 2 === 0) return part
        const markdown = /^\[([^\]]+)\]\((.*)\)$/.exec(part)
        const href = markdown?.[2] ?? part
        return <a key={index} href={href} target="_blank" rel="noreferrer">{markdown?.[1] ?? href}</a>
      })}
    </div>
  )
}

export function SourceDetails({ source }: { source: SourceAudit | null | undefined }) {
  const t = useT()
  return (
    <dl className="m-0 grid gap-x-4 gap-y-1.5 text-sm sm:grid-cols-[max-content_minmax(0,1fr)]">
      <dt className="text-muted-foreground">{t('knowledge.source.channel')}</dt><dd className="m-0 min-w-0"><RecordText text={source?.channel ?? null} /></dd>
      <dt className="text-muted-foreground">{t('knowledge.source.topic')}</dt><dd className="m-0 min-w-0"><RecordText text={source?.topic_id ?? null} /></dd>
      <dt className="text-muted-foreground">{t('knowledge.source.reference')}</dt><dd className="m-0 min-w-0"><RecordText text={source?.source ?? null} /></dd>
    </dl>
  )
}

export function AuditEvent({ label, actor, timestamp }: { label: string; actor?: string | null; timestamp: string }) {
  const { t, locale } = useI18n()
  const date = new Date(timestamp)
  const time = Number.isNaN(date.valueOf()) ? timestamp : date.toLocaleString(locale)
  return (
    <p className="m-0 flex items-center gap-1.5 text-sm text-muted-foreground">
      <Clock3 aria-hidden className="size-3.5 shrink-0" />
      <span className="min-w-0 [overflow-wrap:anywhere]">
        {actor === undefined
          ? t('knowledge.auditTime', { label, time })
          : t('knowledge.auditEvent', { label, actor: actor ?? t('knowledge.notProvided'), time })}
      </span>
    </p>
  )
}

/** 本地化时间戳：修订面板、列表行内的紧凑时间展示。 */
export function TimeStamp({ value, className }: { value: string; className?: string }) {
  const { locale } = useI18n()
  const date = new Date(value)
  const label = Number.isNaN(date.valueOf()) ? value : date.toLocaleString(locale)
  return <time className={cn('text-xs whitespace-nowrap text-muted-foreground', className)} dateTime={value}>{label}</time>
}

/** 修订 ID 徽章：等宽字体、可折断，宽屏窄屏都不溢出。 */
export function RevisionId({ id, className }: { id: string; className?: string }) {
  return (
    <code className={cn(
      'inline-block max-w-full rounded-md bg-muted px-1.5 py-0.5 font-mono text-[0.72rem] text-muted-foreground [overflow-wrap:anywhere]',
      className,
    )}>{id}</code>
  )
}

/** 可展开区块：原生 details/summary，键盘 Enter/Space 可开合。 */
export function Disclosure({
  summary, children, open, className,
}: {
  summary: ReactNode
  children: ReactNode
  open?: boolean
  className?: string
}) {
  return (
    <details className={cn('group rounded-lg border border-border bg-muted/20', className)} open={open}>
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 rounded-lg px-3 py-2.5 text-sm font-medium text-heading outline-none transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/25 [&::-webkit-details-marker]:hidden">
        <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" />
        {summary}
      </summary>
      <div className="border-t border-border px-3 py-3 sm:px-4">{children}</div>
    </details>
  )
}

export function ConfirmationFeedback({ state, back }: { state: ConfirmationActionState; back: string }) {
  const t = useT()
  return (
    <div className="space-y-2" aria-live="polite">
      {state.configurationError
        ? <KnowledgeError
            error={state.configurationError}
            title={t('knowledge.session.statusError')}
            retry={() => void state.rereadConfiguration()}
          />
        : state.disabledReason && <Alert>{t(state.disabledReason)}</Alert>}
      {state.feedback?.kind === 'error' && <KnowledgeError error={state.feedback.error} back={back} />}
      {state.feedback?.kind === 'conflict' && (
        <>
          <KnowledgeError error={state.feedback.error} />
          <Alert variant="warning" title={t(state.feedback.actionId === 'fact.confirm' ? 'knowledge.fact.conflict' : 'knowledge.action.conflict')}>
            <Button size="sm" loading={state.busy} onClick={() => void state.reread()}>
              {t(state.feedback.actionId === 'fact.confirm' ? 'knowledge.fact.compareAgain' : 'knowledge.action.reload')}
            </Button>
          </Alert>
        </>
      )}
      {state.feedback?.kind === 'success' && (
        <p role="status" className="m-0 flex items-center gap-2 rounded-md border border-success/25 bg-success-soft px-3.5 py-3 text-success">
          <CircleCheck aria-hidden className="size-4 shrink-0" />{t('knowledge.action.saved')}
        </p>
      )}
      {state.feedback?.kind === 'unknown' && (
        <>
          {state.feedback.error && <KnowledgeError error={state.feedback.error} />}
          <p role="status" className="m-0 rounded-md border border-warning/25 bg-warning-soft px-3.5 py-3 text-warning">
            {t('knowledge.action.unknown')}
          </p>
        </>
      )}
      {state.feedback?.kind === 'verified' && (
        <p role="status" className="m-0 flex items-center gap-2 rounded-md border border-info/25 bg-info-soft px-3.5 py-3 text-info">
          <ShieldCheck aria-hidden className="size-4 shrink-0" />{t('knowledge.session.verified')}
        </p>
      )}
      <VerificationDialog
        action={state.verification}
        close={state.closeVerification}
        restoreFocus={state.restoreFocus}
      />
    </div>
  )
}

function VerificationDialog({
  action, close, restoreFocus,
}: {
  action: ConfirmationAction | null
  close: (verified: boolean) => void
  restoreFocus: () => void
}) {
  const t = useT()
  const session = useConfirmationSession()
  const formId = 'confirmation-credential-form'
  const activeRequest = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)

  useEffect(() => () => activeRequest.current?.abort(), [])

  function dismiss() {
    activeRequest.current?.abort()
    activeRequest.current = null
    setBusy(false)
    setError(null)
    close(false)
  }

  async function verify(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (activeRequest.current) return
    const credential = new FormData(event.currentTarget).get('credential')
    event.currentTarget.reset()
    if (typeof credential !== 'string' || credential.length === 0) return

    const controller = new AbortController()
    activeRequest.current = controller
    setError(null)
    setBusy(true)
    try {
      const nextSession = await startConfirmationSession(credential, controller.signal)
      if (!controller.signal.aborted) {
        session.setSession(nextSession)
        close(true)
      }
    } catch (failure) {
      if (controller.signal.aborted) return
      setError(failure instanceof ApiError ? failure : new ApiError({
        status: 0, code: 'invalid_response', message: t('knowledge.invalidResponse'),
      }))
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null
        setBusy(false)
      }
    }
  }

  return (
    <Dialog open={action !== null} onOpenChange={(open) => { if (!open) dismiss() }}>
      <DialogContent onCloseAutoFocus={(event) => {
        event.preventDefault()
        restoreFocus()
      }}>
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <KeyRound aria-hidden className="size-5 shrink-0 text-muted-foreground" />
            {t('knowledge.session.title')}
          </DialogTitle>
          <DialogDescription>
            {action && t('knowledge.session.description', { action: t(action.label), target: action.target })}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form id={formId} className="space-y-2" onSubmit={(event) => void verify(event)}>
            <label className="block text-[0.86rem] font-semibold text-heading" htmlFor="confirmation-credential">{t('knowledge.session.credential')}</label>
            <Input id="confirmation-credential" name="credential" type="password" autoComplete="off" required disabled={busy} />
            {error && <KnowledgeError error={error} />}
          </form>
        </DialogBody>
        <DialogFooter>
          <Button onClick={dismiss}>{t('common.cancel')}</Button>
          <Button type="submit" form={formId} variant="primary" loading={busy}>{t('knowledge.session.verify')}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
