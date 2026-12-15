import { useRef, useState, type RefObject } from 'react'
import { Anchor } from '@radix-ui/react-popover'
import { ChevronDown, Plus, RefreshCw } from 'lucide-react'
import type { PrototypeSummary } from '@/api/worksetPrototypes'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent } from '@/components/ui/popover'
import { useT } from '@/i18n/context'

export function PreviewRefresh({ title, busy, onRefresh }: {
  title: string
  busy: boolean
  onRefresh: () => void
}) {
  const t = useT()
  const [showHint, setShowHint] = useState(false)
  const hint = t('prototypes.refreshHint')
  return <Popover open={showHint} onOpenChange={setShowHint}>
    <Anchor asChild>
      <Button size="icon" variant="ghost"
        className="shrink-0 text-primary hover:bg-card/70 focus-visible:outline-solid focus-visible:-outline-offset-2 aria-disabled:cursor-wait aria-disabled:opacity-60 [@media(width<=640px)]:size-11"
        aria-label={t('prototypes.refresh', { title })} aria-description={hint} aria-disabled={busy} aria-busy={busy}
        onFocus={event => setShowHint(event.currentTarget.matches(':focus-visible'))}
        onBlur={() => setShowHint(false)}
        onPointerEnter={event => { if (event.pointerType === 'mouse') setShowHint(true) }}
        onPointerLeave={() => setShowHint(false)}
        onClick={() => {
          setShowHint(false)
          if (!busy) onRefresh()
        }}>
        <RefreshCw aria-hidden className={busy ? 'motion-safe:animate-spin' : ''} />
      </Button>
    </Anchor>
    <PopoverContent role="tooltip" side="top" align="end" collisionPadding={8}
      className="pointer-events-none max-w-[min(16rem,calc(100vw-1rem))] px-3 py-2 text-xs motion-reduce:animate-none"
      onFocusOutside={event => event.preventDefault()}
      onOpenAutoFocus={event => event.preventDefault()} onCloseAutoFocus={event => event.preventDefault()}>
      {hint}
    </PopoverContent>
  </Popover>
}

export function PrototypeActions({ selected, readOnlyHint, onUpload, trigger }: {
  trigger: RefObject<HTMLButtonElement | null>
  selected?: PrototypeSummary
  readOnlyHint?: string
  onUpload: (trigger: HTMLButtonElement, target?: PrototypeSummary) => void
}) {
  const t = useT()
  const openingDialog = useRef(false)
  if (readOnlyHint || !selected) return <Button ref={trigger} size="icon" variant="ghost" className="size-7 scroll-my-1 text-primary focus-visible:outline-solid [@media(width<=640px)]:size-11"
    aria-label={t('prototypes.new')} title={t(readOnlyHint ? 'worksets.creationDisabled' : 'prototypes.new')}
    aria-describedby={readOnlyHint} disabled={!!readOnlyHint} onClick={event => onUpload(event.currentTarget)}>
    <Plus aria-hidden className="size-4" />
  </Button>

  function choose(target?: PrototypeSummary) {
    if (!trigger.current) return
    openingDialog.current = true
    onUpload(trigger.current, target)
  }

  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button ref={trigger} variant="ghost" className="scroll-my-1 gap-0 px-1 text-primary focus-visible:outline-solid [@media(width<=640px)]:size-11"
        aria-label={t('prototypes.actions')} title={t('prototypes.actions')}>
        <Plus aria-hidden /><ChevronDown aria-hidden className="size-3" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent side="right" align="start" collisionPadding={8}
      className="max-h-[var(--radix-dropdown-menu-content-available-height)] max-w-[min(18rem,var(--radix-dropdown-menu-content-available-width))] overflow-y-auto motion-reduce:animate-none"
      onCloseAutoFocus={event => {
        if (openingDialog.current) event.preventDefault()
        openingDialog.current = false
      }}>
      <DropdownMenuItem className="[@media(width<=640px)]:min-h-11" onSelect={() => choose()}>{t('prototypes.new')}</DropdownMenuItem>
      <DropdownMenuItem className="wrap-anywhere [@media(width<=640px)]:min-h-11" onSelect={() => choose(selected)}>
        {t('prototypes.appendTo', { title: selected.title })}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}
