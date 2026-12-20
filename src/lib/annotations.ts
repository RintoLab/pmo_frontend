/**
 * 批注展示与选区辅助。
 *
 * 展示策略：
 * - `confirmed_at !== null` 的批注默认隐藏，可展开回看
 * - 未确认批注始终保留，不因阅读或 AI 追评消失
 *
 * 选区语义：
 * - block = 上下文容器（整段进批注，喂 AI）
 * - selected_text = 划选重点（UI 主展示 / 正文高亮）
 */
import type { Annotation, AnnotationKind } from '@/types/docs'

export type AnnotationBucket = 'unconfirmed' | 'confirmed'

export function annotationBucket(ann: Annotation): AnnotationBucket {
  return ann.confirmed_at === null ? 'unconfirmed' : 'confirmed'
}

export function partitionAnnotations(
  annotations: Annotation[],
): { unconfirmed: Annotation[]; confirmed: Annotation[] } {
  const unconfirmed: Annotation[] = []
  const confirmed: Annotation[] = []
  for (const ann of annotations) {
    if (annotationBucket(ann) === 'unconfirmed') unconfirmed.push(ann)
    else confirmed.push(ann)
  }
  return { unconfirmed, confirmed }
}

/**
 * 按批注在正文中的位置排序。
 *
 * 后端按写入时间返回，跟正文先后无关；侧栏要能顺着文章从上往下读，就得在
 * 前端重排。多锚点取最靠前的那个锚点定位；同一 block 内按选区在段落里的
 * 偏移排，整段锚定（无 selected_text）视作该段最前。
 *
 * 定位不到的（锚点 block 已不在正文里）排到末尾而不是丢掉。等值时按
 * inserted_at、再按 id 兜底，保证排序稳定、不随重取抖动。
 */
export function sortByDocumentOrder(
  annotations: readonly Annotation[],
  orderedBlockIds: readonly string[],
): Annotation[] {
  const rank = new Map(orderedBlockIds.map((id, index) => [id, index]))

  function positionOf(ann: Annotation): { block: number; offset: number } {
    let best = { block: Infinity, offset: -1 }
    for (const a of ann.anchors) {
      const block = rank.get(a.block_id)
      if (block === undefined) continue
      // 整段锚定用 -1，排在同段落里那些有选区的批注前面
      const needle = a.selected_text?.trim()
      const found = needle ? a.anchor_quote.indexOf(needle) : -1
      const offset = ann.selection?.start ?? (needle && found >= 0 ? new TextEncoder().encode(a.anchor_quote.slice(0, found)).length : -1)
      if (block < best.block || (block === best.block && offset < best.offset)) {
        best = { block, offset }
      }
    }
    return best
  }

  return [...annotations]
    .map((ann) => ({ ann, pos: positionOf(ann) }))
    .sort((a, b) => {
      // 两边都定位不到时 block 同为 Infinity，不会走到相减
      if (a.pos.block !== b.pos.block) return a.pos.block - b.pos.block
      if (a.pos.offset !== b.pos.offset) return a.pos.offset - b.pos.offset
      if (a.ann.inserted_at !== b.ann.inserted_at) {
        return a.ann.inserted_at < b.ann.inserted_at ? -1 : 1
      }
      return a.ann.id < b.ann.id ? -1 : a.ann.id > b.ann.id ? 1 : 0
    })
    .map((entry) => entry.ann)
}

/** 是否有部分锚点失效（仍有效，但需展示 anchor_quote） */
export function hasPartialStaleAnchors(ann: Annotation): boolean {
  if (ann.anchors.length === 0) return false
  const staleCount = ann.anchors.filter((a) => a.stale).length
  return staleCount > 0 && staleCount < ann.anchors.length
}

/**
 * 正文里能不能把这条批注定位到具体文字。
 *
 * 需要有未失效、且带 selected_text 的锚点 —— 只有这种锚点才会被
 * [wrapTextHighlight] 包成 mark。AI 通读产出的批注只锚到整段
 * （selected_text 为 null），失效锚点的原文也已在正文里找不到，
 * 两者都落到 false：正文无 mark 可挂，动作菜单也无处可指。
 */
export function hasLocatableSelection(ann: Annotation | null | undefined): boolean {
  return Boolean(
    ann?.anchors.some((a) => !a.stale && Boolean(a.selected_text?.trim())),
  )
}

/** block_id → 锚定到它的批注（调用方先过滤已确认项） */
export function groupByBlockId(annotations: Annotation[]): Map<string, Annotation[]> {
  const map = new Map<string, Annotation[]>()
  for (const ann of annotations) {
    for (const anchor of ann.anchors) {
      if (anchor.stale) continue
      const list = map.get(anchor.block_id) ?? []
      list.push(ann)
      map.set(anchor.block_id, list)
    }
  }
  return map
}

