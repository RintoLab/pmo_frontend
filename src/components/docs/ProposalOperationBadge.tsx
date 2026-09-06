import { Badge } from '@/components/ui/badge'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { ProposalOperation } from '@/types/docs'

const operationVariants = {
  update: 'warning',
  insert: 'success',
  delete: 'danger',
  move: 'accent',
} as const

export function ProposalOperationBadge({
  operation,
  className,
}: {
  operation: ProposalOperation
  className?: string
}) {
  const t = useT()

  return (
    <Badge
      variant={operationVariants[operation]}
      className={cn('px-1.5 py-0 text-[0.58rem]', className)}
    >
      {t(`proposal.operation.short.${operation}`)}
    </Badge>
  )
}
