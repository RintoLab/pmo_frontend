import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, MessageCircle, MessageSquarePlus, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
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
  onDropRefs,
  children,
}: {
  open: boolean
  expanded: boolean
  starting?: boolean
  onOpenChange: (open: boolean) => void
  onExpandedChange: (expanded: boolean) => void
  onStart: () => void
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
            'pointer-events-auto flex w-[min(30rem,calc(100vw-2.5rem))] shrink-0 items-center gap-1.5 rounded-2xl border bg-card/95 p-1.5 shadow-card backdrop-blur-md transition-colors',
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
            className={cn(
              'flex min-w-0 flex-1 cursor-pointer items-center gap-2 truncate rounded-xl px-2.5 py-1.5 text-left text-[0.84rem] transition-colors hover:bg-muted hover:text-heading',
              dragOver ? 'font-medium text-primary' : 'text-muted-foreground',
            )}
          >
            {open ? (
              <X className="size-3.5 shrink-0" />
            ) : (
              <MessageCircle className="size-4 shrink-0 text-primary" />
            )}
            <span className="truncate">
              {dragOver
                ? t('conv.fab.dropHint')
                : open
                  ? t('chat.collapse')
                  : t('conv.fab.hint')}
            </span>
          </button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            aria-label={t('conv.new')}
            onClick={onStart}
            loading={starting}
            className="shrink-0 rounded-xl"
          >
            <MessageSquarePlus className="size-3.5" />
            {t('conv.new')}
          </Button>
          <Button
            asChild
            variant="ghost"
            size="sm"
            className="shrink-0 rounded-xl text-muted-foreground"
          >
            <Link
              to="/conversations"
              aria-label={t('conv.openPage')}
              title={t('conv.openPage')}
            >
              <span>{t('conv.tab')}</span>
              <ArrowUpRight className="size-3.5 opacity-70" />
            </Link>
          </Button>
        </div>
      </div>
    </>
  )
}
