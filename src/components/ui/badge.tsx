import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center rounded-full px-2 py-0.5 text-[0.75rem] font-semibold whitespace-nowrap',
  {
    variants: {
      variant: {
        muted: 'bg-muted text-muted-foreground',
        success: 'bg-success-soft text-success',
        accent: 'bg-primary-soft text-primary',
        danger: 'bg-destructive-soft text-destructive',
        warning: 'bg-warning-soft text-warning',
      },
    },
    defaultVariants: {
      variant: 'muted',
    },
  },
)

export function Badge({
  className,
  variant,
  ...props
}: ComponentProps<'span'> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  )
}

export { badgeVariants }
