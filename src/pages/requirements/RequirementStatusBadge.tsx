import { ChevronDown, Loader2 } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { badgeVariants } from '@/components/ui/badgeVariants'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { RequirementStatus, RequirementUpdateInput } from '@/types/requirements'
import './requirement-progress-label.css'

type EditableStatus = NonNullable<RequirementUpdateInput['status']>
const statuses: EditableStatus[] = ['draft', 'analyzed', 'active', 'completed']

export function RequirementStatusBadge({ status, disabled, saving, onChange }: {
  status: RequirementStatus
  disabled?: boolean
  saving?: boolean
  onChange?: (status: EditableStatus) => void
}) {
  const { t } = useI18n()
  const variant = status === 'completed' ? 'success' : 'muted'
  if (!onChange) return <Badge variant={variant} data-status={status} className="requirement-progress-label">{t(`requirements.status.${status}`)}</Badge>
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <button type="button" disabled={disabled || saving} aria-busy={saving} data-status={status}
        className={cn(badgeVariants({ variant }), 'requirement-progress-label gap-1 cursor-pointer outline-none hover:brightness-95 focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default disabled:opacity-50')}>
        {t(`requirements.status.${status}`)}
        {saving ? <Loader2 aria-hidden className="size-3 animate-spin" /> : <ChevronDown aria-hidden className="size-3" />}
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start">
      <DropdownMenuRadioGroup value={status} onValueChange={(value) => { if (value !== status) onChange(value as EditableStatus) }}>
        {statuses.map((value) => <DropdownMenuRadioItem key={value} value={value} disabled={disabled || saving}>
          {t(`requirements.status.${value}`)}
        </DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
}
