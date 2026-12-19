import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { CaseDetail, CaseEditSummary, CaseSummary, PeerItem } from '@/api/cases'
import type { ApiError } from '@/api/errors'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/context'
import type { CaseReturnState } from '@/lib/cases/returnLocation'

export const selectClass = 'min-w-0 max-w-full rounded-md border border-input bg-card px-2 py-1 text-sm'
export const panel = 'min-w-0 space-y-3 rounded-md border border-border bg-card p-4 [overflow-wrap:anywhere]'

export function More({ page, onMore }: {
  page: { nextCursor: string | null; loadingMore: boolean; loadMoreError: ApiError | null }
  onMore: () => void
}) {
  const t = useT()
  if (!page.nextCursor) return null
  return <div className="flex flex-wrap items-center gap-2">
    {page.loadMoreError && <span role="alert">{page.loadMoreError.summary}</span>}
    <Button loading={page.loadingMore} onClick={onMore}>{t(page.loadMoreError ? 'common.retry' : 'cases.more')}</Button>
  </div>
}

export function Pending() {
  const t = useT()
  return <Badge variant="warning">{t('cases.pending_delete')}</Badge>
}

export function DecisionText({ item }: { item: CaseSummary | CaseDetail }) {
  const t = useT()
  return <dl className="m-0 grid gap-2">
    {(['conditions', 'decision', 'rationale'] as const).map(key => <div key={key} className="grid gap-1 sm:grid-cols-[8rem_minmax(0,1fr)]">
      <dt className="text-muted-foreground">{t(`error.field.${key}`)}
        {'truncated_fields' in item && item.truncated_fields.includes(key) && <small> · {t('cases.shortened')}</small>}
      </dt>
      <dd className="m-0 whitespace-pre-wrap">{item[key]}</dd>
    </div>)}
  </dl>
}

export function CaseCard({ item, returnState, children }: {
  item: CaseSummary; returnState?: CaseReturnState; children?: ReactNode
}) {
  const t = useT()
  return <article className={panel}>
    <header className="flex flex-wrap items-center gap-2">
      <Link className="text-sm font-semibold" state={returnState} to={`/cases/${item.id}`}>{item.title}</Link>
      {item.pending_delete && <Pending />}
      <span className="text-xs text-muted-foreground">{t('cases.summary')} · {item.id.slice(0, 8)}</span>
    </header>
    <DecisionText item={item} />
    {children}
  </article>
}

export function Peer({ item, preview = false }: { item: PeerItem; preview?: boolean }) {
  const t = useT()
  const { target_kind: type, target_id: id } = item
  const to = type === 'fact' ? `/facts?fact=${id}` : type === 'habit' ? `/habits/${id}` : `/cases/${id}`
  const title = item.display_title || (type !== 'case' && item.excerpt) || t(`cases.${type}`)
  return <span className="min-w-0 space-x-1 [overflow-wrap:anywhere]">
    {type === 'case' && <strong>{item.direction === 'outbound' ? t(`cases.${item.kind}`) :
      t(item.kind === 'replaces' ? 'cases.replaced' : 'cases.supplemented')}</strong>}
    {preview ? <span>{title}</span> : <Link to={to}>{title}</Link>}
    <code title={id}>{preview ? id : id.slice(0, 8)}</code>
    {type === 'case' ? item.pending_delete && <Pending /> : item.archived && <Badge>{t('cases.archived')}</Badge>}
  </span>
}

export function EditTrace({ edit }: { edit: CaseEditSummary }) {
  const t = useT()
  const fields = ['title', 'conditions', 'options', 'decision', 'rationale', 'sources', 'decided_by'] as const
  return <div className="border-l-2 border-border pl-3">
    <div className="text-xs text-muted-foreground">#{edit.seq} · {edit.at} · {edit.actor_id} ({edit.channel})</div>
    {fields.filter(key => edit.changed_fields.includes(key)).map(key => t(`error.field.${key}`)).join(' / ')}
    <p className="m-0 whitespace-pre-wrap">{edit.note}</p>
  </div>
}

export function CaseBody({ detail }: { detail: CaseDetail }) {
  const t = useT()
  const { decided_by: { mode, people, basis } } = detail
  return <div className={panel}>
    <DecisionText item={detail} />
    <h3>{t('error.field.options')}</h3>
    <ol className="list-decimal pl-5">{detail.options.map((option, i) => <li key={i} className="whitespace-pre-wrap">{option}</li>)}</ol>
    <h3>{t('error.field.decided_by')} · {t(`cases.${mode}`)}</h3>
    {people.map((p, i) => <div key={i}>{p.label} · {t(`cases.${p.kind}`)} {p.actor_id}</div>)}
    <div className="whitespace-pre-wrap">{t('cases.basis')} #{basis.source_index} · {basis.note}</div>
    <h3>{t('error.field.sources')}</h3>
    <ol className="list-decimal pl-5">{detail.sources.map((s, i) => <li key={i}>{t(`cases.${s.kind}`)} · {s.locator} · {s.version}</li>)}</ol>
  </div>
}
