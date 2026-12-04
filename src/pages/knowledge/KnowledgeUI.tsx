import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ChevronRight, Clock3 } from 'lucide-react'
import { ApiError } from '@/api/errors'
import type { KnowledgeChange, LibraryLabel, SourceAudit } from '@/api/knowledge'
import { MarkdownContent } from '@/components/docs/MarkdownContent'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Spinner } from '@/components/ui/spinner'
import type { MessageKey } from '@/i18n'
import { useI18n, useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { ConfirmationActionState } from './useConfirmationAction'

export function KnowledgeError({ error, retry, back }: { error: ApiError; retry?: () => void; back?: string }) {
  const t = useT()
  return (
    <Alert variant="error">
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
      'min-w-0 space-y-2 border-t border-border py-3 [overflow-wrap:anywhere]',
      className,
    )}>
      <h3 className="m-0 flex items-center gap-2 font-sans text-sm [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-muted-foreground">
        {icon}{title}
      </h3>
      {children}
    </section>
  )
}

export function RecordBody({ text }: { text: string | null }) {
  return text ? <MarkdownContent text={text} linkifyBareHttp /> : <RecordText text={null} />
}

// Source/audit fields are not author Markdown. Keep their original link presentation.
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
        {actor
          ? t('knowledge.auditEvent', { label, actor, time })
          : t('knowledge.auditTime', { label, time })}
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

export function RecordLabels({ labels }: { labels: LibraryLabel[] }) {
  const t = useT()
  return (
    <RecordSection title={t('knowledge.labels')}>
      {labels.length ? (
        <ul className="m-0 flex list-none flex-wrap gap-1.5 p-0">
          {labels.map(label => (
            <li key={label.id} className="min-w-0"><Badge variant="muted" className="whitespace-normal">{label.name} = {label.value}</Badge></li>
          ))}
        </ul>
      ) : <p className="m-0 text-sm text-muted-foreground">{t('knowledge.labels.empty')}</p>}
    </RecordSection>
  )
}

const auditLabels = new Map<string, MessageKey>([
  ['created', 'knowledge.change.created'],
  ['edited', 'knowledge.change.edited'],
  ['corrected', 'knowledge.change.corrected'],
  ['confirmed', 'knowledge.change.confirmed'],
  ['archived', 'knowledge.change.archived'],
  ['label_bound', 'knowledge.change.label_bound'],
  ['label_unbound', 'knowledge.change.label_unbound'],
  ['source_reviewed', 'knowledge.change.source_reviewed'],
])

export function RecordChanges({ changes }: { changes: KnowledgeChange[] }) {
  const t = useT()
  return (
    <RecordSection title={t('knowledge.changes')}>
      {changes.length === 0 ? <RecordText text={null} /> : (
        <ul className="m-0 list-none divide-y divide-border p-0">
          {changes.map((change, index) => (
            <li key={index} className="space-y-1 py-2">
              <AuditEvent label={t(auditLabels.get(change.action) ?? 'knowledge.change.other', { action: change.action })}
                actor={change.operator_id} timestamp={change.performed_at} />
              <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                <span>{change.channel}{change.channel_subject ? ` · ${change.channel_subject}` : ''}</span>
                {change.version.content_seq != null && (
                  <Badge variant="muted">{t('knowledge.version', { version: change.version.content_seq })}</Badge>
                )}
                {change.version.revision_id && <RevisionId id={change.version.revision_id} />}
              </div>
            </li>
          ))}
        </ul>
      )}
    </RecordSection>
  )
}

export function ConfirmationFeedback({ state, back }: { state: ConfirmationActionState; back: string }) {
  const t = useT()
  return (
    <div className="space-y-2" aria-live="polite">
      {state.feedback?.kind === 'error' && <KnowledgeError error={state.feedback.error} back={back} />}
      {state.feedback?.kind === 'conflict' && (
        <Alert variant="warning" title={t(state.feedback.actionId === 'fact.confirm' ? 'knowledge.fact.conflict' : 'knowledge.action.conflict')}>
          <p className="m-0 font-mono text-xs [overflow-wrap:anywhere]">HTTP 409 · {state.feedback.error.code}</p>
          <Button className="mt-2" size="sm" loading={state.busy} onClick={() => void state.reread()}>
            {t(state.feedback.actionId === 'fact.confirm' ? 'knowledge.fact.compareAgain' : 'knowledge.action.reload')}
          </Button>
        </Alert>
      )}
      {state.feedback?.kind === 'unknown' && (
        <>
          {state.feedback.error && <KnowledgeError error={state.feedback.error} />}
          <p role="status" className="m-0 rounded-md border border-warning/25 bg-warning-soft px-3.5 py-3 text-warning">
            {t('knowledge.action.unknown')}
          </p>
        </>
      )}
    </div>
  )
}
