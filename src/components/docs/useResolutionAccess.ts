import { useEffect, useMemo, useState, type RefObject } from 'react'
import { getCurrentActor } from '@/api/actors'
import { getPublishedContent } from '@/api/documentContent'
import { useAsync } from '@/hooks/useAsync'
import { nativeActionPermissions, pendingUuid } from '@/lib/pendingResolutions'
import { restrictedDocumentAccess } from '@/lib/documentPolicy'
import { createPendingRequestScope } from '@/lib/pendingRequestScope'
import type { DocumentProjection } from '@/types/documentPolicy'
import type { PendingImpact, PendingResolutionReceipt } from '@/types/pendingResolutions'
import { matchesDocument } from './documentProjection'

type Notice = { kind: 'success'; rows: PendingResolutionReceipt[]; remaining?: PendingImpact } |
  { kind: 'unknown' | 'rejected'; ids: string[]; text?: string }

const waiting = new Map<string, string[]>()
// Only identifiers survive a navigation. Neither the draft nor its confirmation is replayable.
export function markPending(actor: string, doc: string, binding: string | null, ids: string[], sent: boolean) {
  const key = JSON.stringify(['pending-resolution', actor, doc, binding])
  if (sent) waiting.set(key, ids)
  else waiting.delete(key)
  try {
    if (sent) sessionStorage.setItem(key, JSON.stringify(ids))
    else sessionStorage.removeItem(key)
  } catch { /* private browsing: keep the in-memory guard */ }
}

function pendingIds(key: string): string[] | null {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(key) ?? 'null')
    if (Array.isArray(value) && value.length && value.every(pendingUuid)) return value
  } catch { /* storage unavailable */ }
  return waiting.get(key) ?? null
}

export function useResolutionAccess(doc: DocumentProjection | null, generation: unknown, refresh: () => Promise<unknown>, denied: boolean,
  dismissDialog: RefObject<(() => void) | null>) {
  const native = doc?.scope === 'native' ? doc : null
  const [revoked, revoke] = useState<unknown>(null)
  const [notice, setNotice] = useState<{ key: string; value: Notice }>()
  const [history, setHistory] = useState<{ key: string; id?: string }>()
  const access = useAsync(async signal => {
    if (!native || denied || revoked === generation) return null
    const [{ data: head }, { data: actor }] = await Promise.all([
      getPublishedContent(native.id, undefined, signal), getCurrentActor(signal),
    ])
    const permissions = nativeActionPermissions(head)
    if (!permissions || head.scope !== 'native' || head.locked !== native.locked ||
      !actor.enabled || !pendingUuid(actor.id) || !matchesDocument(native, head)) return null
    const key = JSON.stringify(['pending-resolution', actor.id, native.id, native.scope_binding_id])
    return { head, permissions, actor: actor.id, key, generation }
  }, [native?.id, generation, revoked, denied])
  const data = !denied && native && access.status === 'success' && access.data?.generation === generation && revoked !== generation
    ? access.data : null
  const restricted = denied || revoked === generation || restrictedDocumentAccess(access.error)
  const key = data?.key
  const scope = useMemo(createPendingRequestScope, [key])
  useEffect(() => () => scope.invalidate(), [scope])
  useEffect(() => {
    if (!key) setHistory(undefined)
    if (restricted || !native || (key && key !== notice?.key)) setNotice(undefined)
  }, [key, restricted, native, notice?.key])
  if (!data) {
    // A failed refresh cannot undo a validated write. Do not retain an old
    // permission or source text merely to display this receipt.
    const fallback = !restricted && notice?.value.kind === 'success' && native &&
      notice.value.rows.every(row => row.document_id === native.id && row.scope_binding_id === native.scope_binding_id)
      ? notice.value.rows : null
    return { access: null, restricted, fallback }
  }
  const ids = pendingIds(data.key)
  const visible = notice?.key === data.key ? notice.value : undefined
  const active = {
    ...data, scope, refresh, dismissDialog,
    notice: ids ? { kind: 'unknown' as const, ids, text: visible?.kind === 'unknown' ? visible.text : undefined } : visible,
    uncertain: !!ids,
    canRead: data.permissions.read_resolution_history !== 'none',
    history: history?.key === data.key ? history : undefined,
    showHistory: (id?: string) => setHistory({ key: data.key, id }),
    closeHistory: () => setHistory(undefined),
    report: (value?: Notice) => setNotice(value && { key: data.key, value }),
    clear: () => { scope.invalidate(); revoke(generation); setNotice(undefined); setHistory(undefined) },
  }
  return { access: active, restricted, fallback: null }
}

export type ResolutionAccess = NonNullable<ReturnType<typeof useResolutionAccess>['access']>