/** 截断 quote 用于卡片预览 */
export function truncateQuote(text: string, max = 80): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= max) return flat
  return `${flat.slice(0, max - 1)}…`
}

/** 侧栏/定位用的「焦点摘录」：优先划选文本，否则整段快照 */
export function focusQuote(ann: Annotation): {
  text: string
  kind: 'selected' | 'block' | 'doc'
  stale: boolean
} {
  if (ann.anchors.length === 0) {
    return { text: '', kind: 'doc', stale: false }
  }
  const live = ann.anchors.find((a) => !a.stale) ?? ann.anchors[0]
  const selected = live.selected_text?.trim()
  if (selected) {
    return { text: selected, kind: 'selected', stale: live.stale }
  }
  return { text: live.anchor_quote, kind: 'block', stale: live.stale }
}

/** 拼接所有锚点的划选焦点（跨段时） */
export function joinedSelectedText(ann: Annotation): string | null {
  const parts = ann.anchors
    .filter((a) => !a.stale && a.selected_text?.trim())
    .map((a) => a.selected_text!.trim())
  if (parts.length === 0) return null
  return parts.join(' … ')
}

/**
 * 从 DOM Selection 收集相交的 data-block-id（按文档顺序）。
 */
export function blockIdsFromSelection(
  root: ParentNode,
  selection: Selection | null = typeof window !== 'undefined' ? window.getSelection() : null,
): string[] {
  return anchorsFromSelection(root, selection).map((a) => a.block_id)
}

/** 划选草稿：每个命中的 block + 该 block 内的划选文本 */
export type SelectionAnchorDraft = {
  block_id: string
  /** 该 block 内被划到的文本（已 trim）；整段几乎全选时仍保留实际选区字串 */
  selected_text: string
}

/**
 * 从 Selection 抽出「block 上下文 + 段内焦点文本」。
 * - block 集合 = 相交的 data-block-id
 * - selected_text = range 与该 block 相交部分的 toString()
 */
export function anchorsFromSelection(
  root: ParentNode,
  selection: Selection | null = typeof window !== 'undefined' ? window.getSelection() : null,
): SelectionAnchorDraft[] {
  if (!selection || selection.isCollapsed || selection.rangeCount === 0) return []
  const range = selection.getRangeAt(0)
  const blocks = Array.from(root.querySelectorAll<HTMLElement>('[data-block-id]'))
  const out: SelectionAnchorDraft[] = []
  for (const el of blocks) {
    const id = el.dataset.blockId
    if (!id) continue
    const slice = rangeSliceText(range, el)
    if (slice == null) continue
    const text = normalizeSelectionText(slice)
    if (!text) continue
    out.push({ block_id: id, selected_text: text })
  }
  return out
}

/** 取 range 与 node 内容的相交文本；不相交返回 null */
function rangeSliceText(range: Range, node: Node): string | null {
  try {
    const nodeRange = document.createRange()
    nodeRange.selectNodeContents(node)
    // 不相交
    if (
      range.compareBoundaryPoints(Range.END_TO_START, nodeRange) >= 0 ||
      range.compareBoundaryPoints(Range.START_TO_END, nodeRange) <= 0
    ) {
      return null
    }
    const slice = range.cloneRange()
    if (slice.compareBoundaryPoints(Range.START_TO_START, nodeRange) < 0) {
      slice.setStart(nodeRange.startContainer, nodeRange.startOffset)
    }
    if (slice.compareBoundaryPoints(Range.END_TO_END, nodeRange) > 0) {
      slice.setEnd(nodeRange.endContainer, nodeRange.endOffset)
    }
    return slice.toString()
  } catch {
    return null
  }
}

/** 折叠选区空白，保留词间单空格 */
export function normalizeSelectionText(text: string): string {
  return text.replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim()
}

export type TextMarkSpec = {
  needle: string
  sourceRange?: { source: string; start: number; end: number }
  className: string
  /** 点击 mark 时用于定位批注（同跨度多条时取「代表」id） */
  annotationId?: string
  /** 同跨度叠了多条独立批注时的全部 id（点击可轮询） */
  annotationIds?: string[]
}

/** 同跨度多 kind 并存时，idle 态用「更强」的形态展示 */
const KIND_MARK_PRIORITY: Record<AnnotationKind, number> = {
  remove: 4,
  disagree: 3,
  comment: 2,
  agree: 1,
}

export function pickMarkKind(kinds: AnnotationKind[]): AnnotationKind {
  let best: AnnotationKind = kinds[0] ?? 'comment'
  let score = KIND_MARK_PRIORITY[best] ?? 0
  for (const k of kinds) {
    const s = KIND_MARK_PRIORITY[k] ?? 0
    if (s > score) {
      best = k
      score = s
    }
  }
  return best
}

