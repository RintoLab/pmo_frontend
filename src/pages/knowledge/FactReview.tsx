import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ChevronLeft } from 'lucide-react'
import { confirmFact, getFactApproval, rejectFact, requestFactExploration, type FactClassification } from '@/api/knowledge'
import { ApiError } from '@/api/errors'
import { WorkbenchLocation } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Field, TextArea } from '@/components/ui/field'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import type { MessageKey } from '@/i18n'
import { AuditEvent, Disclosure, KnowledgeError, KnowledgeLoading, RecordBody, RecordSection, RevisionId, SourceDetails } from './KnowledgeUI'

const statuses = {
  current_confirmed: ['knowledge.review.confirmedStatus', 'success'],
  current_pending: ['knowledge.review.reviewable', 'warning'],
  historical_confirmed: ['knowledge.review.historical', 'muted'],
  superseded: ['knowledge.review.superseded', 'warning'],
  rejected: ['knowledge.review.rejected', 'muted'],
} as const satisfies Record<FactClassification, readonly [MessageKey, 'success' | 'warning' | 'muted']>

type Feedback =
  | { kind: 'success'; key: MessageKey }
  | { kind: 'conflict' | 'unknown' }
  | { kind: 'error'; error: ApiError }

export function FactReview({ id, revisionId, back, listBack, revisionUrl }: {
  id: string
  revisionId: string
  back: string
  listBack: string
  revisionUrl: (id: string) => string
}) {
  const t = useT()
  const query = useAsync(signal => getFactApproval(id, revisionId, signal), [id, revisionId])
  const [feedback, setFeedback] = useState<Feedback | null>(null)
  const [busy, setBusy] = useState(false)
  const [question, setQuestion] = useState('')
  const running = useRef(false)
  // Retain the idempotency key across ambiguous failures for the same input.
  const requests = useRef(new Map<string, string>())
  const target = query.status === 'success' ? query.data : null
  const [statusKey, statusVariant] = target ? statuses[target.classification] : statuses.superseded
  const cleanQuestion = question.trim()
  const questionTooLong = new TextEncoder().encode(cleanQuestion).length > 8192

  async function submit(run: () => Promise<MessageKey>) {
    if (!target?.reviewable || running.current) return
    running.current = true
    setBusy(true)
    setFeedback(null)
    try {
      setFeedback({ kind: 'success', key: await run() })
      await query.reload()
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        setFeedback({ kind: 'conflict' })
        await query.reload()
      } else if (error instanceof ApiError && error.status >= 400 && error.status < 500) {
        setFeedback({ kind: 'error', error })
        if (error.status === 404 || error.status === 403) await query.reload()
      } else {
        setFeedback({ kind: 'unknown' })
        await query.reload()
      }
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  async function explore(): Promise<MessageKey> {
    const requestId = requests.current.get(cleanQuestion) ?? crypto.randomUUID()
    requests.current.set(cleanQuestion, requestId)
    await requestFactExploration(id, revisionId, requestId, cleanQuestion)
    requests.current.delete(cleanQuestion)
    setQuestion('')
    return 'knowledge.review.explorationSent'
  }

  function version(id: string | null) {
    if (id === null) return <span className="text-muted-foreground">{t('knowledge.review.none')}</span>
    if (id === revisionId) return <RevisionId id={id} />
    return <Link to={revisionUrl(id)} className="inline-block max-w-full"><RevisionId id={id} className="text-primary underline" /></Link>
  }

  return (
    <div className="min-w-0 max-w-5xl space-y-4">
      <WorkbenchLocation ancestors={[
        { label: t('knowledge.facts'), to: listBack },
        { label: query.data?.subject ?? id, to: back },
      ]} current={t('knowledge.review.title')} />
      <Link to={back} className="inline-flex w-fit items-center gap-1 text-sm text-muted-foreground no-underline hover:text-primary">
        <ChevronLeft aria-hidden className="size-4" />{t('knowledge.review.back')}
      </Link>
      <header className="space-y-2">
        <h2 className="m-0">{t('knowledge.review.title')}</h2>
        <p className="m-0 flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
          {t('knowledge.review.target')} <RevisionId id={revisionId} />
        </p>
      </header>
      {feedback?.kind === 'success' && <p className="m-0 rounded-md border border-success/25 bg-success-soft px-3.5 py-3 text-success" role="status">{t(feedback.key)}</p>}
      {feedback?.kind === 'conflict' && <Alert variant="warning">{t('knowledge.review.conflict')}</Alert>}
      {feedback?.kind === 'unknown' && <Alert variant="warning">{t('knowledge.action.unknown')}</Alert>}
      {feedback?.kind === 'error' && <KnowledgeError error={feedback.error} />}
      {query.status === 'loading' && <KnowledgeLoading />}
      {query.status === 'error' && <KnowledgeError error={query.error} retry={query.reload} back={back} />}
      {target && (
        <>
          <section aria-label={t('knowledge.review.live')} className="space-y-3 rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="m-0 font-sans text-base">{t('knowledge.review.live')}</h3>
              <Badge variant={statusVariant}>{t(statusKey)}</Badge>
              {target.archived_at && <Badge variant="muted">{t('knowledge.archived')}</Badge>}
            </div>
            {target.classification === 'superseded' && (
              <p className="m-0 text-sm text-muted-foreground">{t(target.archived_at ? 'knowledge.review.archived' : 'knowledge.review.staleNotice')}</p>
            )}
            <dl className="m-0 grid gap-3 text-sm sm:grid-cols-2">
              <div className="min-w-0 space-y-1"><dt>{t('knowledge.review.current')}</dt><dd className="m-0">{version(target.current_revision_id)}</dd></div>
              <div className="min-w-0 space-y-1"><dt>{t('knowledge.review.pending')}</dt><dd className="m-0">{version(target.pending_revision_id)}</dd></div>
            </dl>
          </section>
          <section aria-label={t('knowledge.review.snapshot')} className="space-y-3 rounded-xl border border-border bg-card p-4">
            <h3 className="m-0 font-sans text-sm text-muted-foreground">{t('knowledge.review.snapshot')}</h3>
            <h4 className="m-0 text-lg [overflow-wrap:anywhere]">{target.subject}</h4>
            <dl className="m-0 grid gap-3 text-sm sm:grid-cols-2">
              <div className="min-w-0 space-y-1"><dt>{t('knowledge.fact.appliesTo')}</dt><dd className="m-0 [overflow-wrap:anywhere]">{target.applies_to || t('knowledge.unspecified')}</dd></div>
              <div className="min-w-0 space-y-1"><dt>{t('knowledge.review.base')}</dt><dd className="m-0">{version(target.base_revision_id)}</dd></div>
            </dl>
            <RecordSection title={t('knowledge.fact.statement')}><RecordBody text={target.statement} /></RecordSection>
            <RecordSection title={t('knowledge.fact.evidence')}><RecordBody text={target.evidence} /></RecordSection>
            <Disclosure summary={t('knowledge.review.audit')}>
              {target.snapshot_backfilled && <p className="m-0 text-sm text-muted-foreground">{t('knowledge.review.backfilled')}</p>}
              <AuditEvent label={t('knowledge.fact.proposed')} timestamp={target.proposed_at} actor={target.proposed_by} />
              {target.reviewed_at && <AuditEvent label={t(statusKey)} timestamp={target.reviewed_at} actor={target.reviewed_by} />}
              <SourceDetails source={target.proposed_via} />
            </Disclosure>
          </section>
          {target.reviewable && (
            <RecordSection title={t('knowledge.review.actions')}>
              <div className="flex flex-wrap gap-2">
                <Button data-action-id="fact.confirm" variant="primary" disabled={busy} onClick={() => void submit(async () => {
                  const result = await confirmFact(id, revisionId, target.base_revision_id)
                  return result === 'already_confirmed' ? 'knowledge.action.alreadyConfirmed' : 'knowledge.action.confirmed'
                })}>{t('knowledge.action.confirmVersion')}</Button>
                <Button data-action-id="fact.reject" disabled={busy} onClick={() => void submit(async () => {
                  await rejectFact(id, revisionId)
                  return 'knowledge.review.rejectionSaved'
                })}>{t('knowledge.review.reject')}</Button>
              </div>
              <Disclosure summary={t('knowledge.review.explore')}>
                <form className="space-y-2" onSubmit={event => {
                  event.preventDefault()
                  if (cleanQuestion && !questionTooLong) void submit(explore)
                }}>
                  <Field label={t('knowledge.review.question')} hint={t('knowledge.review.explorationHint')}
                    error={questionTooLong ? t('knowledge.review.questionTooLong') : undefined}>
                    <TextArea required value={question} onChange={event => setQuestion(event.target.value)} disabled={busy} aria-invalid={questionTooLong} />
                  </Field>
                  <Button type="submit" data-action-id="fact.request_exploration" disabled={busy || !cleanQuestion || questionTooLong}>
                    {t('knowledge.review.sendExploration')}
                  </Button>
                </form>
              </Disclosure>
            </RecordSection>
          )}
        </>
      )}
    </div>
  )
}
