import { useState } from 'react'
import { getCase } from '@/api/cases'
import { getDocument } from '@/api/documents'
import { ApiError } from '@/api/errors'
import { boundLabels, invalidCatalogueResponse, labelCatalogue, setBound, type Label, type LabelTarget } from '@/api/labels'
import { getRequirementById } from '@/api/requirements'
import { useAsync } from '@/hooks/useAsync'
import { invalidateCaseLabels } from '@/hooks/useCaseInvalidation'
import { labelsChanged, useLabelRevision } from '@/hooks/useLabelRevision'
import { isOpenRequirement } from '@/types/requirementLifecycle'

type Phase = 'saving' | 'saved' | 'failed' | 'checking' | 'unknown' | 'unavailable'
export type Change = { label: Label; selected: boolean; phase: Phase; verifyResource?: boolean; refreshDirectory?: boolean }
export type LabelTargetAccess = 'editable' | 'readonly' | 'denied'

export async function verifyLabelTargetAccess(target: LabelTarget, signal: AbortSignal): Promise<LabelTargetAccess> {
  switch (target.kind) {
    case 'documents': {
      const { data } = await getDocument(target.id, signal)
      if (data?.id !== target.id) invalidCatalogueResponse()
      return data.requirement_id === null && data.archived_at === null ? 'editable' : 'denied'
    }
    case 'cases': {
      const data = await getCase(target.id, signal)
      if (data?.id !== target.id) invalidCatalogueResponse()
      // Cases have no archived state and pending_delete does not freeze label edits.
      return 'editable'
    }
    case 'requirements': {
      const { data } = await getRequirementById(target.id, signal)
      if (data?.id !== target.id) invalidCatalogueResponse()
      return data.archived_at === null && isOpenRequirement(data.status) ? 'editable' : 'readonly'
    }
    default: {
      const exhaustive: never = target.kind
      throw new Error(`Unsupported label target kind: ${String(exhaustive)}`)
    }
  }
}

function sameDefinition(a: Label, b: Label | undefined) {
  return a.id === b?.id && a.property_id === b.property_id && a.name === b.name &&
    a.value === b.value && a.position === b.position
}

// A read-back may expose a renamed sibling even when the requested ID hasn't
// changed. Compare all bound definitions, not the set of selected IDs.
function groupMatches(propertyId: string, rows: Label[], directory: Label[] | null) {
  if (!directory) return false
  const group = new Map(directory.filter(row => row.property_id === propertyId).map(row => [row.id, row]))
  return rows.every(row => row.property_id !== propertyId || sameDefinition(row, group.get(row.id)))
}

function forbidden(err: unknown) {
  return err instanceof ApiError && (err.status === 401 || err.status === 403)
}

