import { useSyncExternalStore } from 'react'
import type { KnowledgeCaseKind } from '@/api/cases'

interface InvalidationState {
  listVersion: number
  allKnowledgeContextVersion: number
  caseVersions: Map<string, number>
  knowledgeContextVersions: Map<string, number>
}

let state: InvalidationState = {
  listVersion: 0,
  allKnowledgeContextVersion: 0,
  caseVersions: new Map(),
  knowledgeContextVersions: new Map(),
}

const listeners = new Set<() => void>()

function emit() {
  listeners.forEach((notify) => notify())
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => {
    listeners.delete(notify)
  }
}

function bumpMap(map: Map<string, number>, key: string): Map<string, number> {
  const next = new Map(map)
  next.set(key, (next.get(key) ?? 0) + 1)
  return next
}

export function knowledgeContextKey(kind: KnowledgeCaseKind, id: string): string {
  return `${kind}:${id}`
}

/** Case registered: list/search views must re-read. */
export function invalidateCaseList(): void {
  state = { ...state, listVersion: state.listVersion + 1 }
  emit()
}

/** Single case detail changed (e.g. local reload). */
export function invalidateCase(id: string): void {
  state = { ...state, caseVersions: bumpMap(state.caseVersions, id) }
  emit()
}

/** Case body, pending_delete, or deletion changed: refresh list, detail, and knowledge contexts. */
export function invalidateCaseMutation(id: string): void {
  state = {
    ...state,
    listVersion: state.listVersion + 1,
    allKnowledgeContextVersion: state.allKnowledgeContextVersion + 1,
    caseVersions: bumpMap(state.caseVersions, id),
  }
  emit()
}

/** Case label bindings changed: backend increments case seq, so refresh list and detail. */
export function invalidateCaseLabels(id: string): void {
  state = {
    ...state,
    listVersion: state.listVersion + 1,
    caseVersions: bumpMap(state.caseVersions, id),
  }
  emit()
}

/** Case <-> Fact/Habit edge changed: refresh this case detail and the specific knowledge context. */
export function invalidateKnowledgeCaseLink(
  caseId: string,
  kind: KnowledgeCaseKind,
  knowledgeId: string,
): void {
  state = {
    ...state,
    caseVersions: bumpMap(state.caseVersions, caseId),
    knowledgeContextVersions: bumpMap(
      state.knowledgeContextVersions,
      knowledgeContextKey(kind, knowledgeId),
    ),
  }
  emit()
}

/** Case <-> Case edge changed: backend increments seq on both ends. */
export function invalidateCaseLink(fromId: string, toId: string): void {
  let nextCases = bumpMap(state.caseVersions, fromId)
  if (toId !== fromId) {
    nextCases = bumpMap(nextCases, toId)
  }
  state = { ...state, caseVersions: nextCases }
  emit()
}

/** Case permanently deleted (204) or confirmed missing (404). */
export function invalidateCaseDeleted(id: string): void {
  invalidateCaseMutation(id)
}

export function getCaseListInvalidationVersion(): number {
  return state.listVersion
}

export function getCaseInvalidationVersion(id: string): number {
  return state.caseVersions.get(id) ?? 0
}

export function getKnowledgeCaseContextInvalidationVersion(
  kind: KnowledgeCaseKind,
  id: string,
): number {
  return (
    state.allKnowledgeContextVersion +
    (state.knowledgeContextVersions.get(knowledgeContextKey(kind, id)) ?? 0)
  )
}

export function subscribeCaseInvalidation(notify: () => void): () => void {
  return subscribe(notify)
}

export function useCaseListVersion(): number {
  return useSyncExternalStore(subscribe, getCaseListInvalidationVersion, () => 0)
}

export function useCaseVersion(id: string): number {
  return useSyncExternalStore(
    subscribe,
    () => getCaseInvalidationVersion(id),
    () => 0,
  )
}

export function useKnowledgeCaseContextVersion(kind: KnowledgeCaseKind, id: string): number {
  return useSyncExternalStore(
    subscribe,
    () => getKnowledgeCaseContextInvalidationVersion(kind, id),
    () => 0,
  )
}

export function resetCaseInvalidationForTests(): void {
  state = {
    listVersion: 0,
    allKnowledgeContextVersion: 0,
    caseVersions: new Map(),
    knowledgeContextVersions: new Map(),
  }
  emit()
}
