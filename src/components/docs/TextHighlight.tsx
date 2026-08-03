import { useLayoutEffect, useRef, type ReactNode } from 'react'
import { wrapTextHighlights, type TextMarkSpec } from '@/lib/annotations'
import { cn } from '@/lib/utils'

/**
 * 在子树文本中打批注 mark。
 *
 * React 每次 reconcile 会按 VDOM 重写文本节点，冲掉 DOM mark，
 * 所以必须在 layout 阶段（及异步高亮完成后）重新包裹。
 */
export function TextHighlight({
  marks,
  contentKey,
  className,
  children,
}: {
  marks: TextMarkSpec[]
  contentKey?: string
  className?: string
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)

  // 序列化依赖，避免 marks 数组引用抖动
  const marksKey = marks
    .map((m) =>
      [m.annotationId ?? '', m.className, m.needle].join('\u0000'),
    )
    .join('\n')

  useLayoutEffect(() => {
    const root = ref.current
    if (!root || marks.length === 0) return

    let cleanup = wrapTextHighlights(root, marks)

    // 代码块 Shiki / mermaid 异步替换 DOM 后补打
    const timers = [80, 250, 600].map((ms) =>
      window.setTimeout(() => {
        cleanup()
        cleanup = wrapTextHighlights(root, marks)
      }, ms),
    )

    return () => {
      for (const id of timers) window.clearTimeout(id)
      cleanup()
    }
    // marks 闭包来自本次 render；marksKey 触发更新
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [marksKey, contentKey, children])

  return (
    <div ref={ref} className={cn(className)}>
      {children}
    </div>
  )
}
