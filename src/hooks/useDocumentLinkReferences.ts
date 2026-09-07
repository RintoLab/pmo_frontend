import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { getDocument } from '@/api/documents'
import type { InlineReferenceEditorHandle } from '@/components/chat/InlineReferenceEditor'
import type { ComposerResourceRef } from '@/components/chat/ResourceMentionMenu'
import { documentResource, findDocumentLinks, replaceDocumentLinks } from '@/lib/documentLinks'

export function useDocumentLinkReferences(
  content: string,
  refs: ComposerResourceRef[],
  editorRef: RefObject<InlineReferenceEditorHandle | null>,
  onResolve: (content: string, refs: ComposerResourceRef[]) => void,
) {
  const [resolved, setResolved] = useState(new Map<string, ComposerResourceRef | null>())
  const idsKey = JSON.stringify([...new Set(findDocumentLinks(content).map((link) => link.id))].sort())
  const ids = useMemo<string[]>(() => JSON.parse(idsKey), [idsKey])
  const onResolveRef = useRef(onResolve)
  onResolveRef.current = onResolve

  useEffect(() => {
    // Removing an unavailable URL lets a later paste retry it.
    const staleIds = [...resolved.keys()].filter((id) => !ids.includes(id))
    if (staleIds.length === 0) return
    setResolved((previous) => {
      const next = new Map(previous)
      staleIds.forEach((id) => next.delete(id))
      return next
    })
  }, [ids, resolved])

  useEffect(() => {
    const missing = ids.filter((id) => !resolved.has(id))
    if (missing.length === 0) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(10_000)])
    void Promise.all(missing.map(async (id) => {
      try {
        const { data } = await getDocument(id, signal)
        return [id, documentResource(data)] as const
      } catch {
        return [id, null] as const
      }
    })).then((results) => {
      if (controller.signal.aborted) return
      setResolved((previous) => new Map([...previous, ...results]))
    })
    return () => controller.abort()
  }, [ids, resolved])

  useEffect(() => {
    const editor = editorRef.current
    const next = replaceDocumentLinks(content, refs, resolved, editor?.getCaret() ?? content.length)
    if (next.content === content) return
    const focused = editor?.isFocused()
    onResolveRef.current(next.content, next.refs)
    requestAnimationFrame(() => {
      if (focused && editor?.isFocused()) editor.setCaret(next.caret)
    })
  }, [content, refs, resolved, editorRef])

  return {
    resolving: ids.some((id) => !resolved.has(id) || resolved.get(id) !== null),
    failed: ids.some((id) => resolved.has(id) && resolved.get(id) === null),
  }
}
