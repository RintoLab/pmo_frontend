import { useEffect, useImperativeHandle, useRef, useState } from 'react'
import { getDocumentWorkingCopies, getPublishedContent } from '@/api/documentContent'
import { listPendingResolutions } from '@/api/pendingResolutions'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Modal } from '@/components/ui/modal'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { invalidDocumentResponse, restrictedDocumentAccess } from '@/lib/documentPolicy'
import { nativeActionPermissions, pendingUuid } from '@/lib/pendingResolutions'
import type { PendingResolutionHistoryQuery } from '@/types/pendingResolutions'
import { OriginalChange, RemainingCopies, ResolutionRecord } from './ResolutionDetails'
import { markPending, type ResolutionAccess } from './useResolutionAccess'

export function ResolutionNotice({ access, fresh }: { access: ResolutionAccess; fresh: boolean }) {
  const t = useT()
  const region = useRef<HTMLDivElement>(null)
  const notice = access.notice
  useEffect(() => {
    if (notice?.kind && !access.history) {
      region.current?.focus()
      region.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [notice?.kind, access.history])
  if (!notice) return null
  return <div ref={region} tabIndex={-1} role="status" data-resolution-status
    className="max-h-[40dvh] shrink-0 space-y-2 overflow-auto border-b bg-card p-3 text-sm [overflow-wrap:anywhere] focus-visible:outline-ring">
    {notice.kind === 'success' ? <>
      {notice.rows.map(row => <ResolutionRecord key={row.pending_id} row={row} />)}
      {notice.remaining && <RemainingCopies impact={notice.remaining} />}
      <p>{access.head.scope === 'native' && access.head.locked && t('resolve.locked')} {!fresh && t('resolve.refresh')}</p>
    </> : <>
      <strong>{t(notice.kind === 'unknown' ? 'resolve.unknown' : 'resolve.rejected')}</strong>
      {notice.text && <pre className="whitespace-pre-wrap">{notice.text}</pre>}
      {notice.ids.map(id => <p key={id}>{id} {access.canRead && <Button size="sm" onClick={() => access.showHistory(id)}>{t('resolve.check')}</Button>}</p>)}
    </>}
    <div className="flex flex-wrap gap-2">
      {!access.uncertain && <>
        <Button size="sm" onClick={() => void access.refresh()}>{t('resolve.retryRead')}</Button>
        <Button size="sm" onClick={() => access.report()}>{t('common.close')}</Button>
      </>}
    </div>
  </div>
}

export function ResolutionHistory({ access }: { access: ResolutionAccess }) {
  const t = useT()
  const { head, actor, history } = access
  const [id, setId] = useState(history?.id ?? '')
  const [query, setQuery] = useState<PendingResolutionHistoryQuery>(history?.id ? { pending_id: history.id } : {})
  const cancel = useRef<HTMLButtonElement>(null)
  const top = useRef<HTMLDivElement>(null)
  const list = useAsync(async signal => {
    const page = await listPendingResolutions(head.document_id, query, signal)
    if (access.permissions.read_resolution_history === 'own' &&
        page.data.some(row => row.source.actor_id !== actor)) throw invalidDocumentResponse()
    return { page, query }
  }, [query])
  // The point read must finish first. A terminal fact is not a receipt for a lost request.
  const page = list.status === 'success' && list.data.query === query ? list.data.page : null
  const live = useAsync(async signal => {
    if (!page || !query.pending_id) return null
    const { data: current } = await getPublishedContent(head.document_id, undefined, signal)
    const permissions = nativeActionPermissions(current)
    if (!permissions || permissions.read_resolution_history !== access.permissions.read_resolution_history ||
      current.scope !== 'native' || current.scope_binding_id !== head.scope_binding_id) {
      if (!signal.aborted) access.clear()
      return null
    }
    const { data } = await getDocumentWorkingCopies(head.document_id, permissions.review_all_pending ? undefined : 'me', signal)
    if (data.scope !== 'native' || data.scope_binding_id !== head.scope_binding_id ||
      data.current_revision_id !== current.current_revision_id || data.locked !== current.locked) throw invalidDocumentResponse()
    return { page, head: current, copies: data.working_copies }
  }, [page])
  const denied = restrictedDocumentAccess(list.error) || restrictedDocumentAccess(live.error)
  useEffect(() => {
    if (denied) access.clear()
  }, [denied, access])
  useEffect(() => {
    if (page) top.current?.scrollIntoView({ block: 'nearest' })
  }, [page])
  // Check each ID separately; a successful point lookup for P says nothing about Q.
  const checked = useRef(new Set<string>())
  const close = () => {
    access.closeHistory()
    // A point read may have retired P while the review still shows its old copy.
    if (checked.current.size) void access.refresh()
  }
  useEffect(() => {
    if (!access.uncertain || access.notice?.kind !== 'unknown' || !page?.data.length ||
      !query.pending_id || !access.notice.ids.includes(query.pending_id) ||
      !live.data || live.data.page !== page || live.status !== 'success' ||
      live.data.copies.some(copy => copy.pending.some(p => p.id === query.pending_id))) return
    checked.current.add(query.pending_id)
    const ids = access.notice.ids.filter(id => !checked.current.has(id))
    markPending(actor, head.document_id, head.scope_binding_id, ids, ids.length > 0)
  }, [access, actor, head, page, query, live.data, live.status])
  useImperativeHandle(access.dismissDialog, () => close)
  if (denied) return null
  return <Modal open wide title={t('resolve.history')} onClose={close}
    onOpenAutoFocus={event => { event.preventDefault(); cancel.current?.focus() }}
    footer={<Button ref={cancel} onClick={close}>{t('common.close')}</Button>}>
    <div className="space-y-3 text-sm [overflow-wrap:anywhere]" ref={top}>
      {access.notice?.kind === 'unknown' && access.notice.ids.length > 1 && access.notice.ids.map(item =>
        <button key={item} className="block text-start underline" onClick={() => { setId(item); setQuery({ pending_id: item }) }}>
          {t('resolve.check')} · {item}
        </button>)}
      <div className="flex flex-wrap gap-2">
        <input className="min-h-9 min-w-0 flex-auto rounded border bg-background px-2" aria-label={t('resolve.lookup')}
          value={id} onChange={event => setId(event.target.value)} placeholder={t('resolve.lookup')} />
        <Button disabled={!pendingUuid(id.trim())} onClick={() => setQuery({ pending_id: id.trim() })}>{t('resolve.verify')}</Button>
        <Button onClick={() => { setQuery({}); setId('') }}>{t('resolve.all')}</Button>
      </div>
      {query.pending_id && <p>{t('resolve.conflict')} · {query.pending_id}</p>}
      {list.error ? <Alert variant="warning">{t('resolve.unavailable')} <Button onClick={list.reload}>{t('common.retry')}</Button></Alert>
        : !page ? <p>{t('common.loading')}</p> : !page.data.length ? <p>{t('resolve.historyEmpty')}</p>
          : <>
            {query.pending_id && <p>{t('resolve.recordOnly')}</p>}
            {page.data.map(row => <div key={row.pending_id} className="space-y-1">
              <ResolutionRecord row={row} />
              <OriginalChange source={row.source} />
            </div>)}
            {page.meta.next_cursor && <Button onClick={() => setQuery({ cursor: page.meta.next_cursor! })}>{t('resolve.next')}</Button>}
          </>}
      {live.error && <Alert variant="warning">{t('resolve.refresh')} <Button onClick={live.reload}>{t('common.retry')}</Button></Alert>}
      {live.status === 'success' && live.data && live.data.page === page && <div className="border-t pt-2">
        <p>{t('resolve.current')}: {live.data.head.current_revision_id} · {t('pub.lock')}: {t(live.data.head.scope === 'native' && live.data.head.locked ? 'pub.on' : 'pub.off')}</p>
        {live.data.copies.filter(copy => copy.persisted).map(copy => <p key={copy.id}>{copy.id} v{copy.version} · {t('pub.pending', { n: copy.pending.length })}</p>)}
      </div>}
    </div>
  </Modal>
}
