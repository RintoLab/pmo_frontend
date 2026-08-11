import type { VariantProps } from 'class-variance-authority'
import type { ComponentProps } from 'react'
import { badgeVariants } from '@/components/ui/badgeVariants'
import { cn } from '@/lib/utils'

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

