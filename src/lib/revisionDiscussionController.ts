import { ApiError } from '@/api/errors'
import {
  confirmRevisionAnnotation,
  createRevisionAnnotation,
  deleteRevisionAnnotation,
  deleteRevisionReply,
  isReadOnlyAnnotationError,
  listRevisionAnnotations,
  readRevisionAttachment,
  replyRevisionAnnotation,
  sameRevisionRef,
  stageRevisionAttachment,
  unconfirmRevisionAnnotation,
  updateRevisionAnnotation,
  updateRevisionReply,
  type RevisionAttachmentTarget,
  type RevisionDiscussionAnchor,
  type RevisionRef,
} from '@/api/revisionDiscussion'
import {
  annotationMarkClass,
  partitionAnnotations,
  pickMarkKind,
  sortByDocumentOrder,
  type TextMarkSpec,
} from '@/lib/annotations'
import { readChainProblem, revisionRequestOwner, writeProblem } from '@/lib/businessRevision'
import { revisionQuoteTargets, type BlockQuoteSegment } from '@/lib/documentReview'
import type { Annotation, AnnotationKind, DocBlock } from '@/types/docs'

export type RevisionAccessState = 'active' | 'access_lost' | 'committed'

export type RevisionActionResult =
  | { kind: 'ok'; annotation?: Annotation }
  | { kind: 'committed' }
  | { kind: 'read_only' }
  | { kind: 'unknown' }
  | { kind: 'error'; message: string }

export type RevisionDiscussionSnapshot = Readonly<{
  ref: RevisionRef
  accessState: RevisionAccessState
  readOnly: boolean
  readOnlyOverride: boolean
  annotations: readonly Annotation[]
  unconfirmed: readonly Annotation[]
  confirmed: readonly Annotation[]
  loading: boolean
  error: string | null
  writeNotice: string | null
  mutating: boolean
  busyAnnotationId: string | null
  draftDirty: boolean
  dirty: boolean
  focusedAnnotationId: string | null
  hoveredAnnotationId: string | null
}>

export type RevisionDiscussionMessages = Readonly<{
  loadFailed: string
  saveFailed: string
  unknownWrite: string
  unlocatableSelection: string
  attachmentFailed: string
}>

export type RevisionDiscussionControllerOptions = Readonly<{
  ref: RevisionRef
  orderedBlockIds: readonly string[]
  readOnly: boolean
  initialAnnotationId?: string
  messages: RevisionDiscussionMessages
  reread?: (signal: AbortSignal) => Promise<RevisionRef | null>
  onAccessLost: (result: 'lost' | 'committed', error?: ApiError) => void
  onChange?: (snapshot: RevisionDiscussionSnapshot) => void
}>

const utf8Encoder = new TextEncoder()

/** Extract [before, match, after] from raw block source using UTF-8 byte offsets. */
export function exactSourceExcerpt(
  text: string,
  selection: { start: number; end: number },
  quote?: string | null,
): [string, string, string] | null {
  const bytes = utf8Encoder.encode(text)
  if (selection.start < 0 || selection.end <= selection.start || selection.end > bytes.length) {
    return null
  }
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    const excerpt = decoder.decode(bytes.subarray(selection.start, selection.end))
    if (quote && excerpt !== quote) return null
    return [
      decoder.decode(bytes.subarray(0, selection.start)),
      excerpt,
      decoder.decode(bytes.subarray(selection.end)),
    ]
  } catch {
    return null
  }
}

