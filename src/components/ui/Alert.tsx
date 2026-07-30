import { cva, type VariantProps } from 'class-variance-authority'
import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/context'
import type { MessageKey } from '@/i18n'

type Variant = 'error' | 'info' | 'success' | 'warning'

const alertVariants = cva(
  'flex items-start justify-between gap-3 rounded-md border px-3.5 py-3',
  {
    variants: {
      variant: {
        error: 'border-destructive/25 bg-destructive-soft text-destructive',
        info: 'border-info/25 bg-info-soft text-info',
        success: 'border-success/25 bg-success-soft text-success',
        warning: 'border-warning/25 bg-warning-soft text-warning',
      } satisfies Record<Variant, string>,
    },
    defaultVariants: {
      variant: 'info',
    },
  },
)

const labelKeys: Record<Variant, MessageKey> = {
  error: 'alert.error',
  info: 'alert.info',
  success: 'alert.success',
  warning: 'alert.warning',
}

export function Alert({
  variant = 'info',
  title,
  children,
  onClose,
  className,
}: VariantProps<typeof alertVariants> & {
  title?: string
  children: ReactNode
  onClose?: () => void
  className?: string
}) {
  const t = useT()
  const v = (variant ?? 'info') as Variant
  return (
    <div role="alert" className={cn(alertVariants({ variant: v }), className)}>
      <div className="flex flex-col gap-1">
        <strong>{title ?? t(labelKeys[v])}</strong>
        <div className="text-[0.92rem]">{children}</div>
      </div>
      {onClose ? (
        <Button variant="ghost" size="sm" onClick={onClose}>
          {t('common.close')}
        </Button>
      ) : null}
    </div>
  )
}