// The parent is keyed by resource, not dialog visibility. Do not abort a write on close.
export function useLabelBindings(target: LabelTarget, editable: boolean) {
  const [open, showEditor] = useState(false)
  const [permission, setPermission] = useState<LabelTargetAccess>('editable')
  const [changes, setChanges] = useState<Record<string, Change>>({})
  const revision = useLabelRevision()
  // A failed authorization cannot be cleared by simply closing and reopening the modal.
  function read(request: Promise<Label[]>) {
    return request.catch(err => {
      if (forbidden(err)) setPermission('denied')
      throw err
    })
  }
  const bindings = useAsync(signal => permission === 'denied' ? Promise.resolve(null) : read(boundLabels(target, signal)),
    [revision, permission])
  // A successful write may reveal a concurrent rename, value swap or reorder.
  // The single returned label cannot describe its siblings. Refresh the same
  // catalogue as the picker, including currently unbound options.
  const catalogue = useAsync(signal => open ? read(labelCatalogue(signal)) : Promise.resolve(null), [open, revision])
  const denied = permission === 'denied'
  const writable = !denied && editable && permission === 'editable' && !!bindings.data && !bindings.error
  // Don't present stale siblings as choices while a changed definition is
  // unverified, even after closing and reopening the editor.
  const staleGroups = new Set(Object.values(changes)
    .filter(c => c.refreshDirectory && (c.phase === 'checking' || c.phase === 'unknown'))
    .map(c => c.label.property_id))
  const pendingCheck = bindings.status === 'loading' || (open && catalogue.status === 'loading') ||
    Object.values(changes).some(c => c.verifyResource && (c.phase === 'checking' || c.phase === 'unknown'))

  function setOpen(next: boolean) {
    if (next) {
      // Other clients (including MCP) may have updated the bindings since mount.
      void bindings.reload()
      setChanges(prev => Object.fromEntries(Object.entries(prev).filter(([, c]) => c.phase !== 'saved')))
    }
    showEditor(next)
  }

  function mark(change: Change, phase: Phase, definition?: Label) {
    const id = change.label.id
    setChanges(prev => {
      // A sibling may have refreshed our definition while this request was
      // pending. A late error or empty DELETE response carries no newer label.
      const label = definition ?? prev[id]?.label ?? change.label
      return { ...prev, [id]: { ...change, label, phase } }
    })
  }

  function applyDirectory(directory: Label[]) {
    const byId = new Map(directory.map(row => [row.id, row]))
    catalogue.replaceData(directory)
    // The directory is authoritative for metadata, never for membership.
    // Preserve each ID's current selection, pending operation and retry intent.
    bindings.updateData(prev => prev.map(row => byId.get(row.id) ?? row))
    setChanges(prev => Object.fromEntries(Object.entries(prev).map(([id, change]) => {
      const label = byId.get(id)
      return [id, label ? { ...change, label } : change]
    })))
  }

  function confirm(change: Change, current: Label | null) {
    bindings.updateData(rows => [...rows.filter(row => row.id !== change.label.id), ...(current ? [current] : [])])
    mark(change, 'saved', current ?? undefined)
    // Invalidate reads even if this editor unmounted during the request.
    labelsChanged()
    // Binding or unbinding a Case label increments the Case's seq on the server.
    if (target.kind === 'cases') invalidateCaseLabels(target.id)
  }

  async function check(change: Change) {
    mark(change, 'checking')
    const signal = AbortSignal.timeout(15000)
    try {
      let choices: Label[] | undefined
      if (change.verifyResource) {
        // A missing resource takes precedence over a missing label. Never read
        // document bindings after it was archived or attached to a requirement.
        const [resource, directory] = await Promise.allSettled([verifyLabelTargetAccess(target, signal), labelCatalogue(signal)])
        if (resource.status === 'rejected') {
          if (resource.reason instanceof ApiError && resource.reason.status === 404) return setPermission('denied')
          throw resource.reason
        }
        if (resource.value !== 'editable') return setPermission(resource.value)
        if (directory.status === 'rejected') throw directory.reason
        choices = directory.value
        applyDirectory(directory.value)
      }
      const rows = await boundLabels(target, signal)
      const current = rows.find(row => row.id === change.label.id)
      const choice = choices?.find(row => row.id === change.label.id)
      if (choices && !choice) {
        bindings.updateData(prev => prev.filter(row => row.id !== change.label.id))
        mark(change, 'unavailable')
      } else if (!!current === change.selected) {
        confirm(change, current ?? null)
      } else {
        // Only reconcile this ID: another checkbox may have committed after this read.
        bindings.updateData(prev => [...prev.filter(row => row.id !== change.label.id), ...(current ? [current] : [])])
        // A failed DELETE may still be bound under a different name or position.
        // Refresh the whole directory before retry: another ID may now have the
        // original spelling. A failed refresh stays check-only across reopens.
        if (current && (change.refreshDirectory || !groupMatches(current.property_id, rows, choices ?? catalogue.data))) {
          change = { ...change, label: current, refreshDirectory: true }
          mark(change, 'checking', current)
          const directory = await labelCatalogue(signal)
          if (!groupMatches(current.property_id, rows, directory)) invalidCatalogueResponse()
          applyDirectory(directory)
          mark({ ...change, refreshDirectory: false }, 'failed')
        } else {
          mark(change, 'failed', choice ?? current)
        }
      }
    } catch (err) {
      if (forbidden(err) || (err instanceof ApiError && err.status === 404)) setPermission('denied')
      else mark(change, 'unknown')
    }
  }

  async function save(label: Label, selected: boolean) {
    const previous = changes[label.id]
    if (!writable || pendingCheck || staleGroups.has(label.property_id) ||
      previous?.phase === 'saving' || previous?.phase === 'checking' ||
      previous?.phase === 'unknown' || previous?.phase === 'unavailable') return
    const change: Change = { label, selected, phase: 'saving' }
    mark(change, 'saving', label)
    try {
      const current = await setBound(target, label, selected, AbortSignal.timeout(15000))
      confirm(change, current)
    } catch (err) {
      if (forbidden(err)) return setPermission('denied')
      if (err instanceof ApiError && (err.status === 404 || (err.status === 422 && target.kind === 'requirements'))) {
        await check({ ...change, verifyResource: true })
      } else if (!(err instanceof ApiError) || !err.status || err.status === 408 || err.status === 504 ||
        err.code === 'invalid_response' || err.code === 'invalid_json') {
        await check(change)
      } else {
        mark(change, 'failed')
      }
    }
  }

  return { open, setOpen, bindings, catalogue, changes, save, check, writable, denied, pendingCheck, staleGroups }
}
