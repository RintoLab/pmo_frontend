import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react'
import { Link, useParams } from 'react-router-dom'
import { Highlighter, History, BookOpenText } from 'lucide-react'
import {
  createAnnotation,
  deleteAnnotation,
  deleteAnnotationReply,
  listAnnotations,
  listClosedReviewRoundIds,
  rejectAnnotation,
  replyAnnotation,
  resolveAnnotation,
} from '@/api/annotations'
import { getDocument, getDiff, listVersions } from '@/api/documents'
import { getProject } from '@/api/projects'
import { AnnotationSidebar } from '@/components/docs/AnnotationSidebar'
import { BlockView } from '@/components/docs/BlockView'
import { DiffView } from '@/components/docs/DiffView'
import { ReaderSettings } from '@/components/docs/ReaderSettings'
import { SelectionActionMenu } from '@/components/docs/SelectionActionMenu'
import { SelectionComposer } from '@/components/docs/SelectionComposer'
import { TextHighlight } from '@/components/docs/TextHighlight'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Select } from '@/components/ui/field'
import { Spinner } from '@/components/ui/spinner'
import { EmptyState } from '@/components/ui/empty-state'
import { useAsync } from '@/hooks/useAsync'
import { useDocReaderSettings } from '@/hooks/useDocReaderSettings'
import { useI18n } from '@/i18n/context'
import {
  anchorsFromSelection,
  annotationIdsFromMark,
  annotationMarkClass,
  findAnnotationMark,
  orderDrafts,
  partitionAnnotations,
  pickMarkKind,
  type SelectionAnchorDraft,
  type TextMarkSpec,
} from '@/lib/annotations'
import { diffStats } from '@/lib/docDiff'
import { getFontOption } from '@/lib/docFonts'
import { formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import type { Annotation, AnnotationKind, DocumentStatus } from '@/types/docs'

const STATUS_VARIANT: Record<DocumentStatus, 'muted' | 'accent' | 'success'> = {
  draft: 'muted',
  in_review: 'accent',
  baselined: 'success',
}

type Mode = 'read' | 'history'

export function DocumentPage() {
  const { slug = '', docId = '' } = useParams()
  const { t, locale } = useI18n()

  const projectQuery = useAsync(
    async (signal) => (await getProject(slug, signal)).data,
    [slug],
  )
  const docQuery = useAsync(
    async (signal) => (await getDocument(docId, signal)).data,
    [docId],
  )
  const versionsQuery = useAsync(
    async (signal) => (await listVersions(docId, signal)).data,
    [docId],
  )
  const annotationsQuery = useAsync(
    async (signal) => (await listAnnotations(docId, signal)).data,
    [docId],
  )
  const closedRoundsQuery = useAsync(
    async (signal) => listClosedReviewRoundIds(docId, signal),
    [docId],
  )

  const { settings, updateSettings } = useDocReaderSettings()
  const [mode, setMode] = useState<Mode>('read')
  const [diffRange, setDiffRange] = useState<{ from: number; to: number } | null>(null)

  /** 划选草稿：block 上下文 + 段内焦点文本 */
  const [composeDrafts, setComposeDrafts] = useState<SelectionAnchorDraft[]>([])
  /** 侧栏当前聚焦的批注；正文高亮跟它走，不跟划选混用 */
  const [focusedAnnotationId, setFocusedAnnotationId] = useState<string | null>(null)
  /** 悬停侧栏卡片时的预览高亮 */
  const [hoveredAnnotationId, setHoveredAnnotationId] = useState<string | null>(null)
  const [selectionRect, setSelectionRect] = useState<DOMRect | null>(null)
  /** 划选后先出动作菜单；选「写批注」再开撰写框 */
  const [actionMenuOpen, setActionMenuOpen] = useState(false)
  const [composerOpen, setComposerOpen] = useState(false)
  const overlayOpenRef = useRef(false)
  overlayOpenRef.current = actionMenuOpen || composerOpen
  /** 批注痕迹 + 右侧列表（默认开；关闭后只看文档） */
  const [showAnnMarks, setShowAnnMarks] = useState(true)
  const [actionError, setActionError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [menuBusy, setMenuBusy] = useState(false)
  const [focusToolbarRect, setFocusToolbarRect] = useState<DOMRect | null>(null)
  const articleRef = useRef<HTMLElement | null>(null)
  const focusedAnnotationIdRef = useRef<string | null>(null)
  focusedAnnotationIdRef.current = focusedAnnotationId
  /** 划选草稿的同步快照，供快捷键异步提交时使用（避免闭包过期） */
  const composeDraftsRef = useRef<SelectionAnchorDraft[]>([])
  composeDraftsRef.current = composeDrafts
  /** 防止 1–4 连击导致重复提交 */
  const selectionActionLockRef = useRef(false)

  const doc = docQuery.data
  const versions = useMemo(() => versionsQuery.data ?? [], [versionsQuery.data])
  const annotations = useMemo(
    () => annotationsQuery.data ?? [],
    [annotationsQuery.data],
  )
  const closedRoundIds = useMemo(
    () => closedRoundsQuery.data ?? new Set<string>(),
    [closedRoundsQuery.data],
  )
  const currentVersion = doc?.current_version ?? null
  const orderedBlockIds = useMemo(() => doc?.blocks.map((b) => b.id) ?? [], [doc?.blocks])

  const annotationById = useMemo(() => {
    const map = new Map<string, Annotation>()
    for (const a of annotations) map.set(a.id, a)
    return map
  }, [annotations])

  /** 侧栏默认可见的批注（不含 resolved/obsolete/swept） */
  const visibleAnnotations = useMemo(() => {
    const { active, collapsed } = partitionAnnotations(annotations, closedRoundIds)
    return [...active, ...collapsed]
  }, [annotations, closedRoundIds])

  /** 有 live 锚点的 block（用于极淡左边线） */
  const annotatedBlockIds = useMemo(() => {
    const set = new Set<string>()
    for (const ann of visibleAnnotations) {
      for (const a of ann.anchors) {
        if (!a.stale) set.add(a.block_id)
      }
    }
    if (actionMenuOpen || composerOpen) {
      for (const d of composeDrafts) set.add(d.block_id)
    }
    return set
  }, [visibleAnnotations, actionMenuOpen, composerOpen, composeDrafts])

  /**
   * 每段上的 mark 列表。
   * - showAnnMarks：idle 痕迹常驻
   * - 聚焦/悬停/撰写：对应条目升为 focus/preview
   * - 同跨度多条独立批注合并为一个 mark（可叠 kind）
   */
  const marksByBlock = useMemo(() => {
    const map = new Map<string, TextMarkSpec[]>()

    if ((actionMenuOpen || composerOpen) && composeDrafts.length > 0) {
      // 撰写中尚未落库，按「写批注」形态预览
      for (const d of composeDrafts) {
        if (!d.selected_text?.trim()) continue
        const list = map.get(d.block_id) ?? []
        list.push({
          needle: d.selected_text,
          className: annotationMarkClass('comment', 'focus'),
          annotationId: 'compose',
        })
        map.set(d.block_id, list)
      }
      return map
    }

    type SpanEntry = {
      id: string
      kind: AnnotationKind
      tone: 'idle' | 'focus' | 'preview'
      needle: string
    }
    // blockId → needle → entries
    const grouped = new Map<string, Map<string, SpanEntry[]>>()

    for (const ann of visibleAnnotations) {
      let tone: 'idle' | 'focus' | 'preview' = 'idle'
      if (ann.id === focusedAnnotationId) tone = 'focus'
      else if (ann.id === hoveredAnnotationId) tone = 'preview'
      else if (!showAnnMarks) continue // 关闭痕迹时只保留聚焦/悬停

      for (const a of ann.anchors) {
        if (a.stale || !a.selected_text?.trim()) continue
        const needle = a.selected_text
        let byNeedle = grouped.get(a.block_id)
        if (!byNeedle) {
          byNeedle = new Map()
          grouped.set(a.block_id, byNeedle)
        }
        const list = byNeedle.get(needle) ?? []
        list.push({ id: ann.id, kind: ann.kind, tone, needle })
        byNeedle.set(needle, list)
      }
    }

    for (const [blockId, byNeedle] of grouped) {
      const specs: TextMarkSpec[] = []
      for (const [, entries] of byNeedle) {
        if (entries.length === 0) continue
        const focused = entries.find((e) => e.tone === 'focus')
        const preview = entries.find((e) => e.tone === 'preview')
        const winner = focused ?? preview ?? entries[0]
        const tone = focused ? 'focus' : preview ? 'preview' : 'idle'
        // focus/preview 用对应批注的 kind；idle 多条时取更强形态
        const kind =
          focused?.kind ??
          preview?.kind ??
          pickMarkKind(entries.map((e) => e.kind))
        const ids = entries.map((e) => e.id)
        specs.push({
          needle: winner.needle,
          className: annotationMarkClass(kind, tone),
          annotationId: winner.id,
          annotationIds: ids.length > 1 ? ids : undefined,
        })
      }
      if (specs.length > 0) map.set(blockId, specs)
    }

    return map
  }, [
    visibleAnnotations,
    showAnnMarks,
    focusedAnnotationId,
    hoveredAnnotationId,
    actionMenuOpen,
    composerOpen,
    composeDrafts,
  ])

  const cv = currentVersion ?? 1
  const activeDiff =
    diffRange ??
    (currentVersion !== null && currentVersion > 1
      ? { from: currentVersion - 1, to: currentVersion }
      : null)

  const diffQuery = useAsync(
    async (signal) =>
      mode !== 'history' || !activeDiff || activeDiff.from === activeDiff.to
        ? null
        : (await getDiff(docId, activeDiff.from, activeDiff.to, signal)).data,
    [docId, mode, activeDiff?.from, activeDiff?.to],
  )

  const clearComposeSelection = useCallback(() => {
    setComposeDrafts([])
    setSelectionRect(null)
    setActionMenuOpen(false)
    setComposerOpen(false)
    setMenuBusy(false)
    window.getSelection()?.removeAllRanges()
  }, [])

  const clearFocusedAnnotation = useCallback(() => {
    setFocusedAnnotationId(null)
    setFocusToolbarRect(null)
    setHoveredAnnotationId(null)
  }, [])

  useEffect(() => {
    if (mode !== 'read') {
      clearComposeSelection()
      setFocusedAnnotationId(null)
      setHoveredAnnotationId(null)
    }
  }, [mode, clearComposeSelection])

  // document 级 mouseup：
  // - 正文内划选 → 打开动作菜单
  // - 单击（含正文外）→ 一次取消菜单/撰写选中
  // - 点在浮层 [data-ann-composer] 上不取消
  useEffect(() => {
    if (mode !== 'read') return

    const onMouseUp = (event: MouseEvent) => {
      const root = articleRef.current
      if (!root) return
      const target = event.target as HTMLElement | null
      if (target?.closest?.('[data-ann-composer]')) return

      requestAnimationFrame(() => {
        const sel = window.getSelection()
        const hasRange =
          Boolean(sel && !sel.isCollapsed && sel.rangeCount > 0)
        const anchorInArticle =
          hasRange && sel?.anchorNode != null && root.contains(sel.anchorNode)

        if (anchorInArticle && sel) {
          const drafts = orderDrafts(
            anchorsFromSelection(root, sel),
            orderedBlockIds,
          )
          if (drafts.length === 0) {
            if (overlayOpenRef.current) clearComposeSelection()
            return
          }
          const rect = sel.getRangeAt(0).getBoundingClientRect()
          setComposeDrafts(drafts)
          clearFocusedAnnotation()
          setSelectionRect(rect)
          setComposerOpen(false)
          setActionMenuOpen(true)
          // 清掉原生选区；正文用 mark 保持高亮
          sel.removeAllRanges()
          return
        }

        // 点在已有批注 mark 上：交给 click 处理选中/取消，这里不动
        if (target?.closest?.('mark[data-ann-id]')) return
        // 点在侧栏批注卡片上：保留侧栏交互
        if (target?.closest?.('[id^="annotation-"]')) return

        // 无有效正文选区：单击取消划选菜单，并取消已选中的批注
        if (overlayOpenRef.current) clearComposeSelection()
        if (focusedAnnotationIdRef.current) clearFocusedAnnotation()
      })
    }

    document.addEventListener('mouseup', onMouseUp)
    return () => document.removeEventListener('mouseup', onMouseUp)
  }, [mode, orderedBlockIds, clearComposeSelection, clearFocusedAnnotation])

  const measureFocusToolbar = useCallback((annId: string) => {
    const root = articleRef.current
    if (!root) {
      setFocusToolbarRect(null)
      return
    }
    // 优先锚到对应 mark（兼容同跨度多 id），否则整段 block
    const mark = findAnnotationMark(root, annId)
    if (mark) {
      setFocusToolbarRect(mark.getBoundingClientRect())
      return
    }
    const ann = annotationById.get(annId)
    const blockId = ann?.anchors.find((a) => !a.stale)?.block_id
    if (blockId) {
      const el = root.querySelector(
        `[data-block-id="${blockId}"]`,
      ) as HTMLElement | null
      setFocusToolbarRect(el?.getBoundingClientRect() ?? null)
      return
    }
    setFocusToolbarRect(null)
  }, [annotationById])

  const focusAnnotation = useCallback(
    (ann: Annotation | null) => {
      if (!ann) {
        clearFocusedAnnotation()
        return
      }
      // 再点同一条 → 取消选中（默认应可处于「未选中任何批注」）
      if (focusedAnnotationIdRef.current === ann.id) {
        clearFocusedAnnotation()
        return
      }
      // 聚焦批注时收起菜单/撰写
      setActionMenuOpen(false)
      setComposerOpen(false)
      setComposeDrafts([])
      setFocusedAnnotationId(ann.id)

      const liveIds = ann.anchors.filter((a) => !a.stale).map((a) => a.block_id)
      if (liveIds.length > 0) {
        const el = articleRef.current?.querySelector(
          `[data-block-id="${liveIds[0]}"]`,
        )
        el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
      }
      // mark 渲染稍晚一帧再量位置
      requestAnimationFrame(() => {
        requestAnimationFrame(() => measureFocusToolbar(ann.id))
      })
    },
    [measureFocusToolbar, clearFocusedAnnotation],
  )

  // 滚动/尺寸变化时跟着挪删除条
  useEffect(() => {
    if (!focusedAnnotationId) {
      setFocusToolbarRect(null)
      return
    }
    const update = () => measureFocusToolbar(focusedAnnotationId)
    update()
    window.addEventListener('scroll', update, true)
    window.addEventListener('resize', update)
    return () => {
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('resize', update)
    }
  }, [focusedAnnotationId, measureFocusToolbar, marksByBlock])

  function draftsAsAnchors(drafts: SelectionAnchorDraft[] = composeDraftsRef.current) {
    return drafts.map((d) => ({
      block_id: d.block_id,
      selected_text: d.selected_text || null,
    }))
  }

  /** 从已有批注抽出可复用的锚点草稿（迭代叠 kind 时用） */
  function draftsFromAnnotation(ann: Annotation): SelectionAnchorDraft[] {
    return ann.anchors
      .filter((a) => !a.stale)
      .map((a) => ({
        block_id: a.block_id,
        selected_text: a.selected_text?.trim() ?? '',
      }))
  }

  /**
   * 菜单意图：写批注 → 打开输入框；其余快速落一条。
   * 选中已有批注时：在相同锚点上新建独立批注（混合共存，不改原 kind）。
   */
  async function handleSelectionAction(kind: AnnotationKind) {
    if (selectionActionLockRef.current) return

    let drafts = composeDraftsRef.current.slice()
    let fromFocusedId: string | null = null
    let rect = selectionRect
    let restoreFocusMenu = false

    // 无新选区 → 尝试从当前聚焦批注迭代
    if (drafts.length === 0 && focusedAnnotationIdRef.current) {
      const focused = annotationById.get(focusedAnnotationIdRef.current)
      if (!focused) return
      fromFocusedId = focused.id
      drafts = draftsFromAnnotation(focused)
      rect = focusToolbarRect
      restoreFocusMenu = true
      // 文档级（无 live 锚点）也允许再落一条独立批注
    } else if (drafts.length === 0) {
      return
    }

    if (kind === 'comment') {
      // 迭代写批注：把锚点灌进撰写草稿，并清掉「已选中」态
      setComposeDrafts(drafts)
      composeDraftsRef.current = drafts
      setSelectionRect(rect)
      setActionMenuOpen(false)
      if (fromFocusedId) clearFocusedAnnotation()
      setComposerOpen(true)
      return
    }

    selectionActionLockRef.current = true
    setMenuBusy(true)
    setActionError(null)
    // 先关菜单再请求，快捷键与点击同一体感
    setActionMenuOpen(false)
    if (fromFocusedId) clearFocusedAnnotation()
    setSelectionRect(null)
    window.getSelection()?.removeAllRanges()

    try {
      const created = await createAnnotation(docId, {
        kind,
        body: t(`ann.kind.${kind}.defaultBody`),
        anchors: draftsAsAnchors(drafts),
      })
      setComposeDrafts([])
      composeDraftsRef.current = []
      setComposerOpen(false)
      await annotationsQuery.reload()
      setFocusedAnnotationId(created.data.id)
      // mark 渲染后量菜单位置
      requestAnimationFrame(() => {
        requestAnimationFrame(() => measureFocusToolbar(created.data.id))
      })
    } catch (err) {
      if (restoreFocusMenu && fromFocusedId) {
        setFocusedAnnotationId(fromFocusedId)
        setFocusToolbarRect(rect)
        setComposeDrafts([])
        composeDraftsRef.current = []
      } else {
        setComposeDrafts(drafts)
        composeDraftsRef.current = drafts
        setSelectionRect(rect)
        setActionMenuOpen(true)
      }
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    } finally {
      setMenuBusy(false)
      selectionActionLockRef.current = false
    }
  }

  /** 就地撰写（写批注） */
  async function handleInlineCreate(body: string) {
    const drafts = composeDraftsRef.current.slice()
    setActionError(null)
    try {
      const created = await createAnnotation(docId, {
        kind: 'comment',
        body,
        anchors: draftsAsAnchors(drafts),
      })
      clearComposeSelection()
      await annotationsQuery.reload()
      setFocusedAnnotationId(created.data.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
      throw err
    }
  }

  /** 侧栏文档级批注 */
  async function handleDocLevelCreate(body: string) {
    setActionError(null)
    try {
      const created = await createAnnotation(docId, {
        kind: 'comment',
        body,
        anchors: [],
      })
      await annotationsQuery.reload()
      setFocusedAnnotationId(created.data.id)
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
      throw err
    }
  }

  async function handleResolve(ann: Annotation) {
    setBusyId(ann.id)
    setActionError(null)
    try {
      await resolveAnnotation(ann.id)
      await annotationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    } finally {
      setBusyId(null)
    }
  }

  async function handleDelete(ann: Annotation) {
    setBusyId(ann.id)
    setActionError(null)
    try {
      await deleteAnnotation(ann.id)
      if (focusedAnnotationId === ann.id) {
        setFocusedAnnotationId(null)
        setFocusToolbarRect(null)
      }
      await annotationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.deleteFailed'))
    } finally {
      setBusyId(null)
    }
  }

  async function handleReject(ann: Annotation) {
    setBusyId(ann.id)
    setActionError(null)
    try {
      await rejectAnnotation(ann.id)
      await annotationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
    } finally {
      setBusyId(null)
    }
  }

  async function handleReply(ann: Annotation, body: string) {
    setBusyId(ann.id)
    setActionError(null)
    try {
      await replyAnnotation(ann.id, { body })
      await annotationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.saveFailed'))
      throw err
    } finally {
      setBusyId(null)
    }
  }

  async function handleDeleteReply(ann: Annotation, replyId: string) {
    setBusyId(ann.id)
    setActionError(null)
    try {
      await deleteAnnotationReply(ann.id, replyId)
      await annotationsQuery.reload()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : t('common.deleteFailed'))
    } finally {
      setBusyId(null)
    }
  }

  if (docQuery.status === 'loading' && !doc) {
    return (
      <div className="flex flex-col gap-5">
        <Spinner />
      </div>
    )
  }

  if ((docQuery.error && !doc) || !doc) {
    return (
      <Alert variant="error" title={t('common.loadFailed')}>
        {docQuery.error?.summary}
        <div className="mt-2 flex gap-2">
          <Link to={`/projects/${slug}`} className="underline">
            {t('common.backToList')}
          </Link>
        </div>
      </Alert>
    )
  }

  const readerStyle = {
    '--doc-font-body': getFontOption(settings.body).stack ?? undefined,
    '--doc-font-heading': getFontOption(settings.heading).stack ?? undefined,
    '--doc-font-size': `${settings.size}px`,
    '--doc-heading-size': `${settings.headingSize}px`,
  } as CSSProperties

  const stats = diffQuery.data ? diffStats(diffQuery.data.changes) : null
  const versionLabel = (number: number) => {
    const meta = versions.find((v) => v.number === number)
    return meta ? formatDateTime(meta.inserted_at, locale) : String(number)
  }

  const openCount = annotations.filter((a) => a.status === 'open').length

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        crumbs={
          <>
            <Link to="/projects">{t('projects.title')}</Link>
            <span>/</span>
            <Link to={`/projects/${slug}`}>{projectQuery.data?.name ?? slug}</Link>
            <span>/</span>
            <span>{doc.title}</span>
          </>
        }
        title={doc.title}
        description={
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant={STATUS_VARIANT[doc.status]}>
              {t(`doc.status.${doc.status}`)}
            </Badge>
            {doc.tags.map((tag) => (
              <Badge key={tag} variant="muted">
                {tag}
              </Badge>
            ))}
            {currentVersion !== null ? (
              <span className="text-[0.88rem] text-muted-foreground">
                {t('doc.version.count', { n: currentVersion })}
              </span>
            ) : null}
            {openCount > 0 ? (
              <Badge variant="accent">{t('ann.openCount', { n: openCount })}</Badge>
            ) : null}
          </div>
        }
        actions={
          <div className="flex items-center gap-2">
            {currentVersion !== null ? (
              <div
                className="flex rounded-full border border-border bg-card p-0.5"
                role="tablist"
                aria-label={t('doc.mode.label')}
              >
                {(
                  [
                    { id: 'read', label: t('doc.mode.read'), icon: BookOpenText },
                    { id: 'history', label: t('doc.mode.history'), icon: History },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={mode === item.id}
                    onClick={() => setMode(item.id)}
                    className={cn(
                      'flex cursor-pointer items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[0.88rem] transition-colors',
                      mode === item.id
                        ? 'bg-primary-soft font-semibold text-primary'
                        : 'text-muted-foreground hover:text-heading',
                    )}
                  >
                    <item.icon className="size-4" />
                    {item.label}
                  </button>
                ))}
              </div>
            ) : null}
            {mode === 'read' && currentVersion !== null ? (
              <button
                type="button"
                title={t('ann.marks.toggle')}
                aria-pressed={showAnnMarks}
                onClick={() =>
                  setShowAnnMarks((v) => {
                    if (v) {
                      // 关闭痕迹时同步收起侧栏焦点，只看文档
                      clearFocusedAnnotation()
                    }
                    return !v
                  })
                }
                className={cn(
                  'flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-[0.84rem] transition-colors',
                  showAnnMarks
                    ? 'border-primary/30 bg-primary-soft font-semibold text-primary'
                    : 'border-border bg-card text-muted-foreground hover:text-heading',
                )}
              >
                <Highlighter className="size-3.5" />
                {t('ann.marks.label')}
              </button>
            ) : null}
            <ReaderSettings value={settings} onChange={updateSettings} />
          </div>
        }
      />

      {actionError ? (
        <Alert variant="error" title={t('common.saveFailed')}>
          {actionError}
        </Alert>
      ) : null}

      {currentVersion === null ? (
        <section className="rounded-lg border border-border bg-card px-5 py-8">
          <EmptyState
            title={t('doc.empty.title')}
            description={t('doc.empty.desc')}
          />
        </section>
      ) : mode === 'read' ? (
        <div
          className={cn(
            'grid grid-cols-1 gap-4 xl:items-start',
            showAnnMarks
              ? 'xl:grid-cols-[minmax(0,1fr)_22rem]'
              : 'xl:grid-cols-1',
          )}
        >
          <article
            ref={articleRef}
            className="doc-reader rounded-lg border border-border bg-card px-5 py-5 sm:px-7"
            style={readerStyle}
            onClick={(e) => {
              const mark = (e.target as HTMLElement | null)?.closest?.(
                'mark[data-ann-mark]',
              ) as HTMLElement | null
              if (!mark) return
              const ids = annotationIdsFromMark(mark).filter((id) => id !== 'compose')
              if (ids.length === 0) return
              e.preventDefault()

              const current = focusedAnnotationIdRef.current
              // 同跨度多条：再点轮询下一条；仅一条且已选中 → 取消
              let nextId: string | null
              if (current && ids.includes(current)) {
                if (ids.length === 1) {
                  clearFocusedAnnotation()
                  return
                }
                const idx = ids.indexOf(current)
                nextId = ids[(idx + 1) % ids.length] ?? null
              } else {
                nextId = ids[0] ?? null
              }
              if (!nextId) return
              const ann = annotationById.get(nextId)
              if (!ann) return
              focusAnnotation(ann)
              document
                .getElementById(`annotation-${ann.id}`)
                ?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
            }}
          >
            <p className="mb-4 text-[0.8rem] text-muted-foreground">
              {t('ann.reader.hint')}
            </p>
            {doc.blocks.map((block) => {
              const marks = marksByBlock.get(block.id) ?? []
              // 只在文字 mark 上体现选中，不再给整段 block 铺背景
              const hasAnn = showAnnMarks && annotatedBlockIds.has(block.id)
              return (
                <div
                  key={block.id}
                  data-block-id={block.id}
                  className={cn(
                    'doc-ann-block rounded-sm',
                    hasAnn && 'doc-ann-block--has',
                  )}
                >
                  <TextHighlight
                    marks={marks}
                    contentKey={`${block.id}:${block.content}:${marks.length}`}
                  >
                    <BlockView block={block} />
                  </TextHighlight>
                </div>
              )
            })}
          </article>

          {showAnnMarks ? (
            <AnnotationSidebar
              annotations={annotations}
              closedRoundIds={closedRoundIds}
              loading={annotationsQuery.status === 'loading' && !annotationsQuery.data}
              activeId={focusedAnnotationId}
              onSelectAnnotation={focusAnnotation}
              onHoverAnnotation={(ann) =>
                setHoveredAnnotationId(ann?.id ?? null)
              }
              onCreateDocLevel={handleDocLevelCreate}
              onResolve={(a) => void handleResolve(a)}
              onReject={(a) => void handleReject(a)}
              onReply={handleReply}
              onDeleteReply={handleDeleteReply}
              onDelete={(a) => void handleDelete(a)}
              busyId={busyId}
              className="xl:sticky xl:top-4 xl:max-h-[calc(100vh-6rem)]"
            />
          ) : null}

          <SelectionActionMenu
            visible={
              (actionMenuOpen && composeDrafts.length > 0 && !composerOpen) ||
              (Boolean(focusedAnnotationId) && !actionMenuOpen && !composerOpen)
            }
            anchorRect={
              actionMenuOpen || composerOpen ? selectionRect : focusToolbarRect
            }
            busy={
              menuBusy ||
              (Boolean(focusedAnnotationId) && busyId === focusedAnnotationId)
            }
            onAction={(kind) => void handleSelectionAction(kind)}
            onClear={
              actionMenuOpen || composerOpen
                ? clearComposeSelection
                : clearFocusedAnnotation
            }
            onDelete={
              focusedAnnotationId && !actionMenuOpen && !composerOpen
                ? () => {
                    const ann = annotationById.get(focusedAnnotationId)
                    if (ann) void handleDelete(ann)
                  }
                : undefined
            }
          />

          <SelectionComposer
            visible={composerOpen}
            anchorRect={selectionRect}
            onSubmit={handleInlineCreate}
            onClear={clearComposeSelection}
          />
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <span className="flex items-center gap-2 text-[0.9rem] text-muted-foreground">
              {t('doc.diff.from')}
              <Select
                value={activeDiff?.from ?? ''}
                onChange={(e) =>
                  setDiffRange((prev) => ({
                    from: Number(e.target.value),
                    to: prev?.to ?? cv,
                  }))
                }
                className="w-auto"
              >
                {versions.map((v) => (
                  <option key={v.number} value={v.number}>
                    {formatDateTime(v.inserted_at, locale)}
                  </option>
                ))}
              </Select>
            </span>
            <span className="flex items-center gap-2 text-[0.9rem] text-muted-foreground">
              {t('doc.diff.to')}
              <Select
                value={activeDiff?.to ?? ''}
                onChange={(e) =>
                  setDiffRange((prev) => ({
                    from: prev?.from ?? Math.max(1, cv - 1),
                    to: Number(e.target.value),
                  }))
                }
                className="w-auto"
              >
                {versions.map((v) => (
                  <option key={v.number} value={v.number}>
                    {formatDateTime(v.inserted_at, locale)}
                  </option>
                ))}
              </Select>
            </span>
            {stats ? (
              <span className="flex items-center gap-1.5 text-[0.85rem]">
                <Badge variant="success">+{stats.added}</Badge>
                <Badge variant="danger">−{stats.removed}</Badge>
                <Badge variant="warning">~{stats.modified}</Badge>
                <Badge variant="accent">→{stats.moved}</Badge>
              </span>
            ) : null}
          </div>

          {!activeDiff || activeDiff.from === activeDiff.to ? (
            <Alert variant="info">{t('doc.diff.pickTwo')}</Alert>
          ) : diffQuery.status === 'loading' && !diffQuery.data ? (
            <Spinner />
          ) : diffQuery.error ? (
            <Alert variant="error">{diffQuery.error.summary}</Alert>
          ) : diffQuery.data ? (
            <>
              <p className="text-[0.85rem] text-muted-foreground">
                {t('doc.diff.rangeNote', {
                  from: versionLabel(diffQuery.data.from),
                  to: versionLabel(diffQuery.data.to),
                })}
              </p>
              <article
                className="doc-reader rounded-lg border border-border bg-card px-7 py-5"
                style={readerStyle}
              >
                <DiffView diff={diffQuery.data} />
              </article>
            </>
          ) : null}
        </>
      )}
    </div>
  )
}