/** 在 root 内找锚定某条批注的 mark（兼容同跨度多 id） */
export function findAnnotationMark(
  root: ParentNode,
  annotationId: string,
): HTMLElement | null {
  const direct = root.querySelector(
    `mark[data-ann-id="${CSS.escape(annotationId)}"]`,
  ) as HTMLElement | null
  if (direct) return direct
  for (const el of root.querySelectorAll('mark[data-ann-ids]')) {
    const ids = (el as HTMLElement).dataset.annIds?.split(',').filter(Boolean) ?? []
    if (ids.includes(annotationId)) return el as HTMLElement
  }
  return null
}

/** 从 mark 数据集解析批注 id 列表 */
export function annotationIdsFromMark(mark: HTMLElement): string[] {
  const multi = mark.dataset.annIds?.split(',').map((s) => s.trim()).filter(Boolean)
  if (multi && multi.length > 0) return multi
  const single = mark.dataset.annId?.trim()
  return single ? [single] : []
}

/** 正文 mark 的 class：kind 定形态，tone 定强弱 */
export function annotationMarkClass(
  kind: AnnotationKind,
  tone: 'idle' | 'preview' | 'focus' = 'focus',
): string {
  const base = `doc-ann-mark doc-ann-mark--${kind}`
  if (tone === 'focus') return base
  return `${base} doc-ann-mark--${tone}`
}

/** Only legacy marks without a range may rely on first occurrence. */
function markOffset(root: HTMLElement, rendered: string, target: string, range: TextMarkSpec['sourceRange']) {
  if (!range) return rendered.indexOf(target)
  const { source, start, end } = range
  const bytes = new TextEncoder().encode(source)
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end <= start || end > bytes.length) return -1
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true })
  try {
    if (normalizeSelectionText(decoder.decode(bytes.subarray(start, end))) !== target) return -1
    let through = decoder.decode(bytes.subarray(0, end)).replace(/\r\n?/g, '\n')
    if (normalizeSelectionText(source) !== rendered) {
      // A hidden link destination can match a unique visible quote. For a
      // multi-segment block, only map through a whole, unchanged source span.
      const text = source.replace(/\r\n?/g, '\n')
      const from = decoder.decode(bytes.subarray(0, start)).replace(/\r\n?/g, '\n').length
      const segment = Array.from(root.querySelectorAll<HTMLElement>('[data-source-start][data-source-end]')).find(el => {
        const lo = Number(el.dataset.sourceStart), hi = Number(el.dataset.sourceEnd)
        return lo <= from && through.length <= hi && text.slice(lo, hi) === el.textContent
      })
      if (!segment) return -1
      const prefix = root.ownerDocument.createRange()
      prefix.selectNodeContents(root)
      prefix.setEndBefore(segment)
      through = prefix.toString() + through.slice(Number(segment.dataset.sourceStart))
    }
    const prefix = normalizeSelectionText(through)
    return prefix.endsWith(target) ? prefix.length - target.length : -1
  } catch {
    return -1
  }
}

/**
 * 在 root 内把确切引文包进 <mark class="...">。
 * 返回 cleanup。匹配时忽略多余空白差异。
 * 已包在 mark[data-ann-mark] 内的文本不再二次匹配，避免 idle/focus 叠套。
 */
