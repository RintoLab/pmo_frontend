import { useLayoutEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { boundLabels, invalidCatalogueResponse, labelCatalogue, readDocumentLabels, setBound, type Label, type LabelTarget } from '@/api/labels'
import { getRequirementById } from '@/api/requirements'
import { useAsync } from '@/hooks/useAsync'
import { labelsChanged, useLabelRevision } from '@/hooks/useLabelRevision'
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

// A transport result remains outstanding when the reader changes version or unmounts.
// Keep only a transient lock, never cache a host or its private labels here.
const writingDocuments = new Set<string>()

export function useLabelBindings(target: LabelTarget, editable: boolean, recheckHost?: RecheckLabelHost) {
  const [open, showEditor] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [readDenied, setReadDenied] = useState(false)
  const [recheckReadError, setRecheckReadError] = useState<ApiError | null>(null)
  const [changes, setChanges] = useState<Record<string, Change>>({})
  const revision = useLabelRevision()
  const mounted = useRef<AbortController | null>(null)
  const running = useRef(new Set<string>())
  useLayoutEffect(() => {
    const activity = new AbortController()
    mounted.current = activity
    return () => activity.abort()
  }, [])
  const document = target.kind === 'documents'
  const read = async (signal: AbortSignal) => document ? readDocumentLabels(target.id, signal) :
    { labels: await boundLabels(target, signal), writable: true }
  const bindings = useAsync(read, [revision], { clearOnError: true })
  const catalogue = useAsync(signal => open ? labelCatalogue(signal) : Promise.resolve(null), [open, revision], { clearOnError: true })
  const denied = readDenied || unavailable(bindings.error)
  const readable = !denied && !recheckReadError && !!bindings.data && !bindings.error
  const writable = readable && editable && !blocked && bindings.data?.writable === true
  const staleGroups = new Set(Object.values(changes)
    .filter(c => c.refreshDirectory && (c.phase === 'checking' || c.phase === 'unknown'))
    .map(c => c.label.property_id))
  const pendingCheck = bindings.status === 'loading' || (open && catalogue.status === 'loading') ||
    Object.values(changes).some(c => c.verifyResource && (c.phase === 'checking' || c.phase === 'unknown')) ||
    (document && writingDocuments.has(target.id))

  function reload() {
    setReadDenied(false)
    setRecheckReadError(null)
    return bindings.reload()
  }

  function setOpen(next: boolean) {
    if (next) {
      // MCP and other tabs can change the actual bindings between opens.
      void reload()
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

  function reconcileLabel(change: Change, current: Label | null) {
    bindings.updateData(prev => ({ ...prev, labels: [...prev.labels.filter(row => row.id !== change.label.id), ...(current ? [current] : [])] }))
  }

  async function verify(change: Change, activity: AbortSignal) {
    mark(change, 'checking')
    const signal = AbortSignal.any([activity, AbortSignal.timeout(15000)])
    // Verify permissions/membership before interpreting a write-side 404 as a missing label.
    let currentRead
    try {
      currentRead = await read(signal)
      if (activity.aborted) return
      setReadDenied(false)
      setRecheckReadError(null)
      if (document) bindings.replaceData(currentRead)
    } catch (err) {
      if (activity.aborted) return
      if (unavailable(err)) { bindings.clear(); setReadDenied(true) }
      else if (err instanceof ApiError) setRecheckReadError(err)
      mark(change, 'unknown')
      return
    }
    try {
      let choices: Label[] | undefined
      if (change.verifyResource || document) {
        let hostWritable = true
        if (document) {
          if (recheckHost) {
            try { hostWritable = await recheckHost(signal) }
            catch (error) {
              // The business view can cease to apply while the document labels remain readable.
              if (!unavailable(error)) throw error
              hostWritable = false
            }
          }
        } else {
          const { data } = await getRequirementById(target.id, signal)
          if (data?.id !== target.id) invalidCatalogueResponse()
          hostWritable = !data.archived_at && isOpenRequirement(data.status)
        }
        if (activity.aborted) return
        setBlocked(!hostWritable || !currentRead.writable)
        if (!hostWritable || !currentRead.writable) {
          mark(change, !!currentRead.labels.find(row => row.id === change.label.id) === change.selected ? 'saved' : 'unavailable')
          return
        }
        if (change.verifyResource) {
          choices = await labelCatalogue(signal)
          if (activity.aborted) return
          applyDirectory(choices)
        }
      }
      const rows = currentRead.labels
      const current = rows.find(row => row.id === change.label.id)
      const choice = choices?.find(row => row.id === change.label.id)
      if (choice === undefined && choices && change.selected) {
        mark(change, 'unavailable')
      } else if (!!current === change.selected) {
        reconcileLabel(change, current ?? null)
        mark(change, 'saved', current ?? undefined)
        labelsChanged()
      } else {
        reconcileLabel(change, current ?? null)
        if (current && (change.refreshDirectory || !groupMatches(current.property_id, rows, choices ?? catalogue.data))) {
          change = { ...change, label: current, refreshDirectory: true }
          mark(change, 'checking', current)
          const directory = await labelCatalogue(signal)
          if (activity.aborted) return
          if (!groupMatches(current.property_id, rows, directory)) invalidCatalogueResponse()
          applyDirectory(directory)
          mark({ ...change, refreshDirectory: false }, 'failed')
        } else {
          mark(change, 'failed', choice ?? current)
        }
      }
    } catch (err) {
      if (activity.aborted) return
      if (!document && change.verifyResource && unavailable(err)) setBlocked(true)
      mark(change, 'unknown')
    }
  }

  async function inScope(label: Label, operation: (activity: AbortSignal) => Promise<void>) {
    const activity = mounted.current?.signal
    if (!activity || activity.aborted || running.current.has(label.id) || document && writingDocuments.has(target.id)) return
    running.current.add(label.id)
    if (document) writingDocuments.add(target.id)
    try { await operation(activity) }
    finally {
      running.current.delete(label.id)
      if (document) writingDocuments.delete(target.id)
      // The newly mounted reader must independently read after an in-flight write.
      if (activity.aborted && document) labelsChanged()
    }
  }

  function check(change: Change) {
    return inScope(change.label, activity => verify(change, activity))
  }

  async function save(label: Label, selected: boolean) {
    const previous = changes[label.id]
    if (!writable || pendingCheck || staleGroups.has(label.property_id) ||
      previous?.phase === 'saving' || previous?.phase === 'checking' ||
      previous?.phase === 'unknown' || previous?.phase === 'unavailable') return
    const change: Change = { label, selected, phase: 'saving' }
    await inScope(label, async activity => {
      mark(change, 'saving', label)
      try {
        // Do not abort the dispatched write when the reader unmounts or closes.
        const current = await setBound(target, label, selected, AbortSignal.timeout(15000))
        if (!activity.aborted) {
          reconcileLabel(change, current)
          mark(change, 'saved', current ?? undefined)
        }
        labelsChanged()
      } catch (err) {
        if (activity.aborted) return
        const issue = err instanceof ApiError ? err : null
        if (document && issue?.status === 409 && issue.code === 'document_read_only') setBlocked(true)
        if (issue?.status === 404 || (document && unavailable(issue)) ||
          (document && issue?.code === 'document_read_only') || (!document && issue?.status === 422)) {
          await verify({ ...change, verifyResource: true }, activity)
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
    open, setOpen, catalogue, changes, save, check, writable, denied, pendingCheck, staleGroups,
    bindings: { data: readable ? bindings.data?.labels ?? null : null, error: recheckReadError ?? bindings.error, reload },
  }
}
