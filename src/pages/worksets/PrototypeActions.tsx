import { useRef } from 'react'
import { ChevronDown, Plus } from 'lucide-react'
import type { PrototypeSummary } from '@/api/worksetPrototypes'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useT } from '@/i18n/context'

export function PrototypeActions({ selected, readOnlyHint, onUpload }: {
  selected?: PrototypeSummary
  readOnlyHint?: string
  onUpload: (trigger: HTMLButtonElement, target?: PrototypeSummary) => void
}) {
  const t = useT()
  const trigger = useRef<HTMLButtonElement>(null)
  const openingDialog = useRef(false)
  if (readOnlyHint || !selected) return <Button size="icon" variant="ghost" className="size-7 text-primary [@media(width<=640px)]:size-11"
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
      <Button ref={trigger} variant="ghost" className="gap-0 px-1 text-primary [@media(width<=640px)]:size-11"
        aria-label={t('prototypes.actions')} title={t('prototypes.actions')}>
        <Plus aria-hidden /><ChevronDown aria-hidden className="size-3" />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent side="right" align="start" collisionPadding={8}
      className="max-h-[var(--radix-dropdown-menu-content-available-height)] max-w-[min(18rem,calc(100vw-1rem))] overflow-y-auto"
      onCloseAutoFocus={event => {
        if (openingDialog.current) event.preventDefault()
        openingDialog.current = false
      }}>
      <DropdownMenuItem onSelect={() => choose()}>{t('prototypes.new')}</DropdownMenuItem>
      <DropdownMenuItem className="wrap-anywhere" onSelect={() => choose(selected)}>
        {t('prototypes.appendTo', { title: selected.title })}
      </DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}
