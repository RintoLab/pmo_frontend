import { cva, type VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center rounded-full px-2 py-0.5 text-[0.75rem] font-semibold whitespace-nowrap',
  {
    variants: {
      variant: {
        // Soft tints are mixed against the elevated surface (opaque) so contrast
        // does not depend on whatever sits behind the badge (WCAG AA ≥4.5:1).
        muted: 'bg-muted text-muted-foreground',
        success:
          'bg-[color-mix(in_oklab,var(--success)_10%,var(--bg-elevated))] text-success',
        accent:
          'bg-[color-mix(in_oklab,var(--accent)_10%,var(--bg-elevated))] text-primary',
        danger:
          'bg-[color-mix(in_oklab,var(--danger)_10%,var(--bg-elevated))] text-destructive',
        warning:
          'bg-[color-mix(in_oklab,var(--warning)_10%,var(--bg-elevated))] text-warning',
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
