import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import type { SkillSource } from '@/api/knowledge'
import { readFixedHabit, readKnowledgeEffective, readKnowledgeExact, type ExactKnowledge } from '@/api/knowledgeRevisions'
import { useDraftBookCredentialLoss } from '@/hooks/draftBookWorkspace'
import { sameRevision, type KnowledgeRevisionIdentity } from '@/lib/businessRevision'
import { getActiveLocale, translate } from '@/i18n'
type SourceVersion = { body: string; content_seq: number; revision: KnowledgeRevisionIdentity }
type FixedSource = { covered: SourceVersion; current?: SourceVersion; label: string; archived: boolean }

function sourceVersion(exact: ExactKnowledge): SourceVersion {
  if (exact.revision.source !== 'habit') throw new Error('Expected a Habit revision')
  return { body: exact.format === 'legacy' ? exact.statement : exact.content.markdown, content_seq: exact.revision.contentSeq, revision: exact.revision }
}

export type SourceState =
  | { status: 'loading' }
  | { status: 'success'; data: FixedSource }
  | { status: 'error'; error: ApiError }

export function useSkillSources(sources: readonly SkillSource[]) {
  const [result, setResult] = useState<{ sources: typeof sources; rows: ReadonlyMap<string, SourceState> }>()
  const controller = useRef<AbortController | null>(null)
  const credential = useDraftBookCredentialLoss()
  useLayoutEffect(() => credential?.subscribe(() => { controller.current?.abort(); setResult(undefined) }), [credential])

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
      const fixed = await readFixedHabit(source.habit_id, source.content_seq, signal)
      let current: SourceVersion | undefined
      try {
        const { detail } = await readKnowledgeEffective({ source: 'habit', id: source.habit_id }, signal)
        const latest = sameRevision(detail.revision, fixed.revision) ? fixed : await readKnowledgeExact(detail.revision, signal)
        if (latest.classification === 'current_confirmed' && !latest.archived && sameRevision(detail.revision, latest.revision)) current = sourceVersion(latest)
      } catch (error) {
        if (!(error instanceof ApiError) || (error.status !== 403 && error.status !== 404)) throw error
      }
      setRow({ status: 'success', data: { covered: sourceVersion(fixed), current,
        label: (fixed.format === 'legacy' ? fixed.subject : fixed.content.title) || source.habit_id, archived: fixed.archived } })
    } catch (error) {
      if (!signal.aborted && error instanceof ApiError) credential?.report(error)
      setRow({ status: 'error', error: error instanceof ApiError ? error : new ApiError({
        status: 0, code: 'invalid_response', message: translate(getActiveLocale(), 'knowledge.invalidResponse'),
      }) })
    }
  }, [sources, credential])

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
