import { cva, type VariantProps } from 'class-variance-authority'
import { Slot } from '@radix-ui/react-slot'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useT } from '@/i18n/context'

const buttonVariants = cva(
  "inline-flex cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-full border border-transparent font-semibold transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-55 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        primary: 'bg-primary text-primary-foreground hover:bg-primary-hover',
        secondary:
          'border-input bg-card text-card-foreground hover:bg-muted-hover',
        danger:
          'border-destructive/25 bg-destructive-soft text-destructive hover:bg-destructive/15',
        ghost: 'text-muted-foreground hover:bg-muted hover:text-card-foreground',
      },
      size: {
        md: 'px-3.5 py-2 text-[0.92rem]',
        sm: 'px-2.5 py-[5px] text-[0.84rem]',
        icon: 'size-[34px] rounded-full',
      },
    },
    defaultVariants: {
      variant: 'secondary',
      size: 'md',
    },
  },
)

export function Button({
  variant = 'secondary',
  size = 'md',
  loading = false,
  asChild = false,
  children,
  className,
  disabled,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> &
  VariantProps<typeof buttonVariants> & {
    loading?: boolean
    asChild?: boolean
    children: ReactNode
  }) {
  const t = useT()
  const Comp = asChild ? Slot : 'button'
  return (
    <Comp
      type={asChild ? undefined : 'button'}
      data-slot="button"
      className={cn(buttonVariants({ variant, size }), className)}
      disabled={disabled || loading}
      {...rest}
    >
      {loading ? t('common.processing') : children}
    </Comp>
  )
}

export { buttonVariants }
