import { memo, useLayoutEffect, useRef, type ReactNode } from 'react'
import { wrapTextHighlights, type TextMarkSpec } from '@/lib/annotations'
import { cn } from '@/lib/utils'

type TextHighlightProps = {
  marks: TextMarkSpec[]
  contentKey?: string
  className?: string
  children: ReactNode
}

function marksSignature(marks: readonly TextMarkSpec[]): string {
  return marks
    .map((mark) =>
      [
        mark.annotationId ?? '',
        mark.annotationIds?.join(',') ?? '',
        mark.className,
        mark.needle,
        mark.sourceRange?.start,
        mark.sourceRange?.end,
      ].join('\u0000'),
    )
    .join('\n')
}

/**
 * 在子树文本中打批注 mark。
 *
 * mark 是命令式插入的 DOM。组件必须避免在无关的父级 state 更新时重新
 * reconcile 子树，否则浏览器刚认定的原生拖拽源会在 dragstart 前被替换。
 */
function TextHighlightImpl({
  marks,
  contentKey,
  className,
  children,
}: TextHighlightProps) {
  const ref = useRef<HTMLDivElement>(null)
  const marksKey = marksSignature(marks)

  useLayoutEffect(() => {
    const root = ref.current
    if (!root || marks.length === 0) return

    let cleanup = () => {}
    let observer: MutationObserver | null = null

    const apply = () => {
      // 包/拆 mark 本身也会产生 mutation；操作期间断开，避免观察器自激循环。
      observer?.disconnect()
      cleanup()
      cleanup = wrapTextHighlights(root, marks)
      observer?.observe(root, {
        childList: true,
        subtree: true,
        characterData: true,
      })
    }

    observer = new MutationObserver(apply)
    apply()

    return () => {
      observer?.disconnect()
      cleanup()
    }
    // marks 闭包来自本次 render；marksKey/contentKey 触发实际内容更新。
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marksKey, contentKey])

  return (
    <div ref={ref} data-block-content className={cn(className)}>
      {children}
    </div>
  )
}

/**
 * contentKey/marks 未变时跳过整个子树 reconcile，保证正在按 Shift 发起的
 * 原生拖拽不会因为聊天流式更新等无关 render 丢失 source element。
 */
export const TextHighlight = memo(
  TextHighlightImpl,
  (prev, next) =>
    prev.contentKey != null &&
    prev.contentKey === next.contentKey &&
    prev.className === next.className &&
    marksSignature(prev.marks) === marksSignature(next.marks),
)
