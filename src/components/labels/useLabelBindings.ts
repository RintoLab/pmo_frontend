import { useLayoutEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { boundLabels, invalidCatalogueResponse, labelCatalogue, readDocumentLabels, setBound, type Label, type LabelTarget } from '@/api/labels'
import { getRequirementById } from '@/api/requirements'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { useAsync } from '@/hooks/useAsync'
import { getLabelRevision, labelsChanged, useLabelRevision } from '@/hooks/useLabelRevision'
import { isOpenRequirement } from '@/types/requirementLifecycle'

type Phase = 'saving' | 'saved' | 'failed' | 'checking' | 'unknown' | 'unavailable'
export type Change = { label: Label; selected: boolean; phase: Phase; verifyResource?: boolean; refreshDirectory?: boolean }
// Recheck the original business view, not the ordinary document endpoint for dedicated content.
export type RecheckLabelHost = (signal: AbortSignal) => Promise<boolean>

function unavailable(err: unknown) {
  return err instanceof ApiError && [401, 403, 404].includes(err.status)
}

function uncertain(err: unknown) {
  return !(err instanceof ApiError) || !err.status || err.status === 408 || err.status >= 500 ||
    err.code === 'invalid_response' || err.code === 'invalid_json'
}

function sameDefinition(a: Label, b: Label | undefined) {
  return a.id === b?.id && a.property_id === b.property_id && a.name === b.name &&
    a.value === b.value && a.position === b.position
}

function groupMatches(propertyId: string, rows: Label[], directory: Label[] | null) {
  if (!directory) return false
  const group = new Map(directory.filter(row => row.property_id === propertyId).map(row => [row.id, row]))
  return rows.every(row => row.property_id !== propertyId || sameDefinition(row, group.get(row.id)))
}

function pending(change: Change) { return change.phase === 'saving' || change.phase === 'checking' }

// A transport result remains outstanding when the reader changes version or unmounts.
// Keep only a transient lock, never cache a host or its private labels here.
const writingDocuments = new Set<string>()

export function useLabelBindings(target: LabelTarget, editable: boolean, recheckHost?: RecheckLabelHost) {
  const [open, showEditor] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [credentialDenied, setCredentialDenied] = useState(false)
  const [readDenied, setReadDenied] = useState(false)
  const [recheckReadError, setRecheckReadError] = useState<ApiError | null>(null)
  const [changes, setChanges] = useState<Record<string, Change>>({})
  const channel = useDraftBookCredentialLoss()
  const revision = useLabelRevision()
  const mounted = useRef<AbortController | null>(null)
  const verification = useRef<AbortController | null>(null)
  const readGeneration = useRef(0)
  const running = useRef(new Set<string>())
  useLayoutEffect(() => {
    // Activity can hide this editor without discarding its state. A transport
    // write is still locked, but its checkbox must show read membership on return.
    if (mounted.current?.signal.aborted) {
      setChanges(previous => Object.fromEntries(Object.entries(previous).map(([id, change]) =>
        [id, pending(change) ? { ...change, phase: 'unknown' } : change])))
    }
    const activity = new AbortController()
    mounted.current = activity
    return () => activity.abort()
  }, [])
  // Invalidate a verification before the next generation's effects start.
  useLayoutEffect(() => () => verification.current?.abort(), [revision])

  const document = target.kind === 'documents'
  const read = async (signal: AbortSignal) => document ? readDocumentLabels(target.id, signal) :
    { labels: await boundLabels(target, signal), writable: true }
  const bindings = useAsync(async signal => {
    readGeneration.current++
    verification.current?.abort()
    setReadDenied(false)
    setRecheckReadError(null)
    return { ...await read(signal), revision }
  }, [revision], { clearOnError: true, onError: credentialLost })
  const catalogue = useAsync(signal => open ? labelCatalogue(signal) : Promise.resolve(null), [open, revision], {
    clearOnError: true, onError: credentialLost,
  })
  const denied = credentialDenied || readDenied || unavailable(bindings.error)
  const readable = !denied && !recheckReadError && !!bindings.data && !bindings.error
  const writable = readable && editable && !blocked && bindings.data?.writable === true
  const staleGroups = new Set(Object.values(changes)
    .filter(c => c.refreshDirectory && (c.phase === 'checking' || c.phase === 'unknown'))
    .map(c => c.label.property_id))
  // An invalidation releases the old transport lock before the reload effect runs.
  // Keep the previous snapshot visible, but never use it to authorize another write.
  const pendingCheck = bindings.data?.revision !== revision || bindings.status === 'loading' || (open && catalogue.status === 'loading') ||
    Object.values(changes).some(c => c.verifyResource && (c.phase === 'checking' || c.phase === 'unknown')) ||
    (document && writingDocuments.has(target.id))

  function credentialLost(err: unknown) {
    if (!(err instanceof ApiError) || err.status !== 401 || mounted.current?.signal.aborted !== false) return false
    mounted.current.abort()
    bindings.clear()
    catalogue.clear()
    setChanges({})
    setCredentialDenied(true)
    channel?.report(err)
    return true
  }

  function setOpen(next: boolean) {
    if (next) {
      // MCP and other tabs can change the actual bindings between opens.
      void bindings.reload()
      setChanges(prev => Object.fromEntries(Object.entries(prev).filter(([, c]) => c.phase !== 'saved')))
    }
    showEditor(next)
  }

  function mark(change: Change, phase: Phase, definition?: Label) {
    const id = change.label.id
    setChanges(prev => ({ ...prev, [id]: { ...change, label: definition ?? prev[id]?.label ?? change.label, phase } }))
  }

  function applyDirectory(directory: Label[]) {
    const byId = new Map(directory.map(row => [row.id, row]))
    catalogue.replaceData(directory)
    // The directory owns metadata, never membership.
    bindings.updateData(prev => ({ ...prev, labels: prev.labels.map(row => byId.get(row.id) ?? row) }))
    setChanges(prev => Object.fromEntries(Object.entries(prev).map(([id, change]) => {
      const label = byId.get(id)
      return [id, label ? { ...change, label } : change]
    })))
  }

  async function verify(change: Change, activity: AbortSignal, nowReadOnly = false) {
    verification.current?.abort()
    const turn = new AbortController()
    verification.current = turn
    readGeneration.current++
    const valid = () => !activity.aborted && !turn.signal.aborted && revision === getLabelRevision()
    // Supersede any previous binding read without clearing the visible snapshot.
    bindings.updateData(snapshot => snapshot)
    mark(change, 'checking')
    const signal = AbortSignal.any([activity, turn.signal, AbortSignal.timeout(15000)])
    try {
      let currentRead
      try { currentRead = await read(signal) }
      catch (err) {
        if (!valid() || credentialLost(err)) return
        if (unavailable(err)) { bindings.clear(); setReadDenied(true) }
        else if (err instanceof ApiError) setRecheckReadError(err)
        mark(change, 'unknown')
        return
      }
      if (!valid()) return
      const { labels: rows, writable: canWrite } = currentRead
      const current = rows.find(row => row.id === change.label.id)
      const matches = !!current === change.selected
      // A successful read-back is a fact even if its host is now read-only.
      bindings.replaceData({ ...currentRead, revision })
      setReadDenied(false)
      setRecheckReadError(null)
      let hostWritable = canWrite && !nowReadOnly
      if (hostWritable && (document || change.verifyResource)) {
        if (document && recheckHost) {
          try { hostWritable = await recheckHost(signal) }
          catch (error) {
            // Only a local host denial can coexist with readable labels; 401 must escape.
            if (!(error instanceof ApiError) || ![403, 404].includes(error.status)) throw error
            hostWritable = false
          }
        } else if (!document) {
          const { data } = await getRequirementById(target.id, signal)
          if (data?.id !== target.id) invalidCatalogueResponse()
          hostWritable = !data.archived_at && isOpenRequirement(data.status)
        }
      }
      if (!valid()) return
      setBlocked(!hostWritable)
      if (matches) {
        mark(change, 'saved', current)
        labelsChanged()
        return
      }
      if (!hostWritable) { mark(change, 'unavailable'); return }
      if (change.verifyResource || current && (change.refreshDirectory || !groupMatches(current.property_id, rows, catalogue.data))) {
        change = { ...change, refreshDirectory: true }
        mark(change, 'checking', current)
        const choices = await labelCatalogue(signal)
        if (!valid()) return
        if (current && !groupMatches(current.property_id, rows, choices)) invalidCatalogueResponse()
        applyDirectory(choices)
        const choice = choices.find(row => row.id === change.label.id)
        mark({ ...change, refreshDirectory: false }, !choice && change.selected ? 'unavailable' : 'failed', choice ?? current)
      } else {
        mark(change, 'failed', current)
      }
    } catch (err) {
      if (!valid() || credentialLost(err)) return
      if (!document && change.verifyResource && unavailable(err)) setBlocked(true)
      mark(change, 'unknown')
    } finally {
      if (verification.current === turn) verification.current = null
    }
  }

  async function inScope(change: Change, operation: (activity: AbortSignal) => Promise<void>) {
    const activity = mounted.current?.signal
    const id = change.label.id
    if (!activity || activity.aborted || running.current.has(id) || document && writingDocuments.has(target.id)) return
    running.current.add(id)
    if (document) writingDocuments.add(target.id)
    try { await operation(activity) }
    finally {
      running.current.delete(id)
      if (document) writingDocuments.delete(target.id)
      // A superseded verification may not publish its read, but the operation
      // must still settle its own UI. Hidden Activity state survives unmount of effects.
      setChanges(prev => prev[id] && pending(prev[id]) ? { ...prev, [id]: { ...prev[id], phase: 'unknown' } } : { ...prev })
      if (activity.aborted && document) {
        // This hook may no longer exist, even if the same document is open again.
        // Notify current readers after unlocking; they read afresh, without our result.
        labelsChanged()
      } else if (activity.aborted && mounted.current?.signal.aborted === false) void bindings.reload()
    }
  }

  function check(change: Change) {
    return inScope(change, activity => verify(change, activity))
  }

  async function save(label: Label, selected: boolean) {
    const previous = changes[label.id]
    if (!writable || pendingCheck || bindings.data?.revision !== getLabelRevision() || staleGroups.has(label.property_id) ||
      previous?.phase === 'saving' || previous?.phase === 'checking' ||
      previous?.phase === 'unknown' || previous?.phase === 'unavailable') return
    const change: Change = { label, selected, phase: 'saving' }
    await inScope(change, async activity => {
      const issuedAt = readGeneration.current
      mark(change, 'saving', label)
      try {
        // Do not abort a dispatched write when the reader unmounts or closes.
        const current = await setBound(target, label, selected, AbortSignal.timeout(15000))
        if (!activity.aborted) {
          // A receipt only changes membership on the snapshot that authorized
          // the click. A newer read owns its own bindings and permission state.
          if (issuedAt === readGeneration.current && revision === getLabelRevision()) bindings.updateData(snapshot => ({
            ...snapshot,
            labels: [...snapshot.labels.filter(row => row.id !== change.label.id), ...(current ? [current] : [])],
          }))
          mark(change, 'saved', current ?? undefined)
        }
        // Detached document operations notify in finally, after releasing the shared lock.
        if (!document || !activity.aborted) labelsChanged()
      } catch (err) {
        if (activity.aborted || credentialLost(err)) return
        const issue = err instanceof ApiError ? err : null
        const nowReadOnly = document && issue?.status === 409 && issue.code === 'document_read_only'
        if (nowReadOnly) setBlocked(true)
        if (issue?.status === 404 || (document && unavailable(issue)) || nowReadOnly || (!document && issue?.status === 422)) {
          await verify({ ...change, verifyResource: true }, activity, nowReadOnly)
        } else if (uncertain(err)) {
          await verify(change, activity)
        } else if (unavailable(err)) {
          bindings.clear()
          setReadDenied(true)
        } else {
          mark(change, 'failed')
        }
      }
    })
  }

  return {
    open, setOpen, catalogue, changes, save, check, writable, denied, pendingCheck, staleGroups, inFlight: running.current,
    bindings: { data: readable ? bindings.data?.labels ?? null : null, error: recheckReadError ?? bindings.error, reload: bindings.reload },
  }
}
