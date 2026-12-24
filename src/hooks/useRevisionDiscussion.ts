import { useEffect, useMemo, useRef, useState } from 'react'
import { ApiError } from '@/api/errors'
import { sameRevisionRef, type RevisionRef } from '@/api/revisionDiscussion'
import { useI18n } from '@/i18n/context'
import {
  buildMarksByBlockId,
  createRevisionDiscussionController,
  exactSourceExcerpt,
  type RevisionAccessState,
  type RevisionActionResult,
  type RevisionDiscussionSnapshot,
} from '@/lib/revisionDiscussionController'
import type { Annotation, DocBlock } from '@/types/docs'

export { buildMarksByBlockId, exactSourceExcerpt }
export type { RevisionAccessState, RevisionActionResult, RevisionDiscussionSnapshot }

export type UseRevisionDiscussionOptions = {
  ref: RevisionRef
  blocks: readonly DocBlock[]
  enableReferenceResolution: boolean
  readOnly: boolean
  readOnlyReason?: string | null
  reread?: (signal: AbortSignal) => Promise<RevisionRef | null>
  initialAnnotationId?: string
  onAccessLost: (result: 'lost' | 'committed', error?: ApiError) => void
  onDirtyChange?: (dirty: boolean) => void
  onOpenChat?: (context: { ref: RevisionRef; annotation?: Annotation; selectionText?: string }) => void
}

export function useRevisionDiscussion(options: UseRevisionDiscussionOptions) {
  const {
    ref,
    blocks,
    enableReferenceResolution,
    readOnly,
    readOnlyReason,
    reread,
    initialAnnotationId,
    onAccessLost,
    onDirtyChange,
    onOpenChat,
  } = options
  const { t } = useI18n()

  const orderedBlockIds = useMemo(() => blocks.map((b) => b.id), [blocks])
  const messages = useMemo(
    () => ({
      loadFailed: t('common.loadFailed'),
      saveFailed: t('common.saveFailed'),
      unknownWrite: t('pub.unknown'),
      unlocatableSelection: t('docReview.unlocatableSelection'),
      attachmentFailed: t('draftBusiness.attachmentFailed'),
    }),
    [t],
  )

  const [snap, setSnap] = useState<RevisionDiscussionSnapshot>(() => ({
    ref,
    accessState: 'active',
    readOnly,
    readOnlyOverride: false,
    annotations: [],
    unconfirmed: [],
    confirmed: [],
    loading: true,
    error: null,
    writeNotice: null,
    mutating: false,
    busyAnnotationId: null,
    draftDirty: false,
    dirty: false,
    focusedAnnotationId: initialAnnotationId ?? null,
    hoveredAnnotationId: null,
  }))

  const controllerRef = useRef<ReturnType<typeof createRevisionDiscussionController> | null>(null)
  if (!controllerRef.current) {
    controllerRef.current = createRevisionDiscussionController({
      ref,
      orderedBlockIds,
      readOnly,
      initialAnnotationId,
      messages,
      reread,
      onAccessLost,
      onChange: setSnap,
    })
  }
  const controller = controllerRef.current

  controller.updateConfig({
    orderedBlockIds,
    readOnly,
    messages,
    reread,
    onAccessLost,
  })

  const mountedRef = useRef<RevisionRef | null>(null)
  useEffect(() => {
    if (mountedRef.current === null) {
      mountedRef.current = ref
      void controller.reload()
    } else if (!sameRevisionRef(mountedRef.current, ref)) {
      mountedRef.current = ref
      controller.switchRevision(ref, initialAnnotationId)
    }
  }, [controller, ref, initialAnnotationId])

  useEffect(() => () => controller.dispose(), [controller])

  useEffect(() => {
    onDirtyChange?.(snap.dirty)
  }, [snap.dirty, onDirtyChange])

  const marksByBlockId = useMemo(
    () =>
      buildMarksByBlockId(
        blocks,
        snap.annotations,
        snap.focusedAnnotationId,
        snap.hoveredAnnotationId,
      ),
    [blocks, snap.annotations, snap.focusedAnnotationId, snap.hoveredAnnotationId],
  )

  return {
    ref,
    enableReferenceResolution,
    readOnly: snap.readOnly,
    readOnlyReason: snap.readOnlyOverride ? (readOnlyReason ?? t('pub.readOnly')) : readOnlyReason,
    accessState: snap.accessState,
    annotations: snap.annotations,
    unconfirmed: snap.unconfirmed,
    confirmed: snap.confirmed,
    marksByBlockId,
    loading: snap.loading,
    error: snap.error,
    writeNotice: snap.writeNotice,
    clearWriteNotice: controller.clearWriteNotice,
    mutating: snap.mutating,
    busyAnnotationId: snap.busyAnnotationId,
    dirty: snap.dirty,
    setDraftDirty: controller.setDraftDirty,
    focusedAnnotationId: snap.focusedAnnotationId,
    setFocusedAnnotationId: controller.setFocusedAnnotationId,
    hoveredAnnotationId: snap.hoveredAnnotationId,
    setHoveredAnnotationId: controller.setHoveredAnnotationId,
    reload: controller.reload,
    verifyRevision: controller.verifyRevision,
    createAnnotation: controller.createAnnotation,
    createConfirmedSegments: controller.createConfirmedSegments,
    editAnnotation: controller.editAnnotation,
    deleteAnnotation: controller.deleteAnnotation,
    replyAnnotation: controller.replyAnnotation,
    editReply: controller.editReply,
    deleteReply: controller.deleteReply,
    confirmAnnotation: controller.confirmAnnotation,
    unconfirmAnnotation: controller.unconfirmAnnotation,
    uploadAttachment: controller.uploadAttachment,
    downloadAttachment: controller.downloadAttachment,
    onOpenChat,
  }
}
