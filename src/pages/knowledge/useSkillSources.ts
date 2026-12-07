import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { getKnowledge, type SkillSource } from '@/api/knowledge'
import { getActiveLocale, translate } from '@/i18n'
import { skillSourceVersions } from './skillSourceVersions'

export type SourceState =
  | { status: 'loading' }
  | { status: 'success'; data: ReturnType<typeof skillSourceVersions> }
  | { status: 'error'; error: ApiError }

export function useSkillSources(sources: readonly SkillSource[]) {
  const [result, setResult] = useState<{ sources: typeof sources; rows: ReadonlyMap<string, SourceState> }>()
  const controller = useRef<AbortController | null>(null)

  const load = useCallback(async (source: SkillSource, signal: AbortSignal) => {
    const setRow = (state: SourceState) => {
      if (signal.aborted) return
      setResult(previous => ({
        sources,
        rows: new Map(previous?.sources === sources ? previous.rows : undefined).set(source.habit_id, state),
      }))
    }

    setRow({ status: 'loading' })
    try {
      const { detail } = await getKnowledge('habit', source.habit_id, signal)
      setRow({ status: 'success', data: skillSourceVersions(source, detail) })
    } catch (error) {
      setRow({ status: 'error', error: error instanceof ApiError ? error : new ApiError({
        status: 0, code: 'invalid_response', message: translate(getActiveLocale(), 'knowledge.invalidResponse'),
      }) })
    }
  }, [sources])

  useEffect(() => {
    const abort = new AbortController()
    controller.current = abort
    // No bulk source-summary API: hydrate only linked habits, with bounded concurrency.
    // Each result serves both its menu entry and the comparison; do not read history twice.
    let next = 0
    const worker = async () => {
      while (!abort.signal.aborted && next < sources.length) {
        await load(sources[next++], abort.signal)
      }
    }
    for (let i = 0; i < Math.min(4, sources.length); i++) void worker()
    return () => abort.abort()
  }, [load, sources])

  const rows = result?.sources === sources ? result.rows : undefined
  return {
    rows,
    retry: (source: SkillSource) => {
      if (controller.current && rows?.get(source.habit_id)?.status === 'error') {
        void load(source, controller.current.signal)
      }
    },
  }
}
