import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { CaseLinkTargetKind } from '@/api/cases'
import {
  LinkTargetPickerController,
  type LinkTargetPickerContext,
  type LinkTargetPickerState,
} from './linkTargetPickerController'

export interface UseLinkTargetPickerResult extends LinkTargetPickerState {
  setTargetKind: (kind: CaseLinkTargetKind) => void
  setQuery: (q: string) => void
  reload: () => Promise<void>
  loadMore: () => Promise<void>
}

export function useLinkTargetPicker(
  initialKind: CaseLinkTargetKind,
  context: LinkTargetPickerContext = {},
  active = true,
): UseLinkTargetPickerResult {
  const controllerRef = useRef<LinkTargetPickerController | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = new LinkTargetPickerController(initialKind, context)
  }
  const controller = controllerRef.current
  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)

  useEffect(() => {
    return () => {
      controller.dispose()
    }
  }, [controller])

  const { sourceCaseId, relationKind, existingTargetIds, existingCasePeers } = context

  useEffect(() => {
    controller.updateContext({
      sourceCaseId,
      relationKind,
      existingTargetIds,
      existingCasePeers,
    })
  }, [controller, sourceCaseId, relationKind, existingTargetIds, existingCasePeers])

  useEffect(() => {
    if (active && controller.getState().status === 'idle') {
      void controller.load()
    }
  }, [controller, active])

  const setTargetKind = useCallback((kind: CaseLinkTargetKind) => controller.setTargetKind(kind), [controller])
  const setQuery = useCallback((q: string) => controller.setQuery(q), [controller])
  const reload = useCallback(() => controller.load(), [controller])
  const loadMore = useCallback(() => controller.loadMore(), [controller])

  return {
    ...state,
    setTargetKind,
    setQuery,
    reload,
    loadMore,
  }
}
