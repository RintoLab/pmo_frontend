import { useEffect, useRef } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { getDocumentWorkingCopies } from '@/api/documentContent'
import { getCurrentActor } from '@/api/actors'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { restrictedDocumentAccess } from '@/lib/documentPolicy'
import { isNativePendingChange, nativeActionPermissions, pendingResolutionTarget } from '@/lib/pendingResolutions'
import type { Actor } from '@/types/api'
import type { ContentContext } from '@/types/documentPolicy'
import { contentFormat } from './documentProjection'
import { PendingAction } from './PendingAction'
import { OriginalChange, SourceIdentity } from './ResolutionDetails'
import type { ResolutionAccess } from './useResolutionAccess'

export function SavedWorkingCopies({ context, actors, readOnly, generation, access }: {
  context: ContentContext; actors: ReadonlyMap<string, Actor>; readOnly: boolean; generation: unknown
  access: ResolutionAccess | null
}) {
  const t = useT()
  const [params] = useSearchParams()
  const target = params.get('copy')
  const pendingId = params.get('pending')
  const version = params.get('version')
  const selected = useRef<HTMLHeadingElement>(null)
  const group = useRef<HTMLDetailsElement>(null)
  const status = useRef<HTMLParagraphElement>(null)
  const native = context.scope === 'native'
  const canReview = !native || !!access?.permissions.review_all_pending
  const copies = useAsync(async signal => {
    if (!canReview) return null
    const [{ data }, actor] = await Promise.all([getDocumentWorkingCopies(context.document_id, undefined, signal), getCurrentActor(signal)])
    return { data, actor: actor.data, generation, head: access?.head }
  }, [context.document_id, generation, canReview, access?.head])
  const read = copies.status === 'success' && copies.data && copies.data.generation === generation && copies.data.head === access?.head ? copies.data : null
  const legacy = read?.data.scope === 'requirement' && contentFormat(read.data) === 'legacy'
  const saved = read?.data.working_copies.filter(c => c.persisted || (legacy && !!c.id && c.version !== null && c.version > 0)) ?? []
  const sameCopy = saved.find(c => c.id === target && (!version || String(c.version) === version))
  const exact = sameCopy && (!pendingId || (version && sameCopy.pending.some(p => p.id === pendingId && isNativePendingChange(p))))
  const denied = restrictedDocumentAccess(copies.error) || !!(native && read && (!read.actor.enabled ||
    read.actor.id !== access?.actor || !nativeActionPermissions(read.data)?.review_all_pending))
  useEffect(() => {
    if (denied) access?.clear()
  }, [access, denied])
  useEffect(() => {
    if (!target || !read) return
    if (group.current) group.current.open = true
    if (access?.notice?.kind) return
    const element = pendingId ? selected.current ?? status.current : group.current ?? status.current
    element?.focus()
    element?.scrollIntoView({ block: 'center' })
  }, [target, pendingId, version, read, access?.notice?.kind])
  if (denied || !canReview) return <Alert variant="warning">{t('resolve.restricted')}</Alert>
  if (copies.error) return <Alert variant="warning">{copies.error.summary} <Button onClick={copies.reload}>{t('common.retry')}</Button></Alert>
  if (!read) return null
  const { data, actor: me } = read
  if (data.current_revision_id !== context.current_revision_id || data.scope !== context.scope ||
      (context.scope === 'requirement' && (data.scope !== 'requirement' || data.requirement_id !== context.requirement_id ||
        data.status !== context.status)) ||
      data.scope_binding_id !== context.scope_binding_id || data.publish_mode !== context.publish_mode) {
    return <Alert variant="warning">{t('docReview.refreshBase')}</Alert>
  }
  return <div className="my-3 space-y-2 text-sm [overflow-wrap:anywhere]">
    {target && !exact && <p ref={status} tabIndex={-1} role="status">{t('resolve.changed')} {pendingId}
      {pendingId && access?.canRead && <Button onClick={() => access.showHistory(pendingId)}>{t('resolve.history')}</Button>}
    </p>}
    {saved.map(copy => {
      const actor = actors.get(copy.actor_id)
      const name = actor?.name ?? copy.actor_id
      const active = exact && copy.id === target
      return <details key={copy.id} ref={active ? group : undefined} tabIndex={-1} className="rounded border p-3">
        <summary className="cursor-pointer">{name} {actor?.enabled === false && t('pub.disabled')} · v{copy.version} · {t('pub.pending', { n: copy.pending.length })}</summary>
        <p className="my-2 text-xs text-muted-foreground">{copy.id} · {copy.base_revision_id}</p>
        <strong>{copy.title || t('pub.untitled')}</strong>
        <pre className="my-2 max-h-56 overflow-auto whitespace-pre-wrap">{copy.blocks.filter(b => b.role !== 'title').map(b => b.content).join(legacy ? '\n\n' : '')}</pre>
        {copy.pending.map(item => {
          const action = access && !readOnly && copy.id && copy.version && nativeActionPermissions(data)?.resolve_pending
            ? pendingResolutionTarget(access.head, data, { working_copy_id: copy.id, working_copy_version: copy.version, pending_id: item.id }, me.id)
            : null
          return <section key={item.id} className="my-3 space-y-2 rounded border bg-muted/40 p-3">
            <h3 ref={active && pendingId === item.id ? selected : undefined} tabIndex={-1} className="font-semibold focus:outline-2 focus:outline-ring">
              {t('resolve.conflict')} · {item.id} · {name} v{copy.version}
            </h3>
            {native && isNativePendingChange(item) ? <>
              <SourceIdentity source={item} />
              <OriginalChange source={item} />
              {action && access && <PendingAction target={action} access={access} author={name} />}
            </> : <>
              <p>{item.operation} · {item.reason} · {item.block_id} · {item.base_revision_id}</p>
              <pre className="whitespace-pre-wrap">{item.before ?? '—'} → {item.after ?? '—'}</pre>
              {native && <p>{t('resolve.unavailable')}</p>}
            </>}
          </section>
        })}
        {!readOnly && me.enabled && me.id === copy.actor_id &&
          <Link className="underline" to={`/documents/${encodeURIComponent(context.document_id)}?edit=me`}>{t('pub.editMine')}</Link>}
      </details>
    })}
  </div>
}
