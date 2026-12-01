import { useContext, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { ChevronDown, MessageCircle, MessageSquarePlus, Plus } from 'lucide-react'
import { WorkbenchContext } from '@/components/layout/WorkbenchContext'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useT } from '@/i18n/context'
import { hasAnnotationDrag, readAnnotationDrag, type DraggedAnnotationRef } from '@/lib/annotationDrag'
import { cn } from '@/lib/utils'

/** Shared chrome only: the document and global topic controllers retain their own state. */
export function ConversationDock({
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
  const actions = useContext(WorkbenchContext)?.chatActions
  const id = useId()
  const dock = useRef<HTMLDivElement>(null)
  const toggle = useRef<HTMLButtonElement>(null)
  const opener = useRef<HTMLButtonElement | null>(null)
  const previousOpen = useRef(open)
  const [dragOver, setDragOver] = useState(false)

  useLayoutEffect(() => {
    if (open === previousOpen.current) return
    previousOpen.current = open
    if (open && opener.current && actions?.contains(document.activeElement)) {
      dock.current?.focus()
    } else if (!open) {
      // Don't take focus from a different part of the workbench.
      if (document.activeElement === document.body || dock.current?.contains(document.activeElement)) {
        const target = opener.current
        if (target?.isConnected && !target.disabled) target.focus()
        else toggle.current?.focus()
      }
      opener.current = null
    }
  }, [open, actions])

  useEffect(() => {
    if (!open && expanded) onExpandedChange(false)
  }, [open, expanded, onExpandedChange])

  useEffect(() => {
    if (!open) return
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return
      const target = event.target
      if (target instanceof Element && target.closest('[data-slot="dialog-content"], [role="menu"], [role="listbox"], [aria-expanded="true"][role="combobox"]')) return
      if (!expanded && !dock.current?.contains(document.activeElement)
        && !actions?.contains(document.activeElement) && document.activeElement !== document.body) return
      if (expanded) onExpandedChange(false)
      else onOpenChange(false)
    }
    window.addEventListener('keydown', onEscape)
    return () => window.removeEventListener('keydown', onEscape)
  }, [open, expanded, actions, onExpandedChange, onOpenChange])

  const controls = (
    <div className={cn('flex h-full items-center', dragOver && 'bg-black/25 outline-2 -outline-offset-2 outline-white')}
      onDragOver={(event) => {
        if (!onDropRefs || !hasAnnotationDrag(event.dataTransfer)) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
        setDragOver(true)
      }}
      onDragLeave={(event) => {
        if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setDragOver(false)
      }}
      onDrop={(event) => {
        setDragOver(false)
        if (!onDropRefs) return
        const refs = readAnnotationDrag(event.dataTransfer)
        if (!refs.length) return
        event.preventDefault()
        onDropRefs(refs)
      }}>
      <button ref={toggle} type="button" className="workbench-status-action" aria-label={t('conv.tab')} title={t('conv.tab')}
        aria-expanded={open} aria-controls={id} onClick={(event) => {
          if (!open) opener.current = event.currentTarget
          onOpenChange(!open)
        }}>
        <MessageCircle aria-hidden /><span className="hidden min-[641px]:inline">{t('conv.tab')}</span>
      </button>
      <button type="button" className="workbench-status-action" aria-label={t('conv.new')} title={t('conv.new')}
        disabled={starting} aria-busy={starting || undefined} onClick={(event) => {
          opener.current = event.currentTarget
          onStart()
        }}>
        <Plus aria-hidden /><span className="hidden min-[641px]:inline">{t('conv.new')}</span>
      </button>
      {onStartFresh && <DropdownMenu>
        <DropdownMenuTrigger className="workbench-status-action" disabled={starting} aria-label={t('conv.newOptions')} title={t('conv.newOptions')}>
          <ChevronDown aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" side="top" className="max-w-[calc(100vw-2rem)]">
          <DropdownMenuItem onSelect={onStartFresh} disabled={starting}>
            <MessageSquarePlus aria-hidden className="size-4" />
            <span className="flex flex-col gap-0.5">
              <span className="font-medium">{t('conv.newFresh')}</span>
              <span className="text-xs text-muted-foreground">{t('conv.newFreshHint')}</span>
            </span>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>}
    </div>
  )

  return <>
    {actions && createPortal(controls, actions)}
    {open && expanded && <div aria-hidden className="workbench-chat-overlay fixed inset-x-0 top-0 z-35 bg-black/45"
      onClick={() => onExpandedChange(false)} />}
    <div id={id} ref={dock} tabIndex={-1} hidden={!open}
      className={cn('workbench-chat fixed z-40 min-h-0 flex-col rounded-[4px] bg-background shadow-card outline-none',
        open && 'flex', expanded && 'is-expanded',
      )}>
      {children}
    </div>
  </>
}
