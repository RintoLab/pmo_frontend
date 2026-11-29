import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ApiError } from '@/api/errors'
import { startConfirmationSession, type SourceAudit } from '@/api/knowledge'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'
import { useI18n, useT } from '@/i18n/context'
import { useConfirmationSession } from './ConfirmationSessionContext'
import type { ConfirmationAction, ConfirmationActionState } from './useConfirmationAction'

export function KnowledgeError({ error, retry, back }: { error: ApiError; retry?: () => void; back?: string }) {
  const t = useT()
  const title = error.code === 'fact_index_updating'
    ? t('knowledge.fact.indexUpdating')
    : error.code === 'ai_unavailable'
      ? t('knowledge.fact.aiUnavailable')
      : undefined

  return (
    <Alert variant="error" title={title}>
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
  return <div role="status" className="flex items-center gap-2"><Spinner />{t('knowledge.loading')}</div>
}

export function RecordSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="min-w-0 space-y-2 rounded-lg border border-border p-4 [overflow-wrap:anywhere]">
      <h3 className="m-0 text-base">{title}</h3>
      {children}
    </section>
  )
}

const referencePattern = /(\[[^\]\n]+\]\((?:https?:\/\/|rinto:\/\/)[^\s)]+\)|(?:https?:\/\/|rinto:\/\/)[^\s<>"\]]+)/gi

export function RecordText({ text }: { text: string | null }) {
  const t = useT()
  if (!text) return <p className="m-0 text-muted-foreground">{t('knowledge.notProvided')}</p>
  return (
    <div className="whitespace-pre-wrap [overflow-wrap:anywhere]">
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
    <dl className="grid gap-x-3 gap-y-1 sm:grid-cols-[max-content_minmax(0,1fr)]">
      <dt>{t('knowledge.source.channel')}</dt><dd><RecordText text={source?.channel ?? null} /></dd>
      <dt>{t('knowledge.source.topic')}</dt><dd><RecordText text={source?.topic_id ?? null} /></dd>
      <dt>{t('knowledge.source.issue')}</dt><dd><RecordText text={source?.issue_ref ?? null} /></dd>
      <dt>{t('knowledge.source.comment')}</dt><dd><RecordText text={source?.comment_ref ?? null} /></dd>
    </dl>
  )
}

export function AuditEvent({ label, actor, timestamp }: { label: string; actor?: string | null; timestamp: string }) {
  const { t, locale } = useI18n()
  const date = new Date(timestamp)
  const time = Number.isNaN(date.valueOf()) ? timestamp : date.toLocaleString(locale)
  return (
    <p className="m-0 text-sm">
      {actor === undefined
        ? t('knowledge.auditTime', { label, time })
        : t('knowledge.auditEvent', { label, actor: actor ?? t('knowledge.notProvided'), time })}
    </p>
  )
}

export function ConfirmationFeedback({ state, back }: { state: ConfirmationActionState; back: string }) {
  const t = useT()
  return (
    <div className="space-y-2" aria-live="polite">
      {state.disabledReason && <Alert>{t(state.disabledReason)}</Alert>}
      {state.feedback?.kind === 'error' && (
        <>
          <KnowledgeError error={state.feedback.error} back={back} />
          {state.feedback.conflict && (
            <Alert variant="warning" title={t('knowledge.fact.conflict')}>
              <Button size="sm" onClick={() => void state.reread()}>{t('knowledge.fact.compareAgain')}</Button>
            </Alert>
          )}
        </>
      )}
      {state.feedback?.kind === 'success' && <p role="status">{t('knowledge.action.saved')}</p>}
      {state.feedback?.kind === 'unknown' && (
        <>
          {state.feedback.error && <KnowledgeError error={state.feedback.error} />}
          <p role="status">{t('knowledge.action.unknown')}</p>
        </>
      )}
      {state.feedback?.kind === 'verified' && <p role="status">{t('knowledge.session.verified')}</p>}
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
      if (failure instanceof ApiError && failure.code === 'confirmation_not_configured') {
        session.markUnavailable()
        dismiss()
        return
      }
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
          <DialogTitle>{t('knowledge.session.title')}</DialogTitle>
          <DialogDescription>
            {action && t('knowledge.session.description', { action: t(action.label), target: action.target })}
          </DialogDescription>
        </DialogHeader>
        <DialogBody>
          <form id={formId} className="space-y-2" onSubmit={(event) => void verify(event)}>
            <label className="block" htmlFor="confirmation-credential">{t('knowledge.session.credential')}</label>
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
