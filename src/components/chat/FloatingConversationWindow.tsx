import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { ChevronDown, GripVertical, MessageCircle, MessageSquarePlus, Plus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useT } from '@/i18n/context'
import {
  hasAnnotationDrag,
  readAnnotationDrag,
  type DraggedAnnotationRef,
} from '@/lib/annotationDrag'
import { cn } from '@/lib/utils'

/**
 * 全站统一的浮动话题窗口：收起时只保留右下角操作条，展开时放大到宽屏浮层。
 * 文档页可额外接收批注拖拽，在不占用批注侧栏的前提下创建带引用的话题。
 */
export function FloatingConversationWindow({
  open,
  expanded,
  starting,
  onOpenChange,
  onExpandedChange,
  onStart,
  onStartFresh,
  onDropRefs,
  children,
}: {
  open: boolean
  expanded: boolean
  starting?: boolean
  onOpenChange: (open: boolean) => void
  onExpandedChange: (expanded: boolean) => void
  onStart: () => void
  onStartFresh?: () => void
  onDropRefs?: (refs: DraggedAnnotationRef[]) => void
  children: ReactNode
}) {
  const t = useT()
  const [dragOver, setDragOver] = useState(false)
  const windowRef = useRef<HTMLDivElement>(null)
  const dragRef = useRef<{
    pointerId: number
    x: number
    y: number
    right: number
    bottom: number
  } | null>(null)
  const [position, setPosition] = useState({ right: 20, bottom: 56 })
  const [moving, setMoving] = useState(false)

  function constrainPosition(next: typeof position) {
    const element = windowRef.current
    if (!element) return next
    return {
      right: Math.max(8, Math.min(next.right, window.innerWidth - element.offsetWidth - 8)),
      bottom: Math.max(48, Math.min(next.bottom, window.innerHeight - element.offsetHeight - 8)),
    }
  }

  useLayoutEffect(() => {
    if (expanded) return
    const keepInViewport = () => setPosition((current) => {
      const next = constrainPosition(current)
      return next.right === current.right && next.bottom === current.bottom ? current : next
    })
    keepInViewport()
    const observer = new ResizeObserver(keepInViewport)
    if (windowRef.current) observer.observe(windowRef.current)
    window.addEventListener('resize', keepInViewport)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', keepInViewport)
    }
  }, [expanded])

  useEffect(() => {
    if (!expanded) return
    const collapseOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !event.defaultPrevented) {
        onExpandedChange(false)
      }
    }
    window.addEventListener('keydown', collapseOnEscape)
    return () => window.removeEventListener('keydown', collapseOnEscape)
  }, [expanded, onExpandedChange])

  useEffect(() => {
    if (!open && expanded) onExpandedChange(false)
  }, [open, expanded, onExpandedChange])

  return (
    <>
      {open && expanded ? (
        <button
          type="button"
          aria-label={t('conv.panel.collapse')}
          className="fixed inset-0 z-30 cursor-default bg-black/25 backdrop-blur-[1px]"
          onClick={() => onExpandedChange(false)}
        />
      ) : null}

      <div
        ref={windowRef}
        style={open && expanded ? undefined : position}
        className={cn(
          'pointer-events-none fixed right-5 bottom-14 z-40 flex flex-col items-end gap-3',
          open && expanded &&
            'top-5 left-5 w-auto sm:left-auto sm:w-[min(64rem,calc(100vw-2.5rem))]',
        )}
      >
        <div
          className={cn(
            'pointer-events-auto min-h-0 w-[min(22rem,calc(100vw-2.5rem))] flex-col shadow-card',
            !open && 'hidden',
            open && !expanded && 'flex h-[min(70vh,640px,calc(100dvh-7rem))]',
            open && expanded && 'flex min-h-0 w-full flex-1 shadow-2xl',
          )}
        >
          {children}
        </div>

        <div
          role="region"
          aria-label={t('conv.new')}
          className={cn(
            'pointer-events-auto flex h-10 max-w-[calc(100vw-2.5rem)] shrink-0 items-center overflow-hidden rounded-[10px] border bg-card/95 shadow-card backdrop-blur-md transition-colors',
            dragOver
              ? 'border-primary bg-primary-soft ring-2 ring-primary/25'
              : 'border-border',
          )}
          onDragEnter={(event) => {
            if (!onDropRefs || !hasAnnotationDrag(event.dataTransfer)) return
            event.preventDefault()
            setDragOver(true)
          }}
          onDragOver={(event) => {
            if (!onDropRefs || !hasAnnotationDrag(event.dataTransfer)) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'copy'
            setDragOver(true)
          }}
          onDragLeave={(event) => {
            const next = event.relatedTarget
            if (next instanceof Node && event.currentTarget.contains(next)) return
            setDragOver(false)
          }}
          onDrop={(event) => {
            if (!onDropRefs) return
            const refs = readAnnotationDrag(event.dataTransfer)
            if (refs.length === 0) return
            event.preventDefault()
            setDragOver(false)
            onDropRefs(refs)
          }}
        >
          {!expanded ? (
            <button
              type="button"
              aria-label={t('conv.moveWindow')}
              title={t('conv.moveWindow')}
              className={cn(
                'flex h-full w-6 shrink-0 touch-none select-none items-center justify-center text-muted-foreground hover:bg-muted hover:text-heading focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary',
                moving ? 'cursor-grabbing' : 'cursor-grab',
              )}
              onPointerDown={(event) => {
                if (event.button !== 0 || !event.isPrimary) return
                event.preventDefault()
                event.currentTarget.focus()
                event.currentTarget.setPointerCapture(event.pointerId)
                dragRef.current = {
                  pointerId: event.pointerId,
                  x: event.clientX,
                  y: event.clientY,
                  ...position,
                }
                setMoving(true)
              }}
              onPointerMove={(event) => {
                const drag = dragRef.current
                if (!drag || drag.pointerId !== event.pointerId) return
                setPosition(constrainPosition({
                  right: drag.right + drag.x - event.clientX,
                  bottom: drag.bottom + drag.y - event.clientY,
                }))
              }}
              onPointerUp={(event) => {
                if (dragRef.current?.pointerId !== event.pointerId) return
                dragRef.current = null
                setMoving(false)
                event.currentTarget.releasePointerCapture(event.pointerId)
              }}
              onPointerCancel={() => {
                dragRef.current = null
                setMoving(false)
              }}
              onLostPointerCapture={() => {
                dragRef.current = null
                setMoving(false)
              }}
              onKeyDown={(event) => {
                const step = event.shiftKey ? 40 : 10
                const direction = {
                  ArrowLeft: { right: step, bottom: 0 },
                  ArrowRight: { right: -step, bottom: 0 },
                  ArrowUp: { right: 0, bottom: step },
                  ArrowDown: { right: 0, bottom: -step },
                }[event.key]
                if (!direction) return
                event.preventDefault()
                setPosition((current) => constrainPosition({
                  right: current.right + direction.right,
                  bottom: current.bottom + direction.bottom,
                }))
              }}
            >
              <GripVertical className="size-3.5" />
            </button>
          ) : null}
          <button
            type="button"
            aria-label={open ? t('chat.collapse') : t('chat.open')}
            aria-expanded={open}
            onClick={() => onOpenChange(!open)}
            title={open ? t('chat.collapse') : t('chat.open')}
            className={cn(
              'flex h-full w-[39px] shrink-0 cursor-pointer items-center justify-center transition-colors hover:bg-muted hover:text-heading',
              dragOver ? 'text-primary' : 'text-muted-foreground',
            )}
          >
            {open ? (
              <X className="size-3.5" />
            ) : (
              <MessageCircle className="size-4 text-primary" />
            )}
          </button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={t('conv.new')}
            onClick={onStart}
            loading={starting}
            className={cn(
              'h-full shrink-0 rounded-none border-0 border-l border-border bg-transparent px-3 text-heading hover:bg-muted/70 hover:text-heading',
              dragOver && 'border-primary/30',
            )}
          >
            <Plus className="size-3.5 text-primary" />
            {t('conv.new')}
          </Button>
          {onStartFresh ? (
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={t('conv.newOptions')}
                  title={t('conv.newOptions')}
                  disabled={starting}
                  className={cn(
                    'h-full w-8 shrink-0 rounded-none border-0 border-l border-border bg-transparent px-0 text-muted-foreground hover:bg-muted/70 hover:text-heading',
                    dragOver && 'border-primary/30',
                  )}
                >
                  <ChevronDown className="size-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" side="top" className="max-w-[calc(100vw-2.5rem)]">
                <DropdownMenuItem onSelect={onStartFresh} disabled={starting}>
                  <MessageSquarePlus className="size-4" />
                  <span className="flex flex-col gap-0.5">
                    <span className="font-medium">{t('conv.newFresh')}</span>
                    <span className="text-xs text-muted-foreground">
                      {t('conv.newFreshHint')}
                    </span>
                  </span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>
    </>
  )
}
