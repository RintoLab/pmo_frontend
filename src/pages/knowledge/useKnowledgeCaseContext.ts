import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'
import type { KnowledgeCaseKind } from '@/api/cases'
import { useRevalidateOnFocus } from '@/hooks/useRevalidateOnFocus'
import {
  KnowledgeCaseContextController,
  type KnowledgeCaseContextState,
} from './knowledgeCaseContextController'

export interface UseKnowledgeCaseContextResult extends KnowledgeCaseContextState {
  retry: () => Promise<void>
  loadMore: () => Promise<void>
  linkCase: (caseId: string) => Promise<boolean>
  unlinkCase: (caseId: string) => Promise<boolean>
}

export function useKnowledgeCaseContext(
  kind: KnowledgeCaseKind,
  knowledgeId: string,
  options: { archived?: boolean; parentUnauthorized?: boolean } = {},
): UseKnowledgeCaseContextResult {
  const archived = Boolean(options.archived)
  const parentUnauthorized = Boolean(options.parentUnauthorized)

  const controllerRef = useRef<KnowledgeCaseContextController | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = new KnowledgeCaseContextController(kind, knowledgeId, { archived })
  }
  const controller = controllerRef.current

  useEffect(() => {
    controller.start()
    return () => {
      controller.dispose()
      controllerRef.current = null
    }
  }, [controller])

  useEffect(() => {
    controller.setTarget(kind, knowledgeId, archived)
  }, [controller, kind, knowledgeId, archived])

  useEffect(() => {
    if (parentUnauthorized) {
      controller.clearForAuthDenial()
    }
  }, [controller, parentUnauthorized])

  const state = useSyncExternalStore(controller.subscribe, controller.getState, controller.getState)

  const silentReload = useCallback(() => {
    void controller.reload({ silent: true })
  }, [controller])

  useRevalidateOnFocus(silentReload, !state.mutating && !state.unauthorized)

  const retry = useCallback(() => controller.reload(), [controller])
  const loadMore = useCallback(() => controller.loadMore(), [controller])
  const linkCase = useCallback((caseId: string) => controller.linkCase(caseId), [controller])
  const unlinkCase = useCallback((caseId: string) => controller.unlinkCase(caseId), [controller])

  return {
    ...state,
    retry,
    loadMore,
    linkCase,
    unlinkCase,
  }
}
