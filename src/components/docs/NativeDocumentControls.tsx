import { useState } from 'react'
import { Link } from 'react-router-dom'
import { listDocumentCategories, setDocumentPublishLock, setNativeDocumentCategory } from '@/api/documents'
import { ApiError } from '@/api/errors'
import { Button } from '@/components/ui/button'
import { Select } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Alert } from '@/components/ui/alert'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import type { ResolutionAccess } from './useResolutionAccess'
import { restrictedDocumentAccess, isUnpublishedChanges, documentWriteFailure, invalidDocumentResponse, publishLockInput, scopePrecondition, unpublishedChanges } from '@/lib/documentPolicy'
import type { DocumentProjection, PublishLockInput, UnpublishedChanges } from '@/types/documentPolicy'

export function NativeDocumentControls({ doc, disabled, reload, access }: {
  access: ResolutionAccess | null
  doc: DocumentProjection & { scope: 'native' }
  disabled: boolean
  reload: () => Promise<unknown>
}) {
  const t = useT()
  const categories = useAsync(async signal => (await listDocumentCategories(signal)).data, [])
  const [target, setTarget] = useState<PublishLockInput | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [blocked, setBlocked] = useState<UnpublishedChanges | null>(null)
  const next = publishLockInput(doc, !doc.locked)
  const allowUnlock = access?.permissions.unlock && !access.uncertain
  const stale = (!target?.locked && !allowUnlock) || !next || !target || next.scope_binding_id !== target.scope_binding_id ||
    next.base_revision_id !== target.base_revision_id || next.expected_locked !== target.expected_locked
  const readOnly = disabled || !next || busy

  async function change(category?: string) {
    const scope = scopePrecondition(doc)
    if (scope?.scope !== 'native' || readOnly) return
    setBusy(true)
    setError('')
    try {
      if (category !== undefined) {
        await setNativeDocumentCategory(doc.id, { ...scope, category_id: category || null })
      } else {
        if (!target || stale) return
        const { data } = await setDocumentPublishLock(doc.id, target, access?.head)
        if (data.scope !== 'native' || data.id !== doc.id || data.scope_binding_id !== target.scope_binding_id ||
            data.locked !== target.locked || data.latest_revision.id !== target.base_revision_id) throw invalidDocumentResponse()
        setTarget(null)
      }
      await reload()
    } catch (e) {
      if (restrictedDocumentAccess(e)) {
        access?.clear()
        setTarget(null)
        setBlocked(null)
        setError(t('resolve.restricted'))
        return
      }
      const details = target && unpublishedChanges(e, target)
      setBlocked(details)
      setError(details ? [t('pub.blocked'), details.pending_count ? t('resolve.blocked') : ''].join(' ') :
        isUnpublishedChanges(e) ? t('resolve.unavailable') : documentWriteFailure(e) === 'unknown' ? t('pub.unknown') : e instanceof ApiError ? e.summary : t('common.saveFailed'))
    } finally { setBusy(false) }
  }

  return <div className="w-full space-y-2">
    {categories.error ? <button className="underline" onClick={categories.reload}>{categories.error.summary} · {t('common.retry')}</button>
      : <Select aria-label={t('pub.category')} value={doc.category_id ?? ''} disabled={readOnly || categories.status !== 'success'}
        onValueChange={value => void change(value)}
        options={[{ value: '', label: t('pub.none') }, ...(categories.data ?? []).map(c => ({ value: c.id, label: c.name }))]} />}
    {next && (next.locked || allowUnlock) && <Button size="sm" disabled={readOnly} onClick={() => { setError(''); setBlocked(null); setTarget(next) }}>
      {t(next.locked ? 'pub.doLock' : 'pub.unlock')}
    </Button>}
    {!target && error && <Alert variant="error">{error}</Alert>}
    {target && (target.locked || allowUnlock) && <Modal open title={t(target.locked ? 'pub.doLock' : 'pub.unlock')} onClose={() => !busy && setTarget(null)}>
      <div className="space-y-3 text-sm [overflow-wrap:anywhere]">
        <p>{doc.latest_revision.title || t('pub.untitled')} · {target.base_revision_id}</p>
        <p>{t(target.locked ? 'pub.lockHint' : 'pub.unlockHint')}</p>
        {(stale || error) && <Alert variant="warning">{error || t('docReview.refreshBase')}</Alert>}
        {blocked && !stale && <>
          <p>{blocked.current_revision_id} · {t('proposal.bar.changes', { n: blocked.proposal_count })} · {t('pub.pending', { n: blocked.pending_count })}</p>
          {blocked.blockers.map(item => <div key={item.working_copy_id} className="space-y-1 rounded border p-3">
            <p>{item.actor_id} · {item.working_copy_id} v{item.working_copy_version}</p>
            <p>{t('proposal.bar.changes', { n: item.proposal_count })} · {t('pub.pending', { n: item.pending_count })}</p>
            {(item.pending_ids.length ? item.pending_ids : ['']).map(id => <Link className="block py-1 underline" key={id}
              onClick={() => setTarget(null)} to={`/documents/${encodeURIComponent(doc.id)}/review?${new URLSearchParams({
                copy: item.working_copy_id, version: String(item.working_copy_version), ...(id && { pending: id }),
              })}`}>
              {id ? t('resolve.conflict') + ' · ' + id : t('proposal.review.title')}
            </Link>)}
          </div>)}
        </>}
        <div className="flex gap-2">
          <Button disabled={busy} onClick={() => setTarget(null)}>{t('common.cancel')}</Button>
          {error || stale ? <Button disabled={busy} onClick={() => { setTarget(null); setError(''); void reload() }}>{t('docReview.refresh')}</Button>
            : <Button variant="primary" loading={busy} disabled={readOnly} onClick={() => void change()}>{t('common.confirm')}</Button>}
        </div>
      </div>
    </Modal>}
  </div>
}
