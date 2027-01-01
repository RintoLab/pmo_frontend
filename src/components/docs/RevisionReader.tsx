import {
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import { createPortal } from 'react-dom'
import { Code2 } from 'lucide-react'
import { AnnotationSidebar } from '@/components/docs/AnnotationSidebar'
import { BlockView } from '@/components/docs/BlockView'
import { DocumentAnnotationRail } from '@/components/docs/DocumentAnnotationRail'
import { DocumentToc } from '@/components/docs/DocumentToc'
import { QuoteReview, type QuoteReviewRequest } from '@/components/docs/QuoteReview'
import { ReaderSettings } from '@/components/docs/ReaderSettings'
import { ReferenceResolutionProvider } from '@/components/docs/ReferenceResolution'
import { SelectionActionMenu, type SelectionAction } from '@/components/docs/SelectionActionMenu'
import { SelectionComposer } from '@/components/docs/SelectionComposer'
import { TextHighlight } from '@/components/docs/TextHighlight'
import type { AnnotationAttachmentPickerRenderer } from '@/components/docs/annotationAttachments'
import {
  DOCUMENT_READER_SURFACE_CLASS_NAME,
  getDocumentReaderStyle,
} from '@/components/docs/documentReaderStyles'
import {
  buildBlockToneByBlock,
  buildRevisionMarksByBlock,
  exactUtf8Excerpt,
  formatReadOnlyBanner,
  resolveTitleBlock,
  shouldShowQuoteReview,
  shouldShowSelectionComposer,
  type RevisionAccessState,
  type RevisionComposeDraft,
  type RevisionReaderBlock,
  type RevisionReaderSelectionAnchor,
} from '@/components/docs/revisionReaderHelpers'
import { WorkbenchStatus, WorkbenchStatusEnd } from '@/components/layout/WorkbenchNavigation'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { FlashContext } from '@/components/ui/flashContext'
import { DocReaderSettingsContext } from '@/hooks/DocReaderSettingsContext'
import { useI18n } from '@/i18n/context'
import {
  anchorsFromSelection,
  annotationIdsFromMark,
  findAnnotationMark,
  focusQuote,
  hasLocatableSelection,
  sortByDocumentOrder,
} from '@/lib/annotations'
import { DOC_READER_DEFAULTS } from '@/lib/docReaderSettings'
import {
  exactSourceSelection,
  renderedQuoteSegments,
} from '@/lib/documentReview'
import { documentTocHeadings, tocHeadingIdsByBlock } from '@/lib/documentToc'
import { cn } from '@/lib/utils'
import type { Annotation, AnnotationKind } from '@/types/docs'

export type RevisionReaderChatTarget =
  | { readonly kind: 'annotation'; readonly annotation: Annotation }
  | {
      readonly kind: 'selection'
      readonly anchor: RevisionReaderSelectionAnchor
      readonly text: string
    }

export type RevisionReaderProps = {
  /** Exact revision identifier (used by QuoteReview fallback). Callers should also key the component by `${documentId}:${revisionId}`. */
  revisionId?: string
  title: string
  blocks: readonly RevisionReaderBlock[]
  emptyBody?: ReactNode
  /**
   * Only native & requirement_document domains should enable ReferenceResolutionProvider
   * (and inline AttachmentPreview). Dedicated domains must keep this false.
   */
  enableReferenceResolution?: boolean
  /** Override BlockView renderLinks behavior (defaults to enableReferenceResolution). */
  blockRenderLinks?: boolean | 'case' | 'source'
  /** Immediately unmounts private body, highlights, rail, and drafts when not 'active'. */
  accessState?: RevisionAccessState
  accessLostSlot?: ReactNode
  onReload?: () => void
  readOnly?: boolean
  readOnlyReason?: string | null
  annotations: readonly Annotation[]
  annotationsLoading?: boolean
  annotationsError?: string | null
  busyAnnotationId?: string | null
  initialAnnotationId?: string | null
  onCreateAnnotation?: (
    anchor: RevisionReaderSelectionAnchor,
    content: string,
    kind?: AnnotationKind,
  ) => Promise<string | void> | string | void
  onEditAnnotation?: (ann: Annotation, content: string) => Promise<void> | void
  onDeleteAnnotation?: (ann: Annotation) => Promise<void> | void
  onReplyAnnotation?: (ann: Annotation, content: string) => Promise<void> | void
  onEditReply?: (ann: Annotation, replyId: string, content: string) => Promise<void> | void
  onDeleteReply?: (ann: Annotation, replyId: string) => Promise<void> | void
  onConfirmAnnotation?: (ann: Annotation) => Promise<void> | void
  onUnconfirmAnnotation?: (ann: Annotation) => Promise<void> | void
  onOpenChat?: (target: RevisionReaderChatTarget) => Promise<void> | void
  /** Unified 5-domain attachment link renderer for annotation/reply bodies. */
  renderAttachments?: (rootId: string, text: string, replyId?: string) => ReactNode
  /** Optional attachment link renderer for non-native block bodies. */
  renderBodyAttachments?: (blockContent: string) => ReactNode
  /** Unified 5-domain attachment staging picker inside compose/edit/reply forms. */
  renderAttachmentPicker?: AnnotationAttachmentPickerRenderer
  /** Optional wrapper around each rendered block (e.g. DocumentPage proposal preview / copy menu). */
  renderBlockOverlay?: (block: RevisionReaderBlock, children: ReactNode) => ReactNode
  describeThread?: (ann: Annotation) => ReactNode
  isHistorical?: (ann: Annotation) => boolean
  showCopyLinks?: boolean
  sidebarTools?: ReactNode
  composeLabel?: string
  railOpen?: boolean
  defaultRailOpen?: boolean
  onRailOpenChange?: (open: boolean) => void
  sourceMode?: boolean
  defaultSourceMode?: boolean
  onSourceModeChange?: (source: boolean) => void
  onDirtyChange?: (dirty: boolean) => void
  headingRef?: Ref<HTMLHeadingElement>
  /** Portal host inside the page's single WorkbenchPanel for DocumentToc. */
  outlineTarget?: HTMLElement | null
  onOutlineJump?: () => void
  /** A passive baseline beside the active revision. Only the active side owns annotations and the outline. */
  comparison?: {
    beforeOnly?: boolean
    beforeLabel: string
    afterLabel: string
    before: { title: string; markdown: string } | null
    emptyLabel: string
  }
  /** Portal host inside the page's single WorkbenchPanel for collapsible aux sections. */
  auxTarget?: HTMLElement | null
  auxContent?: ReactNode
  /** Frameless edge-to-edge action strip at top of the reading column (zero height when empty). */
  actionsSlot?: ReactNode
  /** Optional banners/alerts above the reading article. */
  bannerSlot?: ReactNode
  /** Desktop status text mounted into WorkbenchStatus. */
  statusLabel?: ReactNode
  /** Extra status-bar items placed before source toggle & ReaderSettings in WorkbenchStatusEnd. */
  statusEndExtra?: ReactNode
  confirmDelete?: boolean
  confirmUnconfirm?: boolean
}

function sourcePreSelection(
  pre: HTMLElement,
  source: string,
  range: Range,
): { start: number; end: number; quote: string } | null {
  if (range.collapsed || !pre.contains(range.startContainer) || !pre.contains(range.endContainer)) {
    return null
  }
  const full = pre.ownerDocument.createRange()
  full.selectNodeContents(pre)
  const beforeStart = full.cloneRange()
  beforeStart.setEnd(range.startContainer, range.startOffset)
  const beforeEnd = full.cloneRange()
  beforeEnd.setEnd(range.endContainer, range.endOffset)
  const start = beforeStart.toString().length
  const end = beforeEnd.toString().length
  return exactSourceSelection(source, start, end) ?? null
}

/**
 * Unified full-bleed presentation shell shared across all 5 Document-backed resources.
 * Never mounts its own WorkbenchPanel — mounts DocumentToc and optional aux sections
 * into the host page's single WorkbenchPanel via outlineTarget / auxTarget portals.
 */
export function RevisionReader({
  revisionId = '',
  title,
  blocks,
  emptyBody,
  enableReferenceResolution = false,
  blockRenderLinks,
  accessState = 'active',
  accessLostSlot,
  onReload,
  readOnly = false,
  readOnlyReason = null,
  annotations,
  annotationsLoading = false,
  annotationsError = null,
  busyAnnotationId = null,
  initialAnnotationId = null,
  onCreateAnnotation,
  onEditAnnotation,
  onDeleteAnnotation,
  onReplyAnnotation,
  onEditReply,
  onDeleteReply,
  onConfirmAnnotation,
  onUnconfirmAnnotation,
  onOpenChat,
  renderAttachments,
  renderBodyAttachments,
  renderAttachmentPicker,
  renderBlockOverlay,
  describeThread,
  isHistorical,
  showCopyLinks = false,
  sidebarTools,
  composeLabel,
  railOpen: controlledRailOpen,
  defaultRailOpen = false,
  onRailOpenChange,
  sourceMode: controlledSourceMode,
  defaultSourceMode = false,
  onSourceModeChange,
  onDirtyChange,
  headingRef,
  outlineTarget,
  onOutlineJump,
  comparison,
  auxTarget,
  auxContent,
  actionsSlot,
  bannerSlot,
  statusLabel,
  statusEndExtra,
  confirmDelete = true,
  confirmUnconfirm = true,
}: RevisionReaderProps) {
  const { t } = useI18n()
  const flash = useContext(FlashContext)
  const readerSettingsCtx = useContext(DocReaderSettingsContext)
  const settings = readerSettingsCtx?.settings ?? DOC_READER_DEFAULTS
  const updateSettings = readerSettingsCtx?.updateSettings
  const annotationRailId = useId()

  const rootRef = useRef<HTMLDivElement>(null)
  const docColumnRef = useRef<HTMLDivElement>(null)
  const articleRef = useRef<HTMLElement>(null)
  const blockContentNodes = useRef(new Map<string, HTMLElement>())

  const [uncontrolledRailOpen, setUncontrolledRailOpen] = useState(
    defaultRailOpen || Boolean(initialAnnotationId),
  )
  const railOpen = controlledRailOpen ?? uncontrolledRailOpen
  const setRailOpen = useCallback(
    (next: boolean) => {
      if (controlledRailOpen === undefined) setUncontrolledRailOpen(next)
      onRailOpenChange?.(next)
    },
    [controlledRailOpen, onRailOpenChange],
  )

  const [uncontrolledSourceMode, setUncontrolledSourceMode] = useState(defaultSourceMode)
  const sourceMode = controlledSourceMode ?? uncontrolledSourceMode
  const setSourceMode = useCallback(
    (next: boolean) => {
      if (controlledSourceMode === undefined) setUncontrolledSourceMode(next)
      onSourceModeChange?.(next)
    },
    [controlledSourceMode, onSourceModeChange],
  )

  const [focusedAnnotationId, setFocusedAnnotationId] = useState<string | null>(
    initialAnnotationId,
  )
  const [hoveredAnnotationId, setHoveredAnnotationId] = useState<string | null>(null)
  const [revealDiscussion, setRevealDiscussion] = useState<{ id: string; key: number } | null>(
    initialAnnotationId ? { id: initialAnnotationId, key: 1 } : null,
  )

  const [composeDrafts, setComposeDrafts] = useState<RevisionComposeDraft[]>([])
  const [composeAnchor, setComposeAnchor] = useState<RevisionReaderSelectionAnchor | null>(null)
  const [selectedText, setSelectedText] = useState('')
  const [selectionRect, setSelectionRect] = useState<DOMRect | null>(null)
  const [focusToolbarRect, setFocusToolbarRect] = useState<DOMRect | null>(null)
  const [actionMenuOpen, setActionMenuOpen] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const [quoteReview, setQuoteReview] = useState<QuoteReviewRequest | null>(null)
  const [menuBusy, setMenuBusy] = useState(false)

  const [deleteTarget, setDeleteTarget] = useState<Annotation | null>(null)
  const [unconfirmTarget, setUnconfirmTarget] = useState<Annotation | null>(null)
  const [sidebarDirty, setSidebarDirty] = useState(false)
  const [composerDirty, setComposerDirty] = useState(false)
  const [quoteReviewDirty, setQuoteReviewDirty] = useState(false)

  const dirty = accessState === 'active' && (sidebarDirty || composerDirty || quoteReviewDirty)
  useEffect(() => {
    onDirtyChange?.(dirty)
    return () => {
      if (dirty) onDirtyChange?.(false)
    }
  }, [dirty, onDirtyChange])

  // Clear local overlays and drafts immediately if access is lost or committed-without-read.
  useEffect(() => {
    if (accessState === 'active') return
    setComposeDrafts([])
    setComposeAnchor(null)
    setSelectedText('')
    setSelectionRect(null)
    setFocusToolbarRect(null)
    setActionMenuOpen(false)
    setComposerOpen(false)
    setComposerDirty(false)
    setQuoteReview(null)
    setQuoteReviewDirty(false)
    setDeleteTarget(null)
    setUnconfirmTarget(null)
    setFocusedAnnotationId(null)
    setHoveredAnnotationId(null)
  }, [accessState])

  // Migrate mobile soft-keyboard visualViewport adaptation from BusinessReader.
  useLayoutEffect(() => {
    if (typeof window === 'undefined') return
    const viewport = window.visualViewport
    const root = rootRef.current
    if (!viewport || !root) return
    function resize() {
      if (!root || !viewport) return
      if (viewport.scale === 1 && viewport.height < window.innerHeight) {
        root.style.maxHeight = `${Math.max(0, viewport.height - Math.max(0, root.getBoundingClientRect().top))}px`
        if (root.contains(document.activeElement)) {
          document.activeElement?.scrollIntoView({ block: 'nearest' })
        }
      } else {
        root.style.removeProperty('max-height')
      }
    }
    resize()
    viewport.addEventListener('resize', resize)
    return () => {
      viewport.removeEventListener('resize', resize)
      root.style.removeProperty('max-height')
    }
  }, [accessState])

  const { titleBlock, titleText, bodyBlocks } = useMemo(
    () => resolveTitleBlock(blocks, title),
    [blocks, title],
  )
  const orderedBlockIds = useMemo(() => blocks.map((b) => b.id), [blocks])
  const sortedAnnotations = useMemo(
    () => sortByDocumentOrder(annotations, orderedBlockIds),
    [annotations, orderedBlockIds],
  )
  const annotationById = useMemo(
    () => new Map(sortedAnnotations.map((ann) => [ann.id, ann])),
    [sortedAnnotations],
  )
  const tocHeadings = useMemo(() => documentTocHeadings(bodyBlocks), [bodyBlocks])
  const headingIdsByBlock = useMemo(() => tocHeadingIdsByBlock(tocHeadings), [tocHeadings])

  const marksByBlock = useMemo(
    () =>
      buildRevisionMarksByBlock(blocks, sortedAnnotations, {
        focusedId: focusedAnnotationId,
        hoveredId: hoveredAnnotationId,
        composeDrafts,
      }),
    [blocks, sortedAnnotations, focusedAnnotationId, hoveredAnnotationId, composeDrafts],
  )
  const blockToneByBlock = useMemo(
    () => buildBlockToneByBlock(sortedAnnotations, focusedAnnotationId, hoveredAnnotationId),
    [sortedAnnotations, focusedAnnotationId, hoveredAnnotationId],
  )

  const clearComposeSelection = useCallback(() => {
    setComposeDrafts([])
    setComposeAnchor(null)
    setSelectedText('')
    setSelectionRect(null)
    setActionMenuOpen(false)
    setComposerOpen(false)
    setComposerDirty(false)
    setQuoteReview(null)
    setQuoteReviewDirty(false)
  }, [])

  const clearFocusedAnnotation = useCallback(() => {
    setFocusedAnnotationId(null)
    setFocusToolbarRect(null)
  }, [])

  const focusAnnotation = useCallback(
    (ann: Annotation | null, revealCard = false) => {
      if (!ann) {
        clearFocusedAnnotation()
        return
      }
      setFocusedAnnotationId(ann.id)
      if (revealCard) {
        setRailOpen(true)
        setRevealDiscussion((prev) => ({ id: ann.id, key: (prev?.key ?? 0) + 1 }))
      }
      const root = articleRef.current
      if (!root) return
      const mark = findAnnotationMark(root, ann.id)
      if (mark) {
        mark.scrollIntoView({ block: 'center', behavior: 'smooth' })
        setFocusToolbarRect(mark.getBoundingClientRect())
        return
      }
      const firstBlockId = ann.block_id ?? ann.anchors[0]?.block_id
      if (firstBlockId) {
        const blockEl = root.querySelector<HTMLElement>(
          `[data-block-id="${CSS.escape(firstBlockId)}"]`,
        )
        blockEl?.scrollIntoView({ block: 'center', behavior: 'smooth' })
      }
      setFocusToolbarRect(null)
    },
    [clearFocusedAnnotation, setRailOpen],
  )

  const handleMouseUpSelection = useCallback(() => {
    if (readOnly || !onCreateAnnotation || accessState !== 'active') return
    const root = articleRef.current
    if (!root) return
    const selection = window.getSelection()
    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return
    const range = selection.getRangeAt(0)
    if (!root.contains(range.commonAncestorContainer)) return

    const rect = range.getBoundingClientRect()
    const rawText = selection.toString().trim()
    if (!rawText) return

    if (sourceMode) {
      const anchorEl = (
        range.startContainer instanceof Element
          ? range.startContainer
          : range.startContainer.parentElement
      )?.closest<HTMLElement>('[data-source-block]')
      const endEl = (
        range.endContainer instanceof Element
          ? range.endContainer
          : range.endContainer.parentElement
      )?.closest<HTMLElement>('[data-source-block]')
      if (!anchorEl || anchorEl !== endEl) return
      const blockId = anchorEl.dataset.sourceBlock
      const block = blocks.find((b) => b.id === blockId)
      if (!blockId || !block) return
      const exact = sourcePreSelection(anchorEl, block.content, range)
      if (!exact) return
      clearFocusedAnnotation()
      setComposeDrafts([{ block_id: blockId, selected_text: exact.quote, selection: exact }])
      setComposeAnchor({ kind: 'selection', blockId, selection: exact })
      setSelectedText(exact.quote)
      setSelectionRect(rect)
      setActionMenuOpen(true)
      setComposerOpen(false)
      return
    }

    const renderedBlocks = blocks.flatMap((block) => {
      const element = blockContentNodes.current.get(block.id)
      return element ? [{ block_id: block.id, source: block.content, element }] : []
    })
    const segments = renderedQuoteSegments(range, renderedBlocks)

    if (segments.length === 1 && segments[0].selection) {
      const seg = segments[0]
      clearFocusedAnnotation()
      setComposeDrafts([
        {
          block_id: seg.block_id,
          selected_text: seg.selection!.quote,
          selection: seg.selection,
        },
      ])
      setComposeAnchor({
        kind: 'selection',
        blockId: seg.block_id,
        selection: seg.selection!,
      })
      setSelectedText(seg.selection!.quote)
      setSelectionRect(rect)
      setActionMenuOpen(true)
      setComposerOpen(false)
      return
    }

    if (segments.length > 0) {
      const parts = segments.flatMap((seg) => {
        const block = blocks.find((b) => b.id === seg.block_id)
        return block ? [{ ...seg, source: block.content }] : []
      })
      if (parts.length > 0 && revisionId) {
        clearFocusedAnnotation()
        setComposeDrafts(
          parts.map((part) => ({
            block_id: part.block_id,
            selected_text: part.selection?.quote ?? rawText,
            selection: part.selection,
          })),
        )
        setSelectedText(rawText)
        setSelectionRect(rect)
        setActionMenuOpen(true)
        setComposerOpen(false)
        setComposeAnchor(null)
        return
      }
    }

    const fallbackDrafts = anchorsFromSelection(root, selection)
    if (fallbackDrafts.length === 1) {
      const single = fallbackDrafts[0]
      clearFocusedAnnotation()
      setComposeDrafts([{ block_id: single.block_id, selected_text: single.selected_text }])
      setComposeAnchor({ kind: 'block', blockId: single.block_id })
      setSelectedText(single.selected_text)
      setSelectionRect(rect)
      setActionMenuOpen(true)
      setComposerOpen(false)
    }
  }, [accessState, blocks, clearFocusedAnnotation, onCreateAnnotation, readOnly, revisionId, sourceMode])

  const openQuoteReviewForAction = useCallback(
    (action: SelectionAction) => {
      if (!revisionId || composeDrafts.length === 0) return false
      const parts = composeDrafts.flatMap((draft) => {
        const block = blocks.find((b) => b.id === draft.block_id)
        return block
          ? [{ block_id: draft.block_id, selection: draft.selection, source: block.content }]
          : []
      })
      if (parts.length === 0) return false
      setActionMenuOpen(false)
      setQuoteReview({ revision: revisionId, action, parts })
      return true
    },
    [blocks, composeDrafts, revisionId],
  )

  const handleSelectionAction = useCallback(
    async (kind: SelectionAction) => {
      if (readOnly || menuBusy) return
      const activeAnn =
        !actionMenuOpen && focusedAnnotationId
          ? annotationById.get(focusedAnnotationId) ?? null
          : null

      const resolvedAnchor: RevisionReaderSelectionAnchor | null =
        composeAnchor ??
        (activeAnn?.block_id && activeAnn.selection && activeAnn.selected_text
          ? {
              kind: 'selection',
              blockId: activeAnn.block_id,
              selection: {
                start: activeAnn.selection.start,
                end: activeAnn.selection.end,
                quote: activeAnn.selected_text,
              },
            }
          : activeAnn?.block_id
            ? { kind: 'block', blockId: activeAnn.block_id }
            : null)

      if (!resolvedAnchor) {
        if (openQuoteReviewForAction(kind)) return
        return
      }

      if (kind === 'chat') {
        if (!onOpenChat) return
        setMenuBusy(true)
        try {
          if (activeAnn) {
            await onOpenChat({ kind: 'annotation', annotation: activeAnn })
          } else {
            await onOpenChat({ kind: 'selection', anchor: resolvedAnchor, text: selectedText })
          }
          clearComposeSelection()
        } catch {
          // The caller reports the error.
        } finally {
          setMenuBusy(false)
        }
        return
      }

      if (kind === 'comment') {
        setActionMenuOpen(false)
        setComposeAnchor(resolvedAnchor)
        setComposerOpen(true)
        return
      }

      if (!onCreateAnnotation) return
      const defaultBody = t(`ann.kind.${kind}.defaultBody`)
      setMenuBusy(true)
      try {
        const createdId = await onCreateAnnotation(resolvedAnchor, defaultBody, kind)
        clearComposeSelection()
        if (typeof createdId === 'string' && createdId) {
          setRailOpen(true)
          setFocusedAnnotationId(createdId)
          setRevealDiscussion((prev) => ({ id: createdId, key: (prev?.key ?? 0) + 1 }))
        }
      } catch {
        // The caller reports the error.
      } finally {
        setMenuBusy(false)
      }
    },
    [
      actionMenuOpen,
      annotationById,
      clearComposeSelection,
      composeAnchor,
      focusedAnnotationId,
      menuBusy,
      onCreateAnnotation,
      onOpenChat,
      openQuoteReviewForAction,
      readOnly,
      selectedText,
      setRailOpen,
      t,
    ],
  )

  const handleInlineCreate = useCallback(
    async (body: string) => {
      if (readOnly || !onCreateAnnotation || !composeAnchor) {
        throw new Error('read_only')
      }
      const createdId = await onCreateAnnotation(composeAnchor, body, 'comment')
      clearComposeSelection()
      if (typeof createdId === 'string' && createdId) {
        setRailOpen(true)
        setFocusedAnnotationId(createdId)
        setRevealDiscussion((prev) => ({ id: createdId, key: (prev?.key ?? 0) + 1 }))
      }
    },
    [clearComposeSelection, composeAnchor, onCreateAnnotation, readOnly, setRailOpen],
  )

  const handleCopySelection = useCallback(async () => {
    const text =
      selectedText ||
      (focusedAnnotationId ? focusQuote(annotationById.get(focusedAnnotationId)!).text : '')
    if (!text) return
    try {
      await navigator.clipboard.writeText(text)
      if (actionMenuOpen) clearComposeSelection()
      flash?.success(t('ann.menu.copySuccess'))
    } catch {
      flash?.warning(t('ann.menu.copyFailed'))
    }
  }, [actionMenuOpen, annotationById, clearComposeSelection, flash, focusedAnnotationId, selectedText, t])

  const handleRequestDelete = useCallback(
    (ann: Annotation) => {
      if (!onDeleteAnnotation) return
      if (confirmDelete) setDeleteTarget(ann)
      else void Promise.resolve(onDeleteAnnotation(ann)).catch(() => undefined)
    },
    [confirmDelete, onDeleteAnnotation],
  )

  const handleRequestUnconfirm = useCallback(
    (ann: Annotation) => {
      if (!onUnconfirmAnnotation) return
      if (confirmUnconfirm) setUnconfirmTarget(ann)
      else void Promise.resolve(onUnconfirmAnnotation(ann)).catch(() => undefined)
    },
    [confirmUnconfirm, onUnconfirmAnnotation],
  )

  const renderLinksMode = blockRenderLinks ?? enableReferenceResolution
  const readerStyle = useMemo(() => getDocumentReaderStyle(settings), [settings])
  const readOnlyBanner = useMemo(
    () => formatReadOnlyBanner(t('doc.reader.readOnly'), readOnlyReason),
    [readOnlyReason, t],
  )
  const focusedAnn = focusedAnnotationId ? annotationById.get(focusedAnnotationId) ?? null : null
  const isNarrowViewport =
    typeof window !== 'undefined' && window.matchMedia('(max-width: 1279px)').matches
  const overlayBottomInset = isNarrowViewport ? (railOpen ? 240 : 44) : 0

  if (accessState !== 'active') {
    return (
      <div
        ref={rootRef}
        data-revision-access={accessState}
        className="flex min-h-0 flex-1 flex-col overflow-auto bg-background p-5 sm:p-8"
      >
        {accessLostSlot ?? (
          <Alert variant={accessState === 'committed' ? 'info' : 'error'}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span>
                {t(accessState === 'committed' ? 'doc.reader.committed' : 'doc.reader.accessLost')}
              </span>
              {onReload ? (
                <Button size="sm" variant="secondary" onClick={onReload}>
                  {t('doc.reader.reload')}
                </Button>
              ) : null}
            </div>
          </Alert>
        )}
      </div>
    )
  }

  const columnHeader = 'shrink-0 border-b border-border bg-muted/40 px-5 py-2 text-sm font-semibold text-heading'
  const articleNode = (
    <article
      ref={articleRef}
      className={cn(DOCUMENT_READER_SURFACE_CLASS_NAME, 'min-h-full', comparison && '!px-5')}
      style={readerStyle}
      onMouseUp={handleMouseUpSelection}
      onClick={(event) => {
        const target = event.target as HTMLElement | null
        if (target?.closest?.('[data-slot="popover-content"]')) return
        const mark = target?.closest?.('mark[data-ann-mark]') as HTMLElement | null
        if (!mark) return
        const ids = annotationIdsFromMark(mark).filter((id) => id !== 'compose')
        if (ids.length === 0) return
        event.preventDefault()
        event.stopPropagation()

        let nextId: string | null
        if (focusedAnnotationId && ids.includes(focusedAnnotationId)) {
          if (ids.length === 1) {
            clearFocusedAnnotation()
            return
          }
          const idx = ids.indexOf(focusedAnnotationId)
          nextId = ids[(idx + 1) % ids.length] ?? null
        } else {
          nextId = ids[0] ?? null
        }
        if (!nextId) return
        const ann = annotationById.get(nextId)
        if (!ann) return
        focusAnnotation(ann, true)
        document
          .getElementById(`annotation-${ann.id}`)
          ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      }}
    >
      {sourceMode ? (
        <p className="mb-4 rounded-md border border-border bg-muted/40 px-3 py-2 font-sans text-xs text-muted-foreground">
          {t('doc.reader.sourceModeHint')}
        </p>
      ) : null}

      {titleBlock ? (
        <div
          key={titleBlock.id}
          data-block-id={titleBlock.id}
          className={cn(
            'doc-ann-block relative rounded-sm',
            blockToneByBlock.get(titleBlock.id) &&
              `doc-ann-block--${blockToneByBlock.get(titleBlock.id)}`,
          )}
        >
          {sourceMode ? (
            <pre
              data-source-block={titleBlock.id}
              className="mb-5 whitespace-pre-wrap wrap-anywhere font-mono text-sm font-semibold text-heading"
            >
              {(() => {
                const excerpt =
                  focusedAnn?.block_id === titleBlock.id && focusedAnn.selection
                    ? exactUtf8Excerpt(titleBlock.content, {
                        ...focusedAnn.selection,
                        quote: focusedAnn.selected_text,
                      })
                    : null
                return excerpt ? (
                  <>
                    {excerpt[0]}
                    <mark className="doc-ann-mark doc-ann-mark--comment">{excerpt[1]}</mark>
                    {excerpt[2]}
                  </>
                ) : (
                  titleBlock.content || titleText
                )
              })()}
            </pre>
          ) : (
            <div
              ref={(node) => {
                if (node) blockContentNodes.current.set(titleBlock.id, node)
                else blockContentNodes.current.delete(titleBlock.id)
              }}
            >
              <TextHighlight
                marks={marksByBlock.get(titleBlock.id) ?? []}
                contentKey={`${titleBlock.id}:${titleBlock.content}`}
              >
                <h1
                  ref={headingRef}
                  tabIndex={headingRef ? -1 : undefined}
                  className="mb-5 font-serif text-[1.85rem] font-medium text-heading"
                >
                  {titleText}
                </h1>
              </TextHighlight>
            </div>
          )}
        </div>
      ) : (
        <h1
          ref={headingRef}
          tabIndex={headingRef ? -1 : undefined}
          className="mb-5 font-serif text-[1.85rem] font-medium text-heading"
        >
          {titleText}
        </h1>
      )}

      {bodyBlocks.length === 0 ? emptyBody : null}

      {bodyBlocks.map((block) => {
        const marks = marksByBlock.get(block.id) ?? []
        const blockTone = blockToneByBlock.get(block.id)
        const focusedHere =
          Boolean(focusedAnnotationId) &&
          marks.some(
            (m) =>
              m.annotationId === focusedAnnotationId ||
              m.annotationIds?.includes(focusedAnnotationId!),
          )

        const sourceHighlight =
          sourceMode && focusedAnn?.block_id === block.id && focusedAnn.selection
            ? exactUtf8Excerpt(block.content, {
                ...focusedAnn.selection,
                quote: focusedAnn.selected_text,
              })
            : null

        const renderedBlock = sourceMode ? (
          <div className="mb-3 rounded border border-border/70 bg-muted/20 p-2.5">
            <pre
              data-source-block={block.id}
              className="whitespace-pre-wrap wrap-anywhere font-mono text-sm leading-relaxed text-foreground"
            >
              {sourceHighlight ? (
                <>
                  {sourceHighlight[0]}
                  <mark className="doc-ann-mark doc-ann-mark--comment">{sourceHighlight[1]}</mark>
                  {sourceHighlight[2]}
                </>
              ) : (
                block.content
              )}
            </pre>
            {!readOnly && onCreateAnnotation ? (
              <div className="mt-1.5 flex justify-end">
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    clearFocusedAnnotation()
                    setComposeDrafts([])
                    setComposeAnchor({ kind: 'block', blockId: block.id })
                    setSelectionRect(null)
                    setActionMenuOpen(false)
                    setComposerOpen(true)
                  }}
                >
                  {t('doc.reader.annotateBlock')}
                </Button>
              </div>
            ) : null}
          </div>
        ) : (
          <div
            ref={(node) => {
              if (node) blockContentNodes.current.set(block.id, node)
              else blockContentNodes.current.delete(block.id)
            }}
          >
            <TextHighlight
              marks={marks}
              contentKey={`${block.id}:${block.content}:${marks.map((m) => `${m.annotationId}:${m.className}`).join('|')}`}
            >
              <BlockView
                block={block}
                renderLinks={renderLinksMode}
                headingIds={headingIdsByBlock.get(block.id)}
              />
            </TextHighlight>
            {!enableReferenceResolution ? renderBodyAttachments?.(block.content) : null}
          </div>
        )

        return (
          <div
            key={block.id}
            data-block-id={block.id}
            className={cn(
              'group/block doc-ann-block relative rounded-sm',
              focusedHere && 'doc-ann-block--context',
              blockTone === 'focus' && 'doc-ann-block--focus',
              blockTone === 'preview' && !focusedHere && 'doc-ann-block--preview',
              blockTone === 'idle' && !focusedHere && 'doc-ann-block--has',
            )}
          >
            {renderBlockOverlay ? renderBlockOverlay(block, renderedBlock) : renderedBlock}
          </div>
        )
      })}
    </article>
  )

  return (
    <div
      ref={rootRef}
      data-revision-reader="1"
      className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden bg-background"
    >
      {statusLabel ? <WorkbenchStatus>{statusLabel}</WorkbenchStatus> : null}
      <WorkbenchStatusEnd>
        {statusEndExtra}
        <button
          type="button"
          aria-pressed={sourceMode}
          aria-label={t(sourceMode ? 'doc.reader.viewRendered' : 'doc.reader.viewSource')}
          title={t(sourceMode ? 'doc.reader.viewRendered' : 'doc.reader.viewSource')}
          className="workbench-status-action border-l border-white/25"
          onClick={() => {
            clearComposeSelection()
            clearFocusedAnnotation()
            setSourceMode(!sourceMode)
          }}
        >
          <Code2 aria-hidden />
        </button>
        {updateSettings ? <ReaderSettings value={settings} onChange={updateSettings} /> : null}
      </WorkbenchStatusEnd>

      {outlineTarget && !comparison?.beforeOnly
        ? createPortal(
            <DocumentToc
              headings={tocHeadings}
              scrollContainerRef={docColumnRef}
              onJump={onOutlineJump}
            />,
            outlineTarget,
          )
        : null}

      {auxTarget && auxContent ? createPortal(auxContent, auxTarget) : null}

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden xl:flex-row">
        <div className={cn('flex min-h-0 min-w-0 flex-1 flex-col', comparison && '@container/revisions')}>
          <div
            data-slot="revision-actions"
            className="flex shrink-0 flex-wrap items-center gap-2 border-b border-border bg-background px-5 py-2 empty:hidden sm:px-8"
          >
            {actionsSlot}
          </div>

          <div className={comparison ? 'flex min-h-0 min-w-0 flex-1 flex-col @min-[38rem]/revisions:flex-row' : 'contents'}>
            {comparison && (
              <section aria-label={comparison.beforeLabel}
                className={cn('flex min-h-0 min-w-0 flex-col border-b border-border @min-[38rem]/revisions:flex-1 @min-[38rem]/revisions:border-r @min-[38rem]/revisions:border-b-0',
                  (comparison.before || comparison.beforeOnly) && 'flex-1', comparison.beforeOnly && 'border-0 @min-[38rem]/revisions:border-r-0')}>
                <header className={columnHeader}>{comparison.beforeLabel}</header>
                {comparison.before ? (
                  <article className={cn(DOCUMENT_READER_SURFACE_CLASS_NAME, 'min-h-0 flex-1 overflow-auto !px-5 wrap-anywhere')} style={readerStyle}>
                    <h2 className="mb-5 font-serif text-[1.85rem] font-medium text-heading">{comparison.before.title}</h2>
                    {sourceMode
                      ? <pre className="whitespace-pre-wrap">{comparison.before.markdown}</pre>
                      : <BlockView block={{ content: comparison.before.markdown }} renderLinks={false} />}
                  </article>
                ) : <p className="px-5 py-5 text-sm text-muted-foreground">{comparison.emptyLabel}</p>}
              </section>
            )}
            <div key="active" className={comparison?.beforeOnly ? 'hidden' : 'flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden'}>
              {comparison && <header className={columnHeader}>{comparison.afterLabel}</header>}
              <div
                ref={docColumnRef}
                className="min-h-0 min-w-0 flex-1 overflow-y-auto bg-background"
              >
                {(bannerSlot || readOnlyBanner) ? (
                  <div className="space-y-2 px-5 pt-4 empty:hidden sm:px-8">
                    {readOnlyBanner ? (
                      <Alert variant="info">
                        <span className="font-medium">{readOnlyBanner.label}</span>
                        {readOnlyBanner.detail ? (
                          <>
                            {' · '}
                            <span>{readOnlyBanner.detail}</span>
                          </>
                        ) : null}
                      </Alert>
                    ) : null}
                    {bannerSlot}
                  </div>
                ) : null}

                {enableReferenceResolution ? (
                  <ReferenceResolutionProvider sources={blocks}>
                    {articleNode}
                  </ReferenceResolutionProvider>
                ) : (
                  articleNode
                )}
              </div>
            </div>
          </div>
        </div>

        <div className={comparison?.beforeOnly ? 'hidden' : 'contents'}>
          <DocumentAnnotationRail
            id={annotationRailId}
            open={railOpen}
            count={sortedAnnotations.length}
            onToggle={() => {
              if (railOpen) {
                clearFocusedAnnotation()
                setHoveredAnnotationId(null)
              }
              setRailOpen(!railOpen)
            }}
          >
            <AnnotationSidebar
              presentation="rail"
              annotations={sortedAnnotations}
              loading={annotationsLoading}
              error={annotationsError}
              activeId={focusedAnnotationId}
              revealId={revealDiscussion?.id}
              revealKey={revealDiscussion ? String(revealDiscussion.key) : undefined}
              showCopyLinks={showCopyLinks}
              enableReferenceResolution={enableReferenceResolution}
              tools={sidebarTools}
              composeLabel={composeLabel}
              describeThread={describeThread}
              isHistorical={isHistorical}
              busyId={busyAnnotationId}
              onSelectAnnotation={(ann) => focusAnnotation(ann, false)}
              onHoverAnnotation={(ann) => setHoveredAnnotationId(ann?.id ?? null)}
              onCreateDocLevel={
                !readOnly && onCreateAnnotation
                  ? async (body) => {
                      const createdId = await onCreateAnnotation({ kind: 'revision' }, body, 'comment')
                      if (typeof createdId === 'string' && createdId) {
                        setFocusedAnnotationId(createdId)
                        setRevealDiscussion((prev) => ({ id: createdId, key: (prev?.key ?? 0) + 1 }))
                      }
                    }
                  : undefined
              }
              onEdit={!readOnly ? onEditAnnotation : undefined}
              onDelete={!readOnly && onDeleteAnnotation ? handleRequestDelete : undefined}
              onReply={!readOnly ? onReplyAnnotation : undefined}
              onEditReply={!readOnly ? onEditReply : undefined}
              onDeleteReply={!readOnly ? onDeleteReply : undefined}
              onConfirm={
                !readOnly && onConfirmAnnotation
                  ? (ann) => {
                      void Promise.resolve(onConfirmAnnotation(ann)).catch(() => undefined)
                    }
                  : undefined
              }
              onUnconfirm={!readOnly && onUnconfirmAnnotation ? handleRequestUnconfirm : undefined}
              onOpenChat={
                onOpenChat
                  ? (ann) => {
                      void Promise.resolve(onOpenChat({ kind: 'annotation', annotation: ann })).catch(
                        () => undefined,
                      )
                    }
                  : undefined
              }
              renderAttachments={renderAttachments}
              renderAttachmentPicker={!readOnly ? renderAttachmentPicker : undefined}
              onDirtyChange={setSidebarDirty}
            />
          </DocumentAnnotationRail>
        </div>
      </div>

      <SelectionActionMenu
        fromSelection={actionMenuOpen}
        visible={
          !comparison?.beforeOnly && !readOnly &&
          ((actionMenuOpen && composeDrafts.length > 0 && !composerOpen) ||
            (!sourceMode &&
              Boolean(focusedAnnotationId) &&
              focusToolbarRect !== null &&
              hasLocatableSelection(focusedAnn) &&
              !actionMenuOpen &&
              !composerOpen))
        }
        anchorRect={actionMenuOpen || composerOpen ? selectionRect : focusToolbarRect}
        showChat={Boolean(onOpenChat)}
        bottomInset={overlayBottomInset}
        busy={menuBusy || (Boolean(focusedAnnotationId) && busyAnnotationId === focusedAnnotationId)}
        onAction={(kind) => void handleSelectionAction(kind)}
        onCopy={() => void handleCopySelection()}
        onClear={actionMenuOpen || composerOpen ? clearComposeSelection : clearFocusedAnnotation}
        onDelete={
          !readOnly &&
          onDeleteAnnotation &&
          focusedAnn &&
          !actionMenuOpen &&
          !composerOpen
            ? () => handleRequestDelete(focusedAnn)
            : undefined
        }
      />

      <SelectionComposer
        visible={shouldShowSelectionComposer({
          composerOpen,
          readOnly,
          hasDraft: composerDirty,
        })}
        readOnly={readOnly}
        readOnlyReason={readOnlyBanner?.detail ?? null}
        anchorRect={selectionRect}
        bottomInset={overlayBottomInset}
        renderAttachmentPicker={readOnly ? undefined : renderAttachmentPicker}
        onDirtyChange={setComposerDirty}
        onSubmit={handleInlineCreate}
        onClear={clearComposeSelection}
      />

      {quoteReview &&
      shouldShowQuoteReview({
        hasRequest: true,
        readOnly,
        hasDraft: quoteReviewDirty,
        isCommentAction: quoteReview.action === 'comment',
      }) ? (
        <QuoteReview
          request={quoteReview}
          readOnly={readOnly || !onCreateAnnotation}
          onDirtyChange={setQuoteReviewDirty}
          onClose={clearComposeSelection}
          onCreate={async (body, target) => {
            if (readOnly || !onCreateAnnotation) {
              throw new Error('read_only')
            }
            const createdId = await onCreateAnnotation(
              {
                kind: 'selection',
                blockId: target.block_id,
                selection: target.selection,
              },
              body,
              quoteReview.action === 'chat' ? 'comment' : quoteReview.action,
            )
            return typeof createdId === 'string' ? createdId : ''
          }}
          onComplete={(ids) => {
            clearComposeSelection()
            const firstId = ids.find(Boolean)
            if (firstId) {
              setRailOpen(true)
              setFocusedAnnotationId(firstId)
              setRevealDiscussion((prev) => ({ id: firstId, key: (prev?.key ?? 0) + 1 }))
            }
          }}
        />
      ) : null}

      <ConfirmDialog
        open={confirmDelete && deleteTarget !== null}
        title={t('ann.deleteConfirmTitle')}
        confirmLabel={t('ann.delete')}
        loading={deleteTarget !== null && busyAnnotationId === deleteTarget.id}
        onCancel={() => {
          if (deleteTarget && busyAnnotationId !== deleteTarget.id) setDeleteTarget(null)
        }}
        onConfirm={() => {
          if (!deleteTarget || !onDeleteAnnotation) return
          const target = deleteTarget
          setDeleteTarget(null)
          void Promise.resolve(onDeleteAnnotation(target)).catch(() => undefined)
        }}
      >
        {t('ann.deleteConfirmBody')}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmUnconfirm && unconfirmTarget !== null}
        title={t('ann.unconfirmConfirmTitle')}
        confirmLabel={t('ann.unconfirm')}
        danger={false}
        loading={unconfirmTarget !== null && busyAnnotationId === unconfirmTarget.id}
        onCancel={() => {
          if (unconfirmTarget && busyAnnotationId !== unconfirmTarget.id) setUnconfirmTarget(null)
        }}
        onConfirm={() => {
          if (!unconfirmTarget || !onUnconfirmAnnotation) return
          const target = unconfirmTarget
          setUnconfirmTarget(null)
          void Promise.resolve(onUnconfirmAnnotation(target)).catch(() => undefined)
        }}
      >
        {t('ann.unconfirmConfirmBody')}
      </ConfirmDialog>
    </div>
  )
}