export function buildMarksByBlockId(
  blocks: readonly DocBlock[],
  annotations: readonly Annotation[],
  focusedAnnotationId: string | null,
  hoveredAnnotationId: string | null,
): Map<string, TextMarkSpec[]> {
  const blockContent = new Map(blocks.map((block) => [block.id, block.content]))
  const grouped = new Map<string, Annotation[]>()
  for (const ann of annotations) {
    if (ann.confirmed_at !== null) continue
    if (!ann.block_id) continue
    const list = grouped.get(ann.block_id) ?? []
    list.push(ann)
    grouped.set(ann.block_id, list)
  }

  const result = new Map<string, TextMarkSpec[]>()
  for (const [blockId, anns] of grouped) {
    const source = blockContent.get(blockId)
    if (source === undefined) continue
    const bySpan = new Map<
      string,
      { needle: string; start?: number; end?: number; items: Annotation[] }
    >()
    for (const ann of anns) {
      const needle = ann.selected_text?.trim()
      if (!needle) continue
      const key = ann.selection
        ? `${ann.selection.start}:${ann.selection.end}:${needle}`
        : `text:${needle}`
      const entry = bySpan.get(key) ?? {
        needle,
        start: ann.selection?.start,
        end: ann.selection?.end,
        items: [],
      }
      entry.items.push(ann)
      bySpan.set(key, entry)
    }

    const marks: TextMarkSpec[] = []
    for (const span of bySpan.values()) {
      const ids = span.items.map((item) => item.id)
      const tone =
        focusedAnnotationId !== null && ids.includes(focusedAnnotationId)
          ? 'focus'
          : hoveredAnnotationId !== null && ids.includes(hoveredAnnotationId)
            ? 'preview'
            : 'idle'
      const representative =
        span.items.find((item) => item.id === focusedAnnotationId) ??
        span.items.find((item) => item.id === hoveredAnnotationId) ??
        span.items[0]
      const kinds: AnnotationKind[] = span.items.map((item) => item.kind)
      marks.push({
        needle: span.needle,
        sourceRange:
          span.start !== undefined && span.end !== undefined
            ? { source, start: span.start, end: span.end }
            : undefined,
        className: annotationMarkClass(pickMarkKind(kinds), tone),
        annotationId: representative.id,
        annotationIds: ids,
      })
    }
    if (marks.length > 0) result.set(blockId, marks)
  }
  return result
}

