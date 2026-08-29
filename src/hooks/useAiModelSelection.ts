import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  loadAiModelSelection,
  resolveAiModelSelection,
  saveAiModelSelection,
  type AiModelSelection,
} from '@/lib/aiModelSelection'
import type { AiProviderModels } from '@/types/api'

function sameSelection(
  left: AiModelSelection | null,
  right: AiModelSelection | null,
): boolean {
  return (
    left?.provider === right?.provider &&
    left?.model === right?.model &&
    left?.thinking_level === right?.thinking_level
  )
}

/** Conversation model choice is a browser preference, not an actor or topic setting. */
export function useAiModelSelection(catalog: readonly AiProviderModels[]): {
  selection: AiModelSelection | null
  setSelection: (selection: AiModelSelection) => void
} {
  const [preferred, setPreferred] = useState<AiModelSelection | null>(
    loadAiModelSelection,
  )
  const selection = useMemo(
    () => resolveAiModelSelection(catalog, preferred),
    [catalog, preferred],
  )

  useEffect(() => {
    if (!selection || sameSelection(selection, preferred)) return
    setPreferred(selection)
    saveAiModelSelection(selection)
  }, [preferred, selection])

  const setSelection = useCallback((next: AiModelSelection) => {
    setPreferred(next)
    saveAiModelSelection(next)
  }, [])

  return { selection, setSelection }
}
