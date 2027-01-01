import { useCallback, useMemo, useRef, useState, type ReactNode, type Ref } from 'react'
import { Paperclip } from 'lucide-react'
import { ApiError } from '@/api/errors'
import { extractAttachmentKeys, type RevisionRef } from '@/api/revisionDiscussion'
import { RevisionReader, type RevisionReaderChatTarget, type RevisionReaderProps } from '@/components/docs/RevisionReader'
import type { AnnotationAttachmentPickerTarget } from '@/components/docs/annotationAttachments'
import type { RevisionReaderBlock } from '@/components/docs/revisionReaderHelpers'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { useBusinessDraftChat } from '@/hooks/BusinessDraftChatContext'
import { useDraftBookUnsaved } from '@/hooks/draftBookWorkspace'
import { useBusinessRail } from '@/hooks/useBusinessRail'
import { useRevisionDiscussion } from '@/hooks/useRevisionDiscussion'
import { useI18n } from '@/i18n/context'
import type { Annotation, DocBlock } from '@/types/docs'

export type ConnectedRevisionReaderProps = {
  revisionRef: RevisionRef
  blocks: readonly RevisionReaderBlock[]
  title: string
  enableReferenceResolution?: boolean
  blockRenderLinks?: boolean | 'case' | 'source'
  readOnly: boolean
  readOnlyReason?: string | null
  reread?: (signal: AbortSignal) => Promise<RevisionRef | null>
  initialAnnotationId?: string | null
  onAccessLost: (result: 'lost' | 'committed', error?: ApiError) => void
  onDirtyChange?: (dirty: boolean) => void
  onMutation?: () => void
  onOpenChat?: (target: RevisionReaderChatTarget) => Promise<void> | void
  /** Optional business route key for useBusinessDraftChat().openWithDraft when onOpenChat is not provided. */
  chatTargetKey?: string
  outlineTarget?: HTMLElement | null
  onOutlineJump?: () => void
  comparison?: RevisionReaderProps['comparison']
  auxTarget?: HTMLElement | null
  auxContent?: ReactNode
  actionsSlot?: ReactNode
  bannerSlot?: ReactNode
  statusLabel?: ReactNode
  statusEndExtra?: ReactNode
  emptyBody?: ReactNode
  headingRef?: Ref<HTMLHeadingElement>
  showCopyLinks?: boolean
  sidebarTools?: ReactNode
  composeLabel?: string
  describeThread?: (ann: Annotation) => ReactNode
  isHistorical?: (ann: Annotation) => boolean
  renderBlockOverlay?: (block: RevisionReaderBlock, children: ReactNode) => ReactNode
  confirmDelete?: boolean
  confirmUnconfirm?: boolean
  railOpen?: boolean
  onRailOpenChange?: (open: boolean) => void
}

function attachmentLabel(name: string): string {
  return name.replace(/[\r\n]+/g, ' ').replace(/[[\]\\`<>&:]/g, (char) => `&#${char.charCodeAt(0)};`)
}

function triggerBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  try {
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = filename
    anchor.click()
  } finally {
    window.setTimeout(() => URL.revokeObjectURL(url), 10_000)
  }
}

function RevisionAttachmentUploadControl({
  target,
  upload,
  onUploadingChange,
}: {
  target: AnnotationAttachmentPickerTarget
  upload: (file: File, signal: AbortSignal) => Promise<string>
  onUploadingChange: (delta: number) => void
}) {
  const { t } = useI18n()
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function handleFiles(files: readonly File[]) {
    if (files.length === 0 || busy || target.disabled) return
    setBusy(true)
    setError(null)
    onUploadingChange(1)
    const controller = new AbortController()
    try {
      for (const file of files) {
        const uri = await upload(file, controller.signal)
        if (controller.signal.aborted) return
        target.onInsert(`[${attachmentLabel(file.name)}](${uri})`)
      }
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : t('draftBusiness.attachmentFailed'))
      }
    } finally {
      onUploadingChange(-1)
      setBusy(false)
    }
  }

  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <input
        ref={inputRef}
        type="file"
        multiple
        hidden
        disabled={busy || target.disabled}
        onChange={(event) => {
          const files = Array.from(event.currentTarget.files ?? [])
          event.currentTarget.value = ''
          void handleFiles(files)
        }}
      />
      <Button
        type="button"
        size="sm"
        variant="ghost"
        disabled={busy || target.disabled}
        loading={busy}
        onClick={() => inputRef.current?.click()}
      >
        <Paperclip className="size-3.5" aria-hidden />
        {t('draftBusiness.chooseFiles')}
      </Button>
      {error ? <span role="alert" className="text-xs text-destructive">{error}</span> : null}
    </div>
  )
}

