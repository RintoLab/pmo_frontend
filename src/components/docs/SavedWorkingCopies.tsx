import { useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getDocumentWorkingCopies } from '@/api/documentContent'
import { contentFormat } from './documentProjection'
import { getCurrentActor } from '@/api/actors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import type { Actor } from '@/types/api'
import type { ContentContext } from '@/types/documentPolicy'

export function SavedWorkingCopies({ context, actors, readOnly, generation }: {
  context: ContentContext; actors: ReadonlyMap<string, Actor>; readOnly: boolean; generation: unknown
}) {
  const t = useT()
  const [params] = useSearchParams()
  const target = params.get('copy')
  const selected = useRef<HTMLDetailsElement>(null)
  const copies = useAsync(async signal => (await getDocumentWorkingCopies(context.document_id, undefined, signal)).data,
    [context.document_id, generation])
  const me = useAsync(async signal => (await getCurrentActor(signal)).data, [])
  const legacy = copies.data?.scope === 'requirement' && contentFormat(copies.data) === 'legacy'
  const saved = copies.status === 'success' ? copies.data.working_copies.filter(c =>
    c.persisted || (legacy && !!c.id && c.version !== null && c.version > 0)) : []
  useEffect(() => {
    if (selected.current && target) {
      selected.current.open = true
      selected.current.focus()
      selected.current.scrollIntoView({ block: 'center' })
    }
  }, [target, copies.data])
  if (copies.error) return <Alert variant="warning">{copies.error.summary} <Button onClick={copies.reload}>{t('common.retry')}</Button></Alert>
  if (copies.status !== 'success') return null
  if (copies.data.current_revision_id !== context.current_revision_id || copies.data.scope !== context.scope ||
      (context.scope === 'requirement' && (copies.data.scope !== 'requirement' || copies.data.requirement_id !== context.requirement_id ||
        copies.data.status !== context.status)) ||
      copies.data.scope_binding_id !== context.scope_binding_id || copies.data.publish_mode !== context.publish_mode ||
      (target && !saved.some(copy => copy.id === target))) return <Alert variant="warning">{t('docReview.refreshBase')}</Alert>
  return <div className="my-3 space-y-2 text-sm [overflow-wrap:anywhere]">
    {saved.map(copy => {
      const actor = actors.get(copy.actor_id)
      return <details key={copy.id} ref={target && copy.id === target ? selected : undefined} tabIndex={-1} className="rounded border p-3">
        <summary className="cursor-pointer">{actor?.name ?? copy.actor_id} {actor?.enabled === false && t('pub.disabled')} · v{copy.version} · {t('pub.pending', { n: copy.pending.length })}</summary>
        <p className="my-2 text-xs text-muted-foreground">{copy.id} · {copy.base_revision_id}</p>
        <strong>{copy.title || t('pub.untitled')}</strong>
        <pre className="my-2 max-h-56 overflow-auto whitespace-pre-wrap">{copy.blocks.filter(b => b.role !== 'title').map(b => b.content).join(legacy ? '\n\n' : '')}</pre>
        {copy.pending.map(item => <div key={item.id} className="my-2 rounded bg-muted p-2">
          <p>{item.operation} · {item.reason} · {item.block_id} · {item.base_revision_id}</p>
          <pre className="whitespace-pre-wrap">{item.before ?? '—'} → {item.after ?? '—'}</pre>
        </div>)}
        {!readOnly && me.data?.enabled && me.data.id === copy.actor_id &&
          <Link className="underline" to={`/documents/${encodeURIComponent(context.document_id)}?edit=me`}>{t('pub.editMine')}</Link>}
      </details>
    })}
  </div>
}
