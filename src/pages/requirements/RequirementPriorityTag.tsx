import { ChevronDown, Loader2 } from 'lucide-react'
import { formatPriority } from '@/components/board/format'
import { Badge } from '@/components/ui/badge'
import { badgeVariants } from '@/components/ui/badgeVariants'
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useI18n } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { TASK_PRIORITIES, type TaskPriority } from '@/types/tasks'

export function RequirementPriorityTag({ priority, readOnly, disabled, saving, onChange }: {
  priority: TaskPriority
  readOnly?: boolean
  disabled?: boolean
  saving?: boolean
  onChange: (priority: TaskPriority) => void
}) {
  const { t } = useI18n()
  const label = `${t('task.priority')}: ${formatPriority(priority)} · ${t(`task.priority.${priority}`)}`

  if (readOnly) return <Badge variant="muted" title={label}>{formatPriority(priority)}</Badge>

  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <button type="button" disabled={disabled} aria-label={label} aria-busy={saving} title={label}
        className={cn(badgeVariants({ variant: 'muted' }), 'gap-1 cursor-pointer outline-none transition-colors hover:bg-muted-hover focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-default disabled:opacity-50 data-[state=open]:bg-muted-hover')}>
        {formatPriority(priority)}
        {saving ? <Loader2 aria-hidden className="size-3 animate-spin" /> : <ChevronDown aria-hidden className="size-3" />}
      </button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="start">
      <DropdownMenuRadioGroup value={String(priority)} onValueChange={(value) => onChange(Number(value) as TaskPriority)}>
        {TASK_PRIORITIES.map((value) => <DropdownMenuRadioItem key={value} value={String(value)} disabled={disabled}>
          {formatPriority(value)} · {t(`task.priority.${value}`)}
        </DropdownMenuRadioItem>)}
      </DropdownMenuRadioGroup>
    </DropdownMenuContent>
  </DropdownMenu>
}