export function wrapTextHighlight(
  root: HTMLElement,
  needle: string,
  className: string,
  annotationId?: string,
  annotationIds?: string[],
  sourceRange?: TextMarkSpec['sourceRange'],
): () => void {
  const target = normalizeSelectionText(needle)
  if (!target) return () => {}

  const marks: HTMLElement[] = []
  // 允许遍历已有 mark 内的文本：先包大范围、再包小范围，才能形成嵌套批注。
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  // 建立「归一化字符 → 原始 text node 偏移」映射，再切分
  type MapEntry = { node: Text; start: number; end: number }
  const map: MapEntry[] = []
  let norm = ''
  let node: Text | null
  while ((node = walker.nextNode() as Text | null)) {
    const raw = node.data
    if (!raw) continue
    // 逐字符映射，空白压缩为单空格
    let i = 0
    while (i < raw.length) {
      const ch = raw[i]
      if (/\s/.test(ch)) {
        // 吃掉连续空白
        let j = i + 1
        while (j < raw.length && /\s/.test(raw[j])) j++
        if (norm.length > 0 && norm[norm.length - 1] !== ' ') {
          map.push({ node, start: i, end: j })
          norm += ' '
        }
        i = j
      } else {
        map.push({ node, start: i, end: i + 1 })
        norm += ch
        i++
      }
    }
  }
  // trim 两端空格对应的 map
  const trimmed = norm.trim()
  if (!trimmed) return () => {}
  const lead = norm.length - norm.trimStart().length
  const idx = markOffset(root, trimmed, target, sourceRange)
  if (idx < 0) return () => {}
  const from = lead + idx
  const to = from + target.length
  if (from >= map.length || to > map.length) return () => {}

  // 按 text node 聚合 [from, to)
  type Slice = { node: Text; start: number; end: number }
  const slices: Slice[] = []
  for (let k = from; k < to; k++) {
    const entry = map[k]
    const last = slices[slices.length - 1]
    if (last && last.node === entry.node && last.end === entry.start) {
      last.end = entry.end
    } else {
      slices.push({ node: entry.node, start: entry.start, end: entry.end })
    }
  }

  function createMark(): HTMLElement {
    const mark = document.createElement('mark')
    mark.className = className
    mark.dataset.annMark = '1'
    if (annotationId) mark.dataset.annId = annotationId
    // 默认保持文本编辑/划选语义；Shift 模式激活期间异步重打 mark 时也要继承状态。
    mark.draggable =
      annotationId !== 'compose' &&
      Boolean(root.closest('.doc-reader--annotation-drag'))
    if (annotationIds && annotationIds.length > 0) {
      mark.dataset.annIds = annotationIds.join(',')
    }
    return mark
  }

  // 同一视觉段落里的相邻 text node（例如普通文字 + <strong>）应由一个 mark
  // 包住，避免行内 Markdown 把一条批注切成多段下划线和多个拖拽影像。
  const containerSelector =
    'p,li,h1,h2,h3,h4,h5,h6,td,th,pre,figcaption'
  function visualContainer(text: Text): HTMLElement {
    let el = text.parentElement
    while (el && el !== root) {
      if (el.matches(containerSelector)) return el
      el = el.parentElement
    }
    return root
  }

  type SliceGroup = { container: HTMLElement; slices: Slice[] }
  const groups: SliceGroup[] = []
  for (const slice of slices) {
    const container = visualContainer(slice.node)
    const last = groups[groups.length - 1]
    if (last?.container === container) last.slices.push(slice)
    else groups.push({ container, slices: [slice] })
  }

  for (const group of groups) {
    const first = group.slices[0]
    const last = group.slices[group.slices.length - 1]
    try {
      const range = document.createRange()
      range.setStart(first.node, first.start)
      range.setEnd(last.node, last.end)
      const mark = createMark()
      mark.appendChild(range.extractContents())
      range.insertNode(mark)
      marks.push(mark)
    } catch {
      // 极端 DOM（异步渲染正好替换节点）退回逐 text node 包裹。
      for (const slice of group.slices) {
        try {
          const mark = createMark()
          const mid = slice.node.splitText(slice.start)
          mid.splitText(slice.end - slice.start)
          mid.parentNode?.replaceChild(mark, mid)
          mark.appendChild(mid)
          marks.push(mark)
        } catch {
          /* 节点已失效则跳过 */
        }
      }
    }
  }

  return () => {
    for (const mark of marks) {
      const parent = mark.parentNode
      if (!parent) continue
      while (mark.firstChild) parent.insertBefore(mark.firstChild, mark)
      parent.removeChild(mark)
      parent.normalize()
    }
  }
}

/** 由大到小打 mark，使父范围先包裹、子范围成为内层 mark。 */
export function wrapTextHighlights(
  root: HTMLElement,
  specs: TextMarkSpec[],
): () => void {
  const cleanups: Array<() => void> = []
  const ordered = specs
    .slice()
    .sort(
      (a, b) =>
        normalizeSelectionText(b.needle).length -
        normalizeSelectionText(a.needle).length,
    )
  for (const spec of ordered) {
    cleanups.push(
      wrapTextHighlight(
        root,
        spec.needle,
        spec.className,
        spec.annotationId,
        spec.annotationIds,
        spec.sourceRange,
      ),
    )
  }
  return () => {
    // 逆序拆，减少 normalize 抖动
    for (let i = cleanups.length - 1; i >= 0; i--) cleanups[i]()
  }
}

/** 按当前正文 block 顺序稳定排序选中的 id */
export function orderBlockIds(selected: string[], orderedIds: string[]): string[] {
  const set = new Set(selected)
  return orderedIds.filter((id) => set.has(id))
}

export function orderDrafts(
  drafts: SelectionAnchorDraft[],
  orderedIds: string[],
): SelectionAnchorDraft[] {
  const byId = new Map(drafts.map((d) => [d.block_id, d]))
  return orderedIds.flatMap((id) => {
    const d = byId.get(id)
    return d ? [d] : []
  })
}
