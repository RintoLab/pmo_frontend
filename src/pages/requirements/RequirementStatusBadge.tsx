import { ChevronDown } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { badgeVariants } from '@/components/ui/badgeVariants'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { isOpenRequirement, isTimedRequirement, type RequirementStatus } from '@/types/requirementLifecycle'
import type { Ref } from 'react'
import './requirement-progress-label.css'

export function RequirementStatusBadge({ status, disabled, options = [], onChange, triggerRef }: {
  status: RequirementStatus
  disabled?: boolean
  options?: RequirementStatus[]
  onChange?: (status: RequirementStatus) => void
  triggerRef?: Ref<HTMLButtonElement>
}) {
  const { t } = useI18n()
  const variant = status === 'done' ? 'success' : status === 'failed' ? 'danger' : 'muted'
  const label = t(`requirements.status.${status}`)
  if (!onChange || !options.length) return <Badge variant={variant} data-status={status} className="requirement-progress-label">{label}</Badge>
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <button ref={triggerRef} type="button" disabled={disabled} data-status={status}
        aria-label={t('requirements.lifecycle.changeFrom', { status: label })}
        className={cn(badgeVariants({ variant }), 'requirement-progress-label gap-1 cursor-pointer outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50')}>
        {label}<ChevronDown aria-hidden className="size-3" />
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start">
      {([
        ['requirements.lifecycle.notStarted', options.filter(value => isOpenRequirement(value) && !isTimedRequirement(value))],
        ['requirements.lifecycle.working', options.filter(isTimedRequirement)],
        ['requirements.lifecycle.ended', options.filter(value => !isOpenRequirement(value))],
      ] as const).map(([name, values]) => values.length > 0 && <DropdownMenuGroup key={name}>
        <DropdownMenuLabel>{t(name)}</DropdownMenuLabel>
        {values.map(value => <DropdownMenuItem key={value} onSelect={() => onChange(value)}>
          {t(`requirements.status.${value}`)}
        </DropdownMenuItem>)}
      </DropdownMenuGroup>)}
    </DropdownMenuContent>
  </DropdownMenu>
}
