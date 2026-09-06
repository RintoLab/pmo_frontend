import { useEffect, useState, type ReactNode } from 'react'
import { ChevronDown, MessageCircle, MessageSquarePlus, Plus, X } from 'lucide-react'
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
        className={cn(
          'pointer-events-none fixed right-5 bottom-5 z-40 flex flex-col items-end gap-3',
          open && expanded &&
            'top-[4.5rem] left-5 w-auto sm:left-auto sm:w-[min(64rem,calc(100vw-2.5rem))]',
        )}
      >
        <div
          className={cn(
            'pointer-events-auto min-h-0 w-[min(22rem,calc(100vw-2.5rem))] flex-col shadow-card',
            !open && 'hidden',
            open && !expanded && 'flex h-[min(70vh,640px)]',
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