export function createRevisionDiscussionController(initial: RevisionDiscussionControllerOptions) {
  let ref = initial.ref
  let orderedBlockIds = initial.orderedBlockIds
  let baseReadOnly = initial.readOnly
  let messages = initial.messages
  let reread = initial.reread
  let onAccessLost = initial.onAccessLost
  const onChange = initial.onChange

  let rawAnnotations: Annotation[] = []
  let hasLoaded = false
  let loading = true
  let error: string | null = null
  let writeNotice: string | null = null
  let accessState: RevisionAccessState = 'active'
  let readOnlyOverride = false
  let focusedAnnotationId: string | null = initial.initialAnnotationId ?? null
  let hoveredAnnotationId: string | null = null
  let busyAnnotationId: string | null = null
  let mutating = false
  let draftDirty = false
  let writeLocked = false
  let disposed = false

  const readOwner = revisionRequestOwner()
  const verifyOwner = revisionRequestOwner()

  function snapshot(): RevisionDiscussionSnapshot {
    const sorted = sortByDocumentOrder(rawAnnotations, orderedBlockIds)
    const { unconfirmed, confirmed } = partitionAnnotations(sorted)
    const effectiveReadOnly = baseReadOnly || readOnlyOverride || accessState !== 'active'
    return {
      ref,
      accessState,
      readOnly: effectiveReadOnly,
      readOnlyOverride,
      annotations: sorted,
      unconfirmed,
      confirmed,
      loading,
      error,
      writeNotice,
      mutating,
      busyAnnotationId,
      draftDirty,
      dirty: draftDirty || mutating,
      focusedAnnotationId,
      hoveredAnnotationId,
    }
  }

  function emit() {
    if (!disposed) onChange?.(snapshot())
  }

  function triggerAccessLost(result: 'lost' | 'committed', err?: ApiError) {
    readOwner.clear()
    verifyOwner.clear()
    rawAnnotations = []
    hasLoaded = false
    loading = false
    error = null
    writeNotice = null
    focusedAnnotationId = null
    hoveredAnnotationId = null
    draftDirty = false
    accessState = result === 'committed' ? 'committed' : 'access_lost'
    emit()
    onAccessLost(result, err)
  }

  async function reload(): Promise<void> {
    const targetRef = ref
    const lease = readOwner.begin()
    if (!hasLoaded) loading = true
    error = null
    emit()
    try {
      const rows = await listRevisionAnnotations(targetRef, {}, lease.signal)
      if (disposed || !lease.isCurrent() || !sameRevisionRef(ref, targetRef)) return
      rawAnnotations = rows
      hasLoaded = true
      loading = false
      emit()
    } catch (err) {
      if (disposed || !lease.isCurrent() || !sameRevisionRef(ref, targetRef)) return
      loading = false
      if (err instanceof ApiError && readChainProblem(err) === 'access-lost') {
        triggerAccessLost('lost', err)
        return
      }
      error = err instanceof ApiError ? err.summary : messages.loadFailed
      emit()
    }
  }

  async function verifyRevision(): Promise<boolean> {
    if (!reread) return accessState === 'active'
    const targetRef = ref
    const lease = verifyOwner.begin()
    try {
      const actual = await reread(lease.signal)
      if (disposed || !lease.isCurrent() || !sameRevisionRef(ref, targetRef)) return false
      if (!actual || !sameRevisionRef(actual, targetRef)) {
        triggerAccessLost('lost')
        return false
      }
      return true
    } catch (err) {
      if (disposed || !lease.isCurrent() || !sameRevisionRef(ref, targetRef)) return false
      if (err instanceof ApiError && readChainProblem(err) === 'access-lost') {
        triggerAccessLost('lost', err)
        return false
      }
      writeNotice = err instanceof ApiError ? err.summary : messages.loadFailed
      emit()
      return false
    }
  }

  async function runWrite<T>(
    targetId: string | null,
    task: (activeRef: RevisionRef) => Promise<{ kind: 'ok'; data: T } | { kind: 'committed' }>,
    onSuccess?: (data: T) => void,
  ): Promise<RevisionActionResult> {
    const effectiveReadOnly = baseReadOnly || readOnlyOverride || accessState !== 'active'
    if (writeLocked || effectiveReadOnly) return { kind: 'read_only' }
    const activeRef = ref
    writeLocked = true
    mutating = true
    busyAnnotationId = targetId
    writeNotice = null
    emit()
    try {
      const outcome = await task(activeRef)
      if (disposed || !sameRevisionRef(ref, activeRef)) {
        return { kind: 'ok' }
      }
      if (outcome.kind === 'committed') {
        triggerAccessLost('committed')
        return { kind: 'committed' }
      }
      onSuccess?.(outcome.data)
      await reload()
      return {
        kind: 'ok',
        annotation:
          outcome.data && typeof outcome.data === 'object' && 'id' in outcome.data && 'anchors' in outcome.data
            ? (outcome.data as unknown as Annotation)
            : undefined,
      }
    } catch (err) {
      if (disposed || !sameRevisionRef(ref, activeRef)) {
        return { kind: 'error', message: messages.saveFailed }
      }
      if (isReadOnlyAnnotationError(err)) {
        readOnlyOverride = true
        const msg = err instanceof ApiError ? err.summary : messages.saveFailed
        writeNotice = msg
        emit()
        return { kind: 'read_only' }
      }
      const problem = writeProblem(err)
      if (problem === 'not-authorized' && err instanceof ApiError) {
        if (err.status === 401 || !reread) triggerAccessLost('lost', err)
        else await verifyRevision()
        return { kind: 'error', message: err.summary }
      }
      if (problem === 'unknown') {
        writeNotice = messages.unknownWrite
        emit()
        return { kind: 'unknown' }
      }
      const msg = err instanceof ApiError ? err.summary : messages.saveFailed
      writeNotice = msg
      emit()
      return { kind: 'error', message: msg }
    } finally {
      writeLocked = false
      mutating = false
      busyAnnotationId = null
      emit()
    }
  }

  function switchRevision(nextRef: RevisionRef, initialAnnotationId?: string) {
    readOwner.clear()
    verifyOwner.clear()
    ref = nextRef
    rawAnnotations = []
    hasLoaded = false
    loading = true
    error = null
    writeNotice = null
    accessState = 'active'
    readOnlyOverride = false
    focusedAnnotationId = initialAnnotationId ?? null
    hoveredAnnotationId = null
    draftDirty = false
    emit()
    void reload()
  }

  function updateConfig(next: {
    orderedBlockIds: readonly string[]
    readOnly: boolean
    messages: RevisionDiscussionMessages
    reread?: (signal: AbortSignal) => Promise<RevisionRef | null>
    onAccessLost: (result: 'lost' | 'committed', error?: ApiError) => void
  }) {
    orderedBlockIds = next.orderedBlockIds
    baseReadOnly = next.readOnly
    messages = next.messages
    reread = next.reread
    onAccessLost = next.onAccessLost
  }

  return {
    snapshot,
    reload,
    verifyRevision,
    switchRevision,
    updateConfig,
    dispose() {
      disposed = true
      readOwner.clear()
      verifyOwner.clear()
    },
    setDraftDirty(dirty: boolean) {
      if (draftDirty !== dirty) {
        draftDirty = dirty
        emit()
      }
    },
    setFocusedAnnotationId(id: string | null) {
      if (focusedAnnotationId !== id) {
        focusedAnnotationId = id
        emit()
      }
    },
    setHoveredAnnotationId(id: string | null) {
      if (hoveredAnnotationId !== id) {
        hoveredAnnotationId = id
        emit()
      }
    },
    clearWriteNotice() {
      if (writeNotice !== null) {
        writeNotice = null
        emit()
      }
    },
    createAnnotation(anchor: RevisionDiscussionAnchor, content: string) {
      return runWrite(
        null,
        (activeRef) => createRevisionAnnotation(activeRef, anchor, content),
        (created) => {
          focusedAnnotationId = created.id
        },
      )
    },
    async createConfirmedSegments(
      segments: readonly BlockQuoteSegment[],
      contentForBlock: (blockId: string) => string,
    ): Promise<RevisionActionResult> {
      const effectiveReadOnly = baseReadOnly || readOnlyOverride || accessState !== 'active'
      if (writeLocked || effectiveReadOnly) return { kind: 'read_only' }
      const activeRef = ref
      const targets = revisionQuoteTargets(activeRef.revisionId, segments)
      if (!targets || targets.length === 0) {
        return { kind: 'error', message: messages.unlocatableSelection }
      }
      writeLocked = true
      mutating = true
      writeNotice = null
      emit()
      let lastCreated: Annotation | undefined
      try {
        for (const target of targets) {
          if (disposed || !sameRevisionRef(ref, activeRef)) return { kind: 'ok' }
          const outcome = await createRevisionAnnotation(
            activeRef,
            { kind: 'selection', blockId: target.block_id, selection: target.selection },
            contentForBlock(target.block_id),
          )
          if (outcome.kind === 'committed') {
            triggerAccessLost('committed')
            return { kind: 'committed' }
          }
          lastCreated = outcome.data
        }
        if (lastCreated) focusedAnnotationId = lastCreated.id
        await reload()
        return { kind: 'ok', annotation: lastCreated }
      } catch (err) {
        if (isReadOnlyAnnotationError(err)) {
          readOnlyOverride = true
          writeNotice = err instanceof ApiError ? err.summary : messages.saveFailed
          emit()
          return { kind: 'read_only' }
        }
        const problem = writeProblem(err)
        if (problem === 'not-authorized' && err instanceof ApiError) {
          if (err.status === 401 || !reread) triggerAccessLost('lost', err)
          else await verifyRevision()
          return { kind: 'error', message: err.summary }
        }
        if (problem === 'unknown') {
          writeNotice = messages.unknownWrite
          emit()
          return { kind: 'unknown' }
        }
        const msg = err instanceof ApiError ? err.summary : messages.saveFailed
        writeNotice = msg
        emit()
        return { kind: 'error', message: msg }
      } finally {
        writeLocked = false
        mutating = false
        emit()
      }
    },
    editAnnotation(annotationId: string, content: string) {
      return runWrite(annotationId, (activeRef) =>
        updateRevisionAnnotation(activeRef, annotationId, content),
      )
    },
    deleteAnnotation(annotationId: string) {
      return runWrite(
        annotationId,
        (activeRef) => deleteRevisionAnnotation(activeRef, annotationId),
        () => {
          if (focusedAnnotationId === annotationId) focusedAnnotationId = null
        },
      )
    },
    replyAnnotation(annotationId: string, content: string) {
      return runWrite(annotationId, (activeRef) =>
        replyRevisionAnnotation(activeRef, annotationId, content),
      )
    },
    editReply(annotationId: string, replyId: string, content: string) {
      return runWrite(annotationId, (activeRef) =>
        updateRevisionReply(activeRef, annotationId, replyId, content),
      )
    },
    deleteReply(annotationId: string, replyId: string) {
      return runWrite(annotationId, (activeRef) =>
        deleteRevisionReply(activeRef, annotationId, replyId),
      )
    },
    confirmAnnotation(annotationId: string, confirmedByRevisionId?: string | null) {
      return runWrite(
        annotationId,
        (activeRef) => confirmRevisionAnnotation(activeRef, annotationId, { confirmedByRevisionId }),
        () => {
          if (focusedAnnotationId === annotationId) focusedAnnotationId = null
        },
      )
    },
    unconfirmAnnotation(annotationId: string) {
      return runWrite(annotationId, (activeRef) =>
        unconfirmRevisionAnnotation(activeRef, annotationId),
      )
    },
    uploadAttachment(target: RevisionAttachmentTarget = {}) {
      const activeRef = ref
      return (file: File, signal: AbortSignal) =>
        stageRevisionAttachment(activeRef, target, file, signal)
    },
    async downloadAttachment(
      resKey: string,
      location?: { annotationId: string; replyId?: string },
    ): Promise<Blob | null> {
      const activeRef = ref
      const controller = new AbortController()
      try {
        return await readRevisionAttachment(activeRef, resKey, controller.signal, location)
      } catch (err) {
        if (controller.signal.aborted || disposed) return null
        if (err instanceof ApiError && readChainProblem(err) === 'access-lost') {
          if (err.status === 401 || !reread) triggerAccessLost('lost', err)
          else await verifyRevision()
          return null
        }
        writeNotice = err instanceof ApiError ? err.summary : messages.attachmentFailed
        emit()
        return null
      }
    },
  }
}