export function ConnectedRevisionReader({
  revisionRef,
  blocks,
  title,
  enableReferenceResolution = false,
  blockRenderLinks,
  readOnly,
  readOnlyReason,
  reread,
  initialAnnotationId,
  onAccessLost,
  onDirtyChange,
  onMutation,
  onOpenChat,
  chatTargetKey,
  outlineTarget,
  onOutlineJump,
  comparison,
  auxTarget,
  auxContent,
  actionsSlot,
  bannerSlot,
  statusLabel,
  statusEndExtra,
  emptyBody,
  headingRef,
  showCopyLinks = false,
  sidebarTools,
  composeLabel,
  describeThread,
  isHistorical,
  renderBlockOverlay,
  confirmDelete,
  confirmUnconfirm,
  railOpen: controlledRailOpen,
  onRailOpenChange: controlledOnRailOpenChange,
}: ConnectedRevisionReaderProps) {
  const { t } = useI18n()
  const rail = useBusinessRail()
  const chat = useBusinessDraftChat()
  const [sourceMode, setSourceMode] = useState(false)
  const [readerDirty, setReaderDirty] = useState(false)
  const [activeUploads, setActiveUploads] = useState(0)
  const [askingAppendChat, setAskingAppendChat] = useState(false)
  const [chatNotice, setChatNotice] = useState<string | null>(null)
  const confirmAppendRef = useRef<((accepted: boolean) => void) | null>(null)

  const docBlocks: DocBlock[] = useMemo(
    () =>
      blocks.map((block, index) => ({
        id: block.id,
        content: block.content,
        position: block.position ?? index,
        role: block.role,
        kind: block.kind,
        heading_level: block.heading_level,
      })),
    [blocks],
  )

  const handleDirtyFromHook = useCallback(
    (hookDirty: boolean) => {
      onDirtyChange?.(hookDirty || readerDirty || activeUploads > 0)
    },
    [activeUploads, onDirtyChange, readerDirty],
  )

  const handleAccessLost = useCallback(
    (result: 'lost' | 'committed', error?: ApiError) => {
      if (chatTargetKey) chat?.clearDraftLink(chatTargetKey)
      confirmAppendRef.current?.(false)
      confirmAppendRef.current = null
      setAskingAppendChat(false)
      onAccessLost(result, error)
    },
    [chat, chatTargetKey, onAccessLost],
  )

  const discussion = useRevisionDiscussion({
    ref: revisionRef,
    blocks: docBlocks,
    enableReferenceResolution,
    readOnly,
    readOnlyReason,
    reread,
    initialAnnotationId: initialAnnotationId ?? undefined,
    onAccessLost: handleAccessLost,
    onDirtyChange: handleDirtyFromHook,
  })

  useDraftBookUnsaved(discussion.dirty || readerDirty || activeUploads > 0)

  const handleReaderDirty = useCallback(
    (nextDirty: boolean) => {
      setReaderDirty(nextDirty)
      discussion.setDraftDirty(nextDirty || activeUploads > 0)
    },
    [activeUploads, discussion],
  )

  const handleUploadDelta = useCallback(
    (delta: number) => {
      setActiveUploads((prev) => {
        const next = Math.max(0, prev + delta)
        discussion.setDraftDirty(readerDirty || next > 0)
        return next
      })
    },
    [discussion, readerDirty],
  )

  const handleSourceModeChange = useCallback(
    (next: boolean) => {
      if (!next) {
        setSourceMode(false)
        return
      }
      void discussion.verifyRevision().then((ok) => {
        if (ok) setSourceMode(true)
      })
    },
    [discussion],
  )

  const defaultOpenDraftChat = useCallback(async () => {
    if (!chat || !chatTargetKey) return
    setChatNotice(null)
    try {
      const result = await chat.openWithDraft({
        authorize: async () => {
          if (!(await discussion.verifyRevision())) return null
          return {
            href: new URL(chatTargetKey, window.location.origin).href,
            targetKey: chatTargetKey,
            authorizationGeneration: 0,
          }
        },
        confirmAppend: () =>
          new Promise((resolve) => {
            confirmAppendRef.current = resolve
            setAskingAppendChat(true)
          }),
      })
      if (result === 'unavailable' || result === 'changed') {
        setChatNotice(t('draftBusiness.chatUnavailable'))
      }
    } catch (error) {
      setChatNotice(
        error instanceof ApiError ? error.summary : t('draftBusiness.chatUnavailable'),
      )
    }
  }, [chat, chatTargetKey, discussion, t])

  const resolvedOpenChat = onOpenChat ?? (chat && chatTargetKey ? defaultOpenDraftChat : undefined)

  const renderAttachmentButtons = useCallback(
    (text: string, location?: { annotationId: string; replyId?: string }) => {
      const keys = extractAttachmentKeys(text)
      if (keys.length === 0) return null
      return keys.map((key, index) => (
        <Button
          key={key}
          type="button"
          size="sm"
          variant="secondary"
          onClick={() => {
            void discussion.downloadAttachment(key, location).then((blob) => {
              if (blob) triggerBlobDownload(blob, key)
            })
          }}
        >
          {t('draftBusiness.attachment', { n: index + 1 })}
        </Button>
      ))
    },
    [discussion, t],
  )

  const renderAttachmentPicker = useCallback(
    (target: AnnotationAttachmentPickerTarget) => {
      const uploadTarget =
        target.annotationId !== undefined
          ? { annotationId: target.annotationId, ...(target.replyId ? { replyId: target.replyId } : {}) }
          : {}
      return (
        <RevisionAttachmentUploadControl
          target={target}
          upload={discussion.uploadAttachment(uploadTarget)}
          onUploadingChange={handleUploadDelta}
        />
      )
    },
    [discussion, handleUploadDelta],
  )

  return (
    <>
      <RevisionReader
        revisionId={revisionRef.revisionId}
        title={title}
        blocks={blocks}
        emptyBody={emptyBody}
        enableReferenceResolution={enableReferenceResolution}
        blockRenderLinks={blockRenderLinks}
        accessState={discussion.accessState}
        onReload={() => void discussion.reload()}
        readOnly={discussion.readOnly}
        readOnlyReason={discussion.readOnlyReason}
        annotations={discussion.annotations}
        annotationsLoading={discussion.loading}
        annotationsError={discussion.error}
        busyAnnotationId={discussion.busyAnnotationId}
        initialAnnotationId={initialAnnotationId}
        railOpen={controlledRailOpen ?? rail.open}
        onRailOpenChange={controlledOnRailOpenChange ?? rail.onOpenChange}
        sourceMode={sourceMode}
        onSourceModeChange={handleSourceModeChange}
        onDirtyChange={handleReaderDirty}
        headingRef={headingRef}
        outlineTarget={outlineTarget}
        onOutlineJump={onOutlineJump}
        comparison={comparison}
        auxTarget={auxTarget}
        auxContent={auxContent}
        actionsSlot={actionsSlot}
        bannerSlot={
          <>
            {bannerSlot}
            {discussion.writeNotice ? (
              <Alert variant="warning" className="mb-3">
                {discussion.writeNotice}
              </Alert>
            ) : null}
            {chatNotice ? (
              <Alert variant="warning" className="mb-3">
                {chatNotice}
              </Alert>
            ) : null}
          </>
        }
        statusLabel={statusLabel}
        statusEndExtra={statusEndExtra}
        showCopyLinks={showCopyLinks}
        sidebarTools={sidebarTools}
        composeLabel={composeLabel}
        describeThread={describeThread}
        isHistorical={isHistorical}
        renderBlockOverlay={renderBlockOverlay}
        confirmDelete={confirmDelete}
        confirmUnconfirm={confirmUnconfirm}
        onOpenChat={resolvedOpenChat}
        renderAttachments={(rootId, text, replyId) =>
          renderAttachmentButtons(text, { annotationId: rootId, replyId })
        }
        renderBodyAttachments={
          enableReferenceResolution ? undefined : (content) => renderAttachmentButtons(content)
        }
        renderAttachmentPicker={discussion.readOnly ? undefined : renderAttachmentPicker}
        onCreateAnnotation={
          discussion.readOnly
            ? undefined
            : async (anchor, content) => {
                const res = await discussion.createAnnotation(anchor, content)
                if (res.kind === 'ok') {
                  onMutation?.()
                  return res.annotation?.id
                }
                if (res.kind === 'committed') return undefined
                throw new Error(res.kind)
              }
        }
        onEditAnnotation={
          discussion.readOnly
            ? undefined
            : async (ann, content) => {
                const res = await discussion.editAnnotation(ann.id, content)
                if (res.kind === 'ok') {
                  onMutation?.()
                  return
                }
                if (res.kind === 'committed') return
                throw new Error(res.kind)
              }
        }
        onDeleteAnnotation={
          discussion.readOnly
            ? undefined
            : async (ann) => {
                const res = await discussion.deleteAnnotation(ann.id)
                if (res.kind === 'ok') {
                  onMutation?.()
                  return
                }
                if (res.kind === 'committed') return
                throw new Error(res.kind)
              }
        }
        onReplyAnnotation={
          discussion.readOnly
            ? undefined
            : async (ann, content) => {
                const res = await discussion.replyAnnotation(ann.id, content)
                if (res.kind === 'ok') {
                  onMutation?.()
                  return
                }
                if (res.kind === 'committed') return
                throw new Error(res.kind)
              }
        }
        onEditReply={
          discussion.readOnly
            ? undefined
            : async (ann, replyId, content) => {
                const res = await discussion.editReply(ann.id, replyId, content)
                if (res.kind === 'ok') {
                  onMutation?.()
                  return
                }
                if (res.kind === 'committed') return
                throw new Error(res.kind)
              }
        }
        onDeleteReply={
          discussion.readOnly
            ? undefined
            : async (ann, replyId) => {
                const res = await discussion.deleteReply(ann.id, replyId)
                if (res.kind === 'ok') {
                  onMutation?.()
                  return
                }
                if (res.kind === 'committed') return
                throw new Error(res.kind)
              }
        }
        onConfirmAnnotation={
          discussion.readOnly
            ? undefined
            : async (ann) => {
                const res = await discussion.confirmAnnotation(ann.id)
                if (res.kind === 'ok') {
                  onMutation?.()
                  return
                }
                if (res.kind === 'committed') return
                throw new Error(res.kind)
              }
        }
        onUnconfirmAnnotation={
          discussion.readOnly
            ? undefined
            : async (ann) => {
                const res = await discussion.unconfirmAnnotation(ann.id)
                if (res.kind === 'ok') {
                  onMutation?.()
                  return
                }
                if (res.kind === 'committed') return
                throw new Error(res.kind)
              }
        }
      />
      {askingAppendChat ? (
        <ConfirmDialog
          open
          title={t('draftBusiness.appendChat')}
          onCancel={() => {
            confirmAppendRef.current?.(false)
            confirmAppendRef.current = null
            setAskingAppendChat(false)
          }}
          onConfirm={() => {
            confirmAppendRef.current?.(true)
            confirmAppendRef.current = null
            setAskingAppendChat(false)
          }}
        >
          {t('draftBusiness.appendChatHint')}
        </ConfirmDialog>
      ) : null}
    </>
  )
}
