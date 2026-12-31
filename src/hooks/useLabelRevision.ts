import { useSyncExternalStore } from 'react'

// A write can finish after navigation, when the corresponding list has already loaded.
let revision = 0
const listeners = new Set<() => void>()

export function labelsChanged() {
  revision++
  listeners.forEach(notify => notify())
}

function subscribe(notify: () => void) {
  listeners.add(notify)
  return () => { listeners.delete(notify) }
}

export function getLabelRevision() {
  return revision
}

export function useLabelRevision() {
  return useSyncExternalStore(subscribe, getLabelRevision, () => 0)
}
