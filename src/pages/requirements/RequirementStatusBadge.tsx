import { ChevronDown, Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { badgeVariants } from '@/components/ui/badgeVariants'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { requirementStatuses, type RequirementStatus } from '@/types/requirementLifecycle'
import './requirement-progress-label.css'

// The whole-item leaf review transition needs evidence, not just a menu click.
function menuTargets(status: RequirementStatus, leaf: boolean) {
  if (status === 'completed') return requirementStatuses.filter(s => s === 'waiting_execution' || s === 'executing')
  if (status === 'cancelled') return []
  const index = requirementStatuses.indexOf(status)
  return requirementStatuses.filter((s, i) => s !== status && (i <= index + 1 || s === 'cancelled') &&
    !(leaf && status === 'executing' && s === 'waiting_acceptance'))
}

export function RequirementStatusBadge({ status, leaf = true, disabled, saving, onChange }: {
  status: RequirementStatus
  leaf?: boolean
  disabled?: boolean
  saving?: boolean
  onChange?: (status: RequirementStatus) => void
}) {
  const { t } = useI18n()
  const variant = status === 'completed' ? 'success' : 'muted'
  const statuses = menuTargets(status, leaf)
  if (!onChange || !statuses.length) return <Badge variant={variant} data-status={status} className="requirement-progress-label">{t(`requirements.status.${status}`)}</Badge>
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <button type="button" disabled={disabled || saving} aria-busy={saving} data-status={status}
        className={cn(badgeVariants({ variant }), 'requirement-progress-label gap-1 cursor-pointer outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50')}>
        {t(`requirements.status.${status}`)}
        {saving ? <Loader2 aria-hidden className="size-3 animate-spin" /> : <ChevronDown aria-hidden className="size-3" />}
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start">
      <DropdownMenuRadioGroup value={status} onValueChange={(value) => { const target = statuses.find(s => s === value); if (target) onChange(target) }}>
        {statuses.map((value) => <DropdownMenuRadioItem key={value} value={value} disabled={disabled || saving}>
          {t(`requirements.status.${value}`)}
        </DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
}
